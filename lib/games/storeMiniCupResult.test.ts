// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeKnockoutDb } from '@/lib/knockout/testing/fakeKnockoutDb';
import { playersOf, seedKnockout, type BallInPlay } from '@/lib/knockout/testing/playedKnockout';

const db = createFakeKnockoutDb();
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db.client }));

import { storeMiniCupResult } from './storeMiniCupResult';

const FINAL: BallInPlay = { round: 2, ball: 1, players: ['a1', 'b1', 'a3', 'b3'], holes: { b1: 5 } };
const seed = (over: Partial<BallInPlay> = {}) =>
  seedKnockout(db, { balls: [...playersOf(8).map((players, i) => ({ round: 1 as const, ball: i + 1, players })), { ...FINAL, ...over }] });
const ball = () => db.rows('games').find((g) => g.id === 'r2-1')!;
const places = () =>
  Object.fromEntries(
    db.rows('game_players').filter((p) => p.game_id === 'r2-1').map((p) => [p.user_id, (p.result_summary as { rank: number } | null)?.rank ?? null]),
  );
const decide = (seat: number) => db.rpcs.award_knockout_match({ p_game_id: 'r2-1', p_match: 'final', p_seat: seat });

beforeEach(() => {
  db.reset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('the result of a minicup is what its setup gives', () => {
  it('an open match gives no place, and the others are stored', async () => {
    seed();
    expect(await storeMiniCupResult('r2-1')).toBe(true);
    expect(places()).toEqual({ a1: null, b1: null, a3: 3, b3: 4 });
  });

  it('a match is decided while the places are written: they are worked out again', async () => {
    seed();
    db.beforeNext('update game_players', () => decide(2));
    expect(await storeMiniCupResult('r2-1')).toBe(true);
    expect(places()).toEqual({ b1: 1, a1: 2, a3: 3, b3: 4 });
  });

  it('it stands already: nothing is written', async () => {
    seed();
    await storeMiniCupResult('r2-1');
    const writes = () => db.ops.filter((op) => op.kind === 'update').length;
    const before = writes();
    expect(await storeMiniCupResult('r2-1')).toBe(true);
    expect(writes()).toBe(before);
  });

  it('it never stands: false, and it stops trying', async () => {
    seed({ awarded: [{ match: 'final', seat: 1 }] });
    db.failNext('update game_players', { times: 99 });
    expect(await storeMiniCupResult('r2-1')).toBe(false);
  });

  it.each(['select games', 'select game_players', 'select scores'] as const)('%s fails: false, and never an error', async (step) => {
    seed();
    db.failNext(step);
    expect(await storeMiniCupResult('r2-1')).toBe(false);
  });

  it('the round is open again: no result to store', async () => {
    seed();
    ball().status = 'active';
    expect(await storeMiniCupResult('r2-1')).toBe(true);
    expect(db.ops.some((op) => op.kind === 'update')).toBe(false);
  });

  it('a round that is not there', async () => {
    expect(await storeMiniCupResult('r2-1')).toBe(false);
  });
});
