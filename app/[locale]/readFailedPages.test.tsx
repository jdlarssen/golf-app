import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';

/**
 * #3199: a read that fails is not «finnes ikke». Each page throws, so the
 * reader gets the error screen with the button to try again. No row still
 * answers as before: the page is not there, or the reader is sent back.
 */

class NotFound extends Error {}
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  notFound: () => {
    throw new NotFound('NEXT_NOT_FOUND');
  },
}));
vi.mock('@/i18n/navigation', () => ({
  Link: 'a',
  useRouter: () => ({}),
  usePathname: () => '/',
  redirect: ({ href }: { href: string }) => {
    throw new Error(`redirect ${href}`);
  },
}));
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: vi.fn(),
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => Object.assign((k: string) => k, { has: () => true }),
  getLocale: async () => 'no',
}));

const ME = '11111111-1111-4111-8111-111111111111';
const ID = '6f1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f7';
const FAILED = { message: 'upstream timeout', code: '57014' };

/** What each table answers. A table that is not here has no row. */
let answers: Record<string, { data?: unknown; error?: { message: string } }>;
const fake = createAdminClientMock({
  tokens: {},
  respond: (op) => answers[op.table] ?? { data: null },
});
const client = { from: fake.client.from, auth: { getUser: async () => ({ data: { user: { id: ME } } }) } };
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => client }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => client }));
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => ME }));
vi.mock('@/lib/admin/auth', () => ({
  requireAdmin: async () => ({ userId: ME, isAdmin: true }),
  requireAdminOrCreator: async () => ({ userId: ME, isAdmin: false }),
}));

const ROUND = {
  id: ID,
  name: 'Lørdagsrunden',
  short_id: 'abc12345',
  status: 'active',
  game_mode: 'stableford',
  mode_config: { kind: 'stableford', team_size: 1 },
  tournament_id: null,
  source_game_id: null,
  is_round_card: false,
  courses: null,
};

type PageModule = { default: (props: never) => Promise<unknown> };
type Row = {
  page: string;
  load: () => Promise<PageModule>;
  params: Record<string, string>;
  /** The read that fails or finds nothing. */
  table: string;
  /** The reads before it. */
  before?: Record<string, { data: unknown }>;
  /** The answer when there is no row, as before. */
  empty: string;
};

const rows: Row[] = [
  {
    page: '/games/[id]/trekk-fra',
    load: () => import('./games/[id]/trekk-fra/page'),
    params: { id: ID },
    table: 'games',
    empty: 'NEXT_NOT_FOUND',
  },
  {
    page: '/games/[id]/trekk-fra',
    load: () => import('./games/[id]/trekk-fra/page'),
    params: { id: ID },
    table: 'game_players',
    before: { games: { data: ROUND } },
    empty: `redirect /games/${ID}`,
  },
  {
    page: '/games/[id]/avslutt',
    load: () => import('./games/[id]/avslutt/page'),
    params: { id: ID },
    table: 'games',
    empty: 'NEXT_NOT_FOUND',
  },
  {
    page: '/admin/games/[id]/trekk-spiller/[userId]',
    load: () => import('./admin/games/[id]/trekk-spiller/[userId]/page'),
    params: { id: ID, userId: ME },
    table: 'games',
    empty: 'NEXT_NOT_FOUND',
  },
  {
    page: '/admin/games/[id]/trekk-spiller/[userId]',
    load: () => import('./admin/games/[id]/trekk-spiller/[userId]/page'),
    params: { id: ID, userId: ME },
    table: 'game_players',
    before: { games: { data: ROUND } },
    empty: `redirect /admin/games/${ID}`,
  },
  {
    page: '/klubber/bli-med/[shortId]',
    load: () => import('./klubber/bli-med/[shortId]/page'),
    params: { shortId: 'abc12345' },
    table: 'groups',
    empty: 'NEXT_NOT_FOUND',
  },
];

const open = async ({ load, params }: Row) =>
  (await load()).default({ params: Promise.resolve(params), searchParams: Promise.resolve({}) } as never);

beforeEach(() => {
  answers = {};
});

describe.each(rows)('$page, reading $table', (row) => {
  it('a failed read throws, for the error screen', async () => {
    answers = { ...row.before, [row.table]: { data: null, error: FAILED } };
    await expect(open(row)).rejects.toMatchObject({ message: FAILED.message });
  });

  it('no row answers as before', async () => {
    answers = { ...row.before };
    await expect(open(row)).rejects.toThrow(row.empty);
  });
});

// Past the club itself: someone already in it must not be asked to apply.
it.each(['group_members', 'group_join_requests'])('/klubber/bli-med/[shortId], %s does not answer: the page throws', async (table) => {
  answers = { groups: { data: { id: ID, name: 'Klubben' } }, [table]: { data: null, error: FAILED } };
  const { default: Page } = await import('./klubber/bli-med/[shortId]/page');
  await expect(
    Page({ params: Promise.resolve({ shortId: 'abc12345' }), searchParams: Promise.resolve({}) }),
  ).rejects.toMatchObject({ message: FAILED.message });
});

// The layout reads the round before any page under it, so a broken link to
// «Trekk deg», «Avslutt» or any other page of a round is caught there. Without
// it Postgres answers with an error, and trying again never helps.
it('/games/[id], a link that is not an id: «finnes ikke», without reading', async () => {
  fake.reset();
  const { default: Layout } = await import('./games/[id]/layout');
  await expect(Layout({ children: null, params: Promise.resolve({ id: 'not-a-uuid' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  expect(fake.ops).toEqual([]);
});
