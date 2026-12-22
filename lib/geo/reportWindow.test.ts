import { describe, expect, it } from 'vitest';
import { REPORT_WINDOW_HOURS, roundCanReportPosition } from './reportWindow';

// Type A (#2464 part 3): which rounds may confirm a course's place.
const NOW = Date.parse('2026-12-22T12:00:00Z');
const round = (over: Partial<Parameters<typeof roundCanReportPosition>[0]> = {}) => ({
  teeOffAt: '2026-12-22T10:00:00Z',
  createdAt: '2026-12-20T10:00:00Z',
  simulator: false,
  ...over,
});

describe('roundCanReportPosition', () => {
  it('lets a round that teed off within the last 12 hours report', () => {
    expect(REPORT_WINDOW_HOURS).toBe(12);
    expect(roundCanReportPosition(round(), NOW)).toBe(true);
    expect(roundCanReportPosition(round({ teeOffAt: '2026-12-22T00:00:00Z' }), NOW)).toBe(true);
  });

  it('turns down an old round that was never ended', () => {
    expect(roundCanReportPosition(round({ teeOffAt: '2026-12-21T23:59:00Z' }), NOW)).toBe(false);
    expect(roundCanReportPosition(round({ teeOffAt: '2026-12-19T10:00:00Z' }), NOW)).toBe(false);
  });

  it('allows a tee-off up to 1 hour ahead, not more', () => {
    expect(roundCanReportPosition(round({ teeOffAt: '2026-12-22T13:00:00Z' }), NOW)).toBe(true);
    expect(roundCanReportPosition(round({ teeOffAt: '2026-12-22T13:01:00Z' }), NOW)).toBe(false);
  });

  it('uses when the game was made when it has no tee-off', () => {
    expect(roundCanReportPosition(round({ teeOffAt: null, createdAt: '2026-12-22T11:00:00Z' }), NOW)).toBe(true);
    expect(roundCanReportPosition(round({ teeOffAt: null }), NOW)).toBe(false);
    expect(roundCanReportPosition(round({ teeOffAt: null, createdAt: null }), NOW)).toBe(false);
  });

  it('never lets a simulator league round report', () => {
    expect(roundCanReportPosition(round({ simulator: true }), NOW)).toBe(false);
  });
});
