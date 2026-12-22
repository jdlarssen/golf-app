import type { HoleRange } from '@/lib/scoring/holeSegment';

// Which hole numbers a game's stretch covers (#1441, any stretch since #3174).
// The app layer (delivery status, submit and approve reviews, hole navigation,
// scorecard) asks here «how many holes» and «which hole numbers», so nobody
// derives the boundary again. The whole round is 18 holes, numbered 1-18.

/** Ordered hole numbers in `range`: [1..18], [10..18], [7..12] or [5]. */
export function holeNumbersForRange(range: HoleRange): number[] {
  return Array.from({ length: holeCountForRange(range) }, (_, i) => range.from + i);
}

/** How many holes `range` is. */
export function holeCountForRange(range: HoleRange): number {
  return range.to - range.from + 1;
}

/** First hole number in `range`. */
export function firstHoleForRange(range: HoleRange): number {
  return range.from;
}

/** Last hole number in `range`. */
export function lastHoleForRange(range: HoleRange): number {
  return range.to;
}

/** True when `holeNumber` belongs to `range`. */
export function isHoleInRange(holeNumber: number, range: HoleRange): boolean {
  return holeNumber >= range.from && holeNumber <= range.to;
}

/**
 * 1-based position of `holeNumber` within `range` (#1441, F5 polish). For the
 * whole round this is `holeNumber` itself. For hole 12 in 10-18 the real hole
 * number and the hole COUNT (9) live on different scales, and pairing them
 * reads as nonsense («hull 12 av 9»); this gives the other half of that
 * sentence: position 3 of 9. Falls back to `holeNumber` when it is outside the
 * range (defensive; callers only pass holes in scope).
 */
export function positionInRange(holeNumber: number, range: HoleRange): number {
  return isHoleInRange(holeNumber, range) ? holeNumber - range.from + 1 : holeNumber;
}

/**
 * First half of the holes in `range`: the «front nine» gate that
 * `lib/leaderboard/frontNineGate.ts` opens state #3.5 on. The whole round →
 * [1..9]; 1-9 → [1..5]; 10-18 → [10..14]; one hole → that hole. Odd counts
 * round up (`Math.ceil`), so the gate leans toward opening sooner.
 */
export function firstHalfHoleNumbersForRange(range: HoleRange): number[] {
  const nums = holeNumbersForRange(range);
  return nums.slice(0, Math.ceil(nums.length / 2));
}

/**
 * The rest of the holes in `range`: the ones a first-half board keeps back
 * until the organiser ends the game (#2579). The whole round → [10..18]. The
 * web board's lock card, the hole-by-hole page and the app's team board all
 * name this span («Hull 10–18 vises når arrangøren avslutter spillet.»). Empty
 * for a one-hole range: there is nothing to keep back.
 */
export function hiddenHoleNumbersForRange(range: HoleRange): number[] {
  const nums = holeNumbersForRange(range);
  return nums.slice(Math.ceil(nums.length / 2));
}
