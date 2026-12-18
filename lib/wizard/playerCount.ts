/**
 * The Kompis player count on step 2 of the wizard (#373, #2260): «Dere er − 4 +
 * spillere». The web picker and the native app's picker read the same bounds,
 * so a count one of them offers is a count the other accepts. Pure logic.
 */

import { TEAM_FORMAT_PLAYER_CAP } from '@/lib/games/teamFormatLimits';

/**
 * Where a Kompis round starts. 4 is the most common group of friends and the
 * most permissive count (almost every format fits).
 */
export const PLAYER_COUNT_DEFAULT = 4;

export const PLAYER_COUNT_MIN = 1;

/** The team formats' player cap (#525, #2148). */
export const PLAYER_COUNT_MAX = TEAM_FORMAT_PLAYER_CAP;

/** One step of the − / + buttons, kept inside the bounds. */
export function stepPlayerCount(count: number, delta: -1 | 1): number {
  return Math.min(PLAYER_COUNT_MAX, Math.max(PLAYER_COUNT_MIN, count + delta));
}
