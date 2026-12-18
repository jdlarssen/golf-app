// The host zone is UTC, as on Vercel: every helper must give the round's wall
// clock whatever zone the machine running it is in (#3099).
process.env.TZ = 'UTC';

import { describe, it, expect } from 'vitest';
import {
  OSLO_ZONE,
  formatDateTimeLocalInZone,
  isTimeZone,
  parseDateTimeLocalInZone,
  resolveTimeZone,
  teeOffZoneSuffix,
  zoneOffsetLabel,
  zoneParts,
} from './zoneTime';

describe('parseDateTimeLocalInZone (#3099)', () => {
  it('reads the wall clock in the given zone', () => {
    // Dubai is UTC+4 all year: 10:00 there is 06:00 UTC.
    expect(parseDateTimeLocalInZone('2026-12-20T10:00', 'Asia/Dubai')).toBe(
      '2026-12-20T06:00:00.000Z',
    );
  });

  it('follows summer time on the day Los Angeles changes clocks', () => {
    // 2026-03-08: PST (−8) until 02:00, PDT (−7) after.
    expect(parseDateTimeLocalInZone('2026-03-08T01:00', 'America/Los_Angeles')).toBe(
      '2026-03-08T09:00:00.000Z',
    );
    expect(parseDateTimeLocalInZone('2026-03-08T10:00', 'America/Los_Angeles')).toBe(
      '2026-03-08T17:00:00.000Z',
    );
  });

  it('gives Oslo the same instants as parseOsloDateTimeLocal did', () => {
    expect(parseDateTimeLocalInZone('2026-06-15T09:00', OSLO_ZONE)).toBe('2026-06-15T07:00:00.000Z');
    expect(parseDateTimeLocalInZone('2026-12-15T09:00', OSLO_ZONE)).toBe('2026-12-15T08:00:00.000Z');
    // The doubled autumn hour falls to the offset after the change, as before.
    expect(parseDateTimeLocalInZone('2026-10-25T02:30', OSLO_ZONE)).toBe('2026-10-25T01:30:00.000Z');
  });

  it('round-trips with formatDateTimeLocalInZone', () => {
    const walls = ['2026-06-15T06:00', '2026-12-15T22:30', '2026-03-01T00:15', '2026-03-08T10:00'];
    for (const zone of ['Asia/Dubai', 'America/Los_Angeles', OSLO_ZONE]) {
      for (const wall of walls) {
        expect(formatDateTimeLocalInZone(parseDateTimeLocalInZone(wall, zone), zone)).toBe(wall);
      }
    }
  });

  it('throws on a malformed value or an unknown zone', () => {
    expect(() => parseDateTimeLocalInZone('not a date', OSLO_ZONE)).toThrow(RangeError);
    expect(() => parseDateTimeLocalInZone('2026-13-01T10:00', OSLO_ZONE)).toThrow(RangeError);
    expect(() => parseDateTimeLocalInZone('2026-12-20T10:00', 'Mars/Olympus')).toThrow(RangeError);
  });
});

describe('formatDateTimeLocalInZone (#3099)', () => {
  it('formats an instant as the wall clock in the zone', () => {
    expect(formatDateTimeLocalInZone('2026-12-20T06:00:00.000Z', 'Asia/Dubai')).toBe('2026-12-20T10:00');
    expect(formatDateTimeLocalInZone('2026-12-20T06:00:00.000Z', OSLO_ZONE)).toBe('2026-12-20T07:00');
  });

  it('throws on an unparseable instant', () => {
    expect(() => formatDateTimeLocalInZone('not-a-date', OSLO_ZONE)).toThrow(RangeError);
  });
});

describe('zoneParts (#3099)', () => {
  it('gives the wall-clock parts in the zone', () => {
    // Sunday 20 December 2026, 06:00 UTC = 10:00 in Dubai.
    expect(zoneParts(new Date('2026-12-20T06:00:00Z'), 'Asia/Dubai')).toEqual({
      year: 2026,
      month: 11,
      day: 20,
      hour: 10,
      minute: 0,
      weekday: 0,
    });
  });

  it('crosses midnight into the next day for a zone ahead of UTC', () => {
    expect(zoneParts(new Date('2026-12-20T22:30:00Z'), 'Asia/Dubai')).toMatchObject({
      day: 21,
      hour: 2,
      minute: 30,
      weekday: 1,
    });
  });
});

describe('isTimeZone / resolveTimeZone (#3099)', () => {
  it('accepts IANA zones and refuses the rest', () => {
    expect(isTimeZone('Asia/Dubai')).toBe(true);
    expect(isTimeZone('Europe/Oslo')).toBe(true);
    expect(isTimeZone('UTC')).toBe(true);
    expect(isTimeZone('Mars/Olympus')).toBe(false);
    expect(isTimeZone('')).toBe(false);
    // An offset string means opposite things in Intl and in Postgres.
    expect(isTimeZone('+03:00')).toBe(false);
    expect(isTimeZone(undefined)).toBe(false);
    expect(isTimeZone(42)).toBe(false);
  });

  it('falls back to Oslo for an empty or unknown zone', () => {
    expect(resolveTimeZone('Asia/Dubai')).toBe('Asia/Dubai');
    expect(resolveTimeZone('')).toBe(OSLO_ZONE);
    expect(resolveTimeZone('Mars/Olympus')).toBe(OSLO_ZONE);
    expect(resolveTimeZone(null)).toBe(OSLO_ZONE);
  });
});

describe('teeOffZoneSuffix (#3099)', () => {
  it('is empty for Norway and «lokal tid» elsewhere', () => {
    expect(teeOffZoneSuffix(OSLO_ZONE, 'no')).toBe('');
    expect(teeOffZoneSuffix(null, 'no')).toBe('');
    expect(teeOffZoneSuffix('Asia/Dubai', 'no')).toBe(' lokal tid');
    expect(teeOffZoneSuffix('Asia/Dubai', 'en')).toBe(' local time');
  });
});

describe('zoneOffsetLabel (#3099)', () => {
  const winter = '2026-12-20T06:00:00.000Z';

  it('says «Norsk tid» for Oslo', () => {
    expect(zoneOffsetLabel(OSLO_ZONE, winter, 'no')).toBe('Norsk tid');
    expect(zoneOffsetLabel(OSLO_ZONE, winter, 'en')).toBe('Norwegian time');
  });

  it('counts the hours ahead of or behind Norway on the tee-off day', () => {
    expect(zoneOffsetLabel('Asia/Dubai', winter, 'no')).toBe('Telefonens tid, 3 timer foran norsk tid');
    expect(zoneOffsetLabel('America/Los_Angeles', winter, 'no')).toBe(
      'Telefonens tid, 9 timer etter norsk tid',
    );
    expect(zoneOffsetLabel('Asia/Kolkata', winter, 'no')).toBe('Telefonens tid, 4,5 timer foran norsk tid');
    expect(zoneOffsetLabel('Europe/London', winter, 'no')).toBe('Telefonens tid, 1 time etter norsk tid');
    expect(zoneOffsetLabel('Asia/Dubai', winter, 'en')).toBe(
      "Your phone's time, 3 hours ahead of Norwegian time",
    );
    expect(zoneOffsetLabel('Europe/London', winter, 'en')).toBe(
      "Your phone's time, 1 hour behind Norwegian time",
    );
  });

  it('uses the summer offset for a summer tee-off', () => {
    // Dubai has no summer time, Norway does: 2 hours ahead in June.
    expect(zoneOffsetLabel('Asia/Dubai', '2026-06-20T06:00:00.000Z', 'no')).toBe(
      'Telefonens tid, 2 timer foran norsk tid',
    );
  });

  it('names a stored round\'s clock «Lokal tid», not the viewer\'s phone', () => {
    expect(zoneOffsetLabel('Asia/Dubai', winter, 'no', 'round')).toBe('Lokal tid, 3 timer foran norsk tid');
    expect(zoneOffsetLabel('Asia/Dubai', winter, 'en', 'round')).toBe(
      'Local time, 3 hours ahead of Norwegian time',
    );
    expect(zoneOffsetLabel(OSLO_ZONE, winter, 'no', 'round')).toBe('Norsk tid');
  });

  it('says the time is the same for another zone on Norway’s clock', () => {
    expect(zoneOffsetLabel('Europe/Berlin', winter, 'no')).toBe('Telefonens tid, samme som norsk tid');
    expect(zoneOffsetLabel('Europe/Berlin', winter, 'en')).toBe("Your phone's time, same as Norwegian time");
  });
});
