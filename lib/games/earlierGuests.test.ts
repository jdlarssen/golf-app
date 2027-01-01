import { describe, expect, it } from 'vitest';
import { EARLIER_GUESTS_MAX, guestsToOffer, isUnchangedGuest, pickEarlierGuests } from './earlierGuests';

/** Type A (#3174): which guests the form offers, and when one is used again. */

const guest = (id: string, name: string, places: [round: string, day: number][] = [['r1', 1]], hcpIndex = 18.4) => ({
  id,
  name,
  hcpIndex,
  tee: 'M' as const,
  places: places.map(([round, day]) => ({ id: round, at: `2026-06-${String(day).padStart(2, '0')}T08:00:00Z` })),
});
const ids = (list: { id: string }[]) => list.map(({ id }) => id).join(' ');

describe('pickEarlierGuests', () => {
  it.each([
    ['newest round first, not newest guest', [guest('a', 'Per', [['r1', 1], ['r3', 9]]), guest('b', 'Kari', [['r2', 5]])], 'a b'],
    ['never in a round: left out', [guest('a', 'Per', []), guest('b', 'Kari')], 'b'],
    ['same name in two rounds: the newest', [guest('old', 'Per'), guest('new', 'per ', [['r2', 2]])], 'new'],
    ['same name in one round: two people', [guest('a', 'Per'), guest('b', 'Per')], 'a b'],
    [
      'two people, and one got a new handicap: still two',
      [guest('a', 'Per'), guest('b', 'Per', [['r1', 1], ['r2', 2]]), guest('a2', 'Per', [['r3', 3]])],
      'a2 b',
    ],
  ])('%s', (_what, list, expected) => {
    expect(ids(pickEarlierGuests(list))).toBe(expected);
  });

  it('gives only the fields the form shows', () => {
    expect(pickEarlierGuests([guest('a', 'Per')])).toEqual([{ id: 'a', name: 'Per', hcpIndex: 18.4, tee: 'M' }]);
  });
});

describe('guestsToOffer', () => {
  const list = [guest('per', 'Per'), guest('kari', 'Kari'), guest('ola1', 'Ola'), guest('ola2', 'Ola')];
  it.each([
    ['nobody in the round', [], 'per kari ola1 ola2'],
    ['the guest is in the round', [{ id: 'per', name: 'Per' }], 'kari ola1 ola2'],
    ['the guest is there with an older handicap', [{ id: 'per-old', name: 'Per' }], 'kari ola1 ola2'],
    ['one of two with the same name', [{ id: 'ola1', name: 'Ola' }], 'per kari ola2'],
    ['one of two, with an older handicap', [{ id: 'ola-old', name: 'Ola' }], 'per kari ola1'],
    ['the same one counted twice', [{ id: 'ola1', name: 'Ola' }, { id: 'ola1', name: 'Ola' }], 'per kari ola2'],
    ['a player without a name', [{ id: 'x', name: null }], 'per kari ola1 ola2'],
  ])('%s', (_what, inRound, expected) => {
    expect(ids(guestsToOffer(list, inRound))).toBe(expected);
  });

  it('at most 12, and those already in the round do not count', () => {
    const many = pickEarlierGuests(Array.from({ length: 16 }, (_, i) => guest(`g${i}`, `Gjest ${i}`, [[`r${i}`, i + 1]])));
    expect(guestsToOffer(many, [])).toEqual(many.slice(0, EARLIER_GUESTS_MAX));
    expect(ids(guestsToOffer(many, many.slice(0, 12)))).toBe('g3 g2 g1 g0');
    expect(guestsToOffer(many, [], Infinity)).toEqual(many);
  });
});

describe('isUnchangedGuest', () => {
  const plus = { name: 'Per', hcpIndex: -2, tee: 'M' as const };
  it.each([
    ['the same', { name: ' Per ', hcp: '+2,0', tee: 'M' }, true],
    ['another name', { name: 'Pål', hcp: '+2', tee: 'M' }, false],
    ['another handicap', { name: 'Per', hcp: '2', tee: 'M' }, false],
    ['another tee', { name: 'Per', hcp: '+2', tee: 'D' }, false],
    ['no handicap', { name: 'Per', hcp: '', tee: 'M' }, false],
  ])('%s: %s', (_what, raw, expected) => {
    expect(isUnchangedGuest(plus, raw)).toBe(expected);
  });
});
