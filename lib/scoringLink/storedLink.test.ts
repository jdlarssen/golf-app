import { beforeEach, describe, expect, it } from 'vitest';
import { missingHoles, redoHoles, totalStrokes } from './cardProgress';
import {
  readStoredLink,
  replacedStrokes,
  strokeOn,
  takeOverFromOldLinks,
  withAnswer,
  withoutNotice,
  withLink,
  withStroke,
  withWaitingFrom,
  writeStoredLink,
} from './storedLink';
import type { LinkState, StrokeOutcome } from './types';

/** Type A (#3174): the queue on the phone. A stroke must never leave it unanswered. */

const T0 = Date.parse('2026-05-08T10:00:00.000Z');
const iso = (offsetMs: number) => new Date(T0 + offsetMs).toISOString();

function active(strokes: Record<number, { strokes: number; at: string }> = {}): LinkState {
  return {
    state: 'active',
    card: {
      id: 'card-1',
      cupName: 'Vårcupen',
      group: 'Gruppe 1',
      teeOffAt: null,
      timezone: 'Europe/Oslo',
      strokeIndexes: Array(18).fill(1),
      players: [
        { id: 'even', name: 'Even', isGuest: true, delivered: false, pars: Array(18).fill(4), strokes },
        { id: 'selma', name: 'Selma', isGuest: false, delivered: true, pars: Array(18).fill(4), strokes: {} },
      ],
    },
  };
}

const stroke = (strokes: number, hole = 1) => ({ playerId: 'even', hole, strokes });

describe('withStroke', () => {
  it('keeps one entry per player and hole: the last tap', () => {
    const stored = withStroke(withStroke(withLink(null, active()), stroke(4), T0), stroke(5), T0 + 100);
    expect(stored.waiting).toEqual([{ ...stroke(5), at: iso(100) }]);
    expect(strokeOn(stored, 'even', 1)?.strokes).toBe(5);
  });

  it('is stamped after the stroke it replaces, also on a phone with a slow clock', () => {
    const server = active({ 1: { strokes: 4, at: iso(60_000) } });
    const stored = withStroke(withLink(null, server), stroke(5), T0);
    expect(stored.waiting[0]!.at).toBe(iso(60_001));
  });
});

describe('withAnswer', () => {
  const sentFrom = withStroke(withLink(null, active()), stroke(5), T0);
  const answer = (outcome: StrokeOutcome, link: LinkState = active()) => ({
    outcomes: [{ playerId: 'even', hole: 1, outcome }],
    link,
  });

  it.each<[StrokeOutcome, { waiting: number; notSaved: number }]>([
    ['saved', { waiting: 0, notSaved: 0 }],
    ['newer_exists', { waiting: 0, notSaved: 0 }],
    ['locked', { waiting: 0, notSaved: 1 }],
    // Not a locked card: the hole is to be entered again.
    ['not_in_group', { waiting: 0, notSaved: 0 }],
    ['bad_hole', { waiting: 0, notSaved: 1 }],
    ['not_started', { waiting: 1, notSaved: 0 }],
    ['finished', { waiting: 1, notSaved: 0 }],
    ['link_off', { waiting: 1, notSaved: 0 }],
  ])('%s', (outcome, expected) => {
    const after = withAnswer(sentFrom, sentFrom.waiting, answer(outcome));
    expect({ waiting: after.waiting.length, notSaved: after.notSaved }).toEqual(expected);
  });

  it('keeps a stroke that was changed while the call was out', () => {
    const changed = withStroke(sentFrom, stroke(6), T0 + 500);
    const after = withAnswer(changed, sentFrom.waiting, answer('saved'));
    expect(after.waiting).toEqual([{ ...stroke(6), at: iso(500) }]);
  });

  it('keeps a stroke the server did not answer', () => {
    const after = withAnswer(sentFrom, sentFrom.waiting, { outcomes: [], link: active() });
    expect(after.waiting).toHaveLength(1);
  });
});

describe('the entry in localStorage', () => {
  beforeEach(() => window.localStorage.clear());

  it('survives a reload', () => {
    const stored = withStroke(withLink(null, active()), stroke(5), T0);
    writeStoredLink(window.localStorage, 'key', stored);
    expect(readStoredLink(window.localStorage, 'key')).toEqual(stored);
  });

  it('reads damaged text as nothing', () => {
    window.localStorage.setItem('torny-foring:key', '{');
    expect(readStoredLink(window.localStorage, 'key')).toBeNull();
  });

  it('a new link for the same card takes over the strokes that waited under the old one', () => {
    const old = withLink(withStroke(withLink(null, active()), stroke(5), T0), { state: 'link_off' });
    writeStoredLink(window.localStorage, 'old', old);
    const otherCard = active();
    if (otherCard.state === 'active') otherCard.card.id = 'card-2';
    writeStoredLink(window.localStorage, 'other', withStroke(withLink(null, otherCard), stroke(9), T0));

    const save = (next: typeof old) => {
      writeStoredLink(window.localStorage, 'new', next);
      return true;
    };
    const taken = takeOverFromOldLinks(window.localStorage, 'new', withLink(null, active()), save);

    expect(taken.waiting).toEqual(old.waiting);
    expect(readStoredLink(window.localStorage, 'new')).toEqual(taken);
    expect(readStoredLink(window.localStorage, 'old')).toBeNull();
    expect(readStoredLink(window.localStorage, 'other')).not.toBeNull();
  });
});

describe('the organiser saves the round again while strokes wait', () => {
  /** The same four, on a card where holes 1 and 2 are one ball per team, or not. */
  const card = (id: string, teamBall: boolean): LinkState => {
    const link = active();
    if (link.state !== 'active') return link;
    const holeGames = Array.from({ length: 18 }, (_, i) => [teamBall && i < 2 ? ('foursomes' as const) : ('singles' as const)]);
    return { state: 'active', card: { ...link.card, id, holeGames, teams: [{ name: 'Furu', ownerId: 'even', playerIds: ['even', 'selma'] }] } };
  };
  const waiting = [2, 1, 9].reduce((stored, hole, i) => withStroke(stored, stroke(5, hole), T0 + i), withLink(null, card('card-1', true)));

  it('a hole that is played otherwise now: its strokes are not sent, and the group has to enter it again', () => {
    const next = withLink(waiting, card('card-2', false));
    expect(next.waiting.map((entry) => entry.hole)).toEqual([9]);
    expect(redoHoles(next)).toEqual([1, 2]);
    // Said until nobody lacks a number on the hole, whichever phone it comes from.
    const one = withStroke(withLink(next, card('card-2', false)), stroke(4, 1), T0 + 9);
    expect(redoHoles(one)).toEqual([2]);
    expect(one.waiting.map((entry) => entry.hole)).toEqual([9, 1]);
    const other = card('card-2', false);
    if (other.state === 'active') other.card.players[0]!.strokes = { 2: { strokes: 5, at: iso(0) } };
    expect(redoHoles(withLink(one, other))).toEqual([]);
  });

  it('says nothing about the holes once the card is delivered', () => {
    const delivered = card('card-2', false);
    if (delivered.state === 'active') delivered.card.players[0]!.delivered = true;
    expect(redoHoles(withLink(waiting, delivered))).toEqual([]);
  });

  it('the same balls on the new card: every stroke is sent', () => {
    const next = withLink(waiting, card('card-2', true));
    expect(next.waiting).toHaveLength(3);
    expect(next.redo ?? []).toEqual([]);
  });

  it('the old card is not on the phone any more: nothing says how the strokes were entered', () => {
    expect(withLink(withLink(waiting, { state: 'link_off' }), card('card-2', true)).redo).toEqual([1, 2, 9]);
    expect(withLink(withLink(waiting, { state: 'link_off' }), card('card-1', true)).waiting).toHaveLength(3);
  });
});

describe('the organiser swaps a player while strokes wait', () => {
  /** The card keeps its id. Only the first player is another one. */
  const swapped = (): LinkState => {
    const link = active();
    if (link.state !== 'active') return link;
    const [even, selma] = link.card.players;
    return { state: 'active', card: { ...link.card, players: [{ ...even!, id: 'jon' }, { ...selma!, delivered: false }] } };
  };
  const both = withStroke(
    withStroke(withLink(null, active()), stroke(5), T0),
    { playerId: 'selma', hole: 1, strokes: 4 },
    T0 + 1,
  );

  it('the strokes of the one who went out are not sent, and the others are', () => {
    const next = withLink(both, swapped());
    expect(next.waiting.map((entry) => entry.playerId)).toEqual(['selma']);
    expect(redoHoles(next)).toEqual([1]);
  });

  // `locked`: they are out of the round, and not on the card the answer has.
  it.each(['not_in_group', 'locked'] as const)('the server answers %s first: the hole is to be entered again, and no card is locked', (outcome) => {
    const next = withAnswer(both, both.waiting, {
      outcomes: [
        { playerId: 'even', hole: 1, outcome },
        { playerId: 'selma', hole: 1, outcome: 'saved' },
      ],
      link: swapped(),
    });
    expect(next).toMatchObject({ waiting: [], notSaved: 0 });
    expect(redoHoles(next)).toEqual([1]);
  });
});

it('takes no stroke over when the server has one as new', () => {
  const own = withLink(null, active({ 4: { strokes: 6, at: iso(1000) } }));
  const entry = (at: number) => [{ playerId: 'even', hole: 4, strokes: 5, at: iso(at) }];
  expect(withWaitingFrom(own, entry(1000)).waiting).toEqual([]);
  expect(withWaitingFrom(own, entry(1001)).waiting).toHaveLength(1);
});

describe('missingHoles and totalStrokes', () => {
  it('count what waits, and leave out a card that is delivered', () => {
    const all = Object.fromEntries(
      Array.from({ length: 17 }, (_, i) => [i + 1, { strokes: 4, at: iso(0) }]),
    );
    const before = withLink(null, active(all));
    expect(missingHoles(before)).toEqual([18]);
    const after = withStroke(before, stroke(5, 18), T0);
    expect(missingHoles(after)).toEqual([]);
    expect(totalStrokes(after, 'even')).toBe(73);
  });
});

describe('what the phone tells about its own numbers', () => {
  beforeEach(() => window.localStorage.clear());
  const enter = (stored: ReturnType<typeof withLink>, hole: number, strokes: number, at = 0) =>
    withStroke(stored, { playerId: 'even', hole, strokes }, T0 + at);
  const answered = (stored: ReturnType<typeof withLink>, outcome: StrokeOutcome, link: LinkState) =>
    withAnswer(stored, stored.waiting, {
      outcomes: stored.waiting.map(({ playerId, hole }) => ({ playerId, hole, outcome })),
      link,
    });
  const told = (stored: ReturnType<typeof withLink>) =>
    replacedStrokes(stored).map(({ name, hole, strokes, now }) => ({ name, hole, strokes, now }));
  const five = enter(withLink(null, active()), 6, 5);

  it('a refused stroke is remembered with player, hole and number until somebody closes the notice', () => {
    const refused = answered(five, 'locked', active());
    const later = enter(refused, 18, 4);
    expect(later).toMatchObject({ notSaved: 1, refused: [{ name: 'Even', hole: 6, strokes: 5 }] });
    expect(told(later)).toEqual([]);
    expect(withoutNotice(later, 'refused')).toMatchObject({ notSaved: 0, refused: [], waiting: [{ hole: 18 }] });
  });

  describe('a refused stroke is told once, and only while it is true', () => {
    it('is gone when the hole is entered again; the other hole stays', () => {
      const both = answered(enter(five, 7, 3), 'locked', active());
      const again = enter(both, 6, 4, 20);
      expect(again).toMatchObject({ notSaved: 1, refused: [{ hole: 7 }] });
    });

    it('keeps the count from a card stored before the strokes were remembered', () => {
      expect(enter({ ...five, notSaved: 2, refused: undefined }, 6, 4, 20)).toMatchObject({ notSaved: 2, refused: [] });
    });

    it('changed while the call was out: only the newest number, once it is refused too', () => {
      const changed = enter(five, 6, 6, 20);
      const first = withAnswer(changed, five.waiting, {
        outcomes: [{ playerId: 'even', hole: 6, outcome: 'locked' }],
        link: active(),
      });
      expect(first).toMatchObject({ notSaved: 0, refused: [], waiting: [{ strokes: 6 }] });
      const second = answered(first, 'locked', active());
      expect(second).toMatchObject({ notSaved: 1, refused: [{ strokes: 6 }] });
      // The older number once more, from another tab.
      const late = { outcomes: [{ playerId: 'even', hole: 6, outcome: 'locked' as const }], link: active() };
      expect(withAnswer(second, five.waiting, late)).toMatchObject({ notSaved: 1, refused: [{ strokes: 6 }] });
    });

    it('the same stroke sent from two tabs counts once', () => {
      const reply = { outcomes: [{ playerId: 'even', hole: 6, outcome: 'locked' as const }], link: active() };
      const twice = withAnswer(withAnswer(five, five.waiting, reply), five.waiting, reply);
      expect(twice).toMatchObject({ notSaved: 1, refused: [{ strokes: 5 }] });
      expect(twice.refused).toHaveLength(1);
    });

    it.each([
      ['has the same number: nothing to tell', active({ 6: { strokes: 5, at: iso(-9) } }), 0],
      ['has another number', active({ 6: { strokes: 4, at: iso(-9) } }), 1],
      ['is not in the answer', { state: 'finished' } as LinkState, 1],
    ])('the card %s', (_name, link, notSaved) => {
      const after = answered(five, 'locked', link);
      expect(after.notSaved).toBe(notSaved);
      expect(after.refused).toHaveLength(notSaved);
    });
  });

  it('a team’s row back with its owner: a number corrected here is not told as changed by somebody else', () => {
    const teamCard = (ownerId: string, strokes = {}): LinkState => {
      const { card } = active() as Extract<LinkState, { state: 'active' }>;
      return {
        state: 'active',
        card: {
          ...card,
          players: card.players.map((player) => ({ ...player, strokes: player.id === ownerId ? strokes : {} })),
          teams: [{ name: 'Furu', ownerId, playerIds: ['even', 'selma'] }],
          holeGames: Array(18).fill(['foursomes']),
        },
      };
    };
    const onSelma = withStroke(withLink(null, teamCard('selma')), { playerId: 'selma', hole: 6, strokes: 5 }, T0);
    const saved = answered(onSelma, 'saved', teamCard('selma', { 6: { strokes: 5, at: iso(0) } }));
    const back = withLink(saved, teamCard('even', { 6: { strokes: 5, at: iso(0) } }));
    expect(back.entered).toHaveLength(1);
    expect(replacedStrokes(enter(back, 6, 4, 20))).toEqual([]);
  });

  it.each<[string, StrokeOutcome, LinkState, { now: number | null }[]]>([
    ['the same number', 'saved', active({ 6: { strokes: 5, at: iso(0) } }), []],
    ['a newer number was there already', 'newer_exists', active({ 6: { strokes: 7, at: iso(9) } }), [{ now: 7 }]],
    ['the hole was emptied', 'newer_exists', active(), [{ now: null }]],
  ])('%s', (_name, outcome, link, expected) => {
    expect(told(answered(five, outcome, link))).toEqual(expected.map(({ now }) => ({ name: 'Even', hole: 6, strokes: 5, now })));
  });

  it('a saved number is replaced later: told until closed, and not when it is entered again here', () => {
    const saved = answered(five, 'saved', active({ 6: { strokes: 5, at: iso(0) } }));
    const changed = withLink(saved, active({ 6: { strokes: 6, at: iso(9) } }));
    expect(told(changed)).toEqual([{ name: 'Even', hole: 6, strokes: 5, now: 6 }]);
    expect(told(withoutNotice(changed, 'replaced'))).toEqual([]);
    expect(told(enter(changed, 6, 5, 20))).toEqual([]);
  });

  it('a number entered on another phone is not ours to tell about', () => {
    const theirs = withLink(withLink(null, active({ 6: { strokes: 5, at: iso(0) } })), active({ 6: { strokes: 6, at: iso(9) } }));
    expect(told(theirs)).toEqual([]);
  });

  it('a card kept in the form from before is read, and its strokes get their names when the round is over', () => {
    const { entered: _entered, refused: _refused, ...before } = five;
    writeStoredLink(window.localStorage, 'old-form', { ...before, notSaved: 2 });
    const over = withLink(readStoredLink(window.localStorage, 'old-form'), { state: 'finished' });
    expect(over).toMatchObject({ notSaved: 2, waiting: [{ hole: 6, strokes: 5 }], entered: [{ name: 'Even', hole: 6 }] });
  });

  it('a new link on the same phone takes over what is told too', () => {
    const old = answered(five, 'locked', active());
    writeStoredLink(window.localStorage, 'old', enter(answered(enter(old, 7, 4), 'saved', active()), 8, 3));
    const next = takeOverFromOldLinks(window.localStorage, 'new', withLink(null, active()), () => true);
    expect(next).toMatchObject({ notSaved: 1, refused: [{ hole: 6 }], waiting: [{ hole: 8 }] });
    expect(told(next)).toEqual([{ name: 'Even', hole: 7, strokes: 4, now: null }]);
  });
});
