// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeKnockoutDb } from './testing/fakeKnockoutDb';
import { playersOf, seedKnockout, type BallInPlay } from './testing/playedKnockout';

const db = createFakeKnockoutDb();
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db.client }));

import { readMyKnockouts } from './readMyKnockouts';

const round1 = (over: Partial<BallInPlay>[] = []): BallInPlay[] =>
  playersOf(8).map((players, i) => ({ round: 1, ball: i + 1, players, ...over[i] }));
const round2: BallInPlay[] = [
  { round: 2, ball: 1, players: ['a1', 'b1', 'a3', 'b3'] },
  { round: 2, ball: 2, players: ['a2', 'b2', 'a4', 'b4'] },
];

beforeEach(() => db.reset());

describe('the knockouts a player is in now', () => {
  it('a player gets the next match, with the name of the one they meet', async () => {
    seedKnockout(db, { balls: round1() });
    expect(await readMyKnockouts('b1')).toEqual([
      {
        id: 'k1', name: 'Vårcupen', state: 'round1_done', isOrganiser: false, gameIds: ['r1-1', 'r1-2'],
        step: { kind: 'match', round: 2, ball: 1, gameId: null, matchId: 'final', name: { name: 'final' }, opponent: { userId: 'a1' } },
        opponentName: 'Navn a1',
      },
    ]);
  });

  it('nobody has a name to show for an opponent who is not known', async () => {
    seedKnockout(db, { balls: round1([{}, { status: 'active' }]) });
    expect((await readMyKnockouts('a1'))[0]).toMatchObject({ step: { opponent: { rank: 1, ball: 2 } }, opponentName: null });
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
    ['the last round is finished', () => seedKnockout(db, { balls: [...round1(), ...round2] })],
  ])('not shown: %s', async (name, seed) => {
    seed();
    expect(await readMyKnockouts(name === 'nobody in it' ? 'stranger' : 'a1')).toEqual([]);
    // Nothing is worked out for a knockout that is not shown.
    expect(db.ops.some((op) => op.table === 'scores')).toBe(false);
  });

  it.each(['select knockouts', 'select knockout_balls', 'select games'] as const)('%s fails: an error', async (step) => {
    seedKnockout(db, { balls: round1() });
    db.failNext(step);
    await expect(readMyKnockouts('a1')).rejects.toThrow();
  });
});
