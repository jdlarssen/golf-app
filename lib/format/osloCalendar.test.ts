// Force the host timezone to UTC so these tests catch the Vercel-server
// regression (#646): the Klubbhuset greeting computed week / date
// from local-TZ getters, which on a UTC server is UTC, not Europe/Oslo.
process.env.TZ = 'UTC';

import { describe, it, expect } from 'vitest';
import {
  osloDateKey,
  osloDayStartIso,
  osloIsoWeek,
  osloWeekendDateKeys,
  osloYearWindow,
} from './osloCalendar';
import { osloParts } from './teeOff';

describe('osloIsoWeek', () => {
  it('returns the ISO week of the Oslo-local date for a mid-day instant', () => {
    // 2026-06-15 (Monday) is ISO week 25.
    expect(osloIsoWeek(new Date('2026-06-15T10:00:00Z'))).toBe(25);
  });

  it('uses the Oslo date, not UTC, in the ~22:00–24:00 window (#646 regression)', () => {
    // 2026-06-14T23:32:00Z === 01:32 Oslo on Monday 15 Jun (CEST). The UTC date
    // is still Sunday 14 Jun (week 24); the Oslo date is Monday 15 Jun (week 25).
    // A naive local-TZ isoWeek on a UTC server would return 24.
    expect(osloIsoWeek(new Date('2026-06-14T23:32:00Z'))).toBe(25);
  });

  it('computes the week from the Oslo date across the New Year boundary', () => {
    // 2026-12-31T23:30:00Z === 2027-01-01 00:30 Oslo (CET). ISO week 53 of 2026
    // runs into 2027; 1 Jan 2027 (Friday) belongs to week 53.
    expect(osloIsoWeek(new Date('2026-12-31T23:30:00Z'))).toBe(53);
  });
});

describe('osloYearWindow', () => {
  it('returns the Oslo-local year for a mid-day instant', () => {
    expect(osloYearWindow(new Date('2026-06-15T10:00:00Z')).year).toBe(2026);
  });

  it('bounds the window at Oslo midnight 1 Jan, expressed as a UTC instant (CET = UTC+1)', () => {
    // Oslo 2026-01-01 00:00 is 2025-12-31 23:00 UTC; Oslo 2027-01-01 00:00 is
    // 2026-12-31 23:00 UTC. 1 Jan is always CET in Oslo (DST never covers Jan).
    const w = osloYearWindow(new Date('2026-06-15T10:00:00Z'));
    expect(w.startIso).toBe('2025-12-31T23:00:00.000Z');
    expect(w.endIso).toBe('2026-12-31T23:00:00.000Z');
  });

  it('uses the Oslo year, not UTC, in the New Year straddle window (#651 regression)', () => {
    // 2026-12-31T23:30:00Z === 2027-01-01 00:30 Oslo (CET). A naive
    // getFullYear() on a UTC server reads 2026; the Oslo year is 2027.
    expect(osloYearWindow(new Date('2026-12-31T23:30:00Z')).year).toBe(2027);
  });

  it('keeps a just-before-midnight Oslo instant in the old year', () => {
    // 2025-12-31T22:30:00Z === 2025-12-31 23:30 Oslo (CET) — still 2025.
    expect(osloYearWindow(new Date('2025-12-31T22:30:00Z')).year).toBe(2025);
  });

  it('chains windows with no gap or overlap (endIso of Y === startIso of Y+1)', () => {
    const y2026 = osloYearWindow(new Date('2026-06-15T10:00:00Z'));
    const y2027 = osloYearWindow(new Date('2027-06-15T10:00:00Z'));
    expect(y2026.endIso).toBe(y2027.startIso);
  });

  it('contains the straddle instant within its own (next-year) window', () => {
    const instant = new Date('2026-12-31T23:30:00Z'); // 2027-01-01 00:30 Oslo
    const w = osloYearWindow(instant);
    expect(w.year).toBe(2027);
    expect(instant.toISOString() >= w.startIso).toBe(true);
    expect(instant.toISOString() < w.endIso).toBe(true);
  });
});

// #2265: appen kan ikke lese Oslo-kalenderen under Hermes, så den sender sin
// egen dato-deler (telefonens lokaltid). Standarden står uendret for webben.
describe('osloIsoWeek — injected date parts (#2265)', () => {
  const utcParts = (date: Date) => ({
    year: date.getUTCFullYear(),
    month: date.getUTCMonth(),
    day: date.getUTCDate(),
  });

  it('gives the same week as the default when handed the Oslo parts', () => {
    const date = new Date('2026-06-14T23:32:00Z');
    expect(osloIsoWeek(date, osloParts)).toBe(osloIsoWeek(date));
  });

  it('reads the calendar date from the injected parts', () => {
    // 23:32 UTC søndag 14. juni er mandag i Oslo (uke 25), men søndag i UTC (uke 24).
    expect(osloIsoWeek(new Date('2026-06-14T23:32:00Z'), utcParts)).toBe(24);
  });
});

// #2258: the terminliste groups rounds by Oslo day and filters «Denne helga».
describe('osloDateKey (#2258)', () => {
  it('gives the Oslo calendar date as YYYY-MM-DD', () => {
    expect(osloDateKey(new Date('2026-10-03T10:00:00Z'))).toBe('2026-10-03');
  });

  it('uses the Oslo date, not UTC, just before midnight UTC', () => {
    // 23:30 UTC on Friday 2 Oct = 01:30 Saturday 3 Oct in Oslo (CEST).
    expect(osloDateKey(new Date('2026-10-02T23:30:00Z'))).toBe('2026-10-03');
  });

  it('crosses the year on the Oslo date', () => {
    expect(osloDateKey(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
  });
});

describe('osloWeekendDateKeys (#2258)', () => {
  // Week of Monday 28 Sep – Sunday 4 Oct 2026, noon Oslo (CEST, UTC+2).
  it.each([
    ['monday', '2026-09-28T10:00:00Z', ['2026-10-03', '2026-10-04']],
    ['tuesday', '2026-09-29T10:00:00Z', ['2026-10-03', '2026-10-04']],
    ['wednesday', '2026-09-30T10:00:00Z', ['2026-10-03', '2026-10-04']],
    ['thursday', '2026-10-01T10:00:00Z', ['2026-10-03', '2026-10-04']],
    ['friday', '2026-10-02T10:00:00Z', ['2026-10-03', '2026-10-04']],
    ['saturday', '2026-10-03T10:00:00Z', ['2026-10-03', '2026-10-04']],
    ['sunday', '2026-10-04T10:00:00Z', ['2026-10-04']],
  ] as const)('%s gives the coming (or current) weekend', (_day, iso, expected) => {
    expect(osloWeekendDateKeys(new Date(iso))).toEqual(expected);
  });

  it('reads the weekday on the Oslo date: 23:30 UTC Friday is already Saturday', () => {
    expect(osloWeekendDateKeys(new Date('2026-10-02T23:30:00Z'))).toEqual([
      '2026-10-03',
      '2026-10-04',
    ]);
  });

  it('reads the weekday on the Oslo date: 22:30 UTC Sunday is already Monday', () => {
    // Sunday 4 Oct 22:30 UTC = Monday 5 Oct 00:30 Oslo → the next weekend.
    expect(osloWeekendDateKeys(new Date('2026-10-04T22:30:00Z'))).toEqual([
      '2026-10-10',
      '2026-10-11',
    ]);
  });

  it('crosses a month and the DST change (25 Oct 2026)', () => {
    // Thursday 22 Oct → Saturday 24 and Sunday 25 Oct (clocks go back on the 25th).
    expect(osloWeekendDateKeys(new Date('2026-10-22T10:00:00Z'))).toEqual([
      '2026-10-24',
      '2026-10-25',
    ]);
    // Friday 30 Oct → 31 Oct and 1 Nov.
    expect(osloWeekendDateKeys(new Date('2026-10-30T10:00:00Z'))).toEqual([
      '2026-10-31',
      '2026-11-01',
    ]);
  });
});

// #2838: the native app reads the days on the phone's calendar (Hermes has no
// Europe/Oslo zone). The default stays Oslo for the web.
describe('osloDateKey / osloWeekendDateKeys — injected date parts (#2838)', () => {
  const utcParts = (date: Date) => ({
    year: date.getUTCFullYear(),
    month: date.getUTCMonth(),
    day: date.getUTCDate(),
  });

  it('osloDateKey gives the same key as the default when handed the Oslo parts', () => {
    const date = new Date('2026-10-02T23:30:00Z');
    expect(osloDateKey(date, osloParts)).toBe(osloDateKey(date));
  });

  it('osloDateKey reads the date from the injected parts', () => {
    // 23:30 UTC Friday is Saturday in Oslo, but still Friday on a UTC calendar.
    expect(osloDateKey(new Date('2026-10-02T23:30:00Z'), utcParts)).toBe('2026-10-02');
  });

  it('osloWeekendDateKeys reads the weekday from the injected parts', () => {
    // 22:30 UTC Sunday is Monday in Oslo (next weekend), but Sunday on a UTC calendar.
    expect(osloWeekendDateKeys(new Date('2026-10-04T22:30:00Z'), utcParts)).toEqual(['2026-10-04']);
  });
});

describe('osloDayStartIso (#3030)', () => {
  it.each([
    ['summer, midday', '2026-07-15T10:00:00Z', '2026-07-14T22:00:00.000Z'],
    ['winter, midday', '2026-12-19T09:00:00Z', '2026-12-18T23:00:00.000Z'],
    // 22:30 UTC in summer is 00:30 on the 16th in Oslo.
    ['summer, just after Oslo midnight', '2026-07-15T22:30:00Z', '2026-07-15T22:00:00.000Z'],
    // 23:30 UTC in winter is 00:30 the next day in Oslo.
    ['winter, just after Oslo midnight', '2026-12-18T23:30:00Z', '2026-12-18T23:00:00.000Z'],
    // The clocks go forward at 01:00 UTC on 29 March: the day starts at +01:00.
    ['spring-forward day, afternoon', '2026-03-29T14:00:00Z', '2026-03-28T23:00:00.000Z'],
    // The clocks go back at 01:00 UTC on 25 October: the day starts at +02:00.
    ['fall-back day, afternoon', '2026-10-25T14:00:00Z', '2026-10-24T22:00:00.000Z'],
  ])('%s', (_label, now, expected) => {
    expect(osloDayStartIso(new Date(now))).toBe(expected);
  });

  it('is the first instant of the Oslo date: one millisecond earlier is the day before', () => {
    const start = new Date(osloDayStartIso(new Date('2026-07-15T10:00:00Z')));
    expect(osloDateKey(start)).toBe('2026-07-15');
    expect(osloDateKey(new Date(start.getTime() - 1))).toBe('2026-07-14');
  });
});
