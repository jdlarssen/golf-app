/**
 * The Kompis player count on step 2 of the wizard (#373, #2260): «Dere er − 4 +
 * spillere». The web picker and the native app's picker read the same bounds,
 * so a count one of them offers is a count the other accepts. Pure logic.
 */

import { TEAM_FORMAT_PLAYER_CAP } from '@/lib/games/teamFormatLimits';
import { fitsPlayerCount } from '@/lib/wizard/fitsPlayerCount';
import type { GameMode } from '@/lib/scoring/modes/types';

/**
 * Where a Kompis round starts. 4 is the most common group of friends and the
 * most permissive count (almost every format fits).
 */
export const PLAYER_COUNT_DEFAULT = 4;

export const PLAYER_COUNT_MIN = 1;

/** The team formats' player cap (#525, #2148). */
export const PLAYER_COUNT_MAX = TEAM_FORMAT_PLAYER_CAP;

/**
 * The count step 2 opens on when the wizard starts from a prefilled roster
 * (a rematch, «Som sist», #2449): the roster's size, so «Dere er 6 spillere»
 * matches the six people the round is made for. `undefined` when there is no
 * prefill, when the size is outside the picker's bounds, or when the prefilled
 * format does not fit it — the wizard then starts on `PLAYER_COUNT_DEFAULT`,
 * as for a blank round. (`resumeExpectedPlayerCount` is the draft's
 * counterpart; it answers `null` where this answers `undefined`.)
 */
export function prefillPlayerCount({
  rosterSize,
  mode,
}: {
  rosterSize: number | undefined;
  mode: GameMode | undefined;
}): number | undefined {
  if (rosterSize === undefined || mode === undefined) return undefined;
  if (!Number.isInteger(rosterSize)) return undefined;
  if (rosterSize < PLAYER_COUNT_MIN || rosterSize > PLAYER_COUNT_MAX) return undefined;
  return fitsPlayerCount(mode, rosterSize) ? rosterSize : undefined;
}

/** One step of the − / + buttons, kept inside the bounds. */
export function stepPlayerCount(count: number, delta: -1 | 1): number {
  return Math.min(PLAYER_COUNT_MAX, Math.max(PLAYER_COUNT_MIN, count + delta));
}
