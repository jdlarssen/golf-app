// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';
import metAnswer from '@/lib/weather/__fixtures__/met-compact-stiklestad-2026-12-20.json';

/**
 * Type A (#2464 PR 2): the app's weather route. The access check
 * (`authenticatedUserId`) and the place lookup (`coursePosition`) are real;
 * the database is the admin mock and MET is a mocked `fetch`.
 */

const TOKEN = 'token-spiller';
const WITH_PLACE = '11111111-1111-4111-8111-111111111111';
const WITHOUT_PLACE = '22222222-2222-4222-8222-222222222222';

const fake = createAdminClientMock({
  tokens: { [TOKEN]: 'spiller' },
  respond: (op) => {
    const id = op.filters.find((f) => f.column === 'id' || f.column === 'course_id')?.value;
    if (op.kind === 'select' && op.table === 'courses') {
      return id === WITH_PLACE
        ? { data: { name: 'Stiklestad Golfklubb', lat: 63.8173, lng: 11.4145, position_checked_at: '2026-12-20T10:00:00Z' } }
        : { data: { name: 'Testbane uten sted', lat: null, lng: null, position_checked_at: '2026-12-20T10:00:00Z' } };
    }
    if (op.kind === 'select' && op.table === 'green_pins') return { data: [] };
    throw new Error(`uventet spørring: ${op.kind} ${op.table}`);
  },
});

vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));

import { NextRequest } from 'next/server';
import { GET } from './route';

function call(id: string, token?: string) {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  return GET(new NextRequest(`http://localhost/api/courses/${id}/weather`, { headers }), {
    params: Promise.resolve({ id }),
  });
}

describe('GET /api/courses/[id]/weather', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => new Response(JSON.stringify(metAnswer), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('gives 401 without a token', async () => {
    const res = await call(WITH_PLACE);
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('gives 401 for a token GoTrue does not know', async () => {
    expect((await call(WITH_PLACE, 'ukjent')).status).toBe(401);
  });

  it('gives 404 for an id that is not a course id', async () => {
    const res = await call('ikke-en-id', TOKEN);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });

  it('gives 200 with null for a course without a place, and asks MET nothing', async () => {
    const res = await call(WITHOUT_PLACE, TOKEN);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ steps: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('gives 200 with the steps for a course with a place', async () => {
    const res = await call(WITH_PLACE, TOKEN);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { steps: Array<{ time: string; periodHours: number }> };
    expect(body.steps.length).toBe(metAnswer.properties.timeseries.length - 1);
    expect(body.steps[0]).toMatchObject({ time: '2026-12-20T13:00:00Z', symbolCode: 'fair_night', periodHours: 1 });
    expect(String(fetchMock.mock.calls[0][0])).toContain('lat=63.8173&lon=11.4145');
  });

  it('gives 200 with null when MET does not answer', async () => {
    fetchMock.mockImplementation(async () => new Response('{}', { status: 503 }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await call(WITH_PLACE, TOKEN);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ steps: null });
    warn.mockRestore();
  });
});
