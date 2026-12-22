// The holes a game counts (#1441, opened to any stretch in #3174).
//
// A game counts the stretch `games.hole_from`-`games.hole_to`: the whole round,
// a half, six holes or one. `HoleRange` is that stretch, and
// `holeRangeForGame` is the only way from a game row to it.
//
// The scoring engines take the number of holes in scope from the `ctx.holes`
// they are given, never a hardcoded 18, so «AS», «4&2» and «1up» follow the
// stretch. The stroke index stays the course's own 18-hole index: a short match
// never spreads the handicap strokes out again.
//
// `games.hole_segment` is the older name of the same thing, kept for the app
// builds already installed: 'full', 'front9', 'back9', and 'range' for every
// other stretch. The CHECK `games_hole_segment_matches_range` (0274) binds it
// to the two columns; `segmentForRange` is its TS mirror
// (holeSegmentDbCheck.test.ts holds them together).

/** A stretch of holes, both ends included. `1 <= from <= to <= 18`. */
export type HoleRange = { readonly from: number; readonly to: number };

/** One half of a split cup day (#1441): two host games, one per nine. */
export type RoundHalf = 'front9' | 'back9';

/** The stretches `games.hole_segment` has a name of its own for. */
export type NamedSegment = 'full' | RoundHalf;

export const FULL_ROUND: HoleRange = { from: 1, to: 18 };

const NAMED_RANGES: Record<NamedSegment, HoleRange> = {
  full: FULL_ROUND,
  front9: { from: 1, to: 9 },
  back9: { from: 10, to: 18 },
};

/** The stretch a game counts, from its row. */
export function holeRangeForGame(game: { hole_from: number; hole_to: number }): HoleRange {
  return { from: game.hole_from, to: game.hole_to };
}

/**
 * The holes in `range`, in the order they were given: it filters, it does not
 * sort. Always a fresh array.
 */
export function holesForRange<H extends { number: number }>(
  holes: readonly H[],
  range: HoleRange,
): H[] {
  return holes.filter((h) => h.number >= range.from && h.number <= range.to);
}

export function isFullRound(range: HoleRange): boolean {
  return range.from === FULL_ROUND.from && range.to === FULL_ROUND.to;
}

/** The stretch behind a stored name. */
export function rangeForSegment(segment: NamedSegment): HoleRange {
  return NAMED_RANGES[segment];
}

/** What `games.hole_segment` must hold for a game on `range`. */
export function segmentForRange(range: HoleRange): NamedSegment | 'range' {
  if (isFullRound(range)) return 'full';
  return halfForRange(range) ?? 'range';
}

/**
 * Which half of a split cup day `range` is, or `null`. Only the split day asks:
 * the bridge between the two host games, their pairing and the one delivery.
 */
export function halfForRange(range: HoleRange): RoundHalf | null {
  for (const half of ['front9', 'back9'] as const) {
    const named = NAMED_RANGES[half];
    if (range.from === named.from && range.to === named.to) return half;
  }
  return null;
}
