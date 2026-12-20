// #3042 K16-5 (addendum 2): a finished card read at another net percentage.
//
// The owner, 20.12: «jeg tror ikke alle vil ha netto 100%, jeg tror også mange
// vil ha netto x%.» A hidden slider under the card's sums picks 0–100 % in
// steps of 5. The strokes per hole come from the full course handicap with the
// round's own rounding (WHS 6.2a: the percentage of the unrounded number,
// rounded once, `playingHandicapFromRaw`) and distribution (`strokesForHole`).
// At the round's own percentage the card keeps the frozen numbers; the caller
// does not call this then. Gross, to par and the statistics never move: they
// are counted from the strokes, not from the allocation.
import { playingHandicapFromRaw } from '../scoring/courseHandicap';
import type { StablefordPointsFn } from '../scoring/modes/stableford';
import { strokesForHole } from '../scoring/strokeAllocation';
import { buildScorecardGrid, type ScorecardGrid } from './scorecardGrid';

export const NET_PERCENT_MIN = 0;
export const NET_PERCENT_MAX = 100;
export const NET_PERCENT_STEP = 5;

/** A value on the slider: rounded to the step and kept inside 0–100. */
export function snapNetPercent(value: number): number {
  const stepped = Math.round(value / NET_PERCENT_STEP) * NET_PERCENT_STEP;
  return Math.min(NET_PERCENT_MAX, Math.max(NET_PERCENT_MIN, stepped));
}

/**
 * The playing handicap at `percent` of the full course handicap. Takes the
 * unrounded course handicap the start froze (`raw_course_handicap`), or the
 * full integer for a round started before that column existed. A league
 * flight's cap on the strokes (`hcp_max_strokes`, #2660) is the round's rule
 * too, so it holds at every percentage.
 */
export function playingHandicapAt(opts: {
  percent: number;
  rawCourseHandicap: number | null;
  fullCourseHandicap: number;
  maxStrokes: number | null;
}): number {
  return playingHandicapFromRaw(opts.rawCourseHandicap ?? opts.fullCourseHandicap, opts.percent, opts.maxStrokes);
}

export interface NetPercentRow {
  holeNumber: number;
  par: number;
  strokes: number | null;
  strokeIndex: number;
}

/** The card's grid with the strokes per hole of `playingHandicap`. */
export function gridAtPlayingHandicap(opts: {
  rows: readonly NetPercentRow[];
  playingHandicap: number;
  pointsFn: StablefordPointsFn | null;
}): ScorecardGrid {
  return buildScorecardGrid({
    rows: opts.rows.map((row) => ({
      holeNumber: row.holeNumber,
      par: row.par,
      strokes: row.strokes,
      extra: strokesForHole(opts.playingHandicap, row.strokeIndex),
    })),
    pointsFn: opts.pointsFn,
  });
}
