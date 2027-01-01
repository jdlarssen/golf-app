// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createAdminClientMock, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';

/**
 * Type A (#3097): «+ Gjest» from the native app makes the shadow user here.
 *
 * The gate (`authenticatedUserId`) and the validation (`parseGuestProfile`)
 * are the real ones. `createGuestUser` is stubbed: it talks to GoTrue's admin
 * API, which the double does not have, and its own branches (the profile
 * update, the compensating delete) have their suite in
 * `lib/games/createGuestPlayer.test.ts`.
 */

const ORGANISER = '11111111-1111-1111-1111-111111111111';
const GUEST = '44444444-4444-4444-4444-444444444444';
const TOKEN = 'token-arrangor';

/** What the read of the caller's guests answers. */
let listed: QueryResponse = { data: [] };

const fake = createAdminClientMock({
  tokens: { [TOKEN]: ORGANISER },
  respond: (op) => {
    if (op.table === 'users' && op.kind === 'select') return listed;
    throw new Error('POST reads nothing itself');
  },
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));

const createGuestUserMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('@/lib/games/createGuestPlayer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/games/createGuestPlayer')>();
  return { ...actual, createGuestUser: (...args: unknown[]) => createGuestUserMock(...args) };
});

const rateLimitMock = vi.fn<() => Promise<boolean>>(async () => true);
vi.mock('@/lib/admin/rateLimit', () => ({
  consumeAdminInviteRateLimit: (...args: unknown[]) => rateLimitMock(...(args as [])),
  getClientIp: async () => '203.0.113.7',
}));

import { NextRequest } from 'next/server';
import { GET, POST } from './route';

function request({ token, body }: { token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token !== undefined) headers.authorization = token;
  return new NextRequest('http://localhost/api/games/guests', {
    method: 'POST',
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const VALID = { name: 'Ola Gjest', hcp: '18,4', tee: 'M' };

beforeEach(() => {
  vi.clearAllMocks();
  fake.reset();
  rateLimitMock.mockResolvedValue(true);
  createGuestUserMock.mockResolvedValue({
    ok: true,
    userId: GUEST,
    placeholderEmail: 'gjest+x@guest.tornygolf.no',
  });
});

describe('GET /api/games/guests', () => {
  const list = (token?: string) =>
    GET(new NextRequest('http://localhost/api/games/guests', token ? { headers: { authorization: token } } : undefined));
  const guest = (id: string, name: string, hcp_index: string, at: string | null, over = {}) => ({
    id,
    name,
    hcp_index,
    gender: 'mens',
    level: 'normal',
    game_players: at ? [{ games: { id: `round-${at}`, created_at: at } }] : [],
    tournament_participants: [],
    ...over,
  });

  it('the caller’s own guests, newest first, and nothing private', async () => {
    listed = {
      data: [
        guest('bo', 'Bo', '18.4', '2026-12-01T10:00:00Z'),
        guest('anna', 'Anna', '24.6', '2026-12-20T10:00:00Z', { gender: 'ladies' }),
        guest('cato', 'Cato', '-2.0', null, {
          gender: null,
          level: 'junior',
          tournament_participants: [{ tournament_id: 'cup', created_at: '2026-12-10T10:00:00Z' }],
        }),
        guest('never', 'Aldri', '10.0', null),
      ],
    };
    const res = await list(`Bearer ${TOKEN}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      guests: [
        { id: 'anna', name: 'Anna', hcp_index: 24.6, tee: 'D' },
        { id: 'cato', name: 'Cato', hcp_index: -2, tee: 'J' },
        { id: 'bo', name: 'Bo', hcp_index: 18.4, tee: 'M' },
      ],
    });
    const [read] = fake.ops;
    expect(read.columns).not.toContain('email');
    expect(read.filters).toEqual([
      { op: 'eq', column: 'guest_created_by', value: ORGANISER },
      { op: 'eq', column: 'is_guest', value: true },
      { op: 'is', column: 'deleted_at', value: null },
    ]);
  });

  it('without a token: 401, and nothing is read', async () => {
    expect((await list()).status).toBe(401);
    expect(fake.ops).toEqual([]);
  });

  it('a failed read: 500', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    listed = { data: null, error: { message: 'boom' } };
    const res = await list(`Bearer ${TOKEN}`);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'guests_read_failed' });
  });
});

describe('POST /api/games/guests', () => {
  it('without a token: 401, and no guest is made', async () => {
    const res = await POST(request({ body: VALID }));

    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: 'unauthorized' });
    expect(createGuestUserMock).not.toHaveBeenCalled();
    expect(rateLimitMock).not.toHaveBeenCalled();
  });

  it('an empty name: 400 with the web error code, before the rate limit', async () => {
    const res = await POST(request({ token: `Bearer ${TOKEN}`, body: { ...VALID, name: '  ' } }));

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: 'guest_invalid_name' });
    expect(rateLimitMock).not.toHaveBeenCalled();
    expect(createGuestUserMock).not.toHaveBeenCalled();
  });

  it('a handicap over 54: 400 guest_invalid_hcp', async () => {
    const res = await POST(request({ token: `Bearer ${TOKEN}`, body: { ...VALID, hcp: '60' } }));

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: 'guest_invalid_hcp' });
  });

  it('a body that is not JSON: 400, not 500', async () => {
    const res = await POST(
      new NextRequest('http://localhost/api/games/guests', {
        method: 'POST',
        headers: { authorization: `Bearer ${TOKEN}` },
        body: 'ikke json',
      }),
    );

    expect(res.status).toBe(400);
  });

  it('over the limit: 429, and no guest is made', async () => {
    rateLimitMock.mockResolvedValue(false);

    const res = await POST(request({ token: `Bearer ${TOKEN}`, body: VALID }));

    expect(res.status).toBe(429);
    await expect(res.json()).resolves.toEqual({ error: 'rate_limited' });
    expect(createGuestUserMock).not.toHaveBeenCalled();
    // The bucket is the caller's own.
    expect(rateLimitMock).toHaveBeenCalledWith({ adminId: ORGANISER, ip: '203.0.113.7' });
  });

  it('«+2» is stored as -2, and the creator is the token’s user', async () => {
    const res = await POST(
      request({ token: `Bearer ${TOKEN}`, body: { name: 'Pro', hcp: '+2', tee: 'D' } }),
    );

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      id: GUEST,
      name: 'Pro',
      hcp_index: -2,
      tee: 'D',
      gender: 'ladies',
      level: 'normal',
    });
    expect(createGuestUserMock).toHaveBeenCalledWith(
      { name: 'Pro', hcpIndex: -2, tee: 'D' },
      { createdBy: ORGANISER },
    );
  });

  it('a junior guest has no gender and the junior level', async () => {
    const res = await POST(request({ token: `Bearer ${TOKEN}`, body: { ...VALID, tee: 'J' } }));

    await expect(res.json()).resolves.toMatchObject({ tee: 'J', gender: null, level: 'junior' });
  });

  it('a name the word filter refuses: 400 blocked_word', async () => {
    createGuestUserMock.mockResolvedValue({ ok: false, error: 'blocked_word' });

    const res = await POST(request({ token: `Bearer ${TOKEN}`, body: VALID }));

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: 'blocked_word' });
  });

  it('a failed auth user: 500 guest_auth_create_failed', async () => {
    createGuestUserMock.mockResolvedValue({ ok: false, error: 'guest_profile_update_failed' });

    const res = await POST(request({ token: `Bearer ${TOKEN}`, body: VALID }));

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: 'guest_auth_create_failed' });
  });
});
