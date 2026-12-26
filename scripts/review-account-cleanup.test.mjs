// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { cleanupLines, deleteOwned, planCleanup, turnOffRareShots } from './review-account-cleanup.mjs';

/**
 * Type A (#3041): which rows the reset of a review account may delete, when it
 * stops, and that «share rare shots» is off afterwards. No database: the reads
 * are tried against staging with `--vis`.
 */

const REVIEW = 'review';
const base = {
  reviewUserId: REVIEW,
  allowedIds: new Set([REVIEW, 'sam', 'guest']),
  demoNames: ['Demo Round', 'Demo League'],
  knownRoundIds: new Set(['demo-league-round']),
  games: [],
  cups: [],
  leagues: [],
  members: [],
};
const game = (id, over = {}) => ({
  id,
  name: `Runde ${id}`,
  created_by: REVIEW,
  tournament_id: null,
  league_round_id: null,
  source_game_id: null,
  ...over,
});
const row = (id, over = {}) => ({ id, name: id, created_by: REVIEW, ...over });
const ids = (rows) => rows.map((r) => r.id);

describe('planCleanup', () => {
  it('takes the rounds, cups and leagues the account made, with the demo player and guests in them', () => {
    const plan = planCleanup({
      ...base,
      games: [game('g1'), game('g2', { tournament_id: 'c1' })],
      cups: [row('c1')],
      leagues: [row('l1')],
      members: [
        { of: 'g1', user_id: REVIEW },
        { of: 'g1', user_id: 'guest' },
        { of: 'c1', user_id: 'sam' },
      ],
    });
    expect(ids(plan.games)).toEqual(['g1', 'g2']);
    expect(ids(plan.cups)).toEqual(['c1']);
    expect(ids(plan.leagues)).toEqual(['l1']);
    expect(plan.stops).toEqual([]);
  });

  it('never takes the demo rounds or the demo league, also when they still stand on the account', () => {
    const plan = planCleanup({
      ...base,
      games: [game('d', { name: 'Demo Round' })],
      leagues: [row('dl', { name: 'Demo League' })],
    });
    expect(plan).toEqual({ games: [], cups: [], leagues: [], stops: [] });
  });

  it.each([
    ['round', { games: [game('x')] }],
    ['cup', { cups: [row('x')] }],
    ['league', { leagues: [row('x')] }],
  ])('stops when somebody else is in the %s', (_kind, rows) => {
    const plan = planCleanup({ ...base, ...rows, members: [{ of: 'x', user_id: 'stranger' }] });
    expect(plan.stops).toEqual([{ id: 'x', reason: 'andre enn kontrolløren, demo-spilleren og gjester er med' }]);
  });

  it('stops on a match somebody else made in the cup of the account', () => {
    const plan = planCleanup({
      ...base,
      cups: [row('c1')],
      games: [game('g1', { created_by: 'stranger', tournament_id: 'c1' })],
    });
    expect(plan.stops).toEqual([{ id: 'g1', reason: 'laget av en annen enn kontrolløren' }]);
  });

  it('stops on a round in a cup or a league the account does not own', () => {
    const plan = planCleanup({
      ...base,
      games: [game('g1', { tournament_id: 'theirs' }), game('g2', { league_round_id: 'theirs' })],
    });
    expect(ids(plan.stops)).toEqual(['g1', 'g2']);
  });

  it('takes a flight the account started in the demo league', () => {
    const plan = planCleanup({ ...base, games: [game('g1', { league_round_id: 'demo-league-round' })] });
    expect(ids(plan.games)).toEqual(['g1']);
    expect(plan.stops).toEqual([]);
  });

  it('finds nothing the second time', () => {
    expect(planCleanup(base)).toEqual({ games: [], cups: [], leagues: [], stops: [] });
  });
});

describe('cleanupLines', () => {
  const empty = { games: [], cups: [], leagues: [], stops: [] };
  const rareShots = { reviewer: true, demoPlayer: false };
  const lines = (course) =>
    cleanupLines({
      plan: empty,
      rareShots,
      positions: [{ course_id: 'b1', created_at: '2026-12-26T10:00:00Z', courses: { name: 'Banen', position_source: 'players', position_checked_at: '2026-12-26T10:00:01Z', ...course } }],
    });

  it('names the course the answer may have moved', () => {
    expect(lines({})[0]).toBe('Posisjonssvar: Banen (b1) — svaret kan ha flyttet banen, sjekk stedet for hånd');
  });

  it('says nothing about a move when the place was settled before the answer, or by the map', () => {
    expect(lines({ position_checked_at: '2026-12-26T09:00:00Z' })[0]).toBe('Posisjonssvar: Banen (b1)');
    expect(lines({ position_source: 'osm' })[0]).toBe('Posisjonssvar: Banen (b1)');
  });

  it('says so when there is nothing to delete, and what the rare shot choice is', () => {
    expect(cleanupLines({ plan: empty, positions: [], rareShots })).toEqual([
      'Kontrolløren har ikke laget noe. Ingenting å slette.',
      'Del sjeldne slag: kontrolløren på, demo-spilleren av',
    ]);
  });

  it('lists the rows and why it stops', () => {
    const plan = { ...empty, games: [{ ...game('g1'), status: 'active' }], stops: [{ id: 'g1', reason: 'grunn' }] };
    const text = cleanupLines({ plan, positions: [], rareShots });
    expect(text[0]).toBe('Runde: «Runde g1» (g1), active');
    expect(text.at(-1)).toBe('STOPP: g1, grunn');
  });
});

/** A tiny stand-in: records every write, and answers each table with its rows. */
function fakeDb(tables) {
  const writes = [];
  const from = (table) => {
    let result = tables[table] ?? [];
    const query = {
      select: () => query,
      in: () => query,
      eq: () => query,
      is: () => query,
      upsert: (rows) => {
        writes.push({ table, rows });
        return query;
      },
      update: () => query,
      delete: () => {
        writes.push({ table, deleted: true });
        result = tables[`${table}:deleted`] ?? [];
        return query;
      },
      then: (resolve) => resolve({ data: result, error: null }),
    };
    return query;
  };
  return { db: { from }, writes };
}

describe('turnOffRareShots', () => {
  const users = [
    { id: REVIEW, is_guest: false },
    { id: 'sam', is_guest: false },
    { id: 'guest', is_guest: true },
  ];
  const off = (id) => ({ user_id: id, share_rare_shots: false });

  it('turns it off for the account and the demo player, and skips a guest', async () => {
    const { db, writes } = fakeDb({ users, notification_preferences: [off(REVIEW), off('sam')] });
    await turnOffRareShots(db, [REVIEW, 'sam', 'guest']);
    expect(writes).toEqual([{ table: 'notification_preferences', rows: [off(REVIEW), off('sam')] }]);
  });

  it.each([
    ['no row', [off(REVIEW)]],
    ['a row still on', [off(REVIEW), { user_id: 'sam', share_rare_shots: true }]],
  ])('stops when the write left %s', async (_what, rows) => {
    const { db } = fakeDb({ users, notification_preferences: rows });
    await expect(turnOffRareShots(db, [REVIEW, 'sam'])).rejects.toThrow('sam');
  });
});

describe('deleteOwned', () => {
  const plan = { games: [game('g1'), game('half', { source_game_id: 'g1' })], cups: [row('c1')], leagues: [row('l1')], stops: [] };

  it('deletes the rounds first, then the cups, the leagues and the position answers', async () => {
    const { db, writes } = fakeDb({ 'games:deleted': [{ id: 'g1' }], 'tournaments:deleted': [{ id: 'c1' }], 'leagues:deleted': [{ id: 'l1' }] });
    await deleteOwned(db, plan, REVIEW);
    expect(writes.map((w) => w.table)).toEqual(['games', 'tournaments', 'leagues', 'course_position_reports']);
  });

  it('writes nothing when the plan has a stop', async () => {
    const { db, writes } = fakeDb({});
    await expect(deleteOwned(db, { ...plan, stops: [{ id: 'g1', reason: 'x' }] }, REVIEW)).rejects.toThrow('g1');
    expect(writes).toEqual([]);
  });

  it('stops when a delete hit fewer rows than planned, before the next table', async () => {
    const { db, writes } = fakeDb({ 'games:deleted': [] });
    await expect(deleteOwned(db, plan, REVIEW)).rejects.toThrow('games');
    expect(writes.map((w) => w.table)).toEqual(['games']);
  });
});
