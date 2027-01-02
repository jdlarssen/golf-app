import { describe, expect, it, vi } from 'vitest';
import { makeLocaleRedirectMock, RedirectError } from '@/tests/serverActionMocks';

/** The organiser's reminder: what the finish page is told. Who is reminded has its own suite. */

const redirectMock = makeLocaleRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string } | string) => redirectMock(arg),
}));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'no' }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => ({}) }));
vi.mock('@/lib/admin/auth', () => ({ requireAdminOrCreator: vi.fn() }));
const remindMock = vi.fn();
vi.mock('@/lib/games/remindUnsubmitted', () => ({ sendReminders: (...args: unknown[]) => remindMock(...args) }));

import { remindMissingPlayers } from './actions';

describe('remindMissingPlayers', () => {
  it.each([
    [{ ok: true, reminded: 2 }, '/games/game-1/avslutt?status=reminded'],
    // Everybody delivered while the page was open: it does not say «Purret».
    [{ ok: true, reminded: 0 }, '/games/game-1/avslutt'],
    [{ ok: false, reason: 'not_active' }, '/games/game-1/avslutt'],
  ])('core says %j → %s', async (result, url) => {
    remindMock.mockResolvedValue(result);
    const err = await remindMissingPlayers('game-1').catch((e: unknown) => e);
    expect((err as RedirectError).url).toBe(url);
  });
});
