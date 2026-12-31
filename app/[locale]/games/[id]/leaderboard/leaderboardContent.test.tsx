import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import noMessages from '@/messages/no.json';
import { buildKnockoutBallConfig } from '@/lib/games/miniCup';
import type { GameMode } from '@/lib/scoring/modes/types';
import { MIXED_ROUND_SCORES, MIXED_ROUND_SETUP } from '@/lib/games/__fixtures__/mixedRound';
import { getGameWithPlayers, type GameForHole, type PlayerForHole } from '@/lib/games/getGameWithPlayers';

/**
 * #3199: which board a format gets when no branch above has returned. Best ball
 * is the only one drawn there; a format without a board says so. The real
 * boards have their own suites, so the best-ball view is a stub here.
 */

let scoresRows: unknown[] = [];
let holesRows: unknown[] = [];
vi.mock('./LeaderboardRealtime', () => ({ LeaderboardRealtime: () => null }));
vi.mock('./ShareResultButton', () => ({ ShareResultButton: () => null }));
vi.mock('@/lib/games/getGameWithPlayers', () => ({ getGameWithPlayers: vi.fn() }));
vi.mock('@/lib/supabase/selectAllRows', () => ({
  selectAllRowsResult: async () => ({ data: scoresRows, error: null }),
}));
vi.mock('./leaderboardContext', () => {
  const query: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'order', 'returns']) query[m] = () => query;
  query.maybeSingle = async () => ({ data: { name: 'Byneset' }, error: null });
  query.then = (done: (v: unknown) => unknown) => done({ data: holesRows, error: null });
  return {
    getResultReadClient: async () => ({ from: () => query }),
    fetchSideWinners: async () => [],
    buildPrizeAwards: async () => [],
  };
});
const sharedPlaceOf = vi.fn(async (_ball: unknown) => 5);
vi.mock('../sharedPlaceOf', () => ({ sharedPlaceOf: (ball: unknown) => sharedPlaceOf(ball) }));
vi.mock('../KnockoutLink', () => ({ KnockoutLink: () => <div data-testid="open-knockout" /> }));
vi.mock('./State4View', () => ({ State4View: () => <div data-testid="best-ball-board" /> }));

import { renderLeaderboardContent } from './leaderboardContent';

/** The reader's own row; the rest of the round does not matter here. */
const READER: PlayerForHole = {
  user_id: 'u1',
  team_number: 1,
  flight_number: 1,
  course_handicap: 10,
  tee_gender: 'mens',
  submitted_at: null,
  submitted_by_user_id: null,
  marker_user_id: null,
  approved_at: null,
  rejection_reason: null,
  withdrawn_at: null,
  withdrawn_by_user_id: null,
  accepted_at: null,
  paid_at: null,
  users: null,
};

async function board(
  game_mode: string,
  status: GameForHole['status'] = 'finished',
  players: PlayerForHole[] = [READER],
  {
    modeConfig,
    publicView,
    overrides,
    viewerUserId = 'u1',
  }: {
    modeConfig?: GameForHole['mode_config'];
    publicView?: boolean;
    overrides?: Partial<GameForHole>;
    viewerUserId?: string;
  } = {},
) {
  const game: GameForHole = {
    id: 'g1',
    name: 'Lørdagsrunden',
    status,
    created_by: 'creator-1',
    tournament_id: null,
    league_round_id: null,
    group_id: null,
    course_id: 'c1',
    tee_box_id: 't1',
    tee_box: {
      name: 'Gul',
      slope_mens: 130,
      course_rating_mens: 71,
      par_total_mens: 72,
      slope_ladies: null,
      course_rating_ladies: null,
      par_total_ladies: null,
      slope_juniors: null,
      course_rating_juniors: null,
      par_total_juniors: null,
    },
    // The database can hold a format this build does not know.
    game_mode: game_mode as GameMode,
    mode_config: modeConfig ?? { kind: 'best_ball', team_size: 2, teams_count: 2 },
    score_visibility: 'live',
    require_peer_approval: false,
    scheduled_tee_off_at: null,
    side_tournament_enabled: false,
    side_ld_count: 0,
    side_ctp_count: 0,
    side_disabled_categories: null,
    foursomes_side1_tee_starter_user_id: null,
    foursomes_side2_tee_starter_user_id: null,
    round_report: null,
    entry_fee_kr: 0,
    payment_link: null,
    hole_from: 1,
    hole_to: 18,
    source_game_id: null,
    ...overrides,
  };
  vi.mocked(getGameWithPlayers).mockResolvedValue({ game, players });
  render(
    <>
      {await renderLeaderboardContent({
        gameId: 'g1',
        game,
        mode: 'netto',
        backHref: '/games/g1',
        supabase: {} as never,
        includeReactions: false,
        viewerUserId,
        publicView,
      })}
    </>,
  );
}

describe('renderLeaderboardContent — the last branch', () => {
  it('a format from a newer release says it has no board, never best ball', async () => {
    await board('a_format_from_a_newer_release');
    expect(screen.getByTestId('unknown-format-view')).toHaveTextContent(
      noMessages.leaderboard.common.unknownFormat,
    );
    expect(screen.queryByTestId('best-ball-board')).toBeNull();
  });

  it('a minicup with a setup this build cannot read says so (#3199)', async () => {
    await board('mini_cup');
    expect(screen.getByTestId('unknown-format-view')).toHaveTextContent(
      /^Nettsiden kjenner ikke dette oppsettet ennå\.$/,
    );
  });

  it('while the round is on it also tells a player that strokes can be entered', async () => {
    await board('mini_cup', 'active');
    expect(screen.getByTestId('unknown-format-view')).toHaveTextContent('Du kan fortsatt føre slag.');
  });

  it.each([
    ['who does not play', []],
    ['who has delivered', [{ ...READER, submitted_at: '2026-12-26T12:00:00Z' }]],
    ['who has withdrawn', [{ ...READER, withdrawn_at: '2026-12-26T12:00:00Z' }]],
  ])('but not a reader %s', async (_who, players) => {
    await board('mini_cup', 'active', players);
    expect(screen.getByTestId('unknown-format-view')).toHaveTextContent(
      /^Nettsiden kjenner ikke dette oppsettet ennå\.$/,
    );
  });

  it.each([
    ['has the way to the whole knockout', false, 1],
    ['has no such link when it is public', true, 0],
  ])('the board of a ball in a knockout %s (#3199)', async (_what, publicView, links) => {
    const four = ['u1', 'u2', 'u3', 'u4'].map((user_id, i) => ({ ...READER, user_id, team_number: i + 1 }));
    const modeConfig = buildKnockoutBallConfig({ bracket: { size: 8, round: 1, ball: 1 }, tie: 'last_hole_won' });
    await board('mini_cup', 'active', four, { modeConfig, publicView });
    expect(screen.queryByTestId('unknown-format-view')).toBeNull();
    expect(screen.queryAllByTestId('open-knockout')).toHaveLength(links);
  });

  it.each([
    ['a player in a finished ball', 'finished', 'u1', false, true],
    ['a player while the ball is on', 'active', 'u1', false, false],
    ['somebody who does not play in the ball', 'finished', 'u9', false, false],
    ['the public board', 'finished', 'u1', true, false],
  ] as const)('the place after round 1 for %s (#3199)', async (_who, status, first, publicView, shown) => {
    sharedPlaceOf.mockClear();
    const four = [first, 'u2', 'u3', 'u4'].map((user_id, i) => ({ ...READER, user_id, team_number: i + 1 }));
    const modeConfig = buildKnockoutBallConfig({ bracket: { size: 8, round: 1, ball: 1 }, tie: 'last_hole_won' });
    await board('mini_cup', status, four, { modeConfig, publicView });
    expect(screen.queryAllByText('Du er ferdig. Delt 5. plass')).toHaveLength(shown ? 1 : 0);
    expect(sharedPlaceOf.mock.calls).toEqual(shown ? [[{ gameId: 'g1', modeConfig, viewerId: 'u1' }]] : []);
  });

  // #3209: no strokes can be entered then, so nothing is said about them.
  it.each(['active', 'finished'] as const)('Byttelag with a setup this build cannot read says so (%s)', async (status) => {
    await board('mixed_round', status);
    expect(screen.getByTestId('unknown-format-view')).toHaveTextContent(
      /^Nettsiden kjenner ikke dette oppsettet ennå\.$/,
    );
    expect(screen.queryByTestId('best-ball-board')).toBeNull();
  });

  it('best ball is still drawn there', async () => {
    await board('best_ball');
    expect(screen.getByTestId('best-ball-board')).toBeInTheDocument();
    expect(screen.queryByTestId('unknown-format-view')).toBeNull();
  });
});

describe('renderLeaderboardContent — Byttelag (#3209)', () => {
  const NAMES = { a: 'Selma Li', b: 'Aksel Moe', c: 'Tuva Vik', d: 'Even Aas' };
  const four: PlayerForHole[] = Object.entries(NAMES).map(([user_id, name], i) => ({
    ...READER,
    user_id,
    team_number: i + 1,
    course_handicap: 0,
    withdrawn_at: user_id === 'b' ? '2026-12-26T12:00:00Z' : null,
    users: { name, nickname: null } as PlayerForHole['users'],
  }));
  const open = (overrides: Partial<GameForHole>, viewerUserId: string) => {
    scoresRows = MIXED_ROUND_SCORES.map((s) => ({ user_id: s.userId, hole_number: s.holeNumber, strokes: s.gross }));
    holesRows = Array.from({ length: 18 }, (_, i) => ({
      hole_number: i + 1,
      par_mens: 4,
      par_ladies: 4,
      par_juniors: 4,
      stroke_index: i + 1,
    }));
    return board('mixed_round', 'active', four, { modeConfig: MIXED_ROUND_SETUP, overrides, viewerUserId });
  };

  afterEach(() => {
    scoresRows = [];
    holesRows = [];
  });

  it('draws the board for someone who is not signed in', async () => {
    await open({}, '');
    expect(screen.getByTestId('mixed-round-place-a')).toHaveTextContent('7,5');
    expect(screen.queryByText('Du')).toBeNull();
    expect(screen.getByText('Trukket').closest('li')).toHaveTextContent(/^AkselTrukket/);
  });

  it('has no number in the page while the standings are hidden, not even for a withdrawn player', async () => {
    await open({ score_visibility: 'reveal' }, 'a');
    const text = document.body.textContent ?? '';
    expect(screen.getByTestId('mixed-round-reveal-hidden')).toHaveTextContent('Poengene er skjult');
    expect(text).not.toMatch(/\d/);
    expect(text).not.toContain('Aksel');
  });

  it('opens the hidden standings when the round is finished', async () => {
    await open({ score_visibility: 'reveal', status: 'finished' }, 'a');
    expect(screen.getByTestId('mixed-round-hero')).toHaveTextContent('Selma vant med 7,5 poeng');
  });
});
