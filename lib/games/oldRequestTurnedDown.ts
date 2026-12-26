import { organiserSaidNo } from '@/lib/games/turnedDown';
import { getAdminClient } from '@/lib/supabase/admin';

/**
 * #3192: the unique key says that the player has a request in the game already.
 * This reads which one it is, so the answer tells a player the organiser turned
 * down what stands. The row is only read; the player still cannot ask again.
 *
 * `false` is every other row, and one that is gone. Null when it cannot be read.
 */
export async function oldRequestTurnedDown(
  gameId: string,
  userId: string,
  logPrefix: string,
): Promise<boolean | null> {
  const { data, error } = await getAdminClient()
    .from('game_registration_requests')
    .select('user_id, status, decided_by_user_id')
    .eq('game_id', gameId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    console.error(`[${logPrefix}] old request read failed`, error);
    return null;
  }
  return data ? organiserSaidNo(data) : false;
}
