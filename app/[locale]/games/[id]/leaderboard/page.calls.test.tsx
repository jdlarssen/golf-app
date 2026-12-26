import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getGameWithPlayers } from '@/lib/games/getGameWithPlayers';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

/**
 * An open board runs this page again for the strokes, so every call here is
 * paid by every open board, again and again. The list is the whole price
 * outside `getGameWithPlayers`, which comes from the cache.
 */
const { background, viewer, db } = vi.hoisted(() => ({
  background: [] as Array<() => unknown>,
  viewer: { id: 'selma' },
  db: { current: null as unknown },
}));
vi.mock('next/server', () => ({ after: (task: () => unknown) => void background.push(task) }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  notFound: () => {
    throw new Error('notFound');
  },
}));
vi.mock('@/i18n/navigation', () => ({
  Link: () => null,
  redirect: () => {
    throw new Error('redirect');
  },
}));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db.current }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => db.current }));
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => viewer.id }));
vi.mock('@/lib/games/getGameWithPlayers', () => ({ getGameWithPlayers: vi.fn() }));

import LeaderboardPage from './page';

const MATCH = { hole_from: 1, hole_to: 18, team_names: null, side_tournament_enabled: false };
const PLAYERS = [
  ['selma', 1],
  ['ola', 1],
  ['kari', 2],
  ['per', 2],
] as const;

/** `read scores`, `write notifications`: one line per call to the database, sorted. */
async function calls(game: { game_mode: string; status: string; tournament_id?: string | null }) {
  const holes = Array.from({ length: 18 }, (_, i) => ({
    hole_number: i + 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: i + 1,
  }));
  const client = buildSupabaseMock([], {}, {
    byTable: {
      course_holes: [{ data: holes, error: null }],
      users: [{ data: { is_admin: false }, error: null }],
      games: [{ data: { tournament_id: game.tournament_id ?? null }, error: null }],
      tournaments: [{ data: { team_1_name: 'Rød', team_2_name: 'Blå' }, error: null }],
    },
  });
  db.current = client;
  const team = game.game_mode !== 'stableford';
  vi.mocked(getGameWithPlayers).mockResolvedValue({
    game: {
      ...MATCH,
      id: 'round-1',
      name: 'Runden',
      course_id: 'course-1',
      mode_config: team ? { kind: game.game_mode, team_size: 2, teams_count: 2 } : { kind: 'stableford', team_size: 1 },
      is_round_card: false,
      source_game_id: null,
      tournament_id: null,
      league_round_id: null,
      score_visibility: 'live',
      created_by: 'kari',
      prizes: null,
      round_report: null,
      scheduled_tee_off_at: null,
      ...game,
    },
    players: PLAYERS.map(([id, team_number]) => ({
      user_id: id, team_number, flight_number: 1, course_handicap: 0, withdrawn_at: null,
      submitted_at: null, tee_gender: 'mens', users: { name: id, nickname: null, is_guest: false },
    })),
    // The page and the board read only these fields of the full cached game.
  } as never);
  await LeaderboardPage({ params: Promise.resolve({ id: 'round-1' }), searchParams: Promise.resolve({}) });
  for (const task of background.splice(0)) await task();
  const writes = client.__fromCalls.filter((c) => c.method === 'update').map((c) => c.table);
  const reads = client.from.mock.calls.map(([table]) => table);
  for (const table of writes) reads.splice(reads.indexOf(table), 1);
  return [...reads.map((table) => `read ${table}`), ...writes.map((table) => `write ${table}`)].sort();
}

beforeEach(() => {
  background.length = 0;
  viewer.id = 'selma';
});

const BOARD = ['read course_holes', 'read courses', 'read notifications', 'read reactions', 'read scores'];

describe('what one fetch of an open board asks the database for', () => {
  it('a player follows the round: five reads, nothing written', async () => {
    expect(await calls({ game_mode: 'stableford', status: 'active' })).toEqual(BOARD);
  });

  it.each(['fourball_matchplay', 'foursomes_matchplay'])('%s outside a cup costs the same', async (game_mode) => {
    expect(await calls({ game_mode, status: 'active' })).toEqual(BOARD);
  });

  it.each(['fourball_matchplay', 'foursomes_matchplay'])('%s in a cup reads the team names too', async (game_mode) => {
    expect(await calls({ game_mode, status: 'active', tournament_id: 'cup-1' })).toEqual([...BOARD, 'read tournaments']);
  });

  it('a finished round still marks its notice read', async () => {
    expect(await calls({ game_mode: 'stableford', status: 'finished' })).toEqual([...BOARD, 'write notifications']);
  });

  it('someone who does not play is asked for the admin right', async () => {
    viewer.id = 'gjest';
    expect(await calls({ game_mode: 'stableford', status: 'finished' })).toEqual([...BOARD, 'read users', 'write notifications']);
  });
});
