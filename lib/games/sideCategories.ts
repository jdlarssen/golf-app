/**
 * What the side tournament counts in a round that is not 18 holes (#3198): only
 * the hole contests, longest drive and closest to the pin. The other categories
 * are defined over fixed holes («best netto 18», the back nine, the par kings),
 * so a match over nine holes would list points nobody can win. One rule for the
 * save (`sideTournamentPayload.ts`), the result, the rules panel, the web and the
 * app. The result reads through it too, for rounds that were not saved by it: a
 * cup's halves and the ones from before.
 */

import { isFullRound, type HoleRange } from '../scoring/holeSegment';
import { ALL_CATEGORY_IDS, type SideCategoryId } from '../scoring/sideTournamentConfig';

const HOLE_CONTESTS: ReadonlySet<SideCategoryId> = new Set(['longest_drive', 'closest_to_pin']);

/** The categories that are off: what the game stored, and all but the hole contests in a short round. */
export function sideCategoriesOff(
  stored: readonly SideCategoryId[],
  range: HoleRange,
): SideCategoryId[] {
  if (isFullRound(range)) return [...stored];
  return ALL_CATEGORY_IDS.filter((id) => stored.includes(id) || !HOLE_CONTESTS.has(id));
}

/** Whether there is a side tournament to show. A short round without a hole contest has none. */
export function hasSideTournament(
  side: { enabled: boolean; ldCount: number; ctpCount: number },
  range: HoleRange,
): boolean {
  return side.enabled && (isFullRound(range) || side.ldCount + side.ctpCount > 0);
}
