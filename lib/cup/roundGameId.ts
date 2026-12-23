import { createHash } from 'node:crypto';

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
  const hex = createHash('sha256')
    .update([tournamentId, [...replaces].sort().join(','), planId].join('|'))
    .digest('hex');
  // Shaped as a version 8 uuid (RFC 9562: the content is the application's own).
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
