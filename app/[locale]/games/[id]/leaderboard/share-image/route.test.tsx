// @vitest-environment node
/**
 * Route test for the result-card gate (#2312). The card is read with the
 * service role, so this route IS the access check: no session → 404,
 * unfinished game → 404. Past the gate the card is neutral (#2319): the same
 * element for every signed-in user, `?p=` ignored.
 *
 * Mocked at the boundaries only: proxy identity, the cached game read, the
 * admin client, next/og and fonts, plus the mode-result reader.
 * buildShareCardData runs for real on the mocked mode result.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';
import { getProxyVerifiedUserId } from '@/lib/auth/userId';
import { getGameWithPlayers } from '@/lib/games/getGameWithPlayers';
import { buildModeResultForGame } from '@/lib/scoring/buildModeResultForGame';
import type { SoloStrokeplayResult } from '@/lib/scoring/modes/types';
import type { MiniCupResult } from '@/lib/scoring/modes/miniCup';
import { knockoutBall, miniCupRound } from '@/lib/games/__fixtures__/miniCupRound';
import { MIXED_ROUND_SETUP, mixedRoundResult } from '@/lib/games/__fixtures__/mixedRound';

vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: vi.fn() }));
vi.mock('@/lib/games/getGameWithPlayers', () => ({ getGameWithPlayers: vi.fn() }));
vi.mock('@/lib/scoring/buildModeResultForGame', () => ({ buildModeResultForGame: vi.fn() }));
vi.mock('@/lib/og/fonts', () => ({
  loadFonts: async () => ({ fonts: [], hasFraunces: false, hasInter: false, hasFrauncesDisplay: false }),
}));
// The element the route handed to ImageResponse, to compare cards between viewers.
const rendered: { element: unknown } = { element: null };
vi.mock('next/og', () => ({
  ImageResponse: class extends Response {
    constructor(element: unknown) {
      super('png', { status: 200 });
      rendered.element = element;
    }
  },
}));

const fake = createAdminClientMock({ respond: () => ({ data: null }) });
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));

import { GET } from './route';

const GAME_ID = 'game-1';

const ANNA_AND_BJORN = [['user-a', 'Anna Lie'], ['user-b', 'Bjørn Aas']];

function mockGame(overrides: Record<string, unknown> = {}, players = ANNA_AND_BJORN) {
  vi.mocked(getGameWithPlayers).mockResolvedValue({
    game: {
      id: GAME_ID,
      name: 'Fredagsrunden',
      status: 'finished',
      course_id: 'course-1',
      game_mode: 'solo_strokeplay',
      mode_config: {},
      hole_from: 1,
      hole_to: 18,
      source_game_id: null,
      side_tournament_enabled: false,
      ...overrides,
    },
    players: players.map(([user_id, name]) => ({
      user_id,
      withdrawn_at: null,
      users: { name, nickname: null, is_guest: false },
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
}

function callRoute(query = '', locale = 'no') {
  return GET(
    new Request(`https://tornygolf.no/${locale}/games/${GAME_ID}/leaderboard/share-image${query}`),
    { params: Promise.resolve({ locale, id: GAME_ID }) },
  );
}

describe('share-image route gate (#2312)', () => {
  beforeEach(() => {
    vi.mocked(getProxyVerifiedUserId).mockReset();
    vi.mocked(getGameWithPlayers).mockReset();
    vi.mocked(buildModeResultForGame).mockReset().mockResolvedValue(null);
    rendered.element = null;
  });

  it('answers 404 without a session and never reads the game', async () => {
    vi.mocked(getProxyVerifiedUserId).mockResolvedValue(null);
    mockGame();

    const res = await callRoute();

    expect(res.status).toBe(404);
    expect(getGameWithPlayers).not.toHaveBeenCalled();
  });

  it('#3174: answers 404 for a cup group\'s scorecard, which has no board', async () => {
    vi.mocked(getProxyVerifiedUserId).mockResolvedValue('user-a');
    mockGame({ is_round_card: true });
    expect((await callRoute()).status).toBe(404);
    // The cup is deleted: the flag is cleared, the team-ball holes stay.
    mockGame({
      game_mode: 'solo_strokeplay',
      mode_config: { kind: 'solo_strokeplay', team_size: 1, team_ball: [{ from: 1, to: 6, format: 'foursomes_matchplay' }] },
    });
    expect((await callRoute()).status).toBe(404);
    expect(buildModeResultForGame).not.toHaveBeenCalled();
  });

  it('renders the same card for every signed-in user, ignoring ?p=', async () => {
    mockGame();
    vi.mocked(buildModeResultForGame).mockResolvedValue({
      kind: 'solo_strokeplay',
      ranking: 'net_total',
      holes: [],
      players: [
        { userId: 'user-a', totalNetStrokes: 70, totalGrossStrokes: 74, holesPlayed: 18, netToPar: -2, rank: 1, tiedWith: [] },
        { userId: 'user-b', totalNetStrokes: 72, totalGrossStrokes: 76, holesPlayed: 18, netToPar: 0, rank: 2, tiedWith: [] },
      ],
    });
    /** Functions (components) drop out of the JSON; props and text are compared. */
    const card = () => JSON.stringify(rendered.element);

    vi.mocked(getProxyVerifiedUserId).mockResolvedValue('user-a');
    const asA = await callRoute('?p=user-b');
    const cardA = card();

    vi.mocked(getProxyVerifiedUserId).mockResolvedValue('user-b');
    const asB = await callRoute();
    const cardB = card();

    expect(asA.status).toBe(200);
    expect(asB.status).toBe(200);
    expect(cardA).toBe(cardB);
    // Public names, no full surnames (#2319).
    expect(cardA).toContain('Anna L.');
    expect(cardA).not.toContain('Anna Lie');
  });

  // #2712 (orchestrator 31.10, after the owner's rule): a league round played
  // alone has no place and no win.
  describe('a league round played alone (#2712)', () => {
    const alone = (): SoloStrokeplayResult => ({
      kind: 'solo_strokeplay',
      ranking: 'net_total',
      holes: [],
      players: [
        { userId: 'user-a', totalNetStrokes: 70, totalGrossStrokes: 74, holesPlayed: 18, netToPar: -2, rank: 1, tiedWith: [] },
      ],
    });
    const card = () => JSON.stringify(rendered.element);

    it('says «Godkjent» with the score, no medallion and no «vant»', async () => {
      vi.mocked(getProxyVerifiedUserId).mockResolvedValue('user-a');
      mockGame({ league_round_id: 'round-1' });
      vi.mocked(buildModeResultForGame).mockResolvedValue(alone());

      const res = await callRoute();

      expect(res.status).toBe(200);
      expect(card()).toContain('Godkjent');
      expect(card()).not.toContain('vant');
      expect(card()).toContain('"rank":null');
      expect(card()).not.toContain('"winner":true');
      expect(card()).toContain('Anna L.');
    });

    it('a flight of four lists all four players, none ranked (#2850)', async () => {
      vi.mocked(getProxyVerifiedUserId).mockResolvedValue('user-a');
      mockGame({ league_round_id: 'round-1' });
      const player = (userId: string, net: number, rank: number) => ({
        userId, totalNetStrokes: net, totalGrossStrokes: net + 4, holesPlayed: 18, netToPar: net - 72, rank, tiedWith: [],
      });
      vi.mocked(buildModeResultForGame).mockResolvedValue({
        ...alone(),
        players: [player('user-a', 70, 1), player('user-b', 72, 2), player('user-c', 75, 3), player('user-d', 80, 4)],
      });
      vi.mocked(getGameWithPlayers).mockResolvedValue({
        game: { id: GAME_ID, name: 'Fredagsrunden', status: 'finished', course_id: 'course-1', game_mode: 'solo_strokeplay', mode_config: {}, hole_from: 1, hole_to: 18, source_game_id: null, side_tournament_enabled: false, league_round_id: 'round-1' },
        players: [
          { user_id: 'user-a', withdrawn_at: null, users: { name: 'Anna Lie', nickname: null, is_guest: false } },
          { user_id: 'user-b', withdrawn_at: null, users: { name: 'Bjørn Aas', nickname: null, is_guest: false } },
          { user_id: 'user-c', withdrawn_at: null, users: { name: 'Cecilie Dahl', nickname: null, is_guest: false } },
          { user_id: 'user-d', withdrawn_at: null, users: { name: 'Dag Ek', nickname: null, is_guest: false } },
        ],
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any);

      await callRoute();

      for (const name of ['Anna L.', 'Bjørn A.', 'Cecilie D.', 'Dag E.']) expect(card()).toContain(name);
      expect(card()).toContain('Godkjent');
      expect(card()).not.toContain('"winner":true');
      expect(card()).not.toMatch(/"rank":[1-9]/);
    });

    it('the same round outside a league still names the winner', async () => {
      vi.mocked(getProxyVerifiedUserId).mockResolvedValue('user-a');
      mockGame({ league_round_id: null });
      vi.mocked(buildModeResultForGame).mockResolvedValue(alone());

      await callRoute();

      expect(card()).toContain('vant');
      expect(card()).toContain('"winner":true');
    });
  });

  // #3199: an all square final has a winner, but nobody wins «AS».
  describe('a round of four', () => {
    /** The card's words: the text of every leaf, the headline's lines and the names on the rows. */
    const words = (node: unknown): string[] => {
      if (typeof node === 'string') return [node];
      if (Array.isArray(node)) return node.flatMap(words);
      if (node === null || typeof node !== 'object') return [];
      const { props } = node as { props?: Record<string, unknown> };
      if (!props) return [];
      const lines = props.lines as { text: string }[][] | undefined;
      const row = props.row as { name: string; figure: string | null } | undefined;
      return [...(row ? [row.name, row.figure ?? ''] : []), ...(lines ?? []).map((line) => line.map((w) => w.text).join(' ')), ...words(props.children)];
    };
    const wordsFor = async (result: MiniCupResult, name = 'Minicupen') => {
      vi.mocked(getProxyVerifiedUserId).mockResolvedValue('user-a');
      mockGame({ name, game_mode: 'mini_cup' }, [
        ['a', 'Anna Lie'],
        ['b', 'Bjørn Aas'],
        ['c', 'Cato Moe'],
        ['d', 'Dina Vik'],
      ]);
      vi.mocked(buildModeResultForGame).mockResolvedValue(result);
      await callRoute();
      return words(rendered.element);
    };
    const headlineOf = (finalHole10?: number) => wordsFor(miniCupRound({ finalHole10 }));

    it('a ball in round 1 of a knockout: its name, the order in the ball, and no result yet', async () => {
      const round1 = knockoutBall({ bracket: { size: 8, round: 1, ball: 2 }, bLeavesAfter: 18 });
      const text = await wordsFor(round1, 'Helgecupen, runde 1, ball B');
      expect(text).toEqual(expect.arrayContaining(['Runde 1 av 2', 'Rekkefølgen i ball B', 'Anna er', 'i finalen']));
      expect(text.find((word) => word.startsWith('Helgecupen'))).toMatch(/^Helgecupen, runde 1, ball B/);
      expect(text.join(' ')).toMatch(/· 8 /);
    });

    it.each([
      ['won on the course', 5],
      ['decided by the tie rule', undefined],
    ])('says who won the minicup, and lists all four, on a final %s', async (_how, finalHole10) => {
      const text = await headlineOf(finalHole10);
      expect(text).toEqual(expect.arrayContaining(['Anna vant', 'sluttspillet']));
      expect(text).toEqual(expect.arrayContaining(['Anna L.', 'Cato M.', 'Dina V.', 'Bjørn A.']));
      expect(text.join(' ')).not.toMatch(/\bAS\b|1up/);
    });

    // #3209: half points in the rows. The test setup's `t` is Norwegian for every locale.
    it.each([
      ['no', '7,5', '2,5'],
      ['en', '7.5', '2.5'],
    ])('lists all four in Byttelag with half points written as in %s', async (locale, first, last) => {
      vi.mocked(getProxyVerifiedUserId).mockResolvedValue('user-a');
      mockGame({ name: 'Lørdagsrunden', game_mode: 'mixed_round', mode_config: MIXED_ROUND_SETUP }, [
        ['a', 'Anna Lie'],
        ['b', 'Bjørn Aas'],
        ['c', 'Cato Moe'],
        ['d', 'Dina Vik'],
      ]);
      vi.mocked(buildModeResultForGame).mockResolvedValue(mixedRoundResult());
      await callRoute('', locale);
      expect(words(rendered.element)).toEqual(expect.arrayContaining(['Anna L.', first, 'Cato M.', '5', 'Dina V.', 'Bjørn A.', last]));
    });

    it('says «Ingen vinner» when nobody won a point in Byttelag, as the result page does (#3209)', async () => {
      vi.mocked(getProxyVerifiedUserId).mockResolvedValue('user-a');
      mockGame({ game_mode: 'mixed_round', mode_config: MIXED_ROUND_SETUP }, [
        ['a', 'Anna Lie'],
        ['b', 'Bjørn Aas'],
        ['c', 'Cato Moe'],
        ['d', 'Dina Vik'],
      ]);
      const result = mixedRoundResult({ through: 0 });
      vi.mocked(buildModeResultForGame).mockResolvedValue({
        ...result,
        players: result.players.map((player) => ({ ...player, rank: 1 })),
      });
      await callRoute();
      const text = words(rendered.element);
      expect(text).toContain('Ingen vinner');
      expect(text).not.toContain('Spillet er ferdig');
    });
  });

  it('answers 404 for a game that is not finished', async () => {
    vi.mocked(getProxyVerifiedUserId).mockResolvedValue('user-a');
    mockGame({ status: 'active' });

    const res = await callRoute();

    expect(res.status).toBe(404);
    expect(buildModeResultForGame).not.toHaveBeenCalled();
  });

  it('passes the hole segment and source game to the mode result (#2217)', async () => {
    vi.mocked(getProxyVerifiedUserId).mockResolvedValue('user-a');
    mockGame({ hole_from: 10, hole_to: 18, source_game_id: 'host-game' });

    const res = await callRoute();

    expect(res.status).toBe(200);
    expect(vi.mocked(buildModeResultForGame).mock.calls[0][1]).toMatchObject({
      id: GAME_ID,
      hole_from: 10,
      hole_to: 18,
      source_game_id: 'host-game',
    });
  });
});
