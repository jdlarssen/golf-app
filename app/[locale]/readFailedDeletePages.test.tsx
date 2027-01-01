import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock, type QueryOp } from '@/lib/supabase/testing/adminClientMock';

/**
 * #3192: the pages that ask before something is deleted, and «Hvem har betalt?».
 * A read that fails throws, so the reader gets the error screen with the button
 * to try again, never «finnes ikke» or a page that leaves something out. No row
 * is still «finnes ikke», and so is a link that is not an id.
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
vi.mock('next-intl/server', () => ({
  getTranslations: async () => Object.assign((k: string) => k, { has: () => true, rich: (k: string) => k }),
  getLocale: async () => 'no',
}));

const ME = '11111111-1111-4111-8111-111111111111';
const ID = '6f1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f7';
const CLUB = '7a1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f8';
const FAILED = { message: 'upstream timeout', code: '57014' };

const ROUND = {
  id: ID,
  name: 'Lørdagsrunden',
  status: 'draft',
  scheduled_tee_off_at: null,
  timezone: 'Europe/Oslo',
  started_at: null,
  ended_at: null,
  created_at: '2027-01-01T10:00:00Z',
  tournament_id: null,
  league_round_id: null,
  source_game_id: null,
  entry_fee_kr: 100,
  payment_link: null,
  courses: null,
};
const ROWS: Record<string, unknown> = {
  games: ROUND,
  tournaments: { id: ID, name: 'Cupen', status: 'draft', team_1_name: 'Rød', team_2_name: 'Blå', group_id: CLUB },
  groups: { name: 'Klubben' },
  leagues: { id: ID, name: 'Ligaen', status: 'draft', season_start: '2027-05-01', season_end: '2027-09-01', group_id: CLUB },
  courses: { id: ID, name: 'Banen' },
  users: { id: ID, name: 'Mona Medlem', email: 'mona@example.test' },
  invitations: { id: ID, email: 'mona@example.test', accepted_at: null },
};

/** The table whose read fails or finds nothing in this test. */
let broken: { table: string; how: 'fails' | 'no row' } | null;
const fake = createAdminClientMock({
  tokens: {},
  respond: (op: QueryOp) => {
    if (op.table === broken?.table) return broken.how === 'fails' ? { data: null, error: FAILED, count: null } : { data: null };
    if (op.single) return { data: ROWS[op.table] ?? null };
    return { data: op.table === 'league_rounds' ? [{ id: 'r1' }] : [], count: 1 };
  },
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => fake.client }));
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => ME }));
vi.mock('@/lib/users/deleteAccount', () => ({ getDeleteBlockReason: async () => null }));
vi.mock('@/lib/admin/auth', () => {
  const admin = async () => ({ userId: ME, isAdmin: true });
  return { requireAdmin: admin, requireAdminOrCreator: admin };
});

const page = async (load: Promise<{ default: (props: never) => Promise<unknown> }>, id: string) =>
  (await load).default({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) } as never);

type Row = { name: string; open: (id: string) => Promise<unknown>; main: string; counts: string[] };
const rows: Row[] = [
  {
    name: '/admin/games/[id]/slett',
    open: (id) => page(import('./admin/games/[id]/slett/page'), id),
    main: 'games',
    counts: ['game_players', 'scores', 'invitations'],
  },
  {
    name: '/games/[id]/slett',
    open: (id) => page(import('./games/[id]/slett/page'), id),
    main: 'games',
    counts: ['game_players', 'scores'],
  },
  {
    name: 'cup',
    open: async (id) =>
      (await import('./admin/cup/[id]/slett/CupDeleteConfirm')).CupDeleteConfirm({ tournamentId: id, variant: 'club' }),
    main: 'tournaments',
    counts: ['games'],
  },
  {
    name: 'liga',
    open: async (id) =>
      (await import('./admin/liga/[id]/slett/LigaDeleteConfirm')).LigaDeleteConfirm({ leagueId: id, variant: 'club' }),
    main: 'leagues',
    counts: ['league_rounds', 'league_players', 'league_survey_answers', 'games'],
  },
  {
    name: '/admin/courses/[id]/slett',
    open: (id) => page(import('./admin/courses/[id]/slett/page'), id),
    main: 'courses',
    counts: ['course_holes', 'tee_boxes', 'games'],
  },
  {
    name: '/admin/spillere/[id]/slett',
    open: (id) => page(import('./admin/spillere/[id]/slett/page'), id),
    main: 'users',
    counts: ['game_players'],
  },
  {
    name: '/admin/spillere/invitations/[id]/trekk-tilbake',
    open: (id) => page(import('./admin/spillere/invitations/[id]/trekk-tilbake/page'), id),
    main: 'invitations',
    counts: [],
  },
  {
    name: '/admin/games/[id]/betaling',
    open: (id) => page(import('./admin/games/[id]/betaling/page'), id),
    main: 'games',
    counts: ['game_players'],
  },
];

beforeEach(() => {
  broken = null;
  fake.reset();
});

describe.each(rows)('$name', ({ open, main, counts }) => {
  it('opens when every read answers', async () => {
    await expect(open(ID)).resolves.toBeTruthy();
  });

  it.each([main, ...counts])('%s does not answer: the page throws', async (table) => {
    broken = { table, how: 'fails' };
    await expect(open(ID)).rejects.toThrow(FAILED.message);
  });

  it('no row: «finnes ikke»', async () => {
    broken = { table: main, how: 'no row' };
    await expect(open(ID)).rejects.toBeInstanceOf(NotFound);
  });

  it('a link that is not an id: «finnes ikke», without reading', async () => {
    await expect(open('not-a-uuid')).rejects.toBeInstanceOf(NotFound);
    expect(fake.ops).toEqual([]);
  });
});
