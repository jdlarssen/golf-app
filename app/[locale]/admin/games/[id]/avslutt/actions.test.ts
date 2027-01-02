import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSupabaseMock, makeLocaleRedirectMock, RedirectError } from '@/tests/serverActionMocks';

/**
 * `endGameWithSideWinners`: the read before the winners are parsed (#3199). The
 * finish itself is tested in `lib/games/endGameCore.test.ts`. The organiser and
 * the admin press the same button, each from their own page.
 */

const redirectMock = makeLocaleRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string } | string) => redirectMock(arg),
}));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'no' }));
const role = vi.hoisted(() => ({ isAdmin: false }));
vi.mock('@/lib/admin/auth', () => ({
  requireAdmin: vi.fn(),
  requireAdminOrCreator: async () => ({ userId: 'u-1', name: 'Kari', isAdmin: role.isAdmin }),
}));
const endGameCoreMock = vi.fn(async (..._args: unknown[]) => ({ ok: true }));
vi.mock('@/lib/games/endGameCore', () => ({ endGameCore: (...args: unknown[]) => endGameCoreMock(...args) }));
const remindMock = vi.fn();
vi.mock('@/lib/games/remindUnsubmitted', () => ({ sendReminders: (...args: unknown[]) => remindMock(...args) }));
let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => supabaseMock }));

import { endGameWithSideWinners, remindMissingPlayers } from './actions';

async function finish(game: { data: unknown; error: unknown }): Promise<string> {
  supabaseMock = buildSupabaseMock([game as never], {}, { strictSingle: true });
  const err = await endGameWithSideWinners('game-1', false, new FormData()).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(RedirectError);
  return (err as RedirectError).url;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe.each([
  ['the organiser', false, '/games/game-1'],
  ['an admin', true, '/admin/games/game-1'],
])('%s finishes a round with side contests', (_who, isAdmin, page) => {
  beforeEach(() => {
    role.isAdmin = isAdmin;
  });

  it.each([
    ['the round cannot be read', { data: null, error: { message: 'nede' } }, 'error=db_finish', 0],
    ['the round is gone', { data: null, error: null }, 'error=not_active', 0],
    ['the round is over', { data: { id: 'game-1', status: 'finished', side_ld_count: 0, side_ctp_count: 0 }, error: null }, 'error=not_active', 0],
    ['the round is being played', { data: { id: 'game-1', status: 'active', side_ld_count: 0, side_ctp_count: 0 }, error: null }, 'status=finished', 1],
  ])('%s', async (_what, game, answer, finished) => {
    expect(await finish(game)).toBe(`${page}?${answer}`);
    expect(endGameCoreMock).toHaveBeenCalledTimes(finished);
  });
});

describe('a reminder from the admin finish pages', () => {
  it.each([
    ['avslutt', 1, '?status=reminded'],
    // Everybody delivered while the page was open: it does not say «Purret».
    ['avslutt', 0, ''],
    ['avslutt-likevel', 1, '?status=reminded'],
    ['avslutt-likevel', 0, ''],
  ] as const)('%s with %i reminded', async (surface, reminded, query) => {
    remindMock.mockResolvedValue({ ok: true, reminded });
    const err = await remindMissingPlayers('game-1', surface).catch((e: unknown) => e);
    expect((err as RedirectError).url).toBe(`/admin/games/game-1/${surface}${query}`);
  });
});
