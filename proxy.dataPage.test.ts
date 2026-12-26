// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * #2332: «Dine data» (`/profile/konto`) sits behind the login like every
 * profile route. Without a session the proxy sends the visitor to the login
 * with the page in `next`, so they land back on it, in their own locale.
 * The page itself reads no data; this gate is what keeps it private.
 */

const getUser = vi.fn(async () => ({ data: { user: null } }));
vi.mock('@/lib/supabase/middleware', () => ({
  createMiddlewareClient: () => ({
    supabase: { auth: { getUser } },
    response: new Response(null),
  }),
}));

// The routing itself is next-intl's. Here only the auth gate in front of it counts.
vi.mock('next-intl/middleware', () => ({ default: () => () => new Response(null) }));

import { proxy } from './proxy';

const request = (path: string) => new NextRequest(`https://tornygolf.no${path}`);

beforeEach(() => getUser.mockClear());

describe('proxy and «Dine data»', () => {
  it.each([
    ['/profile/konto', '/login?next=%2Fprofile%2Fkonto'],
    ['/en/profile/konto', '/en/login?next=%2Fen%2Fprofile%2Fkonto'],
  ])('%s without a session goes to %s', async (path, target) => {
    const res = await proxy(request(path));

    expect(getUser).toHaveBeenCalled();
    const location = new URL(res.headers.get('location') ?? '', 'https://tornygolf.no');
    expect(`${location.pathname}${location.search}`).toBe(target);
  });
});

// #3044: the form asks for its own page when a send gets no answer, and reads a
// redirect as «signed out» (`whyNoAnswer` in SurveyForm.tsx).
it('a signed-out HEAD for the questionnaire goes to the login', async () => {
  const url = 'https://tornygolf.no/liga/44444444-4444-4444-8444-444444444444/sporreskjema?apnet=1&sporsmal=12';
  const res = await proxy(new NextRequest(url, { method: 'HEAD' }));

  expect(res.status).toBe(307);
  expect(new URL(res.headers.get('location') ?? '').pathname).toBe('/login');
});
