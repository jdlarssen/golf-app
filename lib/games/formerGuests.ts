import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { CASCADE_STATUSES } from '@/lib/games/signupInbox';

/**
 * A guest who has got an account is an ordinary player in the round (#3174): the open
 * requests in `gameId` of those who are no longer guests lose the player who brought
 * them. Called before a request is answered or closed, and by «Ta med en gjest», where
 * the player's place for a guest is free again.
 *
 * Best effort: a failure is logged, and the caller goes on. With the service role, for
 * only the server changes who brought somebody (0280).
 */
export async function releaseFormerGuests(gameId: string): Promise<void> {
  try {
    const admin = getAdminClient();
    const { data, error } = await admin
      .from('game_registration_requests')
      .select('id, users!game_registration_requests_user_id_fkey(is_guest)')
      .eq('game_id', gameId)
      .in('status', [...CASCADE_STATUSES])
      .not('brought_by_user_id', 'is', null);
    if (error) throw error;
    const ids = data.filter((row) => row.users?.is_guest === false).map((row) => row.id);
    if (ids.length === 0) return;
    const { data: released, error: writeError } = await admin
      .from('game_registration_requests')
      .update({ brought_by_user_id: null })
      .in('id', ids)
      .select('id');
    if (writeError) throw writeError;
    if (released.length < ids.length) throw new Error(`${released.length} of ${ids.length} rows written`);
  } catch (err) {
    console.error('[releaseFormerGuests] failed', { gameId, err });
  }
}
