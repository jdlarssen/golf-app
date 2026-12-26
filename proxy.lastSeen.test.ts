// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { OFF_APP_THRESHOLD_MS } from '@/lib/notifications/thresholds';

/**
 * Type A: the time of the last visit is written once per window and device, not
 * on every call. The mail rule in `notify.ts` reads the same threshold, so the
 * window must end before it does.
 *
 * Last: which signed-in pages no browser may keep.
 */

let userId = 'kari';
let writeError: { message: string } | null = null;
const writes: string[] = [];
vi.mock('@/lib/supabase/middleware', () => ({
  createMiddlewareClient: () => ({
    supabase: {
      auth: { getUser: async () => ({ data: { user: { id: userId } } }) },
      from: () => ({
        update: (row: { last_seen_at: string }) => ({
          eq: async (_column: string, id: string) => {
            expect(Date.parse(row.last_seen_at)).toBeGreaterThan(0);
            writes.push(id);
            return { error: writeError };
          },
        }),
      }),
    },
    response: () => ({ cookies: { getAll: () => [] } }),
  }),
}));
vi.mock('next-intl/middleware', async () => {
  const { NextResponse } = await import('next/server');
  return { default: () => () => NextResponse.next() };
});

import { proxy } from './proxy';

/** One browser: keeps the cookies it is given. */
let jar: Record<string, string>;
async function visit(path = '/klubbhuset') {
  const request = new NextRequest(`https://tornygolf.no${path}`, {
    headers: { cookie: Object.entries({ NEXT_LOCALE: 'no', ...jar }).map(([k, v]) => `${k}=${v}`).join('; ') },
  });
  const res = await proxy(request);
  for (const cookie of res.cookies.getAll()) jar[cookie.name] = cookie.value;
  return res;
}

beforeEach(() => {
  userId = 'kari';
  writeError = null;
  writes.length = 0;
  jar = {};
});

it('two calls in a row give one write', async () => {
  await visit();
  await visit('/venner');
  expect(writes).toEqual(['kari']);
});

it('another player in the same browser gives a new write', async () => {
  await visit();
  userId = 'per';
  await visit();
  expect(writes).toEqual(['kari', 'per']);
});

it('the cookie is out of reach for scripts, and ends before the player counts as away', async () => {
  const cookie = (await visit()).cookies.get('torny_seen')!;
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' });
  expect(cookie.maxAge! * 1000).toBeLessThan(OFF_APP_THRESHOLD_MS);
  expect(cookie.maxAge! * 1000).toBeGreaterThan(OFF_APP_THRESHOLD_MS / 2);
});

it('a write that failed is tried again on the next call', async () => {
  writeError = { message: 'down' };
  expect((await visit()).status).toBe(200);
  writeError = null;
  await visit();
  expect(writes).toEqual(['kari', 'kari']);
});

it.each([
  ['/profile', 'private, no-store'],
  ['/en/profile/slett-konto', 'private, no-store'],
  ['/klubbhuset', null],
  ['/games/1', null],
])('the browser may keep %s: %s', async (path, header) => {
  expect((await visit(path)).headers.get('cache-control')).toBe(header);
});
