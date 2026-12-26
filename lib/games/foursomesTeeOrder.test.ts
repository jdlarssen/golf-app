import { describe, expect, it } from 'vitest';
import { asksForTeeStarter, isTeeStartersHole, teeStarterToStore } from './foursomesTeeOrder';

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

// The app builds that are installed read the stored player as "the odd holes".
// The answer has to come out right for them too, so the test uses their rule.
describe('teeStarterToStore', () => {
  const PAIR = ['kari', 'ola'];
  const installedAppReads = (stored: string, hole: number) =>
    hole % 2 === 1 ? stored : PAIR.find((id) => id !== stored);

  it.each([
    ['all 18, asked on hole 1', FULL, [1, 3, 5, 7, 9, 11, 13, 15, 17]],
    ['the back nine, asked on hole 10', BACK, [10, 12, 14, 16, 18]],
  ])('%s: the one who was chosen has that hole and every other after it', (_label, range, expected) => {
    const stored = teeStarterToStore('kari', range.from, PAIR);
    const inRange = (hole: number) => hole >= range.from && hole <= range.to;
    expect(holesWhere((hole) => inRange(hole) && installedAppReads(stored, hole) === 'kari')).toEqual(expected);
    expect(holesWhere((hole) => inRange(hole) && isTeeStartersHole(hole) === (stored === 'kari'))).toEqual(expected);
  });

  it('a player without a partner is stored as they are', () => {
    expect(teeStarterToStore('kari', 10, ['kari'])).toBe('kari');
  });
});
