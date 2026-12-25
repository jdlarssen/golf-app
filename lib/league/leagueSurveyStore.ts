import 'server-only';
import type { getAdminClient } from '@/lib/supabase/admin';
import { selectAllRows } from '@/lib/supabase/selectAllRows';
import { surveyStateFor, type SurveyState } from './survey';

/**
 * The reads around the questionnaire (#3044), for the web, the app's API and
 * the sender. All go through the service role: a player may not read
 * `league_surveys`. The caller has checked who is asking.
 */

type AdminClient = ReturnType<typeof getAdminClient>;

/**
 * What a player in the league meets, and the deadline. `null`: nothing sent.
 * The caller has checked that `userId` is in the league. Throws on a failed
 * read.
 */
export async function loadPlayerSurvey(
  admin: AdminClient,
  leagueId: string,
  userId: string,
  now: number = Date.now(),
): Promise<{ state: SurveyState; closesAt: string } | null> {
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
  return state && survey.data ? { state, closesAt: survey.data.closes_at } : null;
}

/**
 * What `/liga/[id]/sporreskjema` and the app's screen show. `null`: the player
 * is not in the league, there is no such league, or nothing has been sent.
 */
export async function loadSurveyPage(
  admin: AdminClient,
  leagueId: string,
  userId: string,
): Promise<{ leagueName: string; state: SurveyState; closesAt: string } | null> {
  const { data: member, error } = await admin
    .from('league_players')
    .select('leagues!inner(name)')
    .eq('league_id', leagueId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new Error(`league survey member: ${error.message}`);
  const survey = member && (await loadPlayerSurvey(admin, leagueId, userId));
  return member && survey ? { leagueName: member.leagues.name, ...survey } : null;
}

export type AdminSurvey = {
  leagueName: string;
  leagueStatus: string;
  /** `null`: not sent yet. */
  survey: { closesAt: string; isOpen: boolean; remindedAt: string | null } | null;
  /** How many it goes to, or went to. */
  recipients: number;
  /** How many of them have answered. */
  answered: number;
  answers: { id: string; answers: Record<string, unknown> }[];
};

/** The admin's page. `null`: no such league. Throws on a failed read. */
export async function loadAdminSurvey(admin: AdminClient, leagueId: string): Promise<AdminSurvey | null> {
  const [league, survey, players, receipts, answers] = await Promise.all([
    admin.from('leagues').select('name, status').eq('id', leagueId).maybeSingle(),
    admin.from('league_surveys').select('closes_at, reminder_sent_at').eq('league_id', leagueId).maybeSingle(),
    listSurveyRecipients(admin, leagueId),
    listSurveyReceipts(admin, leagueId),
    selectAllRows(
      (from, to) =>
        admin
          .from('league_survey_answers')
          .select('id, answers')
          .eq('league_id', leagueId)
          .order('id')
          .range(from, to)
          .overrideTypes<{ id: string; answers: Record<string, unknown> }[], { merge: false }>(),
      'league survey answers',
    ),
  ]);
  const error = league.error ?? survey.error;
  if (error) throw new Error(`league survey admin: ${error.message}`);
  if (!league.data) return null;
  return {
    leagueName: league.data.name,
    leagueStatus: league.data.status,
    survey: survey.data && {
      closesAt: survey.data.closes_at,
      isOpen: Date.parse(survey.data.closes_at) > Date.now(),
      remindedAt: survey.data.reminder_sent_at,
    },
    recipients: players.length,
    answered: players.filter((id) => receipts.has(id)).length,
    answers,
  };
}

type PlayerRow = { user_id: string; users: { is_guest: boolean; deleted_at: string | null } | null };

/**
 * The players the questionnaire goes to: everyone in the league with an account
 * they can answer from. A deleted account keeps its row in a finished league.
 */
export async function listSurveyRecipients(admin: AdminClient, leagueId: string): Promise<string[]> {
  const rows = await selectAllRows(
    (from, to) =>
      admin
        .from('league_players')
        .select('user_id, users!league_players_user_id_fkey(is_guest, deleted_at)')
        .eq('league_id', leagueId)
        .order('user_id')
        .range(from, to)
        .returns<PlayerRow[]>(),
    'league survey players',
  );
  return rows.filter((r) => r.users && !r.users.is_guest && r.users.deleted_at === null).map((r) => r.user_id);
}

/** Who has answered. Says nothing about what. */
export async function listSurveyReceipts(admin: AdminClient, leagueId: string): Promise<Set<string>> {
  const rows = await selectAllRows(
    (from, to) =>
      admin
        .from('league_survey_receipts')
        .select('user_id')
        .eq('league_id', leagueId)
        .order('user_id')
        .range(from, to),
    'league survey receipts',
  );
  return new Set(rows.map((r) => r.user_id));
}
