import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { parseSurveyAnswers } from './survey';

/**
 * A player sends in the questionnaire (#3044). The web's action and the app's
 * route both call this. `userId` comes from the session or the token, never
 * from the request.
 *
 * `submit_league_survey` (0277) decides whether the answer is taken: a player
 * in the league with an account of their own, before the deadline, once. It writes the receipt and the
 * answer in one transaction with nothing between them. Never log the answers
 * beside the user id: that would tie them together.
 */

const OUTCOMES = ['saved', 'already_answered', 'closed', 'not_participant'] as const;
export type SubmitSurveyOutcome = (typeof OUTCOMES)[number];
export type SubmitSurveyResult = SubmitSurveyOutcome | 'invalid' | 'required_missing' | 'failed';

export async function submitLeagueSurvey(
  leagueId: string,
  userId: string,
  raw: unknown,
): Promise<SubmitSurveyResult> {
  const parsed = parseSurveyAnswers(raw);
  if (!parsed.ok) return parsed.error;

  const { data, error } = await getAdminClient().rpc('submit_league_survey', {
    p_league_id: leagueId,
    p_user_id: userId,
    p_answers: parsed.answers,
  });
  const outcome = OUTCOMES.find((o) => o === data);
  if (error || !outcome) {
    // The code only: Postgres may quote the answer in its message and details.
    console.error('[leagueSurvey] submit failed', { leagueId, code: error?.code ?? 'unknown_outcome' });
    return 'failed';
  }
  return outcome;
}
