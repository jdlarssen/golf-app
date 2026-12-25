/**
 * What the side tournament counts in a round that is not 18 holes (#3198): only
 * the hole contests, longest drive and closest to the pin. That is a choice, for
 * a side tournament that is easy to explain. Some of the others have no meaning
 * over nine holes («best netto 18»), and some would work (hole winner, most
 * birdies). One rule for the save (`sideTournamentPayload.ts`), the result, the
 * rules panel, the web and the app. The result reads through it too, for rounds
 * that were not saved by it: a cup's halves and the ones from before.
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

/** Switched on, but nothing counts: the round is saved without a side tournament, so the form says so. */
export function sideTournamentNeedsContest(
  side: { enabled: boolean; ldCount: number; ctpCount: number },
  range: HoleRange,
): boolean {
  return side.enabled && !hasSideTournament(side, range);
}

/**
 * The longest drive count when the organiser switches it on, or picks nine holes
 * while it is on: 1 where nothing would count otherwise.
 */
export function ldCountWhenSwitchedOn<Count extends number>(
  side: { ldCount: Count; ctpCount: number },
  range: HoleRange,
): Count | 1 {
  return sideTournamentNeedsContest({ ...side, enabled: true }, range) ? 1 : side.ldCount;
}
