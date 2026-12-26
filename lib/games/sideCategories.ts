/**
 * What the side tournament counts when the organiser picks nine holes (#3198):
 * only the hole contests, longest drive and closest to the pin. That is a choice,
 * for a side tournament that is easy to explain. Some of the others have no
 * meaning over nine holes («best netto 18»), and some would work (hole winner,
 * most birdies). One rule for the save (`sideTournamentPayload.ts`) and the
 * organiser's form, on the web and in the app. The result does not know it: it
 * reads what the save stored, `side_tournament_enabled` and
 * `side_disabled_categories`. So a cup match over a short stretch, and every
 * round from before, keeps all its categories (`sideTournamentRange`).
 */

import type { HoleRule } from './holeChoice';
import { FULL_ROUND, isFullRound, type HoleRange } from '../scoring/holeSegment';
import { ALL_CATEGORY_IDS, type SideCategoryId } from '../scoring/sideTournamentConfig';

const HOLE_CONTESTS: ReadonlySet<SideCategoryId> = new Set(['longest_drive', 'closest_to_pin']);

/**
 * The stretch the rule is asked about, and the holes a contest can be on: the
 * round's own where the organiser picks the holes. A stretch that is kept (a cup
 * match) has the side tournament of a whole round.
 */
export function sideTournamentRange(rule: HoleRule, range: HoleRange): HoleRange {
  return rule.kind === 'choice' ? range : FULL_ROUND;
}

/** The categories that are off: what the game stored, and all but the hole contests in a short round. */
export function sideCategoriesOff(
  stored: readonly SideCategoryId[],
  range: HoleRange,
): SideCategoryId[] {
  if (isFullRound(range)) return [...stored];
  return ALL_CATEGORY_IDS.filter((id) => stored.includes(id) || !HOLE_CONTESTS.has(id));
}

/** Whether there is a side tournament to save. A short round without a hole contest has none. */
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
