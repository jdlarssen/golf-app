// native/app/src/lib/teeOffChoice.test.ts
// #3097 PR 4: reglene bak tee-off på «Hvor og når?». jest.config.js pinner
// TZ=UTC, så lokaltid og UTC gir samme tall her.
import { DEFAULT_TEE_OFF_HOUR } from '../../../../lib/games/defaultTeeOffDay';
import { TEE_OFF_PAST_GRACE_MS } from '../../../../lib/games/gamePayload';
import { atTime, currentTime, defaultTeeOffDate, isSameLocalDay, onDay, onToday, teeOffPassed } from './teeOffChoice';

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

  it('«I dag» tar dagens dato og beholder et klokkeslett som ikke har passert', () => {
    expect(onToday(new Date(2026, 11, 19, 16, 30), now).getTime()).toBe(new Date(2026, 11, 18, 16, 30).getTime());
  });

  it('«I dag» flytter et passert klokkeslett til neste hele kvarter (valg B)', () => {
    expect(onToday(saturday, now).getTime()).toBe(new Date(2026, 11, 18, 14, 15).getTime());
    expect(onToday(saturday, new Date(2026, 11, 18, 14, 7)).getTime()).toBe(new Date(2026, 11, 18, 14, 15).getTime());
    // Etter 23.45 er det ikke noe kvarter igjen: tiden står, og feillinja sier fra.
    expect(onToday(saturday, new Date(2026, 11, 18, 23, 50)).getTime()).toBe(new Date(2026, 11, 18, 9, 30).getTime());
  });

  it('kalenderen gir datoen og beholder klokkeslettet', () => {
    expect(onDay(saturday, new Date(2026, 11, 24)).getTime()).toBe(new Date(2026, 11, 24, 9, 30).getTime());
  });

  it('hjulet gir klokkeslettet på datoen som står', () => {
    expect(atTime(saturday, new Date(2026, 0, 1, 7, 5)).getTime()).toBe(
      new Date(2026, 11, 19, 7, 5).getTime(),
    );
  });

  it('en passert tid tas imot, og teeOffPassed sier fra (nettets regel, med slingringsmonnet)', () => {
    const passed = atTime(new Date(2026, 11, 18, 16, 0), new Date(2026, 0, 1, 13, 0));
    expect(teeOffPassed(passed, now.getTime())).toBe(true);
    // 5 minutter slingringsmonn: rett før nå går fortsatt.
    expect(teeOffPassed(new Date(2026, 11, 18, 13, 58), now.getTime())).toBe(false);
    expect(TEE_OFF_PAST_GRACE_MS).toBe(5 * 60 * 1000);
  });

  it('currentTime leser testens klokke, ellers telefonens', () => {
    expect(currentTime(now.getTime()).getTime()).toBe(now.getTime());
    expect(Math.abs(currentTime().getTime() - Date.now())).toBeLessThan(1000);
  });

  it('teeOffPassed og samme dag', () => {
    expect(teeOffPassed(new Date(2026, 11, 18, 13, 0), now.getTime())).toBe(true);
    expect(teeOffPassed(saturday, now.getTime())).toBe(false);
    expect(isSameLocalDay(now, new Date(2026, 11, 18, 23, 59))).toBe(true);
    expect(isSameLocalDay(now, saturday)).toBe(false);
  });

});
