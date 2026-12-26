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
import type { PrizeSlotKey } from './prizes';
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

/** Longest drive on the organiser's form: the count, and whether the form raised it to 1 and not the organiser. */
export type LongestDrive = { sideLdCount: 0 | 1 | 2; sideLdRaised: boolean };

/**
 * Longest drive when the organiser switches the side tournament on, or picks nine
 * holes while it is on: raised to 1 where nothing would count otherwise.
 */
export function longestDriveWhenOn(
  { sideLdCount, sideLdRaised }: LongestDrive,
  ctpCount: number,
  range: HoleRange,
): LongestDrive {
  return sideTournamentNeedsContest({ enabled: true, ldCount: sideLdCount, ctpCount }, range)
    ? { sideLdCount: 1, sideLdRaised: true }
    : { sideLdCount, sideLdRaised };
}

/**
 * Longest drive after the holes changed, whether by the choice, the format or the
 * course: a count the form raised goes back to 0 when the round is all 18 again.
 * One the organiser set stands. The same object when nothing changes, so a form
 * can ask on every render.
 */
export function longestDriveForHoles<T extends LongestDrive>(drive: T, range: HoleRange): T {
  return drive.sideLdRaised && isFullRound(range) ? { ...drive, sideLdCount: 0, sideLdRaised: false } : drive;
}

/**
 * Longest drive after a prize was written: one for this contest makes the count the
 * organiser's own, so the prize is still saved when the round is 18 holes again.
 */
export function longestDriveWithPrizes<T extends LongestDrive>(
  drive: T,
  prizes: Partial<Record<PrizeSlotKey, { description: string }>>,
): T {
  const written = [prizes.ld_1, prizes.ld_2].some((prize) => !!prize?.description.trim());
  return drive.sideLdRaised && written ? { ...drive, sideLdRaised: false } : drive;
}
