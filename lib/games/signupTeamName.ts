import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { normaliseTeamNameInput } from '@/lib/games/teamNames';

/**
 * #2479: a team that signed up with a name carries it into the game. Called
 * once the team has its number, by the organiser's approval
 * (`registrationDecisionCore`) and by open signup (`teamRegistrationCore`).
 * `set_game_team_name` (0270) merges the one key in a single statement, so two
 * approvals at the same time keep both names, and a team that takes a number
 * someone used before writes over the old name.
 *
 * Best effort: the name is decoration, the team is in. A failure (the word
 * filter, a lost game) is logged and the signup stands. The RPC returns the
 * row count, and anything but 1 counts as a failure (trap 2).
 */
export async function writeSignupTeamName(
  gameId: string,
  teamNumber: number,
  teamName: string | null | undefined,
  context: string,
): Promise<boolean> {
  const name = normaliseTeamNameInput(teamName);
  if (name === null) return false;
  const { data, error } = await getAdminClient().rpc('set_game_team_name', {
    p_game_id: gameId,
    p_team_number: teamNumber,
    p_name: name,
  });
  if (error || data !== 1) {
    console.error(`[${context}] team name not written`, { gameId, teamNumber, error, rows: data });
    return false;
  }
  return true;
}
