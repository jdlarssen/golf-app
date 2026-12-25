import { describe, expect, it } from 'vitest';
import { asksForTeeStarter, isTeeStartersHole } from './foursomesTeeOrder';

const FULL = { from: 1, to: 18 };
const FRONT = { from: 1, to: 9 };
const BACK = { from: 10, to: 18 };

const holesWhere = (test: (hole: number) => boolean) =>
  Array.from({ length: 18 }, (_, i) => i + 1).filter(test);

describe('asksForTeeStarter', () => {
  it.each([
    ['all 18', FULL, [1]],
    ['the front nine', FRONT, [1]],
    ['the back nine', BACK, [10]],
  ])('%s: asked on the first hole of the match', (_label, range, expected) => {
    expect(holesWhere((hole) => asksForTeeStarter(hole, range))).toEqual(expected);
  });
});

describe('isTeeStartersHole', () => {
  it.each([
    ['all 18', FULL, [1, 3, 5, 7, 9, 11, 13, 15, 17]],
    ['the front nine', FRONT, [1, 3, 5, 7, 9]],
    ['the back nine counts from hole 10', BACK, [10, 12, 14, 16, 18]],
  ])('%s', (_label, range, expected) => {
    expect(
      holesWhere((hole) => hole >= range.from && hole <= range.to && isTeeStartersHole(hole, range)),
    ).toEqual(expected);
  });
});
