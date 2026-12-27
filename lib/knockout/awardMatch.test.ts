// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeKnockoutDb } from './testing/fakeKnockoutDb';
import { gameIdOf, playersOf, seedKnockout, type BallInPlay } from './testing/playedKnockout';

const db = createFakeKnockoutDb();
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db.client }));
const expire = vi.fn();
vi.mock('@/lib/games/expireGameCache', () => ({ expireGameCache: (id: string) => expire(id) }));

import { awardMatch } from './awardMatch';

const LOCKED = [{ places: ['a1', 'a3', 'a2', 'a4'] }, { places: ['b1', 'b3', 'b2', 'b4'] }];
const round1 = (over: Partial<BallInPlay>[] = []): BallInPlay[] =>
  playersOf(8).map((players, i) => ({ round: 1, ball: i + 1, players, ...over[i] }));
/** The final: b1 went home after hole 5, so nobody has won it. */
const FINAL: BallInPlay = { round: 2, ball: 1, players: ['a1', 'b1', 'a3', 'b3'], holes: { b1: 5 } };
const award = (over: Partial<Parameters<typeof awardMatch>[0]> = {}) =>
  awardMatch({ actorId: 'a1', isAdmin: false, knockoutId: 'k1', gameId: gameIdOf(1, 1), matchId: 'sf1', winnerUserId: 'a2', shownWinnerUserId: null, ...over });
const awardFinal = (winnerUserId = 'b1', shownWinnerUserId: string | null = null) =>
  award({ gameId: gameIdOf(2, 1), matchId: 'final', winnerUserId, shownWinnerUserId });
const game = (round: number, ball: number) => db.rows('games').find((g) => g.id === gameIdOf(round, ball))!;
const stored = (round: number, ball: number) =>
  Object.fromEntries(
    db.rows('game_players').filter((p) => p.game_id === gameIdOf(round, ball)).map((p) => [p.user_id, (p.result_summary as { rank: number } | null)?.rank ?? null]),
  );

let errors: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.clearAllMocks();
  db.reset();
  errors = vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('the organiser decides a match', () => {
  it('while the ball is played: the seat of the winner is stored', async () => {
    seedKnockout(db, { balls: round1([{ status: 'active', holes: 3 }]) });
    expect(await award()).toEqual({ ok: true, resultUpdated: true });
    expect(db.rpcCalls).toEqual([{ name: 'award_knockout_match', args: { p_game_id: 'r1-1', p_match: 'sf1', p_seat: 2 } }]);
    expect(expire).toHaveBeenCalledWith('r1-1');
    expect(db.ops.some((op) => op.kind === 'update')).toBe(false);
  });

  it('a new choice takes the place of the old one', async () => {
    seedKnockout(db, { balls: round1([{ status: 'active', holes: 3, awarded: [{ match: 'sf1', seat: 2 }] }]) });
    expect(await award({ winnerUserId: 'a1', shownWinnerUserId: 'a2' })).toEqual({ ok: true, resultUpdated: true });
    expect(game(1, 1).mode_config).toMatchObject({ awarded: [{ match: 'sf1', seat: 1 }] });
  });

  it('one of them has left the round, and the other goes through', async () => {
    seedKnockout(db, { balls: round1([{ status: 'active', holes: 3 }]) });
    db.rows('game_players').find((p) => p.user_id === 'a1')!.withdrawn_at = '2099-05-01T09:00:00Z';
    expect(await award()).toEqual({ ok: true, resultUpdated: true });
  });

  it('a global admin may too', async () => {
    seedKnockout(db, { balls: round1([{ status: 'active', holes: 3 }]) });
    expect(await award({ actorId: 'admin', isAdmin: true })).toMatchObject({ ok: true });
  });

  it('in a finished ball in the last round: the places are stored again, and the old report goes', async () => {
    seedKnockout(db, { balls: [...round1(LOCKED), FINAL] });
    expect(await awardFinal()).toEqual({ ok: true, resultUpdated: true });
    expect(stored(2, 1)).toEqual({ b1: 1, a1: 2, a3: 3, b3: 4 });
    expect(game(2, 1).round_report).toBeNull();
    // Changed afterwards.
    expect(await awardFinal('a1', 'b1')).toEqual({ ok: true, resultUpdated: true });
    expect(stored(2, 1)).toMatchObject({ a1: 1, b1: 2 });
  });

  it('in a finished ball in round 1: nobody has a place in the knockout yet', async () => {
    seedKnockout(db, { balls: round1([{ holes: { a2: 3 } }]) });
    expect(await award()).toEqual({ ok: true, resultUpdated: true });
    expect(stored(1, 1)).toEqual({ a1: null, a2: null, a3: null, a4: null });
    expect(game(1, 1).round_report).toBeNull();
  });

  it('the places could not be stored: the choice stands, and the answer says so', async () => {
    seedKnockout(db, { balls: [...round1(LOCKED), FINAL] });
    db.failNext('update game_players', { times: 99 });
    expect(await awardFinal()).toEqual({ ok: true, resultUpdated: false });
    expect(game(2, 1).mode_config).toMatchObject({ awarded: [{ match: 'final', seat: 2 }] });
    expect(errors).toHaveBeenCalled();
    expect(expire).toHaveBeenCalledWith('r2-1');
  });

  it('the ball could not be read again: the same answer, and never an error for a choice that is stored', async () => {
    seedKnockout(db, { balls: [...round1(LOCKED), FINAL] });
    db.beforeNext('update games', () => db.failNext('select games'));
    expect(await awardFinal()).toEqual({ ok: true, resultUpdated: false });
    expect(expire).toHaveBeenCalledWith('r2-1');
  });

  it('an old place left behind is not taken for the new one', async () => {
    seedKnockout(db, { balls: [...round1(LOCKED), FINAL] });
    await awardFinal('a1');
    db.failNext('update game_players', { times: 99 });
    expect(await awardFinal('b1', 'a1')).toEqual({ ok: true, resultUpdated: false });
  });

  it('the ball ends while the match is decided: the places follow the choice', async () => {
    seedKnockout(db, { balls: [...round1(LOCKED), { ...FINAL, status: 'active' }] });
    db.beforeNext('rpc award_knockout_match', () => {
      Object.assign(game(2, 1), { status: 'finished', round_report: 'Finalen er åpen' });
    });
    expect(await awardFinal()).toEqual({ ok: true, resultUpdated: true });
    expect(stored(2, 1)).toEqual({ b1: 1, a1: 2, a3: 3, b3: 4 });
    expect(game(2, 1).round_report).toBeNull();
  });

  it('somebody else’s older places land in between: they are stored again', async () => {
    seedKnockout(db, { balls: [...round1(LOCKED), FINAL] });
    let writes = 0;
    const land = () => {
      writes += 1;
      if (writes < 4) return db.beforeNext('update game_players', land);
      for (const p of db.rows('game_players')) if (p.game_id === 'r2-1') p.result_summary = null;
    };
    db.beforeNext('update game_players', land);
    expect(await awardFinal()).toEqual({ ok: true, resultUpdated: true });
    expect(stored(2, 1)).toEqual({ b1: 1, a1: 2, a3: 3, b3: 4 });
  });

  it('somebody else chose another winner right after: the answer is not that this one stands', async () => {
    seedKnockout(db, { balls: [...round1(LOCKED), FINAL] });
    const write = db.rpcs.award_knockout_match;
    db.rpcs.award_knockout_match = (args) => {
      const answer = write(args);
      write({ ...args, p_seat: 1 });
      return answer;
    };
    expect(await awardFinal()).toEqual({ ok: false, reason: 'changed' });
  });

  it('the old report could not be taken away: the answer says so', async () => {
    seedKnockout(db, { balls: [...round1(LOCKED), FINAL] });
    db.failNext('update games');
    expect(await awardFinal()).toEqual({ ok: true, resultUpdated: false });
    expect(game(2, 1).round_report).toBe('Rapporten');
  });

  describe('sixteen: a first match in the last round moves the places', () => {
    // a1 left after hole 2, so the first match was open when the ball ended.
    const ball: BallInPlay = { round: 2, ball: 1, players: ['a1', 'b1', 'c1', 'd1'], strokes: { a1: 3, b1: 4, c1: 5, d1: 6 }, holes: { a1: 2 } };
    const seed = () =>
      seedKnockout(db, { size: 16, balls: [...playersOf(16).map((players, i) => ({ round: 1 as const, ball: i + 1, players })), ball] });
    const awardFirst = () => award({ gameId: gameIdOf(2, 1), matchId: 'sf1', winnerUserId: 'b1' });

    it('the final gets its players, and the places are stored', async () => {
      seed();
      expect(await awardFirst()).toEqual({ ok: true, resultUpdated: true });
      expect(stored(2, 1)).toMatchObject({ b1: 1, c1: 2 });
    });

    it('they could not be stored: the answer says so', async () => {
      seed();
      db.failNext('update game_players', { times: 99 });
      expect(await awardFirst()).toEqual({ ok: true, resultUpdated: false });
    });
  });

  it('the database answers with nothing: that is not a choice that is stored', async () => {
    seedKnockout(db, { balls: round1([{ status: 'active', holes: 3 }]) });
    db.rpcs.award_knockout_match = () => ({ data: null });
    expect(await award()).toEqual({ ok: false, reason: 'write_failed' });
  });

  it('the write fails: the same choice can be sent again', async () => {
    seedKnockout(db, { balls: round1([{ status: 'active', holes: 3 }]) });
    db.failNext('rpc award_knockout_match');
    expect(await award()).toEqual({ ok: false, reason: 'write_failed' });
    // Nobody knew if the choice was stored, so the pages read the ball again.
    expect(expire).toHaveBeenCalledWith('r1-1');
    expect(await award()).toMatchObject({ ok: true });
  });

  it('it was stored, but the answer was lost: the places follow, as for any choice', async () => {
    seedKnockout(db, { balls: [...round1(LOCKED), FINAL] });
    db.failNext('rpc award_knockout_match', { how: 'lost' });
    expect(await awardFinal()).toEqual({ ok: true, resultUpdated: true });
    expect(stored(2, 1)).toEqual({ b1: 1, a1: 2, a3: 3, b3: 4 });
    expect(game(2, 1).round_report).toBeNull();
    expect(expire).toHaveBeenCalledWith('r2-1');
  });

  it('it was stored, the answer was lost, and the places could not be stored: the answer says so', async () => {
    seedKnockout(db, { balls: [...round1(LOCKED), FINAL] });
    db.failNext('rpc award_knockout_match', { how: 'lost' });
    db.failNext('update game_players', { times: 99 });
    expect(await awardFinal()).toEqual({ ok: true, resultUpdated: false });
  });

  it('the answer was lost, and the ball cannot be read: nobody is told that the choice is stored', async () => {
    seedKnockout(db, { balls: [...round1(LOCKED), FINAL] });
    db.failNext('rpc award_knockout_match', { how: 'lost' });
    db.beforeNext('rpc award_knockout_match', () => db.failNext('select games'));
    expect(await awardFinal()).toEqual({ ok: false, reason: 'write_failed' });
    expect(expire).toHaveBeenCalledWith('r2-1');
    // The same choice once more finds it, and stores the places.
    expect(await awardFinal()).toEqual({ ok: true, resultUpdated: true });
    expect(stored(2, 1)).toMatchObject({ b1: 1, a1: 2 });
  });
});

describe('what the server refuses', () => {
  const open = () => seedKnockout(db, { balls: round1([{ status: 'active', holes: 3 }, { status: 'scheduled' }]) });

  it.each<[string, Partial<Parameters<typeof awardMatch>[0]>, string]>([
    ['another knockout', { knockoutId: 'k2' }, 'not_found'],
    ['a round that is not a ball in it', { gameId: 'other' }, 'not_found'],
    ['a player who did not make it', { actorId: 'a2' }, 'not_organiser'],
    ['somebody who may not see it', { actorId: 'stranger' }, 'not_found'],
    ['a ball that has not started', { gameId: 'r1-2', winnerUserId: 'b1' }, 'not_started'],
    ['a match nobody knows the players of', { matchId: 'final' }, 'match_not_ready'],
    ['a match that is not in the ball', { matchId: 'x' }, 'match_not_ready'],
    ['a player from the other match', { winnerUserId: 'a3' }, 'not_in_match'],
  ])('%s', async (_name, over, reason) => {
    open();
    expect(await award(over)).toEqual({ ok: false, reason });
    expect(db.rpcCalls).toEqual([]);
  });

  it('the screen showed another winner than there is now', async () => {
    seedKnockout(db, { balls: round1([{ status: 'active', holes: 3, awarded: [{ match: 'sf1', seat: 2 }] }]) });
    expect(await award({ winnerUserId: 'a1', shownWinnerUserId: null })).toEqual({ ok: false, reason: 'changed' });
    expect(await award({ winnerUserId: 'a1', shownWinnerUserId: 'a1' })).toEqual({ ok: false, reason: 'changed' });
    expect(db.rpcCalls).toEqual([]);
    // The same choice again is a second try, whatever the screen showed.
    expect(await award({ winnerUserId: 'a2', shownWinnerUserId: null })).toEqual({ ok: true, resultUpdated: true });
  });

  it('the screen showed a winner, and the match is open again', async () => {
    open();
    expect(await award({ shownWinnerUserId: 'a1' })).toEqual({ ok: false, reason: 'changed' });
  });

  it('a match that was won on the course', async () => {
    seedKnockout(db, { balls: round1() });
    expect(await award()).toEqual({ ok: false, reason: 'match_decided' });
  });

  it('after round 2 is set up', async () => {
    seedKnockout(db, { balls: [...round1([{ ...LOCKED[0], holes: { a2: 3 } }, LOCKED[1]]), FINAL] });
    expect(await award()).toEqual({ ok: false, reason: 'next_round_exists' });
  });

  it.each([
    ['knockout_next_round_exists', 'next_round_exists'],
    ['knockout_ball_not_started', 'not_started'],
    ['knockout_ball_not_linked', 'not_found'],
    ['knockout_award_match', 'write_failed'],
  ])('it happened in the meantime: %s', async (word, reason) => {
    open();
    db.failNext('rpc award_knockout_match', { message: word, code: 'P0001' });
    expect(await award()).toEqual({ ok: false, reason });
  });
});
