import { beforeEach, describe, expect, it, vi } from 'vitest';

let error: { status: number } | null = null;
let user: { id: string } | null = { id: 'me' };
let userError: { status: number } | null = null;
const signOut = vi.fn(async () => ({ error }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => ({ auth: { signOut, getUser: async () => ({ data: { user }, error: userError }) } }) }));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => ['sb-x-auth-token.0', 'sb-x-auth-token.1', 'NEXT_LOCALE'].map((name) => ({ name, value: 'v' })),
  }),
}));

const { POST } = await import('./route');

async function post(scope?: string) {
  const body = scope ? new URLSearchParams({ scope }) : undefined;
  const res = await POST(new Request('https://tornygolf.no/logout', { method: 'POST', body }));
  return {
    status: res.status,
    to: res.headers.get('location'),
    removed: res.cookies.getAll().filter((cookie) => cookie.value === '' && cookie.path === '/').map((cookie) => cookie.name),
  };
}

beforeEach(() => {
  signOut.mockClear();
  error = null;
  user = { id: 'me' };
  userError = null;
});

it.each([
  ['no field: this browser only', undefined, 'local'],
  ['«Logg ut på alle enheter»', 'global', 'global'],
  ['an unknown value: this browser only', 'others', 'local'],
])('%s, and goes to login', async (_name, field, scope) => {
  expect(await post(field)).toEqual({ status: 303, to: 'https://tornygolf.no/login', removed: [] });
  expect(signOut.mock.calls).toEqual([[{ scope }]]);
});

it('all devices, but this browser is logged out already: the others were not reached', async () => {
  user = null;
  userError = { status: 403 };
  expect((await post('global')).to).toBe('https://tornygolf.no/login?error=other_devices_kept&next=/profile');
  expect((await post()).to).toBe('https://tornygolf.no/login');
});

it.each([429, 500, 503, 0])('all devices, and the player cannot be looked up (%s): never a login without a word', async (status) => {
  // auth-js may have removed the session by now, and then signOut has no error.
  user = null;
  userError = { status };
  expect((await post('global')).to).toBe('https://tornygolf.no/profile?logout=failed');
  expect(signOut).not.toHaveBeenCalled();
});

describe('Supabase answers with an error, and the session is still there', () => {
  beforeEach(() => void (error = { status: 503 }));

  it('this browser: the session cookies go anyway', async () => {
    expect(await post()).toEqual({
      status: 303,
      to: 'https://tornygolf.no/login',
      removed: ['sb-x-auth-token.0', 'sb-x-auth-token.1'],
    });
  });

  it('all devices: says that it did not happen, and stays logged in', async () => {
    expect(await post('global')).toEqual({ status: 303, to: 'https://tornygolf.no/profile?logout=failed', removed: [] });
  });
});
