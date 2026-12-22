import { describe, it, expect } from 'vitest';
import type { HoleRange } from '@/lib/scoring/holeSegment';
import {
  holeNumbersForRange,
  holeCountForRange,
  firstHoleForRange,
  lastHoleForRange,
  isHoleInRange,
  firstHalfHoleNumbersForRange,
  hiddenHoleNumbersForRange,
  positionInRange,
} from './holeScope';

describe('holeNumbersForRange', () => {
  it.each<{ range: HoleRange; expected: number[] }>([
    { range: { from: 1, to: 18 }, expected: Array.from({ length: 18 }, (_, i) => i + 1) },
    { range: { from: 1, to: 9 }, expected: [1, 2, 3, 4, 5, 6, 7, 8, 9] },
    { range: { from: 10, to: 18 }, expected: [10, 11, 12, 13, 14, 15, 16, 17, 18] },
    { range: { from: 7, to: 12 }, expected: [7, 8, 9, 10, 11, 12] },
    { range: { from: 5, to: 5 }, expected: [5] },
  ])('$range.from–$range.to → $expected', ({ range, expected }) => {
    expect(holeNumbersForRange(range)).toEqual(expected);
  });
});

describe('holeCountForRange', () => {
  it.each<{ range: HoleRange; expected: number }>([
    { range: { from: 1, to: 18 }, expected: 18 },
    { range: { from: 1, to: 9 }, expected: 9 },
    { range: { from: 10, to: 18 }, expected: 9 },
    { range: { from: 7, to: 12 }, expected: 6 },
    { range: { from: 5, to: 5 }, expected: 1 },
  ])('$range.from–$range.to → $expected holes', ({ range, expected }) => {
    expect(holeCountForRange(range)).toBe(expected);
  });
});

describe('firstHoleForRange / lastHoleForRange', () => {
  it.each<{ range: HoleRange; first: number; last: number }>([
    { range: { from: 1, to: 18 }, first: 1, last: 18 },
    { range: { from: 1, to: 9 }, first: 1, last: 9 },
    { range: { from: 10, to: 18 }, first: 10, last: 18 },
    { range: { from: 7, to: 12 }, first: 7, last: 12 },
    { range: { from: 5, to: 5 }, first: 5, last: 5 },
  ])('$range.from–$range.to → first $first, last $last', ({ range, first, last }) => {
    expect(firstHoleForRange(range)).toBe(first);
    expect(lastHoleForRange(range)).toBe(last);
  });
});

describe('isHoleInRange', () => {
  it.each<{ range: HoleRange; holeNumber: number; expected: boolean }>([
    { range: { from: 1, to: 18 }, holeNumber: 1, expected: true },
    { range: { from: 1, to: 18 }, holeNumber: 18, expected: true },
    { range: { from: 1, to: 9 }, holeNumber: 9, expected: true },
    { range: { from: 1, to: 9 }, holeNumber: 10, expected: false },
    { range: { from: 10, to: 18 }, holeNumber: 9, expected: false },
    { range: { from: 10, to: 18 }, holeNumber: 10, expected: true },
    { range: { from: 10, to: 18 }, holeNumber: 18, expected: true },
    { range: { from: 7, to: 12 }, holeNumber: 6, expected: false },
    { range: { from: 7, to: 12 }, holeNumber: 7, expected: true },
    { range: { from: 7, to: 12 }, holeNumber: 13, expected: false },
  ])('$range.from–$range.to / hole $holeNumber → $expected', ({ range, holeNumber, expected }) => {
    expect(isHoleInRange(holeNumber, range)).toBe(expected);
  });
});

describe('positionInRange', () => {
  it.each<{ range: HoleRange; holeNumber: number; expected: number }>([
    { range: { from: 1, to: 18 }, holeNumber: 1, expected: 1 },
    { range: { from: 1, to: 18 }, holeNumber: 18, expected: 18 },
    { range: { from: 1, to: 9 }, holeNumber: 1, expected: 1 },
    { range: { from: 1, to: 9 }, holeNumber: 9, expected: 9 },
    { range: { from: 10, to: 18 }, holeNumber: 10, expected: 1 },
    { range: { from: 10, to: 18 }, holeNumber: 12, expected: 3 },
    { range: { from: 10, to: 18 }, holeNumber: 18, expected: 9 },
    { range: { from: 7, to: 12 }, holeNumber: 9, expected: 3 },
  ])('$range.from–$range.to / hole $holeNumber → position $expected', ({ range, holeNumber, expected }) => {
    expect(positionInRange(holeNumber, range)).toBe(expected);
  });
});

describe('firstHalfHoleNumbersForRange', () => {
  it.each<{ range: HoleRange; expected: number[] }>([
    // 'full' must stay byte-identical to the pre-#1441 hardcoded FRONT_9
    // gate (lib/leaderboard/frontNineGate.ts) — the front 9 of 18.
    { range: { from: 1, to: 18 }, expected: [1, 2, 3, 4, 5, 6, 7, 8, 9] },
    // 9-hole segments round their "half" up to 5, not down to 4.
    { range: { from: 1, to: 9 }, expected: [1, 2, 3, 4, 5] },
    { range: { from: 10, to: 18 }, expected: [10, 11, 12, 13, 14] },
  ])('$range.from–$range.to → $expected', ({ range, expected }) => {
    expect(firstHalfHoleNumbersForRange(range)).toEqual(expected);
  });
});

// #2579: the holes a first-half board keeps back. The web board, the
// hole-by-hole page and the app's team board name the same span.
describe('hiddenHoleNumbersForRange', () => {
  it.each<{ range: HoleRange; expected: number[] }>([
    { range: { from: 1, to: 18 }, expected: [10, 11, 12, 13, 14, 15, 16, 17, 18] },
    { range: { from: 1, to: 9 }, expected: [6, 7, 8, 9] },
    { range: { from: 10, to: 18 }, expected: [15, 16, 17, 18] },
  ])('$range.from–$range.to → $expected', ({ range, expected }) => {
    expect(hiddenHoleNumbersForRange(range)).toEqual(expected);
  });
});
