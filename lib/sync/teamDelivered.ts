import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { conflictRecordFor, type ConflictRecordInput } from './conflict';
import type { ConflictRecord } from './db';

/**
 * The notice when the server kept another number than the one a queue sent
 * (`conflictRecordFor` says when there is one). Shared by the web and app queues.
 *
 * #3174: the answer to a stroke the team lock refused looks like a newer number
 * from another phone (0279). It is stamped 1 ms after the phone's own stamp, so
 * this asks the database when the stamp fits, and only a clear no gives the usual
 * notice. Any other stamp is a newer number, which the lock had no part in: a
 * global admin passes the lock.
 *
 * `'other-team'`: the lock refused a stroke kept for another team. The queue puts
 * the item in quarantine, where the notice says that the card is delivered.
 */
export async function noticeForReplacedStroke(
  client: SupabaseClient<Database>,
  { serverStamp, ...input }: ConflictRecordInput & { serverStamp: string },
): Promise<ConflictRecord | 'other-team' | null> {
  const notice = conflictRecordFor(input);
  if (!notice) return null;
  if (Date.parse(serverStamp) !== Date.parse(input.existing.clientUpdatedAt) + 1) return notice;
  try {
    const { data } = await client.rpc('team_has_delivered', {
      p_game_id: notice.gameId,
      p_player: notice.userId,
      p_hole: notice.holeNumber,
    });
    if (data === false) return notice;
  } catch {
    // No answer: the stamp has said it.
  }
  if (!(await isOwnTeam(client, notice, input.currentUserId))) return 'other-team';
  return { ...notice, teamDelivered: true };
}

/** The same notice when the row's own player has delivered (`isTeamDelivery`). */
export function noticeForTeamDelivery(input: ConflictRecordInput): ConflictRecord | null {
  const notice = conflictRecordFor(input);
  return notice && { ...notice, teamDelivered: true };
}

/**
 * Is the row on the team of the one holding this phone? «Laget har levert» is about
 * the reader's own team, so no answer means no. Without a session a notice is only
 * ever about the reader's own row (`conflictRecordFor`).
 */
export async function isOwnTeam(
  client: SupabaseClient<Database>,
  { gameId, userId }: { gameId: string; userId: string },
  currentUserId: string | null,
): Promise<boolean> {
  if (currentUserId == null || userId === currentUserId) return true;
  try {
    const { data } = await client
      .from('game_players')
      .select('team_number')
      .eq('game_id', gameId)
      .in('user_id', [userId, currentUserId]);
    return data?.length === 2 && data[0]!.team_number != null && data[0]!.team_number === data[1]!.team_number;
  } catch {
    return false;
  }
}
