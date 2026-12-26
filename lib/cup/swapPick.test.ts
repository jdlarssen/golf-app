import { describe, expect, it } from 'vitest';
import { pickSwapIn } from './swapPick';

/** Type A (#3174): who stands picked to go in. The team is fixed for those who have one on the cup's list. */

const even = { userId: 'even', team: 2 as const };
const selma = { userId: 'selma', team: 1 as const };
const nina = { userId: 'nina' };

describe('pickSwapIn', () => {
  it('passes over someone who belongs to the other team', () => {
    expect(pickSwapIn([even, selma], null, 1)).toBe(selma);
    expect(pickSwapIn([even, nina], null, 1)).toBe(nina);
    expect(pickSwapIn([even, selma], null, 2)).toBe(even);
  });

  it('the organiser’s own choice stands while it is on the list', () => {
    expect(pickSwapIn([even, selma], 'even', 1)).toBe(even);
    expect(pickSwapIn([even, selma], 'borte', 1)).toBe(selma);
  });

  it('nobody fits: the first one, and nobody when the list is empty', () => {
    expect(pickSwapIn([even], null, 1)).toBe(even);
    expect(pickSwapIn([], null, 1)).toBeUndefined();
  });
});
