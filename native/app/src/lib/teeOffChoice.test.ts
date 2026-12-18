// native/app/src/lib/teeOffChoice.test.ts
// #3097 PR 4: reglene bak tee-off på «Hvor og når?». jest.config.js pinner
// TZ=UTC, så lokaltid og UTC gir samme tall her.
import { DEFAULT_TEE_OFF_HOUR } from '../../../../lib/games/defaultTeeOffDay';
import { TEE_OFF_PAST_GRACE_MS } from '../../../../lib/games/gamePayload';
import { atTime, clockText, defaultTeeOffDate, isSameLocalDay, onDay, onToday, teeOffPassed } from './teeOffChoice';

describe('defaultTeeOffDate: nettets første lørdag 09:00', () => {
  it.each([
    ['onsdag', new Date(2026, 6, 8, 15, 0), new Date(2026, 6, 11, 9, 0)],
    ['lørdag før 09', new Date(2026, 6, 11, 8, 30), new Date(2026, 6, 11, 9, 0)],
    ['lørdag etter 09', new Date(2026, 6, 11, 10, 0), new Date(2026, 6, 18, 9, 0)],
    ['over et årsskifte', new Date(2026, 11, 30, 12, 0), new Date(2027, 0, 2, 9, 0)],
  ])('%s', (_label, now, expected) => {
    expect(defaultTeeOffDate(now).getTime()).toBe(expected.getTime());
    expect(defaultTeeOffDate(now).getHours()).toBe(DEFAULT_TEE_OFF_HOUR);
  });
});

describe('dato og tid', () => {
  const now = new Date(2026, 11, 18, 14, 0);
  const saturday = new Date(2026, 11, 19, 9, 30);

  it('«I dag» tar dagens dato og beholder klokkeslettet', () => {
    expect(onToday(saturday, now).getTime()).toBe(new Date(2026, 11, 18, 9, 30).getTime());
  });

  it('kalenderen gir datoen og beholder klokkeslettet', () => {
    expect(onDay(saturday, new Date(2026, 11, 24)).getTime()).toBe(new Date(2026, 11, 24, 9, 30).getTime());
  });

  it('hjulet gir klokkeslettet på datoen som står', () => {
    expect(atTime(saturday, new Date(2026, 0, 1, 7, 5), now.getTime())?.getTime()).toBe(
      new Date(2026, 11, 19, 7, 5).getTime(),
    );
  });

  it('en tid som har passert i dag, kan ikke velges', () => {
    const today = new Date(2026, 11, 18, 16, 0);
    expect(atTime(today, new Date(2026, 0, 1, 13, 0), now.getTime())).toBeNull();
    // Nettets 5 minutter slingringsmonn: rett før nå går fortsatt.
    expect(atTime(today, new Date(2026, 0, 1, 13, 58), now.getTime())).not.toBeNull();
    expect(TEE_OFF_PAST_GRACE_MS).toBe(5 * 60 * 1000);
  });

  it('teeOffPassed og samme dag', () => {
    expect(teeOffPassed(new Date(2026, 11, 18, 13, 0), now.getTime())).toBe(true);
    expect(teeOffPassed(saturday, now.getTime())).toBe(false);
    expect(isSameLocalDay(now, new Date(2026, 11, 18, 23, 59))).toBe(true);
    expect(isSameLocalDay(now, saturday)).toBe(false);
  });

  it('24-timers klokke med to siffer', () => {
    expect(clockText(new Date(2026, 11, 18, 7, 5))).toBe('07:05');
    expect(clockText(new Date(2026, 11, 18, 23, 59))).toBe('23:59');
  });
});
