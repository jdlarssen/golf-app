import { describe, expect, it } from 'vitest';
import { anyHolesLeft, leagueFinishGap } from './finishGaps';

const AT = '2026-12-26T12:00:00Z';
type Card = {
  id: string;
  submitted_at: string | null;
  approved_at: string | null;
  withdrawn_at: string | null;
};
const card = (id: string, over: Partial<Card> = {}): Card => ({
  id,
  submitted_at: null,
  approved_at: null,
  withdrawn_at: null,
  ...over,
});
const jon = card('jon', { submitted_at: AT });
const even = card('even');

describe('leagueFinishGap: what finishing a league flight costs', () => {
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
      notDelivered: gap.notDelivered.map((p) => p.id),
      tooFew: gap.tooFew.map((p) => p.id),
    }).toEqual({ notDelivered, tooFew });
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
