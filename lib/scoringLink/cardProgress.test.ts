import { expect, it } from 'vitest';
import { missingHoles, redoHoles, totalStrokes } from './cardProgress';
import { withLink } from './storedLink';
import type { LinkCard, LinkPlayer } from './types';

/** Type A (#3174): a team hole is done with one stroke, and it is in both sums. */

const stroke = (strokes: number) => ({ strokes, at: '2027-05-08T10:00:00.000Z' });
const player = (id: string, strokes: Record<number, number>, delivered = false): LinkPlayer => ({
  id,
  name: id,
  isGuest: false,
  delivered,
  pars: Array(18).fill(4),
  strokes: Object.fromEntries(Object.entries(strokes).map(([hole, n]) => [hole, stroke(n)])),
});
const own = (value: number) => Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i + 10, value]));
const team = (value: number) => Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i + 1, value]));

const card = (over: Partial<LinkCard> = {}): LinkCard => ({
  id: 'card',
  cupName: 'Vårcupen',
  group: null,
  teeOffAt: null,
  timezone: 'Europe/Oslo',
  strokeIndexes: Array(18).fill(1),
  players: [
    player('aksel', { ...team(5), ...own(4) }),
    player('selma', own(6)),
    player('even', { ...team(4), ...own(5) }),
    player('tuva', own(5)),
  ],
  teams: [
    { name: 'Furu', ownerId: 'aksel', playerIds: ['selma', 'aksel'] },
    { name: 'Gran', ownerId: 'even', playerIds: ['even', 'tuva'] },
  ],
  holeGames: Array.from({ length: 18 }, (_, i) => (i < 9 ? ['greensome' as const] : ['singles' as const])),
  ...over,
});
const stored = (value: LinkCard) => withLink(null, { state: 'active', card: value });

it('a team hole needs one stroke per team', () => {
  expect(missingHoles(stored(card()))).toEqual([]);
  const players = card().players.map((p) => (p.id === 'even' ? player('even', own(5)) : p));
  expect(missingHoles(stored(card({ players })))).toEqual([
    1, 2, 3, 4, 5, 6, 7, 8, 9,
  ]);
});

it('the team strokes are in the sum of both', () => {
  const value = stored(card());
  expect(['aksel', 'selma', 'even', 'tuva'].map((id) => totalStrokes(value, id))).toEqual([81, 99, 81, 81]);
});

it('a card kept on the phone from before team ball has one row per player', () => {
  const old = stored(card({ teams: undefined, holeGames: undefined }));
  expect(missingHoles(old)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(totalStrokes(old, 'selma')).toBe(54);
});

it('a team hole without a stroke is missing until the whole team has delivered', () => {
  const delivered = (...ids: string[]) =>
    missingHoles(
      stored(
        card({
          players: card().players.map((p) =>
            p.id === 'even' ? player('even', own(5), ids.includes('even')) : { ...p, delivered: ids.includes(p.id) },
          ),
        }),
      ),
    );
  expect(delivered('tuva')).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(delivered('even', 'tuva')).toEqual([]);
});

it('an own-ball hole is missing only for a player who has not delivered', () => {
  const players = card().players.map((p) => (p.id === 'tuva' ? player('tuva', {}, true) : p));
  expect(missingHoles(stored(card({ players })))).toEqual([]);
});

it.each([
  ['nobody has delivered', false, [1]],
  ['Tuva has delivered: the row is locked', true, []],
])('a team hole to enter again: %s', (_name, delivered, holes) => {
  const players = [player('aksel', team(5)), player('selma', {}), player('even', {}), player('tuva', {}, delivered)];
  expect(redoHoles({ ...stored(card({ players })), redo: [1] })).toEqual(holes);
});

it('without a card there is no hole to enter again', () => {
  expect(redoHoles({ ...withLink(null, { state: 'finished' }), redo: [1] })).toEqual([]);
});
