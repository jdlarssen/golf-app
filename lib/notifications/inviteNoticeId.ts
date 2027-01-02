import { stableId } from '@/lib/ids/stableId';

/**
 * The id of the one `invite` notification a player gets about a round. `createdAt`
 * is when the round was made: a round made again with the same id is another round.
 */
export function inviteNoticeId(gameId: string, createdAt: string, recipientUserId: string): string {
  return stableId(['invite', gameId, createdAt, recipientUserId]);
}
