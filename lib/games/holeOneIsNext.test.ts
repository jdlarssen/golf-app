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
});
