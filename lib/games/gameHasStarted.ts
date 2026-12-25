import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { isRosterLocked } from '@/lib/games/status';

/**
 * Whether the round is in progress or finished now. For a roster write that hit
 * no row or was refused (#3199): the caller read the status before writing, and
 * the start may have landed in between. A failed read answers false, so the
 * caller keeps the answer it had.
 */
export async function gameHasStarted(
  client: SupabaseClient<Database>,
  gameId: string,
): Promise<boolean> {
  const { data, error } = await client.from('games').select('status').eq('id', gameId).maybeSingle();
  if (error) console.error('[gameHasStarted] status read failed', { gameId, error });
  return data != null && isRosterLocked(data.status);
}
