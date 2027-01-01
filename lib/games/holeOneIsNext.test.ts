import { describe, expect, it } from 'vitest';
import { holeOneIsNext } from './holeOneIsNext';

const HOLES = Array.from({ length: 18 }, (_, i) => i + 1);
const from = (start: number) => [...HOLES.slice(start - 1), ...HOLES.slice(0, start - 1)];
const pairs = HOLES.flatMap((a) => HOLES.filter((b) => b >= a).map((b) => [a, b]));

describe('holeOneIsNext', () => {
  // The strokes come in one hole at a time, and any two holes (or one) are never entered.
  it.each([1, 5, 10, 15])('a group from hole %i: on hole 18, from the first stroke on 10–17 to the first on 1–9', (start) => {
    for (const missing of pairs) {
      const entered = new Set<number>();
      for (const hole of from(start)) {
        if (!missing.includes(hole)) entered.add(hole);
        const front = [...entered].filter((h) => h < 10).length;
        const back = [...entered].filter((h) => h > 9 && h < 18).length;
        for (const at of HOLES) expect(holeOneIsNext(at, HOLES, entered), `${start}, ${missing}, ${[...entered]}, at ${at}`).toBe(at === 18 && front === 0 && back > 0);
      }
    }
  });

  it('on hole 18 when the group gets there: hole 1 from 10 and 15, not from 1 and 5', () => {
    const at18 = (start: number) => holeOneIsNext(18, HOLES, new Set(from(start).slice(0, from(start).indexOf(18) + 1)));
    expect([1, 5, 10, 15].map(at18)).toEqual([false, false, true, true]);
  });

  it('never when only hole 18 has strokes, and never in a round of nine holes', () => {
    expect(holeOneIsNext(18, HOLES, new Set([18]))).toBe(false);
    expect(holeOneIsNext(18, HOLES.slice(9), new Set([10, 11, 18]))).toBe(false);
    expect(holeOneIsNext(9, HOLES.slice(0, 9), new Set([5]))).toBe(false);
  });

  /** The holes a group has played from `start`, ten minutes apart. */
  const played = (start: number, count: number, skip: number[] = []) =>
    new Map(from(start).slice(0, count).map((hole, i) => [hole, i * 600_000] as const).filter(([hole]) => !skip.includes(hole)));

  it.each<[string, Map<number, number>, boolean]>([
    ['from hole 5, on hole 18', played(5, 14), true],
    ['from hole 5, back on hole 18 after hole 2', played(5, 16), true],
    ['from hole 5, every hole played', played(5, 18), false],
    ['from hole 1', played(1, 18), false],
    ['from hole 1, hole 14 is skipped', played(1, 18, [14]), false],
    ['from hole 15', played(15, 4), true],
    ['from hole 18', played(18, 1), true],
    ['nothing entered: the group starts where you stand', played(1, 0), true],
  ])('a shotgun %s: %s', (_what, entered, expected) => {
    expect(holeOneIsNext(18, HOLES, entered, 'shotgun')).toBe(expected);
  });

  it.each<[string, Map<number, number>, boolean]>([
    ['from hole 10, back on hole 18 after hole 2', played(10, 11), true],
    ['from hole 10, holes 14 and 18 were skipped', played(10, 11, [14, 18]), true],
    ['from hole 10, every hole played', played(10, 18), false],
    ['from hole 10, only hole 14 is open', played(10, 18, [14]), false],
    ['from hole 1, hole 2 is skipped', played(1, 18, [2]), false],
    ['nothing entered', played(1, 0), false],
    ['from hole 1, holes 10–12 were entered first', new Map([...played(1, 17)].map(([hole, at]) => [hole, hole > 9 && hole < 13 ? -at : at])), false],
  ])('with the times, %s: %s', (_what, entered, expected) => {
    expect(holeOneIsNext(18, HOLES, entered)).toBe(expected);
  });

  it.each<[string, Map<number, number>, 'shotgun' | 'first_tee', number[], boolean]>([
    ['from hole 10, hole 8 is empty and locked', played(10, 18, [8]), 'first_tee', [7, 8, 9], false],
    ['from hole 10, hole 8 is locked and hole 5 is open', played(10, 18, [5, 8]), 'first_tee', [7, 8, 9], true],
    ['a shotgun from hole 12, hole 10 is empty and locked', played(12, 18, [10]), 'shotgun', [7, 8, 9, 10, 11], false],
    ['a shotgun from hole 12, the locked holes do not move the start', played(12, 7), 'shotgun', [10, 11], true],
  ])('a hole a delivery has locked is done, %s', (_what, entered, startType, locked, expected) => {
    expect(holeOneIsNext(18, HOLES, entered, startType, new Set(locked))).toBe(expected);
  });

  it('a shotgun of nine holes is as before', () => {
    const nine = new Map([5, 6, 7, 8, 9].map((hole, i) => [hole, i]));
    expect(holeOneIsNext(9, HOLES.slice(0, 9), nine, 'shotgun')).toBe(false);
  });
});
