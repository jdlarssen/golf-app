import type { ReactElement, ReactNode } from 'react';
import { isValidElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getGameWithPlayers } from '@/lib/games/getGameWithPlayers';
import { MIXED_ROUND_READY_SETUPS } from '@/lib/games/mixedRound';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

// #3209: ending the round and «Trekk» can take points from the others in
// Byttelag when a hole that was played has no score. The pages name the holes.
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), after: vi.fn() }));
const { client } = vi.hoisted(() => ({ client: { current: null as unknown } }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => client.current }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => client.current }));
vi.mock('@/lib/admin/auth', () => ({
  requireAdmin: async () => ({ userId: 'admin' }),
  requireAdminOrCreator: async () => ({ userId: 'kari', isAdmin: false, isCreator: true }),
}));
vi.mock('@/lib/games/getGameWithPlayers', () => ({ getGameWithPlayers: vi.fn() }));
vi.mock('@/lib/games/broughtGuests', () => ({ readBroughtGuestsInGame: async () => [] }));

import AdminFinishPage from './avslutt/page';
import FinishAnywayPage from './avslutt-likevel/page';
import OrganiserFinishPage from '@/app/[locale]/games/[id]/avslutt/page';
import PlayersPage from '@/app/[locale]/games/[id]/spillere/page';

type Page = (props: { params: Promise<{ id: string }>; searchParams: Promise<object> }) => Promise<ReactNode>;

function elements(node: ReactNode): ReactElement<{ children?: ReactNode }>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<{ children?: ReactNode }>(node)) return [];
  return [node, ...elements(node.props.children)];
}

const player = (user_id: string, name: string, team_number: number, over: object = {}) => ({
  user_id, team_number, flight_number: 1, submitted_at: '2026-12-26T14:00:00Z', submitted_by_user_id: null,
  marker_user_id: null, approved_at: null, withdrawn_at: null, users: { name, nickname: null, email: null, is_guest: false },
  ...over,
});
const COURSE_HOLES = Array.from({ length: 18 }, (_, i) => ({
  hole_number: i + 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: i + 1,
}));
const upTo = (user_id: string, last: number) =>
  Array.from({ length: last }, (_, i) => ({ user_id, hole_number: i + 1, strokes: 4 }));

let mock: ReturnType<typeof buildSupabaseMock>;
async function open(page: unknown, mode: string, players: object[], over: object = {}, scores?: object[]) {
  const game = {
    id: 'g1', name: 'Lørdagsrunden', status: 'active', game_mode: mode, mode_config: mode === 'mixed_round' ? MIXED_ROUND_READY_SETUPS.three_by_six : { kind: mode }, course_id: 'c1',
    require_peer_approval: false, side_tournament_enabled: false, side_ld_count: 0, side_ctp_count: 0,
    source_game_id: null, tournament_id: null, courses: null, hole_from: 1, hole_to: 18, ...over,
  };
  mock = buildSupabaseMock([], {}, {
    byTable: {
      games: [{ data: game, error: null }],
      courses: [{ data: { name: 'Bjørkli' }, error: null }],
      // The page's own read and the one for the sentences.
      game_players: Array.from({ length: 2 }, () => ({ data: players, error: null })),
      scores: [{
        data: scores ?? [...upTo('nina', 10), ...['kari', 'jon', 'per'].flatMap((id) => upTo(id, 12))],
        error: null,
      }],
      course_holes: [{ data: COURSE_HOLES, error: null }],
    },
  });
  client.current = mock;
  vi.mocked(getGameWithPlayers).mockResolvedValue({ game, players } as never);
  const tree = await (page as Page)({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) });
  return elements(tree)
    .filter((el) => (el.props as { 'data-testid'?: string })['data-testid'] === 'missing-scores')
    .map((el) => el.props.children);
}
const readsScores = () => mock.__fromCalls.some((c) => c.table === 'scores');

const NOT_DELIVERED = { submitted_at: null };
const roster = [player('kari', 'Kari', 1), player('nina', 'Nina', 2, NOT_DELIVERED), player('jon', 'Jon', 3), player('per', 'Per', 4)];
const NINA = 'Nina mangler score på hull 11–12. Er de spilt, før scorene først.';
const NINA_IF = `${NINA} Hvis Nina trekkes: Poengene til og med hull 10 står. Nina får ingen poeng for hullene etter det.`;
// Holes 10 to 12 are singles, so only the one Nina meets loses points.
const openHoles = (when: string) => `Hull 11–12 mangler score fra Nina. ${when}, gir hullene ingen poeng i den singelen.`;

describe.each([
  ["the organiser's «Avslutt»", OrganiserFinishPage],
  ['«Avslutt likevel»', FinishAnywayPage],
])('%s (#3209)', (_what, page) => {
  beforeEach(() => vi.clearAllMocks());

  it('names the holes of a player who has not delivered, and what a tick takes', async () => {
    expect(await open(page, 'mixed_round', roster)).toEqual([NINA_IF, openHoles('Avslutter du uten å trekke noen')]);
  });

  it('another format does not read the strokes', async () => {
    expect(await open(page, 'stableford', roster)).toEqual([]);
    expect(readsScores()).toBe(false);
  });
});

// Hole 5 is all against all, so all four must have a score on it.
describe('every card is in, and a hole is open (#3209)', () => {
  const all = [player('kari', 'Kari', 1), player('nina', 'Nina', 2), player('jon', 'Jon', 3), player('per', 'Per', 4)];
  const holes = ['kari', 'nina', 'jon', 'per'].flatMap((id) => upTo(id, 9)).filter((s) => s.user_id !== 'nina' || s.hole_number !== 5);
  const line = 'Hull 5 mangler score fra Nina. Avslutter du nå, gir hullet ingen poeng.';
  const side = { side_tournament_enabled: true, side_ld_count: 1, side_ld_holes: [null], side_ctp_holes: [] };
  it.each([
    ['the organiser', OrganiserFinishPage, {}],
    ['the organiser, with side winners', OrganiserFinishPage, side],
    ['an admin, with side winners', AdminFinishPage, side],
  ])('%s: says what finishing does to it', async (_who, page, over) => {
    expect(await open(page, 'mixed_round', all, over, holes)).toEqual([line]);
  });

  it('another format does not read the strokes', async () => {
    expect(await open(OrganiserFinishPage, 'stableford', all, {}, holes)).toEqual([]);
    expect(readsScores()).toBe(false);
  });
});

describe('«Avslutt» with side winners (#3209)', () => {
  it.each([
    ['the organiser', OrganiserFinishPage],
    ['an admin', AdminFinishPage],
  ])('%s: names the holes there too', async (_who, page) => {
    const side = { side_tournament_enabled: true, side_ld_count: 1, side_ld_holes: [null], side_ctp_holes: [] };
    expect(await open(page, 'mixed_round', roster, side)).toEqual([NINA, openHoles('Avslutter du nå')]);
  });
});

describe('«Styr spillere» (#3209)', () => {
  beforeEach(() => vi.clearAllMocks());
  const withdrawn = [...roster.slice(0, 3), player('per', 'Per', 4, { withdrawn_at: '2026-12-26T12:00:00Z' })];

  it('names the holes of the players with «Trekk», and what «Angre» can cost', async () => {
    const lines = await open(PlayersPage, 'mixed_round', withdrawn);
    expect(lines).toEqual([NINA_IF, 'Angrer du, regnes runden som om Per aldri trakk seg. Poeng de andre fikk på hull uten score, kan falle bort.']);
  });

  it('another format does not read the strokes', async () => {
    expect(await open(PlayersPage, 'stableford', withdrawn)).toEqual([]);
    expect(readsScores()).toBe(false);
  });

  it('nor does a round that is over', async () => {
    expect(await open(PlayersPage, 'mixed_round', withdrawn, { status: 'finished' })).toEqual([]);
    expect(readsScores()).toBe(false);
  });
});
