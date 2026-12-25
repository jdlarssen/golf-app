// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createAdminClientMock, type QueryOp } from '@/lib/supabase/testing/adminClientMock';

/**
 * Type A (#3174, criterion 12): what the scoring link's routes refuse. The rules
 * for a stroke live in `save_scoring_link_strokes` and are tested against the
 * database (`supabase/tests/scoring_links_test.sql`); here the database's answer
 * is given, and the route must pass it on and write nothing else.
 */

const KEY = 'K'.repeat(27);
const WRONG_KEY = 'W'.repeat(27);
const GAME = '55555555-5555-4555-8555-555555555555';
const GUEST = '11111111-1111-4111-8111-111111111111';
const MEMBER = '22222222-2222-4222-8222-222222222222';
const OUTSIDER = '99999999-9999-4999-8999-999999999999';
const AT = '2027-05-08T10:00:00.000Z';

let status: 'scheduled' | 'active' | 'finished' = 'active';
let guestDeliveredAt: string | null = null;
let gameMode = 'solo_strokeplay';
let modeConfig: object | null = null;
let matches: { game_mode: string; hole_from: number; hole_to: number }[] = [];
let outcome = 'saved';
let allowed: (bucket: string) => boolean = () => true;

const fake = createAdminClientMock({
  respond(op: QueryOp) {
    switch (op.table) {
      case 'games':
        if (!op.single) return { data: matches };
        return {
          data: {
            id: GAME,
            name: 'Vårcupen – Gruppe 1',
            status,
            game_mode: gameMode,
            mode_config: modeConfig,
            course_id: 'course',
            tournament_id: 'cup',
            tournament_match_label: 'Gruppe 1',
            scheduled_tee_off_at: AT,
            timezone: 'Europe/Oslo',
          },
        };
      case 'tournaments':
        return { data: { name: 'Vårcupen', team_1_name: 'Furu', team_2_name: 'Gran' } };
      case 'course_holes':
        return {
          data: Array.from({ length: 18 }, (_, i) => ({
            hole_number: i + 1,
            stroke_index: i + 1,
            par_mens: 4,
            par_ladies: 5,
            par_juniors: 4,
          })),
        };
      case 'game_players':
        return {
          data: [
            row(MEMBER, 2, 'mens', { name: 'Selma Haugen', nickname: null, is_guest: false }, null),
            row(GUEST, 1, 'ladies', { name: 'Even Moe', nickname: null, is_guest: true }, guestDeliveredAt),
          ],
        };
      case 'scores':
        return { data: [{ user_id: GUEST, hole_number: 3, strokes: 6, client_updated_at: AT }] };
      default:
        throw new Error(`the route must not touch ${op.table}`);
    }
  },
});

function row(user_id: string, team_number: number, tee_gender: string, users: object, submitted_at: string | null) {
  return { user_id, team_number, tee_gender, users, submitted_at, withdrawn_at: null };
}

const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
  if (name === 'consume_admin_rate_limit') return { data: allowed(String(args.p_bucket)), error: null };
  if (name === 'find_scoring_link') {
    return { data: args.p_link_key === KEY ? [{ link_id: 'link-1', game_id: GAME }] : [], error: null };
  }
  if (name === 'save_scoring_link_strokes') {
    const strokes = args.p_strokes as { player_id: string; hole: number }[];
    return { data: strokes.map(({ player_id, hole }) => ({ player_id, hole, outcome })), error: null };
  }
  throw new Error(`unexpected rpc ${name}`);
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => ({ ...fake.client, rpc }) }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.7' }) }));

const submit = vi.hoisted(() => vi.fn());
vi.mock('@/lib/games/submitScorecardCore', () => ({ submitScorecardCore: submit }));

import { GET as read } from './route';
import { POST as save } from './slag/route';
import { POST as deliver } from './lever/route';

function request(body?: unknown, key: string | null = KEY): NextRequest {
  return new NextRequest('https://tornygolf.no/api/foring', {
    method: body === undefined ? 'GET' : 'POST',
    headers: key ? { authorization: `Bearer ${key}` } : {},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const oneStroke = (over: object = {}) => ({
  strokes: [{ playerId: GUEST, hole: 1, strokes: 5, at: AT, ...over }],
});
const saveCalls = () => rpc.mock.calls.filter(([name]) => name === 'save_scoring_link_strokes');

const logged = [vi.spyOn(console, 'error'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'log')];

beforeEach(() => {
  status = 'active';
  guestDeliveredAt = null;
  gameMode = 'solo_strokeplay';
  modeConfig = null;
  matches = [];
  outcome = 'saved';
  allowed = () => true;
  fake.reset();
  rpc.mockClear();
  submit.mockReset().mockResolvedValue({ ok: true, alreadySubmitted: false, submitted: 1, alsoDelivered: 0 });
  logged.forEach((spy) => spy.mockReset().mockImplementation(() => {}));
});
afterEach(() => {
  // The key is never in a log line, whatever went wrong.
  const lines = logged.flatMap((spy) => spy.mock.calls).map((call) => call.map(String).join(' '));
  expect(lines.filter((line) => line.includes(KEY) || line.includes(WRONG_KEY))).toEqual([]);
});

describe('GET /api/foring', () => {
  it('shows first names, par and strokes for the group, and nothing else about the players', async () => {
    const answer = await read(request());
    expect(answer.status).toBe(200);
    expect(answer.headers.get('cache-control')).toBe('no-store');
    const body = await answer.json();
    expect(body).toMatchObject({ state: 'active', card: { cupName: 'Vårcupen', group: 'Gruppe 1' } });
    expect(body.card.players).toEqual([
      {
        id: GUEST,
        name: 'Even',
        isGuest: true,
        delivered: false,
        pars: Array(18).fill(5),
        strokes: { 3: { strokes: 6, at: AT } },
      },
      { id: MEMBER, name: 'Selma', isGuest: false, delivered: false, pars: Array(18).fill(4), strokes: {} },
    ]);
  });

  it('says who shares a ball on which holes, and what the group plays on the others', async () => {
    modeConfig = { kind: 'solo_strokeplay', team_ball: [{ from: 1, to: 9, format: 'foursomes_matchplay' }] };
    matches = [
      { game_mode: 'foursomes_matchplay', hole_from: 1, hole_to: 9 },
      { game_mode: 'singles_matchplay', hole_from: 10, hole_to: 18 },
      { game_mode: 'singles_matchplay', hole_from: 10, hole_to: 18 },
      { game_mode: 'fourball_matchplay', hole_from: 10, hole_to: 18 },
    ];
    const { card } = await (await read(request())).json();
    expect(card.teams).toEqual([
      { name: 'Furu', ownerId: GUEST, playerIds: [GUEST] },
      { name: 'Gran', ownerId: MEMBER, playerIds: [MEMBER] },
    ]);
    expect(card.holeGames).toEqual([...Array(9).fill(['foursomes']), ...Array(9).fill(['bestBall', 'singles'])]);
  });

  it('shows only that the round is finished after the end', async () => {
    status = 'finished';
    expect(await (await read(request())).json()).toEqual({ state: 'finished' });
    expect(fake.ops.map((op) => op.table)).toEqual(['games']);
  });

  it('says that the round has not started', async () => {
    status = 'scheduled';
    expect(await (await read(request())).json()).toMatchObject({ state: 'not_started' });
  });
});

describe('the gate for all three routes', () => {
  const routes = {
    read: (key: string | null) => read(request(undefined, key)),
    save: (key: string | null) => save(request(oneStroke(), key)),
    deliver: (key: string | null) => deliver(request({ playerIds: [GUEST] }, key)),
  };

  it.each(Object.entries(routes))(
    '%s: a wrong key, a link turned off and no key get the same answer, and nothing is read or written',
    async (_, call) => {
      for (const key of [WRONG_KEY, 'short', null]) {
        const answer = await call(key);
        expect(answer.status).toBe(404);
        expect(await answer.json()).toEqual({ state: 'link_off' });
      }
      expect(fake.ops).toEqual([]);
      expect(saveCalls()).toEqual([]);
      expect(submit).not.toHaveBeenCalled();
    },
  );

  it.each(Object.entries(routes))('%s: too many calls are refused', async (_, call) => {
    allowed = (bucket) => !bucket.startsWith('scoring-link-ip:');
    expect((await call(KEY)).status).toBe(429);
    allowed = (bucket) => bucket.startsWith('scoring-link-ip:');
    expect((await call(KEY)).status).toBe(429);
    expect(saveCalls()).toEqual([]);
  });

  it('the limits are counted on the address and the link id, never on the key', async () => {
    await read(request());
    const buckets = rpc.mock.calls.flatMap(([name, args]) =>
      name === 'consume_admin_rate_limit' ? [args.p_bucket] : [],
    );
    expect(buckets).toEqual(['scoring-link-ip:203.0.113.7', 'scoring-link:link-1']);
  });
});

describe('POST /api/foring/slag', () => {
  it('gives the strokes to the database and answers with the card', async () => {
    const answer = await save(request(oneStroke()));
    expect(answer.status).toBe(200);
    expect(await answer.json()).toMatchObject({
      outcomes: [{ playerId: GUEST, hole: 1, outcome: 'saved' }],
      link: { state: 'active' },
    });
    expect(saveCalls()).toEqual([
      [
        'save_scoring_link_strokes',
        {
          p_link_key: KEY,
          p_strokes: [{ player_id: GUEST, hole: 1, strokes: 5, client_updated_at: AT }],
        },
      ],
    ]);
  });

  it.each([
    ['a player from another group', { playerId: OUTSIDER }, 'not_in_group'],
    ['hole 0', { hole: 0 }, 'bad_hole'],
    ['hole 19', { hole: 19 }, 'bad_hole'],
    ['a card that is delivered', {}, 'locked'],
    ['a round that has not started', {}, 'not_started'],
    ['a round that is finished', {}, 'finished'],
  ])('%s is refused with its reason', async (_, over, refusal) => {
    outcome = refusal;
    const body = await (await save(request(oneStroke(over)))).json();
    expect(body.outcomes).toEqual([{ playerId: GUEST, hole: 1, ...over, outcome: refusal }]);
  });

  it('a link turned off between the gate and the write gets the same answer as a wrong key', async () => {
    outcome = 'link_off';
    const answer = await save(request(oneStroke()));
    expect(answer.status).toBe(404);
    expect(await answer.json()).toEqual({ state: 'link_off' });
  });

  it.each([
    ['no strokes', { strokes: [] }],
    ['no list', {}],
    ['not a player id', oneStroke({ playerId: 'x' })],
    ['half a stroke', oneStroke({ strokes: 4.5 })],
    ['no time', oneStroke({ at: 'nå' })],
    ['more than a full card', { strokes: Array(73).fill(oneStroke().strokes[0]) }],
  ])('%s is a bad request, and the database is not asked', async (_, body) => {
    expect((await save(request(body))).status).toBe(400);
    expect(saveCalls()).toEqual([]);
  });

  it('a database error is a 500 without the key in the log', async () => {
    rpc.mockImplementationOnce(async () => ({ data: true, error: null }));
    rpc.mockImplementationOnce(async () => {
      throw new Error('connection reset');
    });
    expect((await save(request(oneStroke()))).status).toBe(500);
  });
});

describe('POST /api/foring/lever', () => {
  it('delivers a guest’s card with the common core', async () => {
    const answer = await deliver(request({ playerIds: [GUEST] }));
    expect(answer.status).toBe(200);
    expect(await answer.json()).toMatchObject({ delivered: [GUEST] });
    expect(submit.mock.calls.map((call) => call.slice(1))).toEqual([[GAME, GUEST]]);
  });

  it.each([
    ['a player with an account', [MEMBER]],
    ['a guest together with a player with an account', [GUEST, MEMBER]],
    ['a player from another group', [OUTSIDER]],
    ['nobody', []],
  ])('%s is refused, and nothing is delivered', async (_, playerIds) => {
    expect((await deliver(request({ playerIds }))).status).toBe(403);
    expect(submit).not.toHaveBeenCalled();
  });

  it('delivers a guest named twice once', async () => {
    const answer = await deliver(request({ playerIds: [GUEST, GUEST] }));
    expect(await answer.json()).toMatchObject({ delivered: [GUEST] });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('a list longer than the card is a bad request, and nothing is delivered', async () => {
    const answer = await deliver(request({ playerIds: Array(3).fill(GUEST) }));
    expect(answer.status).toBe(400);
    expect(await answer.json()).toEqual({ error: 'bad_request' });
    expect(submit).not.toHaveBeenCalled();
  });

  // The core delivers the whole team there, also a teammate with an account.
  it.each(['texas_scramble', 'foursomes_matchplay'])('a team-ball round (%s) is not delivered', async (mode) => {
    gameMode = mode;
    expect((await deliver(request({ playerIds: [GUEST] }))).status).toBe(500);
    expect(submit).not.toHaveBeenCalled();
  });

  it.each(['scheduled', 'finished'] as const)('a %s round is refused', async (roundStatus) => {
    status = roundStatus;
    const answer = await deliver(request({ playerIds: [GUEST] }));
    expect(answer.status).toBe(409);
    expect(submit).not.toHaveBeenCalled();
  });

  it('a delivery that fails in the core is a 500', async () => {
    submit.mockResolvedValue({ ok: false, reason: 'db' });
    expect((await deliver(request({ playerIds: [GUEST] }))).status).toBe(500);
  });
});
