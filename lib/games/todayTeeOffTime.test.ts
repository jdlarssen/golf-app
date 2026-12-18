import { describe, expect, it } from 'vitest';
import { TEE_OFF_PAST_GRACE_MS } from './gamePayload';
import { todayTeeOffMinutes } from './todayTeeOffTime';

// Type A: the rule both «I dag» buttons read (#3097 PR 4, choice B).
const hm = (h: number, m: number) => h * 60 + m;

describe('todayTeeOffMinutes', () => {
  it.each([
    ['a time still ahead stays', hm(15, 0), hm(14, 0), hm(15, 0)],
    ['a passed time moves to the next quarter', hm(9, 0), hm(14, 7), hm(14, 15)],
    ['on a whole quarter it moves to the next one', hm(9, 0), hm(14, 15), hm(14, 30)],
    ['just before the hour it moves to the hour', hm(9, 0), hm(14, 52), hm(15, 0)],
    ['within the grace it stays', hm(13, 56), hm(14, 0), hm(13, 56)],
    ['just past the grace it moves', hm(13, 54), hm(14, 0), hm(14, 15)],
  ])('%s', (_label, set, now, expected) => {
    expect(todayTeeOffMinutes(set, now)).toBe(expected);
  });

  it('after 23:45 no quarter is left today, and the time stays (the error says so)', () => {
    expect(todayTeeOffMinutes(hm(9, 0), hm(23, 50))).toBeNull();
    expect(todayTeeOffMinutes(hm(9, 0), hm(23, 44))).toBe(hm(23, 45));
  });

  // Whole minutes in, but the past check counts seconds: a time exactly at the
  // grace edge (13:55 at 14:00, really 14:00:xx) has passed, so it moves.
  it('a time exactly at the grace edge moves, since the seconds put it past', () => {
    expect(todayTeeOffMinutes(hm(13, 55), hm(14, 0))).toBe(hm(14, 15));
    expect(todayTeeOffMinutes(hm(13, 56), hm(14, 0))).toBe(hm(13, 56));
  });

  it('the grace is the past-tee-off grace', () => {
    expect(TEE_OFF_PAST_GRACE_MS).toBe(5 * 60 * 1000);
  });
});
