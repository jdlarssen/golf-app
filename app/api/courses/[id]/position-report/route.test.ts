// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';

/**
 * Type A (#2464 part 3): the app's position report. The access check and the
 * rule (`resolveCoursePosition`) are real; the database is the admin mock.
 */

const TOKEN = 'token-spiller';
const COURSE = '11111111-1111-4111-8111-111111111111';

type Game = { id: string; scheduled_tee_off_at: string | null; created_at: string; league_round_id: string | null };
let activeGames: Game[] = [];
let leagueRounds: Array<{ id: string; league_id: string }> = [];
let leagues: Array<{ id: string; is_simulator: boolean }> = [];
let seats: Array<{ game_id: string }> = [];
let course: { lat: number | null; lng: number | null; position_source: string | null } = {
  lat: 63.8173,
  lng: 11.4145,
  position_source: 'osm',
};
let reports: Array<{ lat: number; lng: number }> = [];

const fake = createAdminClientMock({
  tokens: { [TOKEN]: 'spiller' },
  respond: (op) => {
    if (op.table === 'games' && op.kind === 'select') return { data: activeGames };
    if (op.table === 'league_rounds' && op.kind === 'select') return { data: leagueRounds };
    if (op.table === 'leagues' && op.kind === 'select') return { data: leagues };
    if (op.table === 'game_players' && op.kind === 'select') return { data: seats };
    if (op.table === 'course_position_reports' && op.kind === 'upsert') {
      const row = op.rows?.[0] as { lat: number; lng: number };
      reports = [...reports, { lat: row.lat, lng: row.lng }];
      return { data: [{ course_id: COURSE }] };
    }
    if (op.table === 'course_position_reports' && op.kind === 'select') return { data: reports };
    if (op.table === 'courses' && op.kind === 'select') return { data: course };
    if (op.table === 'courses' && op.kind === 'update') return { data: [{ id: COURSE }] };
    throw new Error(`uventet spørring: ${op.kind} ${op.table}`);
  },
});

vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));

import { NextRequest } from 'next/server';
import { POST } from './route';

function call(body: unknown, token: string | null = TOKEN, id = COURSE) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  return POST(
    new NextRequest(`http://localhost/api/courses/${id}/position-report`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

const game = (over: Partial<Game> = {}): Game => ({
  id: 'game-1',
  scheduled_tee_off_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
  created_at: new Date(Date.now() - 48 * 3_600_000).toISOString(),
  league_round_id: null,
  ...over,
});

const writes = () => fake.ops.filter((op) => op.kind !== 'select');

describe('POST /api/courses/[id]/position-report', () => {
  beforeEach(() => {
    fake.ops.length = 0;
    activeGames = [game()];
    leagueRounds = [];
    leagues = [];
    seats = [{ game_id: 'game-1' }];
    course = { lat: 63.8173, lng: 11.4145, position_source: 'osm' };
    reports = [];
  });

  it('gives 401 without a token and writes nothing', async () => {
    expect((await call({ lat: 63.8, lng: 11.4 }, null)).status).toBe(401);
    expect(writes()).toEqual([]);
  });

  it('gives 404 for an id that is not a course id', async () => {
    expect((await call({ lat: 63.8, lng: 11.4 }, TOKEN, 'nope')).status).toBe(404);
  });

  it.each([
    ['no body', null],
    ['text', { lat: '63.8', lng: 11.4 }],
    ['out of bounds', { lat: 91, lng: 11.4 }],
  ])('gives 400 for %s', async (_label, body) => {
    expect((await call(body)).status).toBe(400);
    expect(writes()).toEqual([]);
  });

  it('gives 403 when no round is going on at the course', async () => {
    activeGames = [];
    const res = await call({ lat: 63.8, lng: 11.4 });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'not_playing' });
    expect(writes()).toEqual([]);
  });

  it('gives 403 for a game that has been active for days (teed off more than 12 hours ago)', async () => {
    activeGames = [game({ scheduled_tee_off_at: new Date(Date.now() - 30 * 3_600_000).toISOString() })];
    expect((await call({ lat: 63.8, lng: 11.4 })).status).toBe(403);
    expect(writes()).toEqual([]);
  });

  it('gives 403 for a round in a simulator league, whatever course it names', async () => {
    activeGames = [game({ league_round_id: 'round-1' })];
    leagueRounds = [{ id: 'round-1', league_id: 'league-1' }];
    leagues = [{ id: 'league-1', is_simulator: true }];
    expect((await call({ lat: 63.8, lng: 11.4 })).status).toBe(403);
    expect(writes()).toEqual([]);
  });

  it('lets a round in a league on the real course report', async () => {
    activeGames = [game({ league_round_id: 'round-1' })];
    leagueRounds = [{ id: 'round-1', league_id: 'league-1' }];
    leagues = [{ id: 'league-1', is_simulator: false }];
    expect((await call({ lat: 63.82, lng: 11.41 })).status).toBe(200);
  });

  it('asks only for seats the caller has not withdrawn from', async () => {
    await call({ lat: 63.82, lng: 11.41 });
    const seatRead = fake.ops.find((op) => op.table === 'game_players');
    expect(seatRead?.filters).toEqual(
      expect.arrayContaining([
        { op: 'eq', column: 'user_id', value: 'spiller' },
        { op: 'is', column: 'withdrawn_at', value: null },
      ]),
    );
  });

  it('gives 403 when the caller is not in the round', async () => {
    seats = [];
    expect((await call({ lat: 63.8, lng: 11.4 })).status).toBe(403);
    expect(writes()).toEqual([]);
  });

  it('keeps the report rounded to 3 decimals, with the caller from the token', async () => {
    await call({ lat: 63.817349, lng: 11.414549, accuracyM: 1200 });
    const upsert = fake.ops.find((op) => op.kind === 'upsert');
    expect(upsert?.rows?.[0]).toMatchObject({ course_id: COURSE, user_id: 'spiller', lat: 63.817, lng: 11.415 });
    // The accuracy is not kept: the approved privacy text does not name it.
    expect(upsert?.rows?.[0]).not.toHaveProperty('accuracy_m');
    expect(upsert?.onConflict).toBe('course_id,user_id');
  });

  it('confirms the place from the map with a report within 3 km', async () => {
    const res = await call({ lat: 63.82, lng: 11.41 });
    expect(await res.json()).toEqual({ changed: true });
    const update = fake.ops.find((op) => op.kind === 'update' && op.table === 'courses');
    expect(update?.payload).toMatchObject({ lat: 63.82, lng: 11.41, position_source: 'players' });
  });

  it('changes nothing for one report far away', async () => {
    const res = await call({ lat: 63.9, lng: 11.41 });
    expect(await res.json()).toEqual({ changed: false });
    expect(fake.ops.find((op) => op.kind === 'update')).toBeUndefined();
  });

  it('gives a course without a place the first report', async () => {
    course = { lat: null, lng: null, position_source: null };
    const res = await call({ lat: 59.9, lng: 10.7 });
    expect(await res.json()).toEqual({ changed: true });
    expect(fake.ops.find((op) => op.kind === 'update')?.payload).toMatchObject({ lat: 59.9, lng: 10.7, position_source: 'players' });
  });
});
