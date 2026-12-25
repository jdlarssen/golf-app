import 'server-only';
import type { getAdminClient } from '@/lib/supabase/admin';
import { selectAllRows } from '@/lib/supabase/selectAllRows';
import {
  canSendSurvey,
  SURVEY_MIN_ANSWERS,
  surveyAnswersHeld,
  surveyStateFor,
  type SurveyState,
} from './survey';

/**
 * The reads around the questionnaire (#3044), for the web, the app's API and
 * the sender. All go through the service role: a player may not read
 * `league_surveys`. The caller has checked who is asking.
 */

type AdminClient = ReturnType<typeof getAdminClient>;

/**
 * Who can answer: a player with an account of their own. A deleted account
 * keeps its row in a finished league. `submit_league_survey` (0277) has the same
 * rule in SQL.
 */
const canAnswer = (user: { is_guest: boolean; deleted_at: string | null } | null): boolean =>
  user !== null && !user.is_guest && user.deleted_at === null;

/**
 * What a player meets on the league page, on `/liga/[id]/sporreskjema` and in
 * the app. `null`: they are not in the league or cannot answer, there is no such
 * league, or nothing has been sent. Throws on a failed read.
 */
export async function loadPlayerSurvey(
  admin: AdminClient,
  leagueId: string,
  userId: string,
  now: number = Date.now(),
): Promise<{ leagueName: string; state: SurveyState; closesAt: string } | null> {
  const { data: member, error: memberError } = await admin
    .from('league_players')
    .select('leagues!inner(name), users!league_players_user_id_fkey(is_guest, deleted_at)')
    .eq('league_id', leagueId)
    .eq('user_id', userId)
    .maybeSingle();
  if (memberError) throw new Error(`league survey member: ${memberError.message}`);
  if (!member || !canAnswer(member.users)) return null;

  const [survey, receipt] = await Promise.all([
    admin.from('league_surveys').select('closes_at').eq('league_id', leagueId).maybeSingle(),
    admin
      .from('league_survey_receipts')
      .select('user_id')
      .eq('league_id', leagueId)
      .eq('user_id', userId)
      .maybeSingle(),
  ]);
  const error = survey.error ?? receipt.error;
  if (error) throw new Error(`league survey: ${error.message}`);
  const state = surveyStateFor(survey.data, receipt.data !== null, now);
  return state && survey.data ? { leagueName: member.leagues.name, state, closesAt: survey.data.closes_at } : null;
}

export type AdminSurvey = {
  leagueName: string;
  /** The league is over, so the questionnaire can be sent. */
  canSend: boolean;
  /** Enough can answer for the answers ever to be shown. */
  enoughPlayers: boolean;
  /** `null`: not sent yet. */
  survey: {
    closesAt: string;
    isOpen: boolean;
    /** When the reminder went out. `null` until it has reached everyone it was for. */
    remindedAt: string | null;
    /** Notices are going out right now. The server refuses another send meanwhile. */
    isSending: boolean;
    /**
     * The one reminder can go: someone has not answered, all of those have got
     * the first notice, and no send is under way.
     */
    canRemind: boolean;
    /** Players a send that stopped halfway has not reached, by what they lack. 0 while one is under way. */
    waiting: { invites: number; reminders: number };
  } | null;
  /** How many it goes to. Once sent: those who have answered and those who still can. */
  recipients: number;
  /** One for each answer, also from a player who has since left the league. */
  answered: number;
  /** Why the answers are not shown, or `null` when they are here. */
  held: ReturnType<typeof surveyAnswersHeld>;
  /** Empty, and never fetched, as long as they are held. */
  answers: { answers: Record<string, unknown> }[];
};

/** The admin's page. `null`: no such league. Throws on a failed read. */
export async function loadAdminSurvey(
  admin: AdminClient,
  leagueId: string,
  now: number = Date.now(),
): Promise<AdminSurvey | null> {
  const [league, survey, players, receipts, notices, answered] = await Promise.all([
    admin.from('leagues').select('name, status').eq('id', leagueId).maybeSingle(),
    admin.from('league_surveys').select('closes_at, reminder_sent_at, sending_since').eq('league_id', leagueId).maybeSingle(),
    listSurveyRecipients(admin, leagueId),
    listSurveyReceipts(admin, leagueId),
    listSurveyNotices(admin, leagueId),
    countSurveyAnswers(admin, leagueId),
  ]);
  const error = league.error ?? survey.error;
  if (error) throw new Error(`league survey admin: ${error.message}`);
  if (!league.data) return null;
  const isOpen = survey.data !== null && Date.parse(survey.data.closes_at) > now;
  // The answers are fetched only after the row above has said that it is closed.
  const held = survey.data && surveyAnswersHeld(survey.data.closes_at, answered - receipts.admins, now);
  const answers = survey.data && held === null ? await listSurveyAnswers(admin, leagueId) : [];
  const sending = isSending(survey.data?.sending_since ?? null, now);
  const unanswered = players.ids.filter((id) => !receipts.ids.has(id)).length;
  const due = noticesDue(players.ids, receipts.ids, notices, survey.data?.reminder_sent_at ?? null);
  return {
    leagueName: league.data.name,
    canSend: canSendSurvey(league.data.status),
    enoughPlayers: enoughSurveyPlayers(players),
    survey: survey.data && {
      closesAt: survey.data.closes_at,
      isOpen,
      remindedAt: due.reminders.length === 0 && notices.reminded.size > 0 ? survey.data.reminder_sent_at : null,
      isSending: sending,
      canRemind:
        isOpen && !sending && survey.data.reminder_sent_at === null && due.invites.length === 0 && unanswered > 0,
      waiting:
        isOpen && !sending
          ? { invites: due.invites.length, reminders: due.reminders.length }
          : { invites: 0, reminders: 0 },
    },
    // Counted from the answers: a player who has left, or deleted the account,
    // must never make the number smaller than the answers under it.
    recipients: answered + unanswered,
    answered,
    held,
    answers,
  };
}

/** What was answered, for a questionnaire that has closed. */
function listSurveyAnswers(admin: AdminClient, leagueId: string): Promise<AdminSurvey['answers']> {
  return selectAllRows(
    (from, to) =>
      admin
        .from('league_survey_answers')
        .select('answers')
        .eq('league_id', leagueId)
        .order('id')
        .range(from, to)
        .overrideTypes<AdminSurvey['answers'], { merge: false }>(),
    'league survey answers',
  );
}

/** How many have answered, and how many answers go with a league that is deleted. Throws on a failed read. */
export async function countSurveyAnswers(admin: AdminClient, leagueId: string): Promise<number> {
  const { count, error } = await admin
    .from('league_survey_answers')
    .select('id', { head: true, count: 'exact' })
    .eq('league_id', leagueId);
  if (error || count === null) throw new Error(`league survey answer count: ${error?.message ?? 'no count'}`);
  return count;
}

/** Longer than the page's `maxDuration` (60 s): a send this old was stopped, and may be taken up. */
export const SENDING_LEASE_MS = 2 * 60 * 1000;

export const isSending = (since: string | null, now: number): boolean =>
  since !== null && Date.parse(since) > now - SENDING_LEASE_MS;

/** When each player got the first notice, and who has got the reminder. */
export type SurveyNotices = { invitedAt: Map<string, number>; reminded: Set<string> };

/** Who has been told, read from the inbox rows themselves: a send that stopped goes on from here. */
export async function listSurveyNotices(admin: AdminClient, leagueId: string): Promise<SurveyNotices> {
  const rows = await selectAllRows(
    (from, to) =>
      admin
        .from('notifications')
        .select('user_id, created_at, payload')
        .eq('kind', 'league_survey')
        .eq('payload->>league_id', leagueId)
        .order('id')
        .range(from, to)
        .overrideTypes<{ user_id: string; created_at: string; payload: { reminder: boolean } }[], { merge: false }>(),
    'league survey notices',
  );
  const notices: SurveyNotices = { invitedAt: new Map(), reminded: new Set() };
  for (const row of rows) {
    if (row.payload.reminder) notices.reminded.add(row.user_id);
    else notices.invitedAt.set(row.user_id, Date.parse(row.created_at));
  }
  return notices;
}

/**
 * Who still has a notice coming. Whoever has answered is left alone. The
 * reminder is for those who were told before it was sent: a player who joined
 * the league later gets the first notice only.
 */
export function noticesDue(
  players: readonly string[],
  receipts: ReadonlySet<string>,
  { invitedAt, reminded }: SurveyNotices,
  remindedAt: string | null,
): { invites: string[]; reminders: string[] } {
  const unanswered = players.filter((id) => !receipts.has(id));
  const before = remindedAt === null ? -Infinity : Date.parse(remindedAt);
  return {
    invites: unanswered.filter((id) => !invitedAt.has(id)),
    reminders: unanswered.filter((id) => !reminded.has(id) && (invitedAt.get(id) ?? Infinity) < before),
  };
}

type PlayerRow = {
  user_id: string;
  users: { is_guest: boolean; deleted_at: string | null; is_admin: boolean } | null;
};

/** `admins`: how many of them are global admins, whose answers do not count towards the three. */
export type SurveyRecipients = { ids: string[]; admins: number };

/** Can the answers ever be shown? The page and the sender both ask here. */
export const enoughSurveyPlayers = ({ ids, admins }: SurveyRecipients): boolean =>
  ids.length - admins >= SURVEY_MIN_ANSWERS;

/**
 * The players the questionnaire goes to: everyone in the league who can answer.
 */
export async function listSurveyRecipients(admin: AdminClient, leagueId: string): Promise<SurveyRecipients> {
  const rows = await selectAllRows(
    (from, to) =>
      admin
        .from('league_players')
        .select('user_id, users!league_players_user_id_fkey(is_guest, deleted_at, is_admin)')
        .eq('league_id', leagueId)
        .order('user_id')
        .range(from, to)
        .returns<PlayerRow[]>(),
    'league survey players',
  );
  const players = rows.filter((r) => canAnswer(r.users));
  return { ids: players.map((r) => r.user_id), admins: players.filter((r) => r.users?.is_admin).length };
}

/** Who has answered. Says nothing about what. */
export async function listSurveyReceipts(admin: AdminClient, leagueId: string): Promise<{ ids: Set<string>; admins: number }> {
  const rows = await selectAllRows(
    (from, to) =>
      admin
        .from('league_survey_receipts')
        .select('user_id, users!league_survey_receipts_user_id_fkey(is_admin)')
        .eq('league_id', leagueId)
        .order('user_id')
        .range(from, to),
    'league survey receipts',
  );
  return { ids: new Set(rows.map((r) => r.user_id)), admins: rows.filter((r) => r.users.is_admin).length };
}
