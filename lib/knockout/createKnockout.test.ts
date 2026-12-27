// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readMiniCupConfig } from '@/lib/games/miniCup';
import { stampNewGameModeConfig } from '@/lib/games/modeConfigEdit';
import { createFakeKnockoutDb } from './testing/fakeKnockoutDb';

const db = createFakeKnockoutDb();
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db.client }));
const eligible = vi.fn();
vi.mock('@/lib/games/inviteEligibility', () => ({ getInviteEligibleIds: (...a: unknown[]) => eligible(...a) }));
const notify = vi.fn();
vi.mock('@/lib/games/notifyRosterInvites', () => ({ notifyRosterInvites: (...a: unknown[]) => notify(...a) }));
const expire = vi.fn();
vi.mock('@/lib/games/expireGameCache', () => ({ expireGameCache: (id: string) => expire(id) }));
const teeGenders = vi.fn();
vi.mock('@/lib/games/joinTeeGenders', () => ({ joinTeeGenders: (...a: unknown[]) => teeGenders(...a) }));

import { createKnockout } from './createKnockout';
import type { KnockoutRequest } from './roundPlan';

const PLAYERS = Array.from({ length: 16 }, (_, i) => `p${i + 1}`);
const request = (size: 8 | 16 = 8, over: Partial<KnockoutRequest> = {}): KnockoutRequest => ({
  id: 'k1',
  name: 'Vårcupen',
  size,
  tie: 'fewest_strokes',
  draw: 'random',
  round2For: 'all',
  allowancePct: 85,
  eveningReminder: false,
  balls: Array.from({ length: size / 4 }, (_, i) => PLAYERS.slice(i * 4, i * 4 + 4)) as KnockoutRequest['balls'],
  courseId: 'course',
  teeBoxId: 'tee',
  firstTeeOffAt: '2099-05-01T08:00:00.000Z',
  intervalMinutes: 10,
  timezone: 'Europe/Oslo',
  ...over,
});
const create = (over: Partial<Parameters<typeof createKnockout>[0]> = {}) =>
  createKnockout({ actorId: 'p1', isAdmin: false, caller: db.client as never, allowedSizes: [8, 16], request: request(), ...over });
const left = () => ({ games: db.rows('games').length, players: db.rows('game_players').length, knockouts: db.rows('knockouts').length });
const NOTHING = { games: 0, players: 0, knockouts: 0 };

let errors: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.clearAllMocks();
  db.reset();
  db.rows('tee_boxes').push({ id: 'tee', course_id: 'course', archived_at: null });
  db.rows('users').push(...PLAYERS.map((id) => ({ id, is_guest: id === 'p8', deleted_at: null })));
  eligible.mockResolvedValue(new Set(PLAYERS.filter((id) => id !== 'p8')));
  notify.mockResolvedValue({ ok: true, invited: 3 });
  teeGenders.mockImplementation(async (_game: string, ids: string[]) =>
    Object.fromEntries(ids.map((id) => [id, id === 'p2' ? 'ladies' : 'mens'])),
  );
  errors = vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('a new knockout', () => {
  it('eight: two rounds for four, with the seats, times and rules the organiser chose', async () => {
    expect(await create()).toEqual({ ok: true, id: 'k1' });

    const games = db.rows('games');
    expect(games.map((g) => [g.name, g.scheduled_tee_off_at])).toEqual([
      ['Vårcupen, runde 1, ball A', '2099-05-01T08:00:00.000Z'],
      ['Vårcupen, runde 1, ball B', '2099-05-01T08:10:00.000Z'],
    ]);
    for (const [i, game] of games.entries()) {
      expect(game).toMatchObject({
        status: 'scheduled', created_by: 'p1', game_mode: 'mini_cup', hcp_allowance_pct: 85,
        course_id: 'course', tee_box_id: 'tee', timezone: 'Europe/Oslo',
        registration_mode: 'invite_only', waitlist_enabled: false, signup_deadline: null, registration_cap: null,
        repeat_weekly: false, evening_reminder: false,
      });
      const config = readMiniCupConfig(game.mode_config);
      expect(config).toMatchObject({ tie: 'fewest_strokes', bracket: { size: 8, round: 1, ball: i + 1 } });
      // Stamped with the rules a new game is made under.
      expect(stampNewGameModeConfig(config!)).toEqual(config);
    }

    const roster = db.rows('game_players');
    expect(roster.map((p) => [p.game_id === games[0].id ? 'A' : 'B', p.user_id, p.team_number, p.flight_number])).toEqual(
      PLAYERS.slice(0, 8).map((id, i) => [i < 4 ? 'A' : 'B', id, (i % 4) + 1, 1]),
    );
    expect(roster.find((p) => p.user_id === 'p2')!.tee_gender).toBe('ladies');
    // The organiser and the guest are in. The others have not answered yet.
    expect(roster.filter((p) => p.accepted_at).map((p) => p.user_id)).toEqual(['p1', 'p8']);

    expect(db.rpcCalls.find((c) => c.name === 'link_knockout_round')!.args).toEqual({
      p_knockout_id: 'k1',
      p_round_no: 1,
      p_game_ids: games.map((g) => g.id),
      p_knockout: { name: 'Vårcupen', created_by: 'p1', size: 8, tie: 'fewest_strokes', draw: 'random', round2_for: 'all' },
    });
    expect(notify.mock.calls.map(([a]) => a)).toEqual(games.map((g) => ({ gameId: g.id, inviterUserId: 'p1' })));
    expect(expire.mock.calls.flat()).toEqual(expect.arrayContaining(games.map((g) => g.id)));
  });

  it('sixteen: four balls, and nobody is in two of them', async () => {
    expect(await create({ request: request(16) })).toEqual({ ok: true, id: 'k1' });
    expect(db.rows('games').map((g) => g.name)).toEqual(['A', 'B', 'C', 'D'].map((b) => `Vårcupen, runde 1, ball ${b}`));
    expect(new Set(db.rows('game_players').map((p) => p.user_id)).size).toBe(16);
  });
});

describe('a step fails', () => {
  it.each(['insert games', 'insert game_players', 'rpc link_knockout_round'] as const)(
    '%s: nothing is left, and the same knockout goes through on the next try',
    async (step) => {
      db.failNext(step);
      expect(await create()).toEqual({ ok: false, reason: 'write_failed' });
      expect(left()).toEqual(NOTHING);
      expect(notify).not.toHaveBeenCalled();
      expect(await create()).toEqual({ ok: true, id: 'k1' });
      expect(left()).toEqual({ games: 2, players: 8, knockouts: 1 });
    },
  );

  it('something throws between the drafts and their players: nothing is left', async () => {
    teeGenders.mockRejectedValueOnce(new Error('down'));
    expect(await create()).toEqual({ ok: false, reason: 'write_failed' });
    expect(left()).toEqual(NOTHING);
  });

  it('the database answers with fewer balls than were sent: nobody is told it went well', async () => {
    db.rpcs.link_knockout_round = () => ({ data: 0 });
    expect(await create()).toEqual({ ok: false, reason: 'write_failed' });
    expect(left()).toEqual(NOTHING);
  });

  it.each(['insert games', 'insert game_players'] as const)('%s was stored, but the answer was lost: it is taken away', async (step) => {
    db.failNext(step, { how: 'lost' });
    expect(await create()).toEqual({ ok: false, reason: 'write_failed' });
    expect(left()).toEqual(NOTHING);
  });

  it('the balls were linked, but the answer was lost: they stand', async () => {
    db.failNext('rpc link_knockout_round', { how: 'lost' });
    expect(await create()).toEqual({ ok: true, id: 'k1' });
    expect(left()).toEqual({ games: 2, players: 8, knockouts: 1 });
  });

  it('nobody can say whether the balls were linked: those that are stand, and the next try finds them', async () => {
    db.failNext('rpc link_knockout_round', { how: 'lost' });
    db.failNext('select knockout_balls', { times: 2 });
    expect(await create()).toEqual({ ok: false, reason: 'write_failed' });
    expect(left()).toEqual({ games: 2, players: 8, knockouts: 1 });
    expect(await create()).toEqual({ ok: true, id: 'k1' });
    expect(left().games).toBe(2);
  });

  it('nobody can say whether the balls were linked, and they were not: nothing is left', async () => {
    db.failNext('rpc link_knockout_round');
    db.failNext('select knockout_balls', { times: 2 });
    expect(await create()).toEqual({ ok: false, reason: 'write_failed' });
    expect(left()).toEqual(NOTHING);
  });

  it('the balls are linked while the server looks: they stand', async () => {
    db.failNext('rpc link_knockout_round');
    db.beforeNext('delete games', () => {
      db.rows('games').forEach((game, i) => {
        game.status = 'scheduled';
        db.rows('knockout_balls').push({ knockout_id: 'k1', round_no: 1, ball_no: i + 1, game_id: game.id });
      });
    });
    expect(await create()).toEqual({ ok: true, id: 'k1' });
    expect(left().games).toBe(2);
  });

  it('nothing could be taken away: it is logged with the ids', async () => {
    db.failNext('insert game_players');
    db.failNext('delete games');
    expect(await create()).toEqual({ ok: false, reason: 'write_failed' });
    const ids = db.rows('games').map((g) => g.id);
    expect(errors.mock.calls.some((call: unknown[]) => JSON.stringify(call).includes(String(ids[0])))).toBe(true);
  });

  it('a round that was not there to take away is logged too', async () => {
    db.failNext('insert games');
    await create();
    expect(errors.mock.calls.flat().join(' ')).toContain('drafts');
  });

  it('the invitations fail: the knockout stands', async () => {
    notify.mockRejectedValue(new Error('down'));
    expect(await create()).toEqual({ ok: true, id: 'k1' });
    expect(expire).toHaveBeenCalledTimes(2);
  });

  it.each(['blocked_word', 'text_too_long'])('the database refuses the name: %s', async (word) => {
    db.failNext('insert games', { message: word, code: 'P0001' });
    expect(await create()).toEqual({ ok: false, reason: word });
    expect(left()).toEqual(NOTHING);
  });
});

describe('the same id again', () => {
  it('from the same organiser: the one that is there, and the invitations go out once more', async () => {
    await create();
    notify.mockClear();
    expect(await create()).toEqual({ ok: true, id: 'k1' });
    expect(left().games).toBe(2);
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it('from somebody else: the answer is the one for anything that fails', async () => {
    await create();
    expect(await create({ actorId: 'p2' })).toEqual({ ok: false, reason: 'write_failed' });
    expect(left().games).toBe(2);
  });

  it('the size is asked for first, so the answer is the same for an id that is in use', async () => {
    await create();
    expect(await create({ actorId: 'p2', allowedSizes: [] })).toEqual({ ok: false, reason: 'size_not_allowed' });
  });

  it.each<[string, Partial<KnockoutRequest>]>([
    ['a player on another seat', { balls: [['p2', 'p1', 'p3', 'p4'], ['p5', 'p6', 'p7', 'p8']] }],
    ['another player', { balls: [['p1', 'p2', 'p3', 'p4'], ['p5', 'p6', 'p7', 'p9']] }],
    ['another course', { courseId: 'other' }],
    ['another tee', { teeBoxId: 'other' }],
    ['another time', { firstTeeOffAt: '2099-05-01T09:00:00.000Z' }],
    ['more minutes between', { intervalMinutes: 12 }],
    ['another zone', { timezone: 'Europe/London' }],
    ['another name', { name: 'Høstcupen' }],
    ['another share', { allowancePct: 100 }],
    ['the reminder on', { eveningReminder: true }],
    ['another rule', { tie: 'last_hole_won' }],
    ['another draw', { draw: 'handicap' }],
    ['another round 2', { round2For: 'top_four' }],
    ['another size', { ...request(16) }],
  ])('with %s: it is not taken for the same one', async (_name, over) => {
    await create();
    expect(await create({ request: request(8, over) })).toEqual({ ok: false, reason: 'other_setup' });
    expect(left()).toEqual({ games: 2, players: 8, knockouts: 1 });
  });

  it('the time comes back from the database in another shape', async () => {
    await create();
    for (const game of db.rows('games')) game.scheduled_tee_off_at = String(game.scheduled_tee_off_at).replace('.000Z', '+00:00');
    expect(await create()).toEqual({ ok: true, id: 'k1' });
  });

  it.each(['select knockouts', 'select knockout_balls', 'select games', 'select game_players'] as const)(
    '%s fails: an error, and never «the same one»',
    async (step) => {
      await create();
      db.failNext(step);
      await expect(create()).rejects.toThrow();
    },
  );

  it('two at once: one knockout, and the balls of the second are gone', async () => {
    const { rpcs } = db;
    const link = rpcs.link_knockout_round;
    rpcs.link_knockout_round = (args) => {
      // The other call wins: its balls are copies of these.
      rpcs.link_knockout_round = link;
      const ids = (args.p_game_ids as string[]).map((id) => `other-${id}`);
      (args.p_game_ids as string[]).forEach((id, i) => {
        db.rows('games').push({ ...db.rows('games').find((g) => g.id === id), id: ids[i] });
        db.rows('game_players').push(...db.rows('game_players').filter((p) => p.game_id === id).map((p) => ({ ...p, game_id: ids[i] })));
      });
      link({ ...args, p_game_ids: ids });
      return link(args);
    };
    expect(await create()).toEqual({ ok: true, id: 'k1' });
    expect(left()).toEqual({ games: 2, players: 8, knockouts: 1 });
    expect(db.rows('games').every((g) => String(g.id).startsWith('other-'))).toBe(true);
  });
});

describe('what the server refuses', () => {
  it('a tee time that has passed, with the same few minutes as for every round', async () => {
    const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
    expect(await create({ request: request(8, { firstTeeOffAt: at(-6) }) })).toEqual({ ok: false, reason: 'tee_off_in_past' });
    expect(left()).toEqual(NOTHING);
    expect(await create({ request: request(8, { firstTeeOffAt: at(-4) }) })).toEqual({ ok: true, id: 'k1' });
  });

  it('the same knockout again when its tee time has passed: the one that is there', async () => {
    await create();
    for (const game of db.rows('games')) game.scheduled_tee_off_at = String(game.scheduled_tee_off_at).replace('2099', '2020');
    expect(await create({ request: request(8, { firstTeeOffAt: '2020-05-01T08:00:00.000Z' }) })).toEqual({ ok: true, id: 'k1' });
  });

  it('a tee the one who asks may not see', async () => {
    const caller = createFakeKnockoutDb();
    expect(await create({ caller: caller.client as never })).toEqual({ ok: false, reason: 'tee_unavailable' });
  });

  it('a ball where nobody can log in, and says which', async () => {
    for (const user of db.rows('users')) if (['p5', 'p6', 'p7'].includes(user.id as string)) user.is_guest = true;
    expect(await create()).toEqual({ ok: false, reason: 'only_guests', balls: [2] });
    expect(left()).toEqual(NOTHING);
  });
  it('a size that is not switched on', async () => {
    expect(await create({ allowedSizes: [] })).toEqual({ ok: false, reason: 'size_not_allowed' });
    expect(db.ops.filter((op) => op.kind !== 'select')).toEqual([]);
  });

  it('a player who is in two balls', async () => {
    const balls = request().balls.map((ball) => [...ball]) as KnockoutRequest['balls'];
    balls[1][0] = 'p1';
    expect(await create({ request: request(8, { balls }) })).toEqual({ ok: false, reason: 'player_twice' });
  });

  it('a name that has no room for the ball', async () => {
    expect(await create({ request: request(8, { name: 'x'.repeat(104) }) })).toEqual({ ok: false, reason: 'text_too_long' });
  });

  it.each([
    ['a tee from another course', { id: 'tee', course_id: 'other', archived_at: null }],
    ['a tee that is put away', { id: 'tee', course_id: 'course', archived_at: '2026-01-01' }],
  ])('%s', async (_name, tee) => {
    db.rows('tee_boxes').splice(0, 1, tee);
    expect(await create()).toEqual({ ok: false, reason: 'tee_unavailable' });
  });

  it('a player the organiser cannot invite, and says which', async () => {
    eligible.mockResolvedValue(new Set(PLAYERS.filter((id) => !['p3', 'p8'].includes(id))));
    expect(await create()).toEqual({ ok: false, reason: 'player_not_allowed', userIds: ['p3'] });
    expect(left()).toEqual(NOTHING);
  });

  it('a guest who is not the organiser’s', async () => {
    db.rpcs.foreign_guest_ids = () => ({ data: ['p8'] });
    expect(await create()).toEqual({ ok: false, reason: 'player_not_allowed', userIds: ['p8'] });
  });

  it.each([
    ['the organiser, with a guest they may invite', {}],
    ['a global admin', { actorId: 'admin', isAdmin: true }],
  ])('nobody can say who is a guest: an error, and nothing is written, for %s', async (_name, who) => {
    // p5, p6, p7 and the guest p8 may all be invited, so only the read can stop it.
    eligible.mockResolvedValue(new Set(PLAYERS));
    db.failNext('select users');
    await expect(create(who)).rejects.toThrow();
    expect(left()).toEqual(NOTHING);
    expect(await create(who)).toEqual({ ok: true, id: 'k1' });
  });

  it('whose guest it is cannot be read: an error, and nothing is written', async () => {
    db.failNext('rpc foreign_guest_ids');
    await expect(create()).rejects.toThrow();
    expect(left()).toEqual(NOTHING);
  });

  it('nobody can be read as somebody to invite: everybody but the organiser and the guest is refused', async () => {
    eligible.mockResolvedValue(new Set());
    expect(await create()).toEqual({ ok: false, reason: 'player_not_allowed', userIds: ['p2', 'p3', 'p4', 'p5', 'p6', 'p7'] });
  });

  it('a global admin may add anybody, as elsewhere', async () => {
    eligible.mockResolvedValue(new Set());
    expect(await create({ actorId: 'admin', isAdmin: true })).toEqual({ ok: true, id: 'k1' });
  });
});
