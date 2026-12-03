// K7-5 (#3042): the one rule for "when did this round start" (Type A).
import { roundStartIso } from './roundStart';

describe('roundStartIso', () => {
  it.each([
    ['a started round shows when it started, not the plan', '2026-12-03T10:00:00.000Z', '2026-12-04T00:00:00.000Z', '2026-12-03T14:00:00.000Z', '2026-12-03T10:00:00.000Z'],
    ['a round not yet started shows the plan', null, '2026-12-04T00:00:00.000Z', null, '2026-12-04T00:00:00.000Z'],
    ['an old round without started_at keeps the plan', undefined, '2026-12-04T00:00:00.000Z', '2026-12-04T05:00:00.000Z', '2026-12-04T00:00:00.000Z'],
    ['without start and plan the end time is the last resort', null, null, '2026-12-03T14:00:00.000Z', '2026-12-03T14:00:00.000Z'],
    ['no time at all', null, null, null, null],
    ['the end time is not read when the caller leaves it out', null, null, undefined, null],
  ] as const)('%s', (_label, startedAt, scheduledTeeOffAt, endedAt, expected) => {
    expect(roundStartIso({ startedAt, scheduledTeeOffAt, endedAt })).toBe(expected);
  });
});
