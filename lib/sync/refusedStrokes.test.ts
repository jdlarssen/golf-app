import { describe, expect, it } from 'vitest';
import type { LocalScore, SyncQueueItem } from './db';
import { peopleForViewer, refusedItems, refusedPlayers } from './refusedStrokes';

const RLS = 'new row violates row-level security policy for table "scores"';

function item(scoreId: string, over: Partial<SyncQueueItem> = {}): SyncQueueItem {
  return { id: scoreId, scoreId, attemptCount: 1, lastError: RLS, createdAt: '2026-12-26T10:00:00.000Z', ...over };
}
function score(id: string, strokes: number | null, putts: number | null = null): LocalScore {
  const [gameId, userId, hole] = id.split(':');
  return {
    id, gameId, userId, holeNumber: Number(hole), strokes, putts,
    enteredBy: 'me', clientUpdatedAt: '2026-12-26T10:00:00.000Z', serverUpdatedAt: null,
  };
}
const scope = { gameId: 'g1', viewerId: 'me' };
const ids = (items: SyncQueueItem[]) => items.map((i) => i.id);

describe('refusedItems', () => {
  it('one refused stroke takes in the rest of that card, not another player’s', () => {
    const queue = [
      item('g1:ola:4'),
      item('g1:ola:5', { lastError: 'Load failed' }),
      item('g1:ola:6', { lastError: null, attemptCount: 0 }),
      item('g1:kari:4', { lastError: 'Load failed' }),
    ];
    expect(ids(refusedItems(queue, scope))).toEqual(['g1:ola:4', 'g1:ola:5', 'g1:ola:6']);
  });

  it('leaves out my own card, other rounds, quarantined items and other errors', () => {
    const queue = [
      item('g1:me:4'),
      item('g2:ola:4'),
      item('g1:ola:7', { abandonedAt: '2026-12-26T10:05:00.000Z' }),
      item('g1:nina:4', { lastError: 'permission denied for table scores' }),
    ];
    expect(refusedItems(queue, scope)).toEqual([]);
  });

  it('leaves out a card that is locked, and everything when nobody is signed in', () => {
    const people = [{ userId: 'ola', name: 'Ola', locked: true }];
    expect(refusedItems([item('g1:ola:4')], { ...scope, people })).toEqual([]);
    expect(refusedItems([item('g1:ola:4')], { ...scope, viewerId: null })).toEqual([]);
    // Not in the round any more: still refused, and the card is not known to be locked.
    expect(ids(refusedItems([item('g1:nina:4')], { ...scope, people }))).toEqual(['g1:nina:4']);
  });
});

describe('refusedPlayers', () => {
  it('groups by player, holes in order, all nine of them', () => {
    const holes = [9, 1, 8, 2, 7, 3, 6, 4, 5];
    const refused = [...holes.map((h) => item(`g1:ola:${h}`)), item('g1:kari:2')];
    const scores = [...holes.map((h) => score(`g1:ola:${h}`, h)), score('g1:kari:2', null, 2)];
    const [ola, kari] = refusedPlayers(refused, scores);
    expect(ola.strokes.map((s) => [s.holeNumber, s.strokes])).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map((h) => [h, h]));
    expect(kari).toEqual({ userId: 'kari', strokes: [{ holeNumber: 2, strokes: null, putts: 2 }] });
  });

  it('skips an item without a local row', () => {
    expect(refusedPlayers([item('g1:ola:4')], [])).toEqual([]);
  });
});

describe('peopleForViewer', () => {
  const game = { status: 'active', created_by: 'org' };
  const players = [{ user_id: 'me', users: { name: 'Kari Nord', nickname: null }, submitted_at: null, withdrawn_at: null }];

  it.each(['me', 'org'])('%s gets the names', (viewer) => {
    expect(peopleForViewer({ game, players }, viewer)).toEqual([{ userId: 'me', name: 'Kari', locked: false }]);
  });

  it.each([
    ['someone outside the game', game, 'stranger'],
    ['nobody signed in', game, null],
    ['a game that has not started', { ...game, status: 'draft' }, 'me'],
  ])('%s gets none', (_label, g, viewer) => {
    expect(peopleForViewer({ game: g, players }, viewer)).toEqual([]);
  });
});
