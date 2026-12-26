import 'server-only';
import type { getAdminClient } from '@/lib/supabase/admin';
import { firstName } from '@/lib/firstName';
import { formatOsloDateTimeLocal, parseOsloDateTimeLocal } from '@/lib/games/gamePayload';
import {
  enoughSurveyPlayers,
  isSending,
  listSurveyNotices,
  listSurveyReceipts,
  listSurveyRecipients,
  noticesDue,
  SENDING_LEASE_MS,
} from '@/lib/league/leagueSurveyStore';
import { canSendSurvey, LEAGUE_SURVEY, SURVEY_OPEN_DAYS } from '@/lib/league/survey';
import { sendLeagueSurveyNotification } from '@/lib/mail/leagueSurveyNotification';
import { signUnsubToken } from '@/lib/productUpdates/unsubscribeToken';
import { expectAffected } from '@/lib/supabase/affectedRows';
import { chunkIds } from './inboxReads';
import { notify } from './notify';
import type { NotificationPayload } from './types';

// The questionnaire to a league's players (#3044): the global admin sends it,
// and may remind once whoever has not answered. No sweep: nothing goes until
// someone taps.
//
// The row in `league_surveys` is the lock against sending twice (its primary
// key is the league), and `reminder_sent_at` is the lock for the reminder.
// Neither is ever given back: a player may have answered in the meantime.
// Who has been told is read from the inbox rows, so a send that stopped halfway
// is finished by `finishLeagueSurveySend`. `sending_since` keeps two sends from
// running at the same time.
//
// Unlike the round's messages, the mail goes to everyone who is away, with a
// push device or not: an older app has no screen for the questionnaire, and the
// link in the mail opens the web page. It does not go to whoever has turned off
// «Månedsbrev og spørreskjema på e-post» (`product_updates_unsubscribed_at`): they get the
// varsel only.

type AdminClient = ReturnType<typeof getAdminClient>;

const LOG_PREFIX = 'leagueSurvey';

/** Players told in one go. Each `notify` is three reads and a push. */
const SEND_BATCH = 20;

const UNIQUE_VIOLATION = '23505';

export type SurveySendResult =
  | { ok: true; sent: number; mailed: number }
  | {
      ok: false;
      error:
        | 'not_finished'
        /** Too few can answer for the answers ever to be shown. */
        | 'too_few'
        /** Everyone has answered, or has been told. */
        | 'no_recipients'
        /** Someone has not got the first notice, and the reminder goes only once. */
        | 'first_unsent'
        | 'already_sent'
        /** Another send is under way. */
        | 'sending'
        /** Nothing has been sent, or the deadline has passed. */
        | 'not_open'
        /** No varsel landed. The rest can be sent again. */
        | 'nothing_landed';
    };

/** 23:59 in Oslo, `SURVEY_OPEN_DAYS` days after the day `now` is on. */
export function surveyClosesAt(now: number): string {
  const [y, m, d] = formatOsloDateTimeLocal(new Date(now).toISOString()).slice(0, 10).split('-').map(Number);
  const lastDay = new Date(Date.UTC(y!, m! - 1, d! + SURVEY_OPEN_DAYS)).toISOString().slice(0, 10);
  return parseOsloDateTimeLocal(`${lastDay}T23:59`);
}

/** Opens the questionnaire and tells every player. Throws on a failed read or write. */
export async function openLeagueSurvey(admin: AdminClient, leagueId: string, now: number): Promise<SurveySendResult> {
  const league = await readLeague(admin, leagueId);
  if (!canSendSurvey(league.status)) return { ok: false, error: 'not_finished' };
  if (!enoughSurveyPlayers(await listSurveyRecipients(admin, leagueId))) return { ok: false, error: 'too_few' };

  const at = new Date(now).toISOString();
  const { data: survey, error } = await admin
    .from('league_surveys')
    .insert({
      league_id: leagueId,
      question_set: LEAGUE_SURVEY.id,
      opened_at: at,
      closes_at: surveyClosesAt(now),
      sending_since: at,
    })
    .select('closes_at, reminder_sent_at')
    .single();
  if (error?.code === UNIQUE_VIOLATION) return { ok: false, error: 'already_sent' };
  if (error) throw new Error(`${LOG_PREFIX} open: ${error.message}`);
  return deliver(admin, leagueId, league.name, survey);
}

/** Reminds, once, the players who have not answered. Throws on a failed read or write. */
export async function remindLeagueSurvey(admin: AdminClient, leagueId: string, now: number): Promise<SurveySendResult> {
  const league = await readLeague(admin, leagueId);
  const [players, receipts, notices, current] = await Promise.all([
    listSurveyRecipients(admin, leagueId),
    listSurveyReceipts(admin, leagueId),
    listSurveyNotices(admin, leagueId),
    readSurvey(admin, leagueId),
  ]);
  const refused = whyNotNow(current, now) ?? (current?.reminder_sent_at ? 'already_sent' : null);
  if (refused) return { ok: false, error: refused };
  if (players.ids.every((id) => receipts.ids.has(id))) return { ok: false, error: 'no_recipients' };
  if (noticesDue(players.ids, receipts.ids, notices, null).invites.length > 0) {
    return { ok: false, error: 'first_unsent' };
  }

  const at = new Date(now).toISOString();
  const { data, error } = await admin
    .from('league_surveys')
    .update({ reminder_sent_at: at, sending_since: at })
    .eq('league_id', leagueId)
    .is('reminder_sent_at', null)
    .gt('closes_at', at)
    .or(leaseIsFree(now))
    .select('closes_at, reminder_sent_at');
  if (error) throw new Error(`${LOG_PREFIX} claim reminder: ${error.message}`);
  const survey = data[0];
  // Someone else took it between the read and the write.
  if (!survey) return { ok: false, error: 'sending' };
  return deliver(admin, leagueId, league.name, survey);
}

/** Goes on with a send that stopped halfway: only those who have not been told. Throws on a failed read or write. */
export async function finishLeagueSurveySend(
  admin: AdminClient,
  leagueId: string,
  now: number,
): Promise<SurveySendResult> {
  const league = await readLeague(admin, leagueId);
  const refused = whyNotNow(await readSurvey(admin, leagueId), now);
  if (refused) return { ok: false, error: refused };

  const at = new Date(now).toISOString();
  const { data, error } = await admin
    .from('league_surveys')
    .update({ sending_since: at })
    .eq('league_id', leagueId)
    .gt('closes_at', at)
    .or(leaseIsFree(now))
    .select('closes_at, reminder_sent_at');
  if (error) throw new Error(`${LOG_PREFIX} claim rest: ${error.message}`);
  const survey = data[0];
  if (!survey) return { ok: false, error: 'sending' };
  return deliver(admin, leagueId, league.name, survey);
}

const leaseIsFree = (now: number) =>
  `sending_since.is.null,sending_since.lte.${new Date(now - SENDING_LEASE_MS).toISOString()}`;

/** Tells everyone who still has a notice coming. The caller has taken `sending_since`; it is given back here. */
async function deliver(
  admin: AdminClient,
  leagueId: string,
  leagueName: string,
  survey: { closes_at: string; reminder_sent_at: string | null },
): Promise<SurveySendResult> {
  try {
    // Read after the claim, so a player who has just answered is left alone.
    const [players, receipts, notices] = await Promise.all([
      listSurveyRecipients(admin, leagueId),
      listSurveyReceipts(admin, leagueId),
      listSurveyNotices(admin, leagueId),
    ]);
    const due = noticesDue(players.ids, receipts.ids, notices, survey.reminder_sent_at);
    if (due.invites.length + due.reminders.length === 0) return { ok: false, error: 'no_recipients' };

    const payload = { league_id: leagueId, league_name: leagueName, closes_at: survey.closes_at };
    const invites = await tellPlayers(admin, due.invites, { ...payload, reminder: false });
    const reminders = await tellPlayers(admin, due.reminders, { ...payload, reminder: true });
    const sent = invites.sent + reminders.sent;
    if (sent === 0) return { ok: false, error: 'nothing_landed' };
    return { ok: true, sent, mailed: invites.mailed + reminders.mailed };
  } finally {
    await releaseLease(admin, leagueId);
  }
}

async function readLeague(admin: AdminClient, leagueId: string): Promise<{ name: string; status: string }> {
  const { data, error } = await admin.from('leagues').select('name, status').eq('id', leagueId).single();
  if (error) throw new Error(`${LOG_PREFIX} league: ${error.message}`);
  return data;
}

type SurveyRow = { closes_at: string; reminder_sent_at: string | null; sending_since: string | null };

async function readSurvey(admin: AdminClient, leagueId: string): Promise<SurveyRow | null> {
  const { data, error } = await admin
    .from('league_surveys')
    .select('closes_at, reminder_sent_at, sending_since')
    .eq('league_id', leagueId)
    .maybeSingle();
  if (error) throw new Error(`${LOG_PREFIX} read: ${error.message}`);
  return data;
}

function whyNotNow(survey: SurveyRow | null, now: number): 'not_open' | 'sending' | null {
  if (!survey || Date.parse(survey.closes_at) <= now) return 'not_open';
  return isSending(survey.sending_since, now) ? 'sending' : null;
}

/** Never throws: another error may be on its way out. A lease that is left behind runs out by itself. */
async function releaseLease(admin: AdminClient, leagueId: string): Promise<void> {
  try {
    expectAffected(
      await admin.from('league_surveys').update({ sending_since: null }).eq('league_id', leagueId).select('league_id'),
      `${LOG_PREFIX} release`,
    );
  } catch (err) {
    console.error(`[${LOG_PREFIX}] release failed`, { leagueId, err });
  }
}

/**
 * The varsel to each player, and the mail to those who are away, a batch at a
 * time: a send that stops loses at most one batch of mails. One failure never
 * stops the others.
 */
async function tellPlayers(
  admin: AdminClient,
  recipients: readonly string[],
  payload: NotificationPayload<'league_survey'>,
): Promise<{ sent: number; mailed: number }> {
  let sent = 0;
  let mailed = 0;
  for (const batch of chunkIds(recipients, SEND_BATCH)) {
    const results = await Promise.allSettled(
      batch.map((userId) => notify({ userId, kind: 'league_survey', payload })),
    );
    const away: string[] = [];
    results.forEach((r, i) => {
      if (r.status === 'rejected' || r.value.inserted === false) {
        console.error(`[${LOG_PREFIX}] varsel to ${batch[i]} did not land`, r.status === 'rejected' ? r.reason : '');
        return;
      }
      sent += 1;
      if (r.value.shouldAlsoSendMail) away.push(batch[i]!);
    });
    mailed += await mailAwayPlayers(admin, away, payload);
  }
  return { sent, mailed };
}

type MailUser = {
  id: string;
  email: string | null;
  name: string | null;
  locale: string | null;
  product_updates_unsubscribed_at: string | null;
};

/** Returns how many mails went. Never throws: the varsler have landed whatever happens here. */
async function mailAwayPlayers(
  admin: AdminClient,
  away: readonly string[],
  payload: NotificationPayload<'league_survey'>,
): Promise<number> {
  let mailed = 0;
  for (const ids of chunkIds(away)) {
    const { data, error } = await admin
      .from('users')
      .select('id, email, name, locale, product_updates_unsubscribed_at')
      .in('id', ids)
      .returns<MailUser[]>();
    if (error) {
      console.error(`[${LOG_PREFIX}] mail addresses failed`, error);
      continue;
    }
    const toMail = (data ?? []).flatMap((user) => 
      user.email && user.product_updates_unsubscribed_at === null ? [{ ...user, email: user.email }] : [],
    );
    const results = await Promise.allSettled(
      // Async, so a token that cannot be signed stops that one mail only.
      toMail.map(async (user) =>
        sendLeagueSurveyNotification({
          to: user.email,
          playerFirstName: firstName(user.name),
          payload,
          unsubToken: signUnsubToken(user.id),
          locale: user.locale,
        }),
      ),
    );
    results.forEach((r, i) => {
      if (r.status === 'rejected') console.error(`[${LOG_PREFIX}] mail to ${toMail[i]!.id} failed`, r.reason);
      else mailed += 1;
    });
  }
  return mailed;
}
