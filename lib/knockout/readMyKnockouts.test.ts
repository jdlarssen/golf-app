// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeKnockoutDb } from './testing/fakeKnockoutDb';
import { gameIdOf, playersOf, seedKnockout, type BallInPlay } from './testing/playedKnockout';

const db = createFakeKnockoutDb();
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db.client }));

import { readKnockout } from './readKnockout';
import { readMyKnockouts } from './readMyKnockouts';

const round1 = (over: Partial<BallInPlay>[] = []): BallInPlay[] =>
  playersOf(8).map((players, i) => ({ round: 1, ball: i + 1, players, ...over[i] }));
const round2: BallInPlay[] = [
  { round: 2, ball: 1, players: ['a1', 'b1', 'a3', 'b3'] },
  { round: 2, ball: 2, players: ['a2', 'b2', 'a4', 'b4'] },
];

beforeEach(() => db.reset());
/** The places as they are stored when a ball ends. */
const storePlaces = () => {
  for (const p of db.rows('game_players')) if (String(p.game_id).startsWith('r2')) p.result_summary = { kind: 'placement', rank: 1 };
};

describe('the knockouts a player is in now', () => {
  it('a player gets the next match, with the name of the one they meet', async () => {
    seedKnockout(db, { balls: round1() });
    expect(await readMyKnockouts('b1')).toEqual([
      {
        id: 'k1', name: 'Vårcupen', size: 8, state: 'round1_done', isOrganiser: false, gameIds: ['r1-1', 'r1-2'],
        step: { kind: 'match', round: 2, ball: 1, gameId: null, matchId: 'final', name: { name: 'final' }, opponent: { userId: 'a1' } },
        opponentName: 'Navn a1',
        ball: expect.objectContaining({ round: 1, ball: 2, status: 'finished' }),
        round2: null,
        hasOpenMatch: false,
      },
    ]);
  });

  it('Home gets no strokes: the holes are in the answer for the knockout itself', async () => {
    seedKnockout(db, { balls: round1([{}, { status: 'active', holes: 5 }]) });
    const holes = /"(holes|strokes|gets|decidedOn)"/;
    expect(JSON.stringify(await readKnockout('k1'))).toMatch(holes);
    const home = await readMyKnockouts('a1');
    expect(home).toHaveLength(1);
    expect(JSON.stringify(home)).not.toMatch(holes);
  });

  it('nobody has a name to show for an opponent who is not known', async () => {
    seedKnockout(db, { balls: round1([{}, { status: 'active' }]) });
    expect((await readMyKnockouts('a1'))[0]).toMatchObject({ step: { opponent: { rank: 1, ball: 2 } }, opponentName: null });
    db.reset();
    seedKnockout(db, { balls: round1([{ status: 'active', holes: { a1: 9, a2: 9, a3: 2, a4: 2 } }]) });
    expect((await readMyKnockouts('a1'))[0]).toMatchObject({ step: { opponent: { open: 'undecided' } }, opponentName: null });
  });

  it('the organiser is told that round 2 can be set up, also without playing', async () => {
    seedKnockout(db, { balls: round1() });
    db.rows('knockouts')[0].created_by = 'boss';
    expect(await readMyKnockouts('boss')).toMatchObject([{ state: 'round1_done', isOrganiser: true, step: null }]);
  });

  it('the shared place stands while the others play round 2', async () => {
    seedKnockout(db, { round2For: 'top_four', balls: [...round1(), { ...round2[0], status: 'active' }] });
    expect(await readMyKnockouts('b2')).toMatchObject([{ step: { kind: 'done', place: 5, shared: true } }]);
  });

  it.each<[string, () => void]>([
    ['nobody in it', () => seedKnockout(db, { balls: round1() })],
    ['every ball is deleted', () => seedKnockout(db, { balls: [] })],
    ['the last round is finished', () => { seedKnockout(db, { balls: [...round1(), ...round2] }); storePlaces(); }],
  ])('not shown: %s', async (name, seed) => {
    seed();
    expect(await readMyKnockouts(name === 'nobody in it' ? 'stranger' : 'a1')).toEqual([]);
    // Nothing is worked out for a knockout that is not shown: the balls and their cards are never read.
    expect(db.ops.some((op) => op.table === 'games')).toBe(false);
  });

  it('the last round is finished, but a match has no winner: it stands until somebody decides it', async () => {
    seedKnockout(db, { balls: [...round1(), { ...round2[0], holes: { b1: 5 } }, round2[1]] });
    storePlaces();
    db.rows('game_players').find((p) => p.game_id === 'r2-1' && p.user_id === 'b1')!.result_summary = null;
    expect(await readMyKnockouts('a1')).toMatchObject([{ id: 'k1', state: 'round2', step: { kind: 'waiting' }, hasOpenMatch: true }]);
  });

  it('a ball is deleted: it stands while the others play, and is gone when they are finished', async () => {
    seedKnockout(db, { balls: [{ ...round1()[0], status: 'active' }] });
    expect(await readMyKnockouts('a1')).toMatchObject([{ state: 'stopped', step: { kind: 'stopped' }, hasOpenMatch: false }]);
    db.reset();
    seedKnockout(db, { balls: [round1()[0]] });
    expect(await readMyKnockouts('a1')).toEqual([]);
  });

  it('a finished ball without a player in a match: nobody can decide it, so it is gone when all are finished', async () => {
    const [ballA, ballB] = round1();
    const seed = (status: 'active' | 'finished') => {
      seedKnockout(db, { balls: [ballA, { ...ballB, status }] });
      const players = db.rows('game_players');
      players.splice(players.findIndex((p) => p.user_id === 'a4'), 1);
    };
    seed('active');
    expect(await readMyKnockouts('a1')).toHaveLength(1);
    db.reset();
    seed('finished');
    expect(await readMyKnockouts('a1')).toEqual([]);
  });

  it('every match has a winner, but the places were not stored: it is over all the same', async () => {
    seedKnockout(db, { balls: [...round1(), ...round2] });
    expect(await readMyKnockouts('a1')).toEqual([]);
  });

  it('many knockouts are asked for in parts', async () => {
    for (let i = 0; i < 101; i++) db.rows('knockouts').push({ id: `old${i}`, created_by: 'a1' });
    expect(await readMyKnockouts('a1')).toEqual([]);
    const lists = db.ops.flatMap((op) => op.filters.filter((f) => f.op === 'in').map((f) => (f.value as unknown[]).length));
    expect(lists).toEqual([100, 1]);
  });

  it.each([1, 5, 13])('%i open knockouts: as many questions to the database as for one', async (count) => {
    for (let i = 1; i <= count; i++) {
      seedKnockout(db, { id: `k${i}`, balls: [...round1(), ...round2.map((ball) => ({ ...ball, status: 'active' as const, holes: 17 }))] });
    }
    const mine = await readMyKnockouts('a1');
    expect(mine.map((k) => k.id)).toEqual(Array.from({ length: count }, (_, i) => `k${i + 1}`));
    // Every stroke is counted in each of them, also past the 1,000 rows one answer holds.
    for (const { id, ...rest } of mine) {
      expect(rest).toEqual({ ...mine[0], id: undefined, gameIds: [1, 2].flatMap((r) => [gameIdOf(r, 1, id), gameIdOf(r, 2, id)]), step: { ...mine[0].step, gameId: gameIdOf(2, 1, id) } });
    }
    expect(mine[0]).toMatchObject({ state: 'round2', step: { kind: 'match', matchId: 'final', opponent: { userId: 'b1' } } });
    expect(db.ops.map((op) => op.table).sort()).toEqual(
      ['course_holes', 'games', 'knockout_balls', 'knockout_balls', 'knockout_balls', 'knockouts', 'knockouts', 'users'],
    );
  });

  it.each(['select knockouts', 'select knockout_balls'] as const)('%s fails: an error', async (step) => {
    seedKnockout(db, { balls: round1() });
    db.failNext(step);
    await expect(readMyKnockouts('a1')).rejects.toThrow();
  });
});
