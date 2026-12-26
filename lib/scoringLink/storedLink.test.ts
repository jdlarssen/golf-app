import { beforeEach, describe, expect, it } from 'vitest';
import { missingHoles, totalStrokes } from './cardProgress';
import {
  readStoredLink,
  strokeOn,
  takeOverFromOldLinks,
  withAnswer,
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
    ['not_in_group', { waiting: 0, notSaved: 1 }],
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

  // #3174: someone else in the group entered a number later, and theirs counts.
  const HOLE_1 = [{ playerId: 'even', hole: 1 }];
  const theirs = (strokes: number) => active({ 1: { strokes, at: iso(1000) } });
  const lost = withAnswer(sentFrom, sentFrom.waiting, answer('newer_exists', theirs(6)));

  it.each<[string, StrokeOutcome, LinkState, { playerId: string; hole: number }[] | undefined]>([
    ['5 against 6', 'newer_exists', theirs(6), HOLE_1],
    ['5 against 5', 'newer_exists', theirs(5), undefined],
    ['mine was the newest', 'saved', theirs(5), undefined],
    ['no card in the answer', 'newer_exists', { state: 'link_off' }, undefined],
  ])('remembers the hole where a newer, different number won: %s', (_what, outcome, link, expected) => {
    expect(withAnswer(sentFrom, sentFrom.waiting, answer(outcome, link)).replaced).toEqual(expected);
  });

  it('the hole stays through later answers, once, until that player gets a new number there', () => {
    const later = withStroke(withLink(lost, theirs(6)), stroke(4, 2), T0 + 2000);
    const again = withAnswer(withAnswer(later, later.waiting, answer('saved', theirs(6))), sentFrom.waiting, answer('newer_exists', theirs(6)));
    expect(again.replaced).toEqual(HOLE_1);
    expect(withStroke(again, { ...stroke(4), playerId: 'selma' }, T0 + 3000).replaced).toEqual(HOLE_1);
    expect(withStroke(again, stroke(5), T0 + 3000).replaced).toEqual([]);
  });

  it('a number changed again while the call was out is still on its way, not replaced', () => {
    const changed = withStroke(sentFrom, stroke(7), T0 + 500);
    expect(withAnswer(changed, sentFrom.waiting, answer('newer_exists', theirs(6))).replaced).toBeUndefined();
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
