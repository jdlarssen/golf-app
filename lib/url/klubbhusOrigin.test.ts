import { describe, expect, it } from 'vitest';
import { klubbhusBackHref, klubbhusOrigin, withKlubbhusOrigin } from './klubbhusOrigin';

describe('withKlubbhusOrigin', () => {
  it.each<[string, string]>([
    ['/spillformater', '/spillformater?kilde=klubbhuset'],
    ['/klubber/club-1', '/klubber/club-1?kilde=klubbhuset'],
    ['/opprett-bane?status=created', '/opprett-bane?status=created&kilde=klubbhuset'],
  ])('%s → %s', (href, expected) => {
    expect(withKlubbhusOrigin(href)).toBe(expected);
  });

  // #2495: the Baner list under the tab is an origin of its own.
  it.each<[string, string]>([
    ['/baner/stiklestad-golfbane', '/baner/stiklestad-golfbane?kilde=baner'],
    ['/opprett-bane?status=created', '/opprett-bane?status=created&kilde=baner'],
  ])('%s from the Baner list → %s', (href, expected) => {
    expect(withKlubbhusOrigin(href, 'baner')).toBe(expected);
  });
});

describe('klubbhusOrigin', () => {
  it.each<[string | string[] | undefined, 'klubbhuset' | 'baner' | null]>([
    ['klubbhuset', 'klubbhuset'],
    ['baner', 'baner'],
    [['baner', 'klubbhuset'], 'baner'],
    [undefined, null],
    ['constructor', null],
    ['hjem', null],
    [[], null],
  ])('%o → %s', (raw, expected) => {
    expect(klubbhusOrigin(raw)).toBe(expected);
  });
});

describe('klubbhusBackHref', () => {
  it.each<[string | string[] | undefined, string]>([
    ['klubbhuset', '/admin'],
    [['klubbhuset'], '/admin'],
    ['baner', '/klubbhuset/baner'],
    [['baner'], '/klubbhuset/baner'],
    [undefined, '/klubber'],
    ['hjem', '/klubber'],
    ['constructor', '/klubber'],
    [[], '/klubber'],
  ])('%o → %s', (raw, expected) => {
    expect(klubbhusBackHref(raw, '/klubber')).toBe(expected);
  });
});
