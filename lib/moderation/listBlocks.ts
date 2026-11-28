import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { playerName } from '@/lib/names/playerName';

/**
 * #3019: the people `blockerId` has blocked, newest first, for the app's
 * «Blokkerte» list (GET /api/blocks).
 *
 * Service role for the names: once a block ends the friendship (trigger in
 * 0259), the blocker may share no round with the person, and `users` RLS
 * («select own or shared games») would hide the name. The rows themselves
 * are filtered on `blocker_id`, and the id comes from the validated token,
 * so a caller only ever sees their own blocks.
 */
export type BlockedPerson = {
  userId: string;
  /** Name, else nickname, else null (the app shows its fallback). */
  name: string | null;
  blockedAt: string;
};

export async function listBlocksFor(blockerId: string): Promise<BlockedPerson[]> {
  const admin = getAdminClient();
  const { data: rows, error } = await admin
    .from('user_blocks')
    .select('blocked_id, created_at')
    .eq('blocker_id', blockerId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(`listBlocksFor: ${error.message}`);
  if (!rows || rows.length === 0) return [];

  const ids = rows.map((r) => r.blocked_id);
  const { data: people, error: peopleError } = await admin
    .from('users')
    .select('id, name, nickname')
    .in('id', ids);
  if (peopleError) throw new Error(`listBlocksFor names: ${peopleError.message}`);
  const byId = new Map((people ?? []).map((p) => [p.id, playerName(p)]));

  return rows.map((r) => ({
    userId: r.blocked_id,
    name: byId.get(r.blocked_id) ?? null,
    blockedAt: r.created_at,
  }));
}
