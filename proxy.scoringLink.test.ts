// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * Type A (#3174): a group without accounts opens the scoring link's page, so it
 * must not be sent to the login. It is one page, with nothing below it.
 */

const getUser = vi.fn(async () => ({ data: { user: null } }));
vi.mock('@/lib/supabase/middleware', () => ({
  createMiddlewareClient: () => ({ supabase: { auth: { getUser } }, response: new Response(null) }),
}));
vi.mock('next-intl/middleware', () => ({ default: () => () => new Response(null) }));

import { proxy } from './proxy';

const redirect = async (path: string) =>
  (await proxy(new NextRequest(`https://tornygolf.no${path}`))).headers.get('location') ?? '';

describe('proxy and the scoring link', () => {
  it.each(['/foring', '/en/foring'])('%s opens without a login', async (path) => {
    expect(await redirect(path)).not.toContain('/login');
    expect(getUser).not.toHaveBeenCalled();
  });

  it.each(['/foring/noe', '/foringer'])('%s is not public', async (path) => {
    expect(await redirect(path)).toContain('/login');
  });
});
