import { stableId } from '@/lib/ids/stableId';

/**
 * The id of a game in a built round (#3174), worked out from what the request
 * asks for: this cup's round, in place of the scorecards it replaces.
 *
 * The same request sent twice, by a double tap or because the answer was lost,
 * gives the same ids, so the database takes only one of them. So do two
 * organisers who save at the same time. Once a round is replaced, its own
 * scorecards are what the next one replaces, and the ids are new.
 */
export function roundGameId(
  tournamentId: string,
  replaces: readonly string[],
  planId: string,
): string {
  return stableId([tournamentId, [...replaces].sort().join(','), planId]);
}
