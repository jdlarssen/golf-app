import { describe, it, expect } from 'vitest';
import {
  FULL_ROUND,
  halfForRange,
  holeRangeForGame,
  holesForRange,
  isFullRound,
  rangeForSegment,
  segmentForRange,
  type HoleRange,
} from './holeSegment';

interface Hole {
  number: number;
  label: string;
}

function holes18(): Hole[] {
  return Array.from({ length: 18 }, (_, i) => ({
    number: i + 1,
    label: `h${i + 1}`,
  }));
}

const FRONT: HoleRange = { from: 1, to: 9 };
const BACK: HoleRange = { from: 10, to: 18 };

describe('holesForRange', () => {
  it.each<{ range: HoleRange; expected: number[] }>([
    { range: { from: 1, to: 18 }, expected: Array.from({ length: 18 }, (_, i) => i + 1) },
    { range: { from: 1, to: 9 }, expected: [1, 2, 3, 4, 5, 6, 7, 8, 9] },
    { range: { from: 10, to: 18 }, expected: [10, 11, 12, 13, 14, 15, 16, 17, 18] },
    { range: { from: 7, to: 12 }, expected: [7, 8, 9, 10, 11, 12] },
    { range: { from: 4, to: 6 }, expected: [4, 5, 6] },
    { range: { from: 1, to: 1 }, expected: [1] },
    { range: { from: 18, to: 18 }, expected: [18] },
  ])('$range.from–$range.to → $expected', ({ range, expected }) => {
    expect(holesForRange(holes18(), range).map((h) => h.number)).toEqual(expected);
  });

  it('front and back nine partition the 18 holes with no overlap', () => {
    const front = holesForRange(holes18(), FRONT);
    const back = holesForRange(holes18(), BACK);
    expect(front.length + back.length).toBe(18);
    expect(front.filter((f) => back.some((b) => b.number === f.number))).toEqual([]);
  });

  it('does not mutate the input array, and never hands the same array back', () => {
    const input = holes18();
    const before = [...input];
    expect(holesForRange(input, FULL_ROUND)).not.toBe(input);
    holesForRange(input, BACK);
    expect(input).toEqual(before);
  });

  it('gives an empty list for an empty input', () => {
    for (const range of [FULL_ROUND, FRONT, BACK, { from: 3, to: 3 }]) {
      expect(holesForRange([], range)).toEqual([]);
    }
  });

  it('keeps the order the caller gave, it does not sort', () => {
    const shuffled: Hole[] = [
      { number: 12, label: 'h12' },
      { number: 3, label: 'h3' },
      { number: 10, label: 'h10' },
      { number: 7, label: 'h7' },
    ];
    expect(holesForRange(shuffled, BACK).map((h) => h.number)).toEqual([12, 10]);
    expect(holesForRange(shuffled, FRONT).map((h) => h.number)).toEqual([3, 7]);
  });

  it('leaves hole numbers outside 1-18 out of a half', () => {
    const withJunk: Hole[] = [...holes18(), { number: 0, label: 'h0' }, { number: 19, label: 'h19' }];
    expect(holesForRange(withJunk, FRONT).some((h) => h.number === 0)).toBe(false);
    expect(holesForRange(withJunk, BACK).some((h) => h.number === 19)).toBe(false);
  });
});

describe('holeRangeForGame', () => {
  it('reads the two columns of the game row', () => {
    expect(holeRangeForGame({ hole_from: 7, hole_to: 12 })).toEqual({ from: 7, to: 12 });
    expect(holeRangeForGame({ hole_from: 1, hole_to: 18 })).toEqual(FULL_ROUND);
  });
});

describe('isFullRound', () => {
  it.each<{ range: HoleRange; expected: boolean }>([
    { range: { from: 1, to: 18 }, expected: true },
    { range: { from: 1, to: 9 }, expected: false },
    { range: { from: 10, to: 18 }, expected: false },
    { range: { from: 1, to: 17 }, expected: false },
    { range: { from: 2, to: 18 }, expected: false },
  ])('$range.from–$range.to → $expected', ({ range, expected }) => {
    expect(isFullRound(range)).toBe(expected);
  });
});

describe('the names games.hole_segment stores', () => {
  it.each<{ range: HoleRange; segment: string; half: string | null }>([
    { range: { from: 1, to: 18 }, segment: 'full', half: null },
    { range: { from: 1, to: 9 }, segment: 'front9', half: 'front9' },
    { range: { from: 10, to: 18 }, segment: 'back9', half: 'back9' },
    { range: { from: 1, to: 6 }, segment: 'range', half: null },
    { range: { from: 7, to: 12 }, segment: 'range', half: null },
    { range: { from: 18, to: 18 }, segment: 'range', half: null },
  ])('$range.from–$range.to is stored as $segment', ({ range, segment, half }) => {
    expect(segmentForRange(range)).toBe(segment);
    expect(halfForRange(range)).toBe(half);
  });

  it.each(['full', 'front9', 'back9'] as const)('%s goes to its holes and back', (segment) => {
    expect(segmentForRange(rangeForSegment(segment))).toBe(segment);
  });
});
