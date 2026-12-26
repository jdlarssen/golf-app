// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * #1286, #3199: the proxy answers 404 itself for a rules page that does not
 * exist, before the page starts streaming with status 200. A format nobody can
 * play yet has no page either.
 */

vi.mock('@/lib/supabase/middleware', () => ({
  createMiddlewareClient: () => ({
    supabase: { auth: { getUser: async () => ({ data: { user: null } }) } },
    response: new Response(null),
  }),
}));
vi.mock('next-intl/middleware', () => ({ default: () => () => new Response(null) }));

import { proxy } from './proxy';

describe('proxy and /spillformater/<slug>', () => {
  it.each([
    ['/spillformater/mini_cup', 404],
    ['/en/spillformater/mini_cup', 404],
    ['/spillformater/mixed_round', 404],
    ['/en/spillformater/mixed_round', 404],
    ['/spillformater/round_robin', 200],
  ])('%s → %i', async (path, status) => {
    const res = await proxy(new NextRequest(`https://tornygolf.no${path}`));
    expect(res.status).toBe(status);
  });
});
