import { describe, expect, it } from 'vitest';
import { startsAt } from './startsAt';
import { linkKeyFromHash, linkKeyFromHeader } from './linkKey';

describe('startsAt', () => {
  it.each([
    ['2027-05-08T08:00:00Z', 'Europe/Oslo', 'no', { day: 'lørdag 8. mai', time: '10.00' }],
    ['2027-05-08T08:00:00Z', 'Europe/Oslo', 'en', { day: 'Saturday 8 May', time: '10:00' }],
    ['2027-01-02T23:30:00Z', 'Europe/Oslo', 'no', { day: 'søndag 3. januar', time: '00.30' }],
    ['2027-05-08T08:00:00Z', 'Europe/Madrid', 'no', { day: 'lørdag 8. mai', time: '10.00 lokal tid' }],
    [null, 'Europe/Oslo', 'no', null],
  ])('%s in %s, %s', (iso, zone, locale, expected) => {
    expect(startsAt(iso, zone, locale)).toEqual(expected);
  });
});

describe('the key in the address and in the header', () => {
  const key = 'Ab_-'.repeat(7).slice(0, 27);
  it.each([
    [`#${key}`, key],
    ['', null],
    ['#', null],
    [`#${key}x`, null],
    [`#${key.slice(1)}`, null],
    [`#${key.slice(1)}.`, null],
  ])('hash %s', (hash, expected) => expect(linkKeyFromHash(hash)).toBe(expected));

  it.each([
    [`Bearer ${key}`, key],
    [key, null],
    ['Bearer ', null],
    [`Bearer ${key} ${key}`, null],
    [null, null],
  ])('header %s', (header, expected) => expect(linkKeyFromHeader(header)).toBe(expected));
});
