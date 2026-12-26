// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  createAdminClientMock,
  type QueryOp,
  type QueryResponse,
} from '@/lib/supabase/testing/adminClientMock';

/**
 * Type A (#3097): the guest rows from the native app go in with the service
 * role, past every database guard, so this route and its core
 * (`lib/games/addGuestRows.ts`) are the guard. Both are the real ones here,
 * and so is the gate (`authenticatedUserId`, `gameOrganiserAccess`) and the
 * guest lookup (`findGuestIds`). Only the ownership RPC is stubbed: the double
 * has no `rpc`, and the rule itself lives in SQL (`guest_usable_by`, 0251).
 */

const GAME_ID = '22222222-2222-2222-2222-222222222222';
const ORGANISER = '11111111-1111-1111-1111-111111111111';
const STRANGER = '99999999-9999-9999-9999-999999999999';
const GUEST_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const GUEST_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const FRIEND = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const ORGANISER_TOKEN = 'token-arrangor';
const STRANGER_TOKEN = 'token-fremmed';

let db: {
  gameExists: boolean;
  status: string;
  links: { is_round_card?: boolean; source_game_id?: string; tournament_id?: string };
  /** The games that read this round's strokes. */
  /** The games that read this one; `null`: the read fails. */
  readers: { id: string }[] | null;
  gameMode: string;
  teamSize: number | null;
  /** Ratings on the round's tee; `null` = the tee rates every category. */
  tee: Record<string, number | null> | null;
  guests: string[];
  /** Guests the caller may not use (`foreign_guest_ids`). */
  foreign: string[];
  foreignThrows: boolean;
  /** Active `game_players` rows on the round. */
  active: string[];
  /** The upsert answers with fewer rows than it got. */
  writeShort: boolean;
  /** The upsert is refused with this message. */
  writeError: string | null;
  upserts: QueryOp[];
};

function respond(op: QueryOp): QueryResponse {
  const value = (column: string) => op.filters.find((f) => f.column === column)?.value;

  if (op.table === 'games') {
    if (value('source_game_id') === GAME_ID) return db.readers ? { data: db.readers } : { error: { message: 'timeout' } };
    if (!db.gameExists || value('id') !== GAME_ID) return { data: null };
    if (op.columns === 'created_by, league_round_id') {
      return { data: { created_by: ORGANISER, league_round_id: null } };
    }
    return {
      data: {
        id: GAME_ID,
        status: db.status,
        ...db.links,
        game_mode: db.gameMode,
        mode_config: db.teamSize === null ? null : { team_size: db.teamSize },
        tee_boxes: db.tee,
      },
    };
  }

  if (op.table === 'users') {
    if (op.columns === 'is_admin') return { data: { is_admin: false } };
    // findGuestIds: `.in('id', ids).eq('is_guest', true)`.
    const ids = (value('id') as string[] | undefined) ?? [];
    return { data: ids.filter((id) => db.guests.includes(id)).map((id) => ({ id })) };
  }

  if (op.table === 'game_players') {
    if (op.kind === 'upsert') {
      db.upserts.push(op);
      if (db.writeError) return { data: null, error: { message: db.writeError } };
      const rows = op.rows ?? [];
      return { data: (db.writeShort ? rows.slice(1) : rows).map((r) => ({ user_id: r.user_id })) };
    }
    return { data: db.active.map((user_id) => ({ user_id })) };
  }

  throw new Error(`uventet spørring: ${op.kind} ${op.table}`);
}

const fake = createAdminClientMock({
  tokens: { [ORGANISER_TOKEN]: ORGANISER, [STRANGER_TOKEN]: STRANGER },
  respond: (op) => respond(op),
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));
vi.mock('@/lib/games/guestOwnership', () => ({
  findForeignGuestIds: async () => {
    if (db.foreignThrows) throw new Error('rpc failed');
    return new Set(db.foreign);
  },
}));
const revalidateTagMock = vi.fn();
vi.mock('next/cache', () => ({ revalidateTag: (...args: unknown[]) => revalidateTagMock(...args) }));

import { NextRequest } from 'next/server';
import { POST } from './route';

type Row = { user_id: string; team_number: number | null; flight_number: number | null; tee: string };

const row = (user_id: string, extra: Partial<Row> = {}): Row => ({
  user_id,
  team_number: null,
  flight_number: null,
  tee: 'M',
  ...extra,
});

function request({ token = `Bearer ${ORGANISER_TOKEN}`, body }: { token?: string | null; body?: unknown }) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token !== null) headers.authorization = token;
  return new NextRequest(`http://localhost/api/games/${GAME_ID}/guest-players`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body ?? { players: [row(GUEST_A)] }),
  });
}

const ctx = () => ({ params: Promise.resolve({ id: GAME_ID }) });

async function post(opts: Parameters<typeof request>[0] = {}) {
  const res = await POST(request(opts), ctx());
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

beforeEach(() => {
  vi.clearAllMocks();
  fake.reset();
  db = {
    gameExists: true,
    status: 'scheduled',
    links: {},
    gameMode: 'stroke_play',
    teamSize: null,
    tee: null,
    guests: [GUEST_A, GUEST_B],
    foreign: [],
    foreignThrows: false,
    active: [ORGANISER],
    writeShort: false,
    readers: [],
    writeError: null,
    upserts: [],
  };
});

describe('the gate', () => {
  it.each([
    [{ is_round_card: true }, []],
    [{ source_game_id: 'card-1' }, []],
    [{ tournament_id: 'cup-1' }, [{ id: 'back-9' }]],
  ])(
    'a cup group\'s scorecard, a match on it or a round others read (%o, %o) → 409 cup_roster_locked, nothing written (#3174)',
    async (links, readers) => {
      db.links = links;
      db.readers = readers;
      expect(await post()).toEqual({ status: 409, body: { error: 'game_locked', reason: 'cup_roster_locked' } });
      expect(db.upserts).toHaveLength(0);
      const read = fake.ops.find((op) => op.table === 'games' && op.columns?.includes('mode_config'));
      expect(read?.columns).toMatch(/is_round_card.*source_game_id/);
    },
  );

  it('whether matches read the round can not be read → 500 db_players, nothing written', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.links = { tournament_id: 'cup-1' };
    db.readers = null;
    expect(await post()).toEqual({ status: 500, body: { error: 'db_players' } });
    expect(db.upserts).toHaveLength(0);
  });

  it('without a token: 401, and nothing is read', async () => {
    expect(await post({ token: null })).toEqual({ status: 401, body: { error: 'unauthorized' } });
    expect(fake.ops).toEqual([]);
  });

  it('a caller who does not organise the round: 403, no rows', async () => {
    expect(await post({ token: `Bearer ${STRANGER_TOKEN}` })).toEqual({
      status: 403,
      body: { error: 'forbidden' },
    });
    expect(db.upserts).toEqual([]);
  });

  it('an unknown round: 404', async () => {
    db.gameExists = false;
    expect(await post()).toEqual({ status: 404, body: { error: 'not_found' } });
  });

  it('a round that has started: 409 game_locked', async () => {
    db.status = 'active';
    expect(await post()).toEqual({ status: 409, body: { error: 'game_locked' } });
    expect(db.upserts).toEqual([]);
  });

  it('a minicup that starts while the rows are written (0282): 409 game_locked', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.writeError = 'mini_cup_roster_locked';
    expect(await post()).toEqual({ status: 409, body: { error: 'game_locked' } });
  });

  it('a draft: 409 game_locked (the app never makes one)', async () => {
    db.status = 'draft';
    expect((await post()).status).toBe(409);
  });
});

describe('the ids', () => {
  it('an id that is not a guest: 403 not_guest, and no row', async () => {
    expect(await post({ body: { players: [row(GUEST_A), row(FRIEND)] } })).toEqual({
      status: 403,
      body: { error: 'not_guest' },
    });
    expect(db.upserts).toEqual([]);
  });

  it('another organiser’s guest: 403 foreign_guest, and no row', async () => {
    db.foreign = [GUEST_B];
    expect(await post({ body: { players: [row(GUEST_A), row(GUEST_B)] } })).toEqual({
      status: 403,
      body: { error: 'foreign_guest' },
    });
    expect(db.upserts).toEqual([]);
  });

  it('a failed ownership lookup refuses: 500, no row', async () => {
    db.foreignThrows = true;
    expect(await post()).toEqual({ status: 500, body: { error: 'db_players' } });
    expect(db.upserts).toEqual([]);
  });
});

describe('the body', () => {
  it.each([
    ['no list', {}],
    ['an empty list', { players: [] }],
    ['an id that is not a uuid', { players: [row('gjest-1')] }],
    ['a tee category that does not exist', { players: [row(GUEST_A, { tee: 'X' })] }],
    ['a team that is not a whole number', { players: [row(GUEST_A, { team_number: 1.5 })] }],
    ['the same guest twice', { players: [row(GUEST_A), row(GUEST_A)] }],
  ])('%s: 400 invalid_body, nothing written', async (_label, body) => {
    expect(await post({ body })).toEqual({ status: 400, body: { error: 'invalid_body' } });
    expect(db.upserts).toEqual([]);
  });
});

describe('the cap', () => {
  it('a best ball round with no room left: 409 game_full', async () => {
    db.gameMode = 'best_ball';
    db.teamSize = 2;
    // Best ball in pairs takes 40; 39 are on, two more do not fit.
    db.active = Array.from({ length: 39 }, (_, i) => `p-${i}`);
    expect(await post({ body: { players: [row(GUEST_A), row(GUEST_B)] } })).toEqual({
      status: 409,
      body: { error: 'game_full' },
    });
  });

  it('room for exactly the last guest: written', async () => {
    db.gameMode = 'best_ball';
    db.teamSize = 2;
    db.active = Array.from({ length: 39 }, (_, i) => `p-${i}`);
    expect((await post()).status).toBe(200);
  });

  it('a retry does not count a guest already on the roster twice', async () => {
    db.gameMode = 'best_ball';
    db.teamSize = 2;
    db.active = [...Array.from({ length: 39 }, (_, i) => `p-${i}`), GUEST_A];
    expect((await post()).status).toBe(200);
  });
});

describe('the write', () => {
  it('upserts the rows on (game_id, user_id), accepted, with team and flight', async () => {
    const res = await post({
      body: { players: [row(GUEST_A, { team_number: 2, flight_number: 1, tee: 'D' }), row(GUEST_B)] },
    });

    expect(res).toEqual({ status: 200, body: { added: 2 } });
    expect(db.upserts).toHaveLength(1);
    const op = db.upserts[0]!;
    expect(op.onConflict).toBe('game_id,user_id');
    expect(op.rows).toEqual([
      expect.objectContaining({
        game_id: GAME_ID,
        user_id: GUEST_A,
        team_number: 2,
        flight_number: 1,
        tee_gender: 'ladies',
        course_handicap: null,
        accepted_at: expect.any(String),
      }),
      expect.objectContaining({ user_id: GUEST_B, tee_gender: 'mens', team_number: null }),
    ]);
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
  });

  it('clamps the category to the tee: a ladies guest on a tee with only men’s ratings plays from mens', async () => {
    db.tee = {
      slope_mens: 130,
      course_rating_mens: 71.2,
      par_total_mens: 72,
      slope_ladies: null,
      course_rating_ladies: null,
      par_total_ladies: null,
      slope_juniors: null,
      course_rating_juniors: null,
      par_total_juniors: null,
    };
    await post({ body: { players: [row(GUEST_A, { tee: 'D' })] } });

    expect(db.upserts[0]!.rows).toEqual([expect.objectContaining({ tee_gender: 'mens' })]);
  });

  it('fewer rows back than sent is a failure (trap 2): 500, no cache expiry', async () => {
    db.writeShort = true;
    expect(await post({ body: { players: [row(GUEST_A), row(GUEST_B)] } })).toEqual({
      status: 500,
      body: { error: 'db_players' },
    });
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });
});
