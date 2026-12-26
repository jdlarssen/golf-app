import { expect, it, vi } from 'vitest';

const signOut = vi.fn(async () => ({ error: null }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => ({ auth: { signOut } }) }));

const { POST } = await import('./route');

it('logs this browser out, not your other devices, and goes to login', async () => {
  const res = await POST(new Request('https://tornygolf.no/logout', { method: 'POST' }));
  expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  expect([res.status, res.headers.get('location')]).toEqual([303, 'https://tornygolf.no/login']);
});
