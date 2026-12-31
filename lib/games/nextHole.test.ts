import { describe, it, expect } from 'vitest';
import { enteredHoles, groupOrder, nextUnfilledHole, nextUnfilledHoleOf, playOrder, playOrderOf } from './nextHole';
import { FULL_ROUND, rangeForSegment } from '@/lib/scoring/holeSegment';

const FRONT9 = rangeForSegment('front9');
const BACK9 = rangeForSegment('back9');

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe('nextUnfilledHole (#2253)', () => {
  it.each([
    [FULL_ROUND, new Set<number>(), 1],
    [FRONT9, new Set<number>(), 1],
    [BACK9, new Set<number>(), 10],
  ] as const)('%s with nothing filled starts on the first hole of the segment', (segment, filled, next) => {
    expect(nextUnfilledHole(segment, filled)).toBe(next);
  });

  it('continues after the last filled hole', () => {
    expect(nextUnfilledHole(FULL_ROUND, new Set(range(1, 6)))).toBe(7);
    expect(nextUnfilledHole(BACK9, new Set(range(10, 13)))).toBe(14);
  });

  it('goes back to an empty hole in the middle', () => {
    expect(nextUnfilledHole(FULL_ROUND, new Set([1, 2, 3, 5, 6, 7]))).toBe(4);
  });

  it.each([
    [FULL_ROUND, range(1, 18)],
    [FRONT9, range(1, 9)],
    [BACK9, range(10, 18)],
  ] as const)('%s with every hole filled → null', (segment, filled) => {
    expect(nextUnfilledHole(segment, new Set(filled))).toBeNull();
  });
});

describe('playOrder (#2286) — a shotgun group plays on from the hole it started on', () => {
  it.each([
    ['10, 11, 13, 14 started on 10', [10, 11, 13, 14], 10],
    ['15–18 and 1 started on 15', [15, 16, 17, 18, 1], 15],
    ['nothing played starts on 1', [], 1],
    ['a skipped hole (1, 3, 4) started on 1', [1, 3, 4], 1],
  ])('%s', (_label, filled, start) => {
    const order = playOrder(FULL_ROUND, 'shotgun', new Set(filled));
    expect(order[0]).toBe(start);
    expect(order).toHaveLength(18);
    expect(new Set(order).size).toBe(18);
  });

  it('wraps round the segment', () => {
    expect(playOrder(FULL_ROUND, 'shotgun', new Set([15, 16]))).toEqual([...range(15, 18), ...range(1, 14)]);
    expect(playOrder(BACK9, 'shotgun', new Set([16, 17]))).toEqual([16, 17, 18, 10, 11, 12, 13, 14, 15]);
  });

  it('a first-tee start keeps the hole order', () => {
    expect(playOrder(FULL_ROUND, 'first_tee', new Set([10, 11, 13, 14]))).toEqual(range(1, 18));
    expect(playOrder(BACK9, 'first_tee', new Set([16]))).toEqual(range(10, 18));
  });

  it('nextUnfilledHole follows it in a shotgun', () => {
    expect(nextUnfilledHole(FULL_ROUND, new Set([10, 11]), 'shotgun')).toBe(12);
    expect(nextUnfilledHole(FULL_ROUND, new Set([15, 16, 17, 18]), 'shotgun')).toBe(1);
    expect(nextUnfilledHole(FULL_ROUND, new Set([10, 11, 13, 14]), 'shotgun')).toBe(12);
    expect(nextUnfilledHole(FULL_ROUND, new Set(), 'shotgun')).toBe(1);
    expect(nextUnfilledHole(FULL_ROUND, new Set(range(1, 18)), 'shotgun')).toBeNull();
  });
});

describe('a group that goes out on hole 10 in a round that is not a shotgun (#3174)', () => {
  it.each([
    ['has played 10–15', range(10, 15), 16],
    ['skipped hole 12', [10, 11, 13], 12],
    ['skipped hole 10', [11, 12], 10],
    ['has played the back nine', range(10, 18), 1],
    ['is on the front nine', [...range(10, 18), 1, 2], 3],
    ['has played the round', range(1, 18), null],
  ])('%s', (_label, filled, next) => {
    expect(nextUnfilledHole(FULL_ROUND, new Set(filled))).toBe(next);
  });

  it.each([
    ['nothing played', [], 1],
    ['1–9 played', range(1, 9), 10],
    ['hole 1 skipped', [2, 3], 1],
    ['a hole on the front nine skipped', [1, 2, 4, 10, 11], 3],
  ])('a group from hole 1 is unchanged: %s', (_label, filled, next) => {
    expect(nextUnfilledHole(FULL_ROUND, new Set(filled))).toBe(next);
  });

  it('a hole a teammate has locked is still skipped', () => {
    expect(nextUnfilledHole(FULL_ROUND, new Set([10, 11]), 'first_tee', new Set([12, 13]))).toBe(14);
  });
});


describe('nextUnfilledHoleOf (a list of holes, as the app holds them)', () => {
  const backNine = [10, 11, 12, 13, 14, 15, 16, 17, 18];

  it('matches the segment version for the same holes', () => {
    const filled = new Set([15, 16, 17, 18, 10]);
    expect(nextUnfilledHoleOf(backNine, filled, 'shotgun')).toBe(
      nextUnfilledHole(BACK9, filled, 'shotgun'),
    );
    expect(nextUnfilledHoleOf(backNine, filled, 'shotgun')).toBe(11);
  });

  it('walks a start on hole 10 of a full round to 15, a shotgun or not', () => {
    const all = Array.from({ length: 18 }, (_, i) => i + 1);
    const played = new Set([10, 11, 12, 13, 14]);
    expect(nextUnfilledHoleOf(all, played, 'shotgun')).toBe(15);
    expect(nextUnfilledHoleOf(all, played, 'first_tee')).toBe(15);
  });

  it('answers null when every hole has a score', () => {
    expect(nextUnfilledHoleOf(backNine, new Set(backNine), 'shotgun')).toBeNull();
  });
});

describe('groupOrder: the order the group plays the holes (#3174)', () => {
  const ALL = range(1, 18);
  const FROM_TEN = [...range(10, 18), ...range(1, 9)];
  /** Rows entered one minute apart, in this order. */
  const rows = (order: readonly number[]) =>
    order.map((hole_number, i) => ({
      hole_number,
      client_updated_at: new Date(Date.UTC(2027, 4, 8, 10, i)).toISOString(),
    }));

  it.each([
    ['is on the back nine', range(10, 15)],
    ['is on hole 2', [...range(10, 18), 1, 2]],
    ['is on hole 8', [...range(10, 18), ...range(1, 8)]],
    ['has played the round', FROM_TEN],
    ['corrected hole 10 at the end', [...range(11, 18), 1, 2, 10]],
    ['corrected hole 1 at the end', [...range(10, 18), 2, 3, 1]],
    ['forgot hole 18', [...range(10, 17), 1, 2]],
    ['skipped hole 12', [10, 11, ...range(13, 18), 1, 2]],
  ])('a group from hole 10 that %s', (_label, order) => {
    expect(groupOrder(ALL, 'first_tee', enteredHoles(rows(order)))).toEqual(FROM_TEN);
  });

  it.each([
    ['entered 10–12 before 1–9', [10, 11, 12, ...range(1, 9)]],
    ['entered hole 10 before 1–9', [10, ...range(1, 9), 11, 12]],
    ['corrected all of 1–9 on hole 12', [...range(10, 12), ...range(1, 9)]],
  ])('a group from hole 1 that %s is still from hole 1', (_label, order) => {
    expect(groupOrder(ALL, 'first_tee', enteredHoles(rows(order)))).toEqual(ALL);
  });

  it('a group from hole 1 is unchanged, however far it has come', () => {
    for (let played = 0; played <= 18; played++)
      expect(groupOrder(ALL, 'first_tee', enteredHoles(rows(range(1, played))))).toEqual(ALL);
  });

  it('a group from hole 1 is unchanged with two holes skipped, or one of them entered at the end', () => {
    for (const a of ALL)
      for (const b of ALL) {
        const played = ALL.filter((h) => h !== a && h !== b);
        expect(groupOrder(ALL, 'first_tee', enteredHoles(rows(played)))).toEqual(ALL);
        expect(groupOrder(ALL, 'first_tee', enteredHoles(rows([...played, a])))).toEqual(ALL);
      }
  });

  it('strokes on both nines without the time give hole order', () => {
    const played = [...range(10, 18), 1, 2];
    expect(groupOrder(ALL, 'first_tee', new Set(played))).toEqual(ALL);
    expect(groupOrder(ALL, 'first_tee', enteredHoles(played.map((hole_number) => ({ hole_number }))))).toEqual(ALL);
  });

  it('a shotgun is unchanged: the start is read off the holes', () => {
    for (const played of [range(5, 9), [...range(15, 18), 1], [...range(10, 18), 1, 2], ALL])
      expect(groupOrder(ALL, 'shotgun', enteredHoles(rows(played)))).toEqual(
        playOrderOf(ALL, 'shotgun', new Set(played)),
      );
  });

  it('a game with the back nine only keeps its holes', () => {
    expect(groupOrder(range(10, 18), 'first_tee', new Set([12]))).toEqual(range(10, 18));
  });
});
