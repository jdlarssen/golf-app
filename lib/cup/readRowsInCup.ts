import { readInChunks } from '@/lib/notifications/inboxReads';

/**
 * Reads (or updates) rows for a list of the cup's games, in slices: the ids
 * stand in the URL, and a built cup (#3174) can have several hundred matches.
 * One failed slice is a failed read, never «no rows».
 */
export async function readRowsInCup<R>(
  gameIds: readonly string[],
  read: (ids: string[]) => PromiseLike<{ data: R[] | null; error: unknown }>,
): Promise<{ data: R[] | null; error: unknown }> {
  try {
    return { data: await readInChunks(gameIds, read), error: null };
  } catch (error) {
    return { data: null, error };
  }
}
