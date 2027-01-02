import 'server-only';
import { buildModeResultForGame } from '@/lib/scoring/buildModeResultForGame';
import { isMatchplayFamily } from '@/lib/scoring/modes/types';
import type { getAdminClient } from '@/lib/supabase/admin';

/**
 * Is this a match with a winner (or halved), however many holes are left? «No»
 * when the result cannot be read: the reminder and the holes still work without it.
 *
 * One home for the finish pages, the organiser's reminder (`remindUnsubmitted`) and the
 * one that goes by itself (`runDeliveryReminderSweepForGame`).
 */
export async function isDecidedMatch(
  admin: ReturnType<typeof getAdminClient>,
  game: Parameters<typeof buildModeResultForGame>[1],
): Promise<boolean> {
  if (!isMatchplayFamily(game.game_mode)) return false;
  try {
    const result = await buildModeResultForGame(admin, game);
    return result !== null && 'result' in result && result.result !== null;
  } catch (error) {
    console.error('[isDecidedMatch] could not read the result of the match', error);
    return false;
  }
}
