// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';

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

const fake = createAdminClientMock({
  tokens: { [TOKEN]: ORGANISER },
  respond: () => {
    throw new Error('the route reads nothing itself');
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
import { POST } from './route';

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
