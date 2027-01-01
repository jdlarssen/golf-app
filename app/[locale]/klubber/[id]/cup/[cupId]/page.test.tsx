import { expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => ({}) }));
vi.mock('@/lib/admin/auth', () => ({
  requireAdminOrClubAdminOfCup: async () => ({ userId: 'siri', isAdmin: false, groupId: 'klubb' }),
}));
vi.mock('@/app/[locale]/admin/cup/[id]/CupManagement', () => ({ CupManagement: () => null }));

import KlubbCupManagePage from './page';

/** #3174: without the viewer, no match that is not finished has a link. */
it('the page tells the match list who is looking', async () => {
  const page = await KlubbCupManagePage({
    params: Promise.resolve({ id: 'klubb', cupId: 'cup' }),
    searchParams: Promise.resolve({}),
  });
  expect(page.props).toMatchObject({ variant: 'club', viewer: { id: 'siri', isAdmin: false } });
});
