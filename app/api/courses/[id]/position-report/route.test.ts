// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';

/**
 * Type A (#2464 part 3): the app's position report. The access check and the
 * rule (`resolveCoursePosition`) are real; the database is the admin mock.
 */

const TOKEN = 'token-spiller';
const COURSE = '11111111-1111-4111-8111-111111111111';

let activeGames: Array<{ id: string }> = [];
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

const writes = () => fake.ops.filter((op) => op.kind !== 'select');

describe('POST /api/courses/[id]/position-report', () => {
  beforeEach(() => {
    fake.ops.length = 0;
    activeGames = [{ id: 'game-1' }];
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
    ['negative accuracy', { lat: 63.8, lng: 11.4, accuracyM: -1 }],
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

  it('gives 403 when the caller is not in the round', async () => {
    seats = [];
    expect((await call({ lat: 63.8, lng: 11.4 })).status).toBe(403);
    expect(writes()).toEqual([]);
  });

  it('keeps the report rounded to 3 decimals, with the caller from the token', async () => {
    await call({ lat: 63.817349, lng: 11.414549, accuracyM: 1200 });
    const upsert = fake.ops.find((op) => op.kind === 'upsert');
    expect(upsert?.rows?.[0]).toMatchObject({ course_id: COURSE, user_id: 'spiller', lat: 63.817, lng: 11.415, accuracy_m: 1200 });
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
