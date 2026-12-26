// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * Type A: a logout always reaches its route, also with a session that is dead
 * already. Sent to the login instead, it would leave the cookies in the browser
 * and make /logout the page to open after the next login.
 */

vi.mock('@/lib/supabase/middleware', () => ({
  createMiddlewareClient: () => ({
    supabase: { auth: { getUser: async () => ({ data: { user: null } }) } },
    response: new Response(null),
  }),
}));
vi.mock('next-intl/middleware', () => ({ default: () => () => new Response(null) }));

import { proxy } from './proxy';

it.each([
  ['/logout', false],
  ['/en/logout', false],
  ['/logout/noe', true],
])('%s goes to the login: %s', async (path, toLogin) => {
  const res = await proxy(new NextRequest(`https://tornygolf.no${path}`, { method: 'POST' }));
  expect((res.headers.get('location') ?? '').includes('/login')).toBe(toLogin);
});
