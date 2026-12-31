// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { createAdminClientMock, type QueryOp } from '@/lib/supabase/testing/adminClientMock';
import { isLinkKey } from '@/lib/scoringLink/linkKey';

/**
 * Type A (#3174): the organiser's scoring links. Who runs the cup is
 * `requireCupManager`'s rule and has its own tests; here it is a switch.
 */

const CUP = '44444444-4444-4444-8444-444444444444';
const GAME = '55555555-5555-4555-8555-555555555555';
const OLD_KEY = 'O'.repeat(27);

let manager = true;
let caller = 'arrangør';
vi.mock('@/lib/cup/cupRouteGate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/cup/cupRouteGate')>()),
  requireCupManager: async () =>
    manager
      ? { ok: true, userId: caller }
      : { ok: false, response: NextResponse.json({ error: 'not_manager' }, { status: 403 }) },
}));

let ownCard = true;
/** The round is saved again between the read of the card and the write. */
let goneMeanwhile = false;
let modeConfig: object | null = null;
let entered: Record<string, number[]> | null = null;
let akselPlays = false;
const fake = createAdminClientMock({
  respond(op: QueryOp) {
    if (op.table === 'scoring_links') {
      if (goneMeanwhile) ownCard = false;
      return { data: [] };
    }
    if (op.table === 'scores') {
      const stroke = (user_id: string, hole_number: number, scoring_link_id: string | null) => ({
        game_id: GAME,
        user_id,
        hole_number,
        strokes: 4,
        client_updated_at: 't1',
        scoring_link_id,
      });
      if (entered) return { data: Object.entries(entered).flatMap(([name, holes]) => holes.map((hole) => stroke(name, hole, 'link'))) };
      return {
        data: [
          stroke('tuva', 11, 'link'),
          stroke('tuva', 1, null),
          stroke('selma', 1, null),
          stroke('tuva', 2, null),
          stroke('aksel', 2, null),
          ...(akselPlays ? [stroke('aksel', 1, null)] : []),
        ],
      };
    }
    if (op.single) return { data: ownCard ? { id: GAME } : null };
    const player = (name: string, team_number: number, withdrawn_at: string | null = null) => ({
      user_id: name.split(' ')[0]!.toLowerCase(),
      team_number,
      withdrawn_at,
      users: { name, nickname: null },
    });
    return {
      data: [
        {
          id: GAME,
          status: 'active',
          created_by: 'arrangør',
          game_mode: 'solo_strokeplay',
          mode_config: modeConfig,
          tournament_match_label: 'Gruppe 1',
          game_players: [player('Tuva Lie', 2), player('Selma Haugen', 1), player('Aksel By', 1, akselPlays ? null : 'x')],
          scoring_links: [
            { link_key: 'R'.repeat(27), created_at: 'a', revoked_at: 'b' },
            { link_key: OLD_KEY, created_at: 'c', revoked_at: null },
          ],
        },
      ],
    };
  },
});
let created: Record<string, unknown>;
const rpc = vi.fn(async (_name: string, args: Record<string, unknown>) => ({
  data: [{ outcome: 'ok', active_key: args.p_link_key, active_since: 'now', is_new: true, ...created }],
  error: null,
}));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => ({ ...fake.client, rpc }) }));

import { DELETE, GET, POST } from './route';

const ctx = { params: Promise.resolve({ id: CUP }) };
const request = (method: string, body?: unknown) =>
  new NextRequest(`https://tornygolf.no/api/cup/${CUP}/scoring-links`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

beforeEach(() => {
  manager = true;
  caller = 'arrangør';
  ownCard = true;
  goneMeanwhile = false;
  modeConfig = null;
  akselPlays = false;
  entered = null;
  created = {};
  fake.reset();
  rpc.mockClear();
});

describe('/api/cup/[id]/scoring-links', () => {
  it('only the organiser gets in', async () => {
    manager = false;
    const answers = [
      await GET(request('GET'), ctx),
      await POST(request('POST', { gameId: GAME }), ctx),
      await DELETE(request('DELETE', { gameId: GAME }), ctx),
    ];
    expect(answers.map((answer) => answer.status)).toEqual([403, 403, 403]);
    expect(fake.ops).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('a manager who did not make the round cannot start it', async () => {
    caller = 'klubbadmin';
    const { groups } = await (await GET(request('GET'), ctx)).json();
    expect(groups[0].canStart).toBe(false);
  });

  it('lists the groups with the link that works', async () => {
    const answer = await GET(request('GET'), ctx);
    expect(answer.headers.get('cache-control')).toBe('no-store');
    expect(await answer.json()).toEqual({
      groups: [
        {
          gameId: GAME,
          group: 'Gruppe 1',
          active: true,
          finished: false,
          canStart: true,
          players: ['Selma', 'Tuva'],
          link: { url: `https://tornygolf.no/foring#${OLD_KEY}`, createdAt: 'c' },
          hadLink: true,
          linkStrokes: [{ userId: 'tuva', hole: 11, clientUpdatedAt: 't1' }],
          // Selma lacks hole 2. Aksel has withdrawn, so that stroke does not fill it.
          nextHole: 2,
        },
      ],
    });
  });

  it.each([
    ['went out on hole 10', { tuva: [10, 11, 12], selma: [10, 11, 12] }, 13],
    ['has one stroke on hole 10', { tuva: [10] }, 10],
    ['is from hole 1, with a player who came on hole 10', { tuva: [1, 2, 3, 10, 11], selma: [10, 11] }, 1],
  ])('the next hole of a group that %s (#3174)', async (_label, strokes, hole) => {
    entered = strokes;
    expect((await (await GET(request('GET'), ctx)).json()).groups[0].nextHole).toBe(hole);
  });

  it('needs one stroke per team on a team-ball hole', async () => {
    akselPlays = true;
    const nextHole = async () => (await (await GET(request('GET'), ctx)).json()).groups[0].nextHole;
    // Selma lacks hole 2, but there the team's stroke is on Aksel's row.
    expect(await nextHole()).toBe(2);
    modeConfig = { kind: 'solo_strokeplay', team_size: 1, team_ball: [{ from: 1, to: 9, format: 'foursomes_matchplay' }] };
    expect(await nextHole()).toBe(3);
  });

  it('makes a link with a fresh random key, and says when it replaces the old one', async () => {
    const first = await (await POST(request('POST', { gameId: GAME }), ctx)).json();
    await POST(request('POST', { gameId: GAME, replace: true }), ctx);

    const [one, two] = rpc.mock.calls.map(([, args]) => args);
    expect(isLinkKey(one!.p_link_key)).toBe(true);
    expect(one!.p_link_key).not.toBe(two!.p_link_key);
    expect([one!.p_replace, two!.p_replace]).toEqual([false, true]);
    expect(first.link.url).toBe(`https://tornygolf.no/foring#${one!.p_link_key}`);
  });

  it.each([
    ['not_found', 404],
    ['not_round_card', 409],
    ['finished', 409],
  ])('%s gives %i', async (outcome, status) => {
    created = { outcome };
    const answer = await POST(request('POST', { gameId: GAME }), ctx);
    expect(answer.status).toBe(status);
    expect(await answer.json()).toEqual({ error: outcome });
  });

  it('turns off only the link that works, on a card in this cup', async () => {
    expect((await DELETE(request('DELETE', { gameId: GAME }), ctx)).status).toBe(200);
    const write = fake.ops.find((op) => op.kind === 'update');
    expect(write).toMatchObject({
      table: 'scoring_links',
      filters: [
        { op: 'eq', column: 'game_id', value: GAME },
        { op: 'is', column: 'revoked_at', value: null },
      ],
    });

    fake.reset();
    ownCard = false;
    expect((await DELETE(request('DELETE', { gameId: GAME }), ctx)).status).toBe(404);
    expect(fake.ops.some((op) => op.kind === 'update')).toBe(false);
  });

  it('the card goes while the link is turned off: the organiser is told, and not that it is off', async () => {
    goneMeanwhile = true;
    expect((await DELETE(request('DELETE', { gameId: GAME }), ctx)).status).toBe(404);
  });

  it('needs a game id', async () => {
    expect((await POST(request('POST', { gameId: 'x' }), ctx)).status).toBe(400);
    expect((await DELETE(request('DELETE'), ctx)).status).toBe(400);
  });
});
