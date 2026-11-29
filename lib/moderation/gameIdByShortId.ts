import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';

/**
 * #3030: the id of the round behind a signup link's short id, or `null` when
 * no round has it. Service role: the reporter is not a player of the round.
 *
 * Unlike `getGameByShortId`, which logs a read error and answers `null` as it
 * does for «not found» (15 other callers lean on that), this THROWS on a read
 * error, so `POST /api/reports` can tell «the round is gone» (400) from «the
 * database failed» (500).
 */
export async function getGameIdByShortId(shortId: string): Promise<string | null> {
  const { data, error } = await getAdminClient()
    .from('games')
    .select('id')
    .eq('short_id', shortId)
    .maybeSingle();
  if (error) throw new Error(`getGameIdByShortId: ${error.message}`);
  return data?.id ?? null;
}
