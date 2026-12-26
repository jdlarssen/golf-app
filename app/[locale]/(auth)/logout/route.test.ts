import { beforeEach, expect, it, vi } from 'vitest';

const signOut = vi.fn(async () => ({ error: null }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => ({ auth: { signOut } }) }));

const { POST } = await import('./route');
beforeEach(() => signOut.mockClear());

it.each([
  ['no field: this browser only', undefined, 'local'],
  ['«Logg ut på alle enheter»', 'global', 'global'],
  ['an unknown value: this browser only', 'others', 'local'],
])('%s, and goes to login', async (_name, field, scope) => {
  const body = field ? new URLSearchParams({ scope: field }) : undefined;
  const res = await POST(new Request('https://tornygolf.no/logout', { method: 'POST', body }));
  expect(signOut.mock.calls).toEqual([[{ scope }]]);
  expect([res.status, res.headers.get('location')]).toEqual([303, 'https://tornygolf.no/login']);
});
