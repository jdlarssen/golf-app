import { describe, expect, it } from 'vitest';
import { anyHolesLeft, leagueFinishGap } from './finishGaps';

const AT = '2026-12-26T12:00:00Z';
type Card = {
  user_id: string;
  submitted_at: string | null;
  approved_at: string | null;
  withdrawn_at: string | null;
};
const card = (id: string, over: Partial<Card> = {}): Card => ({
  user_id: id,
  submitted_at: null,
  approved_at: null,
  withdrawn_at: null,
  ...over,
});
const jon = card('jon', { submitted_at: AT });
const even = card('even');

describe('leagueFinishGap: what finishing a league flight costs', () => {
  const kari = card('kari', { submitted_at: AT });

  it.each<[string, Card[], boolean, string[], string[]]>([
    ['one of two delivered: neither counts', [jon, even], false, ['even'], ['jon']],
    ['two of three delivered: only the third is out', [jon, card('kari', { submitted_at: AT }), even], false, ['even'], []],
    ['all delivered', [jon, card('kari', { submitted_at: AT })], false, [], []],
    ['the other one withdrew: nobody is missing, and the card is alone', [jon, card('even', { withdrawn_at: AT })], false, [], ['jon']],
    ['nobody delivered', [even], false, ['even'], []],
    ['a simulator league needs one card', [card('jon', { submitted_at: AT, approved_at: AT }), even], true, ['even'], []],
  ])('%s', (_name, players, isSimulator, notDelivered, tooFew) => {
    const gap = leagueFinishGap(players, isSimulator);
    expect({
      notDelivered: gap.notDelivered.map((p) => p.user_id),
      tooFew: gap.tooFew.map((p) => p.user_id),
    }).toEqual({ notDelivered, tooFew });
  });

  it.each<[string, Card[], string[], [string[], string[], string[]]]>([
    ['both delivered, one lacks a hole', [jon, kari], ['kari'], [[], ['kari'], []]],
    ['the only card lacks a hole: named once', [kari, even], ['kari'], [['even'], ['kari'], []]],
    ['reopened since the numbers were read', [jon, even], ['even'], [['even'], [], ['jon']]],
    ['withdrawn since the numbers were read', [jon, kari, card('per', { submitted_at: AT, withdrawn_at: AT })], ['per'], [[], [], []]],
  ])('%s', (_name, players, short, expected) => {
    const gap = leagueFinishGap(players, false, short);
    const ids = (list: Card[]) => list.map((p) => p.user_id);
    expect([ids(gap.notDelivered), ids(gap.shortCards), ids(gap.tooFew)]).toEqual(expected);
  });
});

describe('anyHolesLeft', () => {
  it.each([
    ['13 of 18', { total: 18, byUser: { even: 13 } }, ['even'], true],
    ['all nine holes of a nine-hole round', { total: 9, byUser: { even: 9 } }, ['even'], false],
    ['the one who lacks holes has delivered since', { total: 18, byUser: { even: 13 } }, ['jon'], false],
    ['the read failed', null, ['even'], false],
  ])('%s', (_name, holes, userIds, expected) => {
    expect(anyHolesLeft(holes, userIds)).toBe(expected);
  });
});
