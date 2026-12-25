import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import noMessages from '@/messages/no.json';
import { getGameWithPlayers, type GameForHole } from '@/lib/games/getGameWithPlayers';

/**
 * #3199: which board a format gets when no branch above has returned. Best ball
 * is the only one drawn there; a format without a board says so. The real
 * boards have their own suites, so the best-ball view is a stub here.
 */

vi.mock('@/lib/games/getGameWithPlayers', () => ({ getGameWithPlayers: vi.fn() }));
vi.mock('@/lib/supabase/selectAllRows', () => ({
  selectAllRowsResult: async () => ({ data: [], error: null }),
}));
vi.mock('./leaderboardContext', () => {
  const query: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'order', 'returns']) query[m] = () => query;
  query.maybeSingle = async () => ({ data: { name: 'Byneset' }, error: null });
  query.then = (done: (v: unknown) => unknown) => done({ data: [], error: null });
  return {
    getResultReadClient: async () => ({ from: () => query }),
    fetchSideWinners: async () => [],
    buildPrizeAwards: async () => [],
  };
});
vi.mock('./State4View', () => ({ State4View: () => <div data-testid="best-ball-board" /> }));

import { renderLeaderboardContent } from './leaderboardContent';

async function board(game_mode: string) {
  const game = {
    id: 'g1',
    name: 'Lørdagsrunden',
    status: 'finished',
    game_mode,
    mode_config: { kind: game_mode },
    course_id: 'c1',
    score_visibility: 'live',
    hole_from: 1,
    hole_to: 18,
    source_game_id: null,
    side_tournament_enabled: false,
  } as unknown as GameForHole;
  vi.mocked(getGameWithPlayers).mockResolvedValue({ game, players: [] });
  render(
    <>
      {await renderLeaderboardContent({
        gameId: 'g1',
        game,
        mode: 'netto',
        backHref: '/games/g1',
        supabase: {} as never,
        includeReactions: false,
        viewerUserId: 'u1',
      })}
    </>,
  );
}

describe('renderLeaderboardContent — the last branch', () => {
  it.each(['mini_cup', 'a_format_from_a_newer_release'])('%s: says it has no board, never best ball', async (mode) => {
    await board(mode);
    expect(screen.getByTestId('unknown-format-view')).toHaveTextContent(
      noMessages.leaderboard.common.unknownFormat,
    );
    expect(screen.queryByTestId('best-ball-board')).toBeNull();
  });

  it('best ball is still drawn there', async () => {
    await board('best_ball');
    expect(screen.getByTestId('best-ball-board')).toBeInTheDocument();
    expect(screen.queryByTestId('unknown-format-view')).toBeNull();
  });
});
