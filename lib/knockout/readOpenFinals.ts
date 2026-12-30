import 'server-only';
import { isKnockoutBall } from '@/lib/games/miniCup';
import { buildModeResultForGame } from '@/lib/scoring/buildModeResultForGame';
import { getAdminClient } from '@/lib/supabase/admin';
import { openFinals, type OpenFinal } from './openMatches';
import { readGames } from './readKnockout';

/**
 * The finals nobody has won in a knockout for four (#3199). `null` for any other round.
 *
 * Reads with the service role, and does not ask who wants to know: the caller has checked
 * that they may finish the round.
 */
export async function readOpenFinals(gameId: string): Promise<OpenFinal[] | null> {
  const [game] = await readGames([gameId]);
  if (!game?.course_id || game.game_mode !== 'mini_cup' || isKnockoutBall(game.mode_config)) return null;
  const result = await buildModeResultForGame(getAdminClient(), { ...game, course_id: game.course_id, game_mode: 'mini_cup' });
  return result?.kind === 'mini_cup' ? openFinals(result) : null;
}
