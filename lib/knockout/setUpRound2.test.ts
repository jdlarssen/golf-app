// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readMiniCupConfig } from '@/lib/games/miniCup';
import { createFakeKnockoutDb } from './testing/fakeKnockoutDb';
import { gameIdOf, playersOf, seedKnockout, type BallInPlay } from './testing/playedKnockout';

const db = createFakeKnockoutDb();
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db.client }));
const eligible = vi.fn();
vi.mock('@/lib/games/inviteEligibility', () => ({ getInviteEligibleIds: (...a: unknown[]) => eligible(...a) }));
const blocked = vi.fn();
vi.mock('@/lib/moderation/blockedPairs', () => ({ getBlockedPairIds: (...a: unknown[]) => blocked(...a) }));
const notify = vi.fn();
vi.mock('@/lib/games/notifyRosterInvites', () => ({ notifyRosterInvites: (...a: unknown[]) => notify(...a) }));
vi.mock('@/lib/games/expireGameCache', () => ({ expireGameCache: vi.fn() }));
vi.mock('@/lib/games/joinTeeGenders', () => ({
  joinTeeGenders: async (_game: string, ids: string[]) => Object.fromEntries(ids.map((id) => [id, 'mens'])),
}));

import { setUpRound2 } from './setUpRound2';
import type { RoundPlan } from './roundPlan';

const BALLS: RoundPlan['balls'] = [['a1', 'b1', 'a3', 'b3'], ['a2', 'b2', 'a4', 'b4']];
const plan = (balls = BALLS): RoundPlan => ({
  balls, courseId: 'course', teeBoxId: 'tee', firstTeeOffAt: '2027-05-02T08:00:00.000Z', intervalMinutes: 8, timezone: 'Europe/Oslo',
});
const swapped = (from: string, to: string) => BALLS.map((ball) => ball.map((id) => (id === from ? to : id))) as RoundPlan['balls'];
const setUp = (over: Partial<Parameters<typeof setUpRound2>[0]> = {}) =>
  setUpRound2({ actorId: 'a1', isAdmin: false, knockoutId: 'k1', plan: plan(), ...over });
const round1 = (over: Partial<BallInPlay>[] = []): BallInPlay[] =>
  playersOf(8).map((players, i) => ({ round: 1, ball: i + 1, players, ...over[i] }));
const newGames = () => db.rows('games').filter((g) => !String(g.id).startsWith('r1-'));

beforeEach(() => {
  vi.clearAllMocks();
  db.reset();
  eligible.mockResolvedValue(new Set(['new']));
  blocked.mockResolvedValue(new Set());
  notify.mockResolvedValue({ ok: true, invited: 3 });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('round 2', () => {
  it('those who won go together, and the order in round 1 is locked with it', async () => {
    seedKnockout(db, { balls: round1() });
    expect(await setUp()).toEqual({ ok: true });

    const games = newGames();
    expect(games.map((g) => [g.name, g.scheduled_tee_off_at, g.status])).toEqual([
      ['Vårcupen, runde 2, ball 1', '2027-05-02T08:00:00.000Z', 'scheduled'],
      ['Vårcupen, runde 2, ball 2', '2027-05-02T08:08:00.000Z', 'scheduled'],
    ]);
    games.forEach((game, i) => {
      expect(game).toMatchObject({ created_by: 'a1', hcp_allowance_pct: 85 });
      expect(readMiniCupConfig(game.mode_config)).toMatchObject({ tie: 'last_hole_won', bracket: { size: 8, round: 2, ball: i + 1 } });
      expect(db.rows('game_players').filter((p) => p.game_id === game.id).map((p) => p.user_id)).toEqual(BALLS[i]);
    });

    const link = db.rpcCalls.find((c) => c.name === 'link_knockout_round')!;
    const stored = db.rows('games').find((g) => g.id === gameIdOf(1, 1))!;
    expect(link.args).toMatchObject({
      p_knockout_id: 'k1',
      p_round_no: 2,
      p_previous: [
        // The time is sent as it was read, to the microsecond.
        { game_id: 'r1-1', ended_at: '2027-05-01T13:00:00.123456+00:00', mode_config: stored.mode_config, places: ['a1', 'a3', 'a2', 'a4'] },
        { game_id: 'r1-2', places: ['b1', 'b3', 'b2', 'b4'] },
      ],
    });
    expect(link.args).not.toHaveProperty('p_knockout');
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it('only the top four: one ball', async () => {
    seedKnockout(db, { round2For: 'top_four', balls: round1() });
    expect(await setUp({ plan: plan(BALLS.slice(0, 1)) })).toEqual({ ok: true });
    expect(newGames()).toHaveLength(1);
  });

  it('an admin sets it up: the balls belong to the one who made the knockout', async () => {
    seedKnockout(db, { balls: round1() });
    expect(await setUp({ actorId: 'admin', isAdmin: true })).toEqual({ ok: true });
    expect(newGames().map((g) => g.created_by)).toEqual(['a1', 'a1']);
  });

  it('the same round once more: the one that is there', async () => {
    seedKnockout(db, { balls: round1() });
    await setUp();
    notify.mockClear();
    expect(await setUp()).toEqual({ ok: true });
    expect(newGames()).toHaveLength(2);
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it('it is set up already with other players', async () => {
    seedKnockout(db, { balls: [...round1(), { round: 2, ball: 1, players: ['a1', 'b1', 'a3', 'new'], status: 'scheduled' }] });
    expect(await setUp()).toEqual({ ok: false, reason: 'round_exists' });
  });

  it('two at once: the second gets the round from the first', async () => {
    seedKnockout(db, { balls: round1() });
    db.beforeNext('rpc link_knockout_round', () => {
      seedKnockoutRound2();
    });
    expect(await setUp()).toEqual({ ok: true });
    expect(newGames().map((g) => g.id)).toEqual([gameIdOf(2, 1), gameIdOf(2, 2)]);
  });

  it('a step fails: nothing is left, and the next try goes through', async () => {
    seedKnockout(db, { balls: round1() });
    db.failNext('rpc link_knockout_round');
    expect(await setUp()).toEqual({ ok: false, reason: 'write_failed' });
    expect(newGames()).toEqual([]);
    expect(await setUp()).toEqual({ ok: true });
  });
});

describe('what the server refuses', () => {
  it('a knockout that does not exist', async () => {
    expect(await setUp()).toEqual({ ok: false, reason: 'not_found' });
  });

  it('somebody who may not see it gets the same answer', async () => {
    seedKnockout(db, { balls: round1() });
    expect(await setUp({ actorId: 'stranger' })).toEqual({ ok: false, reason: 'not_found' });
  });

  it('a player who did not make the knockout', async () => {
    seedKnockout(db, { balls: round1() });
    expect(await setUp({ actorId: 'b1' })).toEqual({ ok: false, reason: 'not_organiser' });
    expect(newGames()).toEqual([]);
  });

  it('round 1 is not done, and says which balls', async () => {
    seedKnockout(db, { balls: round1([{}, { holes: { b2: 3 } }]) });
    expect(await setUp()).toEqual({ ok: false, reason: 'round1_not_done', balls: [2] });
  });

  it('a ball in round 1 is deleted', async () => {
    seedKnockout(db, { balls: round1().slice(1) });
    expect(await setUp()).toEqual({ ok: false, reason: 'ball_deleted' });
  });

  it.each([
    ['another player than the results give', plan(swapped('a3', 'new'))],
    ['two players in each other’s seat', plan([['b1', 'a1', 'a3', 'b3'], BALLS[1]])],
    ['a ball too few', plan(BALLS.slice(0, 1))],
  ])('%s: the results are not what the screen showed', async (_name, sent) => {
    seedKnockout(db, { balls: round1() });
    expect(await setUp({ plan: sent })).toEqual({ ok: false, reason: 'changed' });
  });

  it.each(['knockout_previous_changed', 'knockout_previous_not_finished'])('the database says it too: %s', async (word) => {
    seedKnockout(db, { balls: round1() });
    db.failNext('rpc link_knockout_round', { message: word, code: 'P0001' });
    expect(await setUp()).toEqual({ ok: false, reason: 'changed' });
    expect(newGames()).toEqual([]);
  });
});

describe('a player who cannot go on', () => {
  const gone = {
    'the account is deleted': () => {
      db.rows('users').find((u) => u.id === 'a3')!.deleted_at = '2027-05-01';
    },
    'there is a block': () => blocked.mockResolvedValue(new Set(['a3'])),
  };

  it.each(Object.entries(gone))('%s: pick another, and the reason is not said', async (_name, happen) => {
    seedKnockout(db, { balls: round1() });
    happen();
    expect(await setUp()).toEqual({ ok: false, reason: 'pick_another', userIds: ['a3'] });
    expect(newGames()).toEqual([]);
    db.rows('users').push({ id: 'new', name: 'Ny', is_guest: false, deleted_at: null });
    expect(await setUp({ plan: plan(swapped('a3', 'new')) })).toEqual({ ok: true });
  });

  it('the block is with the one who made it, also when an admin sets up the round', async () => {
    seedKnockout(db, { balls: round1() });
    await setUp({ actorId: 'admin', isAdmin: true });
    expect(blocked).toHaveBeenCalledWith('a1');
  });

  it('somebody new is asked for like in a new knockout', async () => {
    seedKnockout(db, { balls: round1() });
    gone['there is a block']();
    eligible.mockResolvedValue(new Set());
    expect(await setUp({ plan: plan(swapped('a3', 'new')) })).toEqual({ ok: false, reason: 'player_not_allowed', userIds: ['new'] });
  });

  it('a player from round 1 may take the seat without being a friend of the organiser', async () => {
    seedKnockout(db, { round2For: 'top_four', balls: round1() });
    gone['there is a block']();
    expect(await setUp({ plan: plan([['a1', 'b1', 'b2', 'b3']]) })).toEqual({ ok: true });
  });

  it('it cannot be read: an error, and nothing is written', async () => {
    seedKnockout(db, { balls: round1() });
    blocked.mockRejectedValue(new Error('down'));
    await expect(setUp()).rejects.toThrow();
    expect(newGames()).toEqual([]);
  });
});

function seedKnockoutRound2() {
  BALLS.forEach((players, i) => {
    const id = gameIdOf(2, i + 1);
    const source = db.rows('games').find((g) => g.id === 'r1-1')!;
    db.rows('games').push({ ...source, id, status: 'scheduled' });
    db.rows('knockout_balls').push({ knockout_id: 'k1', round_no: 2, ball_no: i + 1, game_id: id, places: null });
    players.forEach((user_id, seat) =>
      db.rows('game_players').push({
        game_id: id, user_id, team_number: seat + 1, flight_number: 1, course_handicap: null, raw_course_handicap: null,
        tee_gender: 'mens', withdrawn_at: null,
      }),
    );
  });
}
