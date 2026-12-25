import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSupabaseMock, makeLocaleRedirectMock, RedirectError } from '@/tests/serverActionMocks';

const redirectMock = makeLocaleRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string } | string) => redirectMock(arg),
}));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'no', getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => 'user-1' }));
vi.mock('@/lib/admin/auth', () => ({
  requireAdmin: async () => ({ userId: 'user-1' }),
  requireAdminOrCreator: async () => ({ userId: 'user-1', isAdmin: false }),
}));
let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => supabaseMock }));
// The form and the wizard are never reached: the page refuses before them.
vi.mock('@/app/[locale]/admin/games/new/GameForm', () => ({ GameForm: () => null }));
vi.mock('@/app/[locale]/admin/games/new/GameWizard', () => ({ GameWizard: () => null }));
vi.mock('@/app/[locale]/admin/games/[id]/actions', () => ({ startScheduledGameAction: vi.fn() }));
vi.mock('@/app/[locale]/admin/games/[id]/edit/actions', () => ({
  saveDraftAction: vi.fn(),
  publishFromDraftAction: vi.fn(),
  updateScheduledAction: vi.fn(),
}));

import AdminEditPage from '@/app/[locale]/admin/games/[id]/edit/page';
import CreatorEditPage from './page';

beforeEach(() => {
  redirectMock.mockClear();
});

describe('editing a cup group\'s scorecard (#3174)', () => {
  it.each([
    ['admin', AdminEditPage, '/admin/games/card-1', { is_round_card: true }, 'round_card_locked'],
    ['the organiser', CreatorEditPage, '/games/card-1', { is_round_card: true }, 'round_card_locked'],
    ['admin', AdminEditPage, '/admin/games/card-1', { source_game_id: 'card-0' }, 'derived_match_locked'],
    ['the organiser', CreatorEditPage, '/games/card-1', { source_game_id: 'card-0' }, 'derived_match_locked'],
  ])('the page sends %s back with the reason (%#)', async (_name, Page, detail, links, code) => {
    supabaseMock = buildSupabaseMock([{ data: { id: 'card-1', status: 'scheduled', ...links }, error: null }]);
    await expect(
      Page({ params: Promise.resolve({ id: 'card-1' }), searchParams: Promise.resolve({}) }),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(redirectMock).toHaveBeenCalledWith(expect.objectContaining({ href: `${detail}?error=${code}` }));
    const read = supabaseMock.__fromCalls.find((c) => c.method === 'select')?.args[0];
    expect(read).toContain('is_round_card');
    expect(read).toContain('source_game_id');
  });
});
