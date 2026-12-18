// Force a non-Oslo host TZ: Vercel runs UTC, and the card must still show the
// Oslo wall clock (#2270 — 09:20 read as 07:20 on the server).
process.env.TZ = 'UTC';

import { describe, expect, it } from 'vitest';
import { invitationWhen } from './invitationCard';

describe('invitationWhen (#2266)', () => {
  it('summer time: 07:20Z is 09:20 on the Oslo Saturday', () => {
    expect(invitationWhen('2026-10-03T07:20:00Z', 'no')).toEqual({
      weekday: 'lørdag',
      date: '3. okt',
      time: '09:20',
    });
  });

  it('winter time: 08:20Z is 09:20 on the Oslo Saturday', () => {
    expect(invitationWhen('2026-11-14T08:20:00Z', 'no')).toEqual({
      weekday: 'lørdag',
      date: '14. nov',
      time: '09:20',
    });
  });

  it('the Oslo date wins when UTC is still the day before', () => {
    expect(invitationWhen('2026-10-03T22:30:00Z', 'no')).toEqual({
      weekday: 'søndag',
      date: '4. okt',
      time: '00:30',
    });
  });

  it('English gives an English weekday', () => {
    expect(invitationWhen('2026-10-03T07:20:00Z', 'en')).toEqual({
      weekday: 'Saturday',
      date: '3 Oct',
      time: '09:20',
    });
  });

  it('a Dubai round shows its own clock and says «lokal tid» (#3099)', () => {
    // 06:00Z is 10:00 in Dubai (UTC+4) and 07:00 in Oslo.
    expect(invitationWhen('2026-12-20T06:00:00Z', 'no', 'Asia/Dubai')).toEqual({
      weekday: 'søndag',
      date: '20. des',
      time: '10:00',
      zoneSuffix: ' lokal tid',
    });
    expect(invitationWhen('2026-12-20T06:00:00Z', 'en', 'Asia/Dubai')?.zoneSuffix).toBe(
      ' local time',
    );
  });

  it('the round\'s date wins when Oslo is still the day before (#3099)', () => {
    // 21:30Z on the 19th is 01:30 on the 20th in Dubai, 22:30 on the 19th in Oslo.
    expect(invitationWhen('2026-12-19T21:30:00Z', 'no', 'Asia/Dubai')).toMatchObject({
      date: '20. des',
      time: '01:30',
    });
  });

  it('an explicit Oslo zone gives the same card as no zone', () => {
    expect(invitationWhen('2026-10-03T07:20:00Z', 'no', 'Europe/Oslo')).toEqual(
      invitationWhen('2026-10-03T07:20:00Z', 'no'),
    );
  });

  it('no tee-off or an unparseable one gives null', () => {
    expect(invitationWhen(null, 'no')).toBeNull();
    expect(invitationWhen('not-a-date', 'no')).toBeNull();
  });
});
