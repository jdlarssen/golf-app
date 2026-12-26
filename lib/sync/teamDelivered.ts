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
 */
export async function noticeForReplacedStroke(
  client: SupabaseClient<Database>,
  { serverStamp, ...input }: ConflictRecordInput & { serverStamp: string },
): Promise<ConflictRecord | null> {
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
  return { ...notice, teamDelivered: true };
}

/** The same notice when the row's own player has delivered (`isTeamDelivery`). */
export function noticeForTeamDelivery(input: ConflictRecordInput): ConflictRecord | null {
  const notice = conflictRecordFor(input);
  return notice && { ...notice, teamDelivered: true };
}
