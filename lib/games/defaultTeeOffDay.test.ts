import { describe, expect, it } from 'vitest';
import { DEFAULT_TEE_OFF_HOUR, daysToDefaultTeeOff } from './defaultTeeOffDay';

// Type A: the weekday rule both the web and the app read (#3097 PR 4).
describe('daysToDefaultTeeOff', () => {
  it.each([
    ['Sunday', 0, 12, 6],
    ['Monday', 1, 8, 5],
    ['Friday', 5, 23, 1],
    ['Saturday before 09:00', 6, 8, 0],
    ['Saturday at 09:00', 6, 9, 7],
    ['Saturday afternoon', 6, 15, 7],
  ])('%s → %i days', (_label, weekday, hour, days) => {
    expect(daysToDefaultTeeOff(weekday, hour)).toBe(days);
  });

  it('the hour is 09', () => {
    expect(DEFAULT_TEE_OFF_HOUR).toBe(9);
  });
});
