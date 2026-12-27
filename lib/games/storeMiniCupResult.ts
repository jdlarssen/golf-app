import 'server-only';
import { isDeepStrictEqual } from 'node:util';
import { persistResultSummaries, resultSummariesOf } from '@/lib/games/persistResultSummaries';
import type { GameForScoring } from '@/lib/scoring/buildModeResultForGame';
import { getAdminClient } from '@/lib/supabase/admin';

const MAX_WRITES = 3;

/**
 * Stores the places of a finished minicup, and answers whether they are what the
 * round gives now (#3199).
 *
 * The organiser can decide a match while the round ends, so the setup is read
 * here and never taken from the caller. After a write the setup and the places
 * are read again: whoever writes last sees the newest choice, and puts it right.
 *
 * Never throws. A round that is not finished has no result to store.
 */
export async function storeMiniCupResult(gameId: string): Promise<boolean> {
  try {
    for (let writes = 0; ; writes++) {
      const game = await readGame(gameId);
      if (!game) return false;
      if (game.status !== 'finished') return true;
      if (await isStored(game)) return true;
      if (writes === MAX_WRITES) break;
      // Never throws, so the places are read back above.
      await persistResultSummaries(game);
    }
    console.error('[storeMiniCupResult] the places were not stored', { gameId });
  } catch (error) {
    console.error('[storeMiniCupResult] failed', { gameId, error });
  }
  return false;
}

type MiniCupGame = GameForScoring & { status: string; is_round_card: boolean };

async function readGame(gameId: string): Promise<MiniCupGame | null> {
  const { data, error } = await getAdminClient()
    .from('games')
    .select('id, status, game_mode, mode_config, course_id, hole_from, hole_to, source_game_id, is_round_card')
    .eq('id', gameId)
    .maybeSingle<MiniCupGame>();
  if (error) throw new Error(error.message);
  return data;
}

async function isStored(game: MiniCupGame): Promise<boolean> {
  const admin = getAdminClient();
  const places = await resultSummariesOf(admin, game);
  const { data, error } = await admin.from('game_players').select('user_id, result_summary').eq('game_id', game.id);
  if (error) throw new Error(error.message);
  return data.every((player) => isDeepStrictEqual(player.result_summary, places.get(player.user_id) ?? null));
}
