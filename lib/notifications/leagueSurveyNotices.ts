import 'server-only';
import type { getAdminClient } from '@/lib/supabase/admin';
import { firstName } from '@/lib/firstName';
import { formatOsloDateTimeLocal, parseOsloDateTimeLocal } from '@/lib/games/gamePayload';
import { listSurveyReceipts, listSurveyRecipients } from '@/lib/league/leagueSurveyStore';
import { LEAGUE_SURVEY, SURVEY_OPEN_DAYS } from '@/lib/league/survey';
import { sendLeagueSurveyNotification } from '@/lib/mail/leagueSurveyNotification';
import { expectAffected } from '@/lib/supabase/affectedRows';
import { chunkIds } from './inboxReads';
import { notify } from './notify';
import type { NotificationPayload } from './types';

// The questionnaire to a league's players (#3044): the global admin sends it,
// and may remind once whoever has not answered. No sweep: nothing goes until
// someone taps.
//
// The row in `league_surveys` is the lock against sending twice (its primary
// key is the league), and `reminder_sent_at` is the lock for the reminder. Both
// are taken before anything is sent, and given back when nothing landed.
//
// Unlike the round's messages, the mail goes to everyone who is away, with a
// push device or not: an older app has no screen for the questionnaire, and the
// link in the mail opens the web page.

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
        | 'not_started'
        | 'no_recipients'
        | 'already_sent'
        /** The reminder: nothing has been sent, or the deadline has passed. */
        | 'not_open'
        /** The lock was taken, no varsel landed, and the lock was given back. */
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
  if (league.status === 'draft') return { ok: false, error: 'not_started' };
  const recipients = await listSurveyRecipients(admin, leagueId);
  if (recipients.length === 0) return { ok: false, error: 'no_recipients' };

  const closesAt = surveyClosesAt(now);
  const { error } = await admin
    .from('league_surveys')
    .insert({
      league_id: leagueId,
      question_set: LEAGUE_SURVEY.id,
      opened_at: new Date(now).toISOString(),
      closes_at: closesAt,
    })
    .select('league_id')
    .single();
  if (error?.code === UNIQUE_VIOLATION) return { ok: false, error: 'already_sent' };
  if (error) throw new Error(`${LOG_PREFIX} open: ${error.message}`);

  const result = await tellPlayers(admin, recipients, {
    league_id: leagueId,
    league_name: league.name,
    closes_at: closesAt,
    reminder: false,
  });
  if (result.sent > 0) return { ok: true, ...result };

  expectAffected(
    await admin.from('league_surveys').delete().eq('league_id', leagueId).select('league_id'),
    `${LOG_PREFIX} release`,
  );
  return { ok: false, error: 'nothing_landed' };
}

/** Reminds, once, the players who have not answered. Throws on a failed read or write. */
export async function remindLeagueSurvey(admin: AdminClient, leagueId: string, now: number): Promise<SurveySendResult> {
  const league = await readLeague(admin, leagueId);
  const at = new Date(now).toISOString();
  const { data: claimed, error } = await admin
    .from('league_surveys')
    .update({ reminder_sent_at: at })
    .eq('league_id', leagueId)
    .is('reminder_sent_at', null)
    .gt('closes_at', at)
    .select('closes_at');
  if (error) throw new Error(`${LOG_PREFIX} claim reminder: ${error.message}`);
  const survey = claimed?.[0];
  if (!survey) return { ok: false, error: await whyNoReminder(admin, leagueId) };

  let result = { sent: 0, mailed: 0 };
  let recipients: string[] = [];
  try {
    // Read after the claim, so a player who has just answered is left alone.
    const [players, receipts] = await Promise.all([
      listSurveyRecipients(admin, leagueId),
      listSurveyReceipts(admin, leagueId),
    ]);
    recipients = players.filter((id) => !receipts.has(id));
    result = await tellPlayers(admin, recipients, {
      league_id: leagueId,
      league_name: league.name,
      closes_at: survey.closes_at,
      reminder: true,
    });
  } finally {
    if (result.sent === 0) await releaseReminder(admin, leagueId);
  }
  if (result.sent > 0) return { ok: true, ...result };
  return { ok: false, error: recipients.length === 0 ? 'no_recipients' : 'nothing_landed' };
}

async function readLeague(admin: AdminClient, leagueId: string): Promise<{ name: string; status: string }> {
  const { data, error } = await admin.from('leagues').select('name, status').eq('id', leagueId).single();
  if (error) throw new Error(`${LOG_PREFIX} league: ${error.message}`);
  return data;
}

async function whyNoReminder(admin: AdminClient, leagueId: string): Promise<'already_sent' | 'not_open'> {
  const { data, error } = await admin
    .from('league_surveys')
    .select('reminder_sent_at')
    .eq('league_id', leagueId)
    .maybeSingle();
  if (error) throw new Error(`${LOG_PREFIX} read: ${error.message}`);
  return data?.reminder_sent_at ? 'already_sent' : 'not_open';
}

/** Never throws: it runs while another error may be on its way out. */
async function releaseReminder(admin: AdminClient, leagueId: string): Promise<void> {
  try {
    expectAffected(
      await admin
        .from('league_surveys')
        .update({ reminder_sent_at: null })
        .eq('league_id', leagueId)
        .select('league_id'),
      `${LOG_PREFIX} release reminder`,
    );
  } catch (err) {
    console.error(`[${LOG_PREFIX}] reminder release failed`, { leagueId, err });
  }
}

/** The varsel to each player, then the mail to those who are away. One failure never stops the others. */
async function tellPlayers(
  admin: AdminClient,
  recipients: readonly string[],
  payload: NotificationPayload<'league_survey'>,
): Promise<{ sent: number; mailed: number }> {
  let sent = 0;
  const away: string[] = [];
  for (const batch of chunkIds(recipients, SEND_BATCH)) {
    const results = await Promise.allSettled(
      batch.map((userId) => notify({ userId, kind: 'league_survey', payload })),
    );
    results.forEach((r, i) => {
      if (r.status === 'rejected' || r.value.inserted === false) {
        console.error(`[${LOG_PREFIX}] varsel to ${batch[i]} did not land`, r.status === 'rejected' ? r.reason : '');
        return;
      }
      sent += 1;
      if (r.value.shouldAlsoSendMail) away.push(batch[i]!);
    });
  }
  return { sent, mailed: await mailAwayPlayers(admin, away, payload) };
}

type MailUser = { id: string; email: string | null; name: string | null; locale: string | null };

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
      .select('id, email, name, locale')
      .in('id', ids)
      .returns<MailUser[]>();
    if (error) {
      console.error(`[${LOG_PREFIX}] mail addresses failed`, error);
      continue;
    }
    const toMail = (data ?? []).flatMap((user) => (user.email ? [{ ...user, email: user.email }] : []));
    const results = await Promise.allSettled(
      toMail.map((user) =>
        sendLeagueSurveyNotification({
          to: user.email,
          playerFirstName: firstName(user.name),
          payload,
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
