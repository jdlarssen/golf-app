process.env.TZ = 'UTC';

import { describe, it, expect } from 'vitest';
import { preRoundTimes } from './preRoundTimes';

// #3099: the pre-round leaderboard (state #3) on the round's own clock.
describe('preRoundTimes', () => {
  it('reads a Norwegian round on Oslo time, as before', () => {
    // 08:00 UTC on 19 December is 09:00 in Oslo; the first score at 09:30.
    expect(preRoundTimes('2026-12-19T08:00:00.000Z', 'Europe/Oslo', 'no')).toEqual({
      teeOffLabel: '09:00',
      firstScoreTime: '09:30',
    });
    expect(preRoundTimes('2026-12-19T08:00:00.000Z', null, 'no').teeOffLabel).toBe('09:00');
  });

  it('reads a Dubai round on Dubai time, with «lokal tid» after the first score', () => {
    expect(preRoundTimes('2026-12-19T08:00:00.000Z', 'Asia/Dubai', 'no')).toEqual({
      teeOffLabel: '12:00',
      firstScoreTime: '12:30 lokal tid',
    });
    expect(preRoundTimes('2026-12-19T08:00:00.000Z', 'Asia/Dubai', 'en').firstScoreTime).toBe(
      '12:30 local time',
    );
  });

  it('has no times without a tee-off', () => {
    expect(preRoundTimes(null, 'Asia/Dubai', 'no')).toEqual({ teeOffLabel: '—', firstScoreTime: null });
  });
});
