import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import type { GameForHole } from '@/lib/games/getGameWithPlayers';
import { FULL_ROUND, type HoleRange } from '@/lib/scoring/holeSegment';

const { rows } = vi.hoisted(() => ({
  rows: { players: [] as unknown[], course_holes: [] as unknown[], scores: [] as unknown[] },
}));
vi.mock('@/lib/games/getGameWithPlayers', () => ({
  getGameWithPlayers: vi.fn(async () => ({ players: rows.players })),
}));
// The board reads holes and strokes through the result client.
vi.mock('./leaderboardContext', () => {
  const reader = (table: 'course_holes' | 'scores') => {
    const query = {
      select: () => query,
      eq: () => query,
      order: () => query,
      range: () => query,
      returns: async () => ({ data: rows[table], error: null }),
    };
    return query;
  };
  return {
    getResultReadClient: vi.fn(async () => ({ from: reader })),
    fetchSideWinners: vi.fn(async () => []),
    buildPrizeAwards: vi.fn(async () => []),
  };
});

import { renderLeaderboardContent } from './leaderboardContent';

const HOLES = Array.from({ length: 18 }, (_, i) => i + 1);
const PLAYERS = [
  ['anna', 1],
  ['bo', 1],
  ['cato', 2],
  ['dina', 2],
] as const;

beforeEach(() => {
  rows.players = PLAYERS.map(([userId, team]) => ({
    user_id: userId,
    team_number: team,
    course_handicap: 0,
    withdrawn_at: null,
    tee_gender: 'mens',
    users: { name: userId, nickname: null },
  }));
  rows.course_holes = HOLES.map((hole) => ({
    hole_number: hole,
    par_mens: 4,
    par_ladies: 4,
    par_juniors: 4,
    stroke_index: hole,
  }));
  rows.scores = PLAYERS.flatMap(([userId, team]) =>
    HOLES.map((hole) => ({ user_id: userId, hole_number: hole, strokes: team === 1 ? 4 : 5 })),
  );
});

/** A finished best ball. Over nine holes it is the half of a split cup day. */
async function renderBoard(range: HoleRange, ldCount: number) {
  const game = {
    id: 'g1',
    name: 'Cupdagen',
    status: 'finished',
    game_mode: 'best_ball',
    mode_config: { kind: 'best_ball', team_size: 2, teams_count: 2 },
    course_id: '',
    hole_from: range.from,
    hole_to: range.to,
    source_game_id: null,
    score_visibility: 'live',
    scheduled_tee_off_at: null,
    side_tournament_enabled: true,
    side_ld_count: ldCount,
    side_ctp_count: 0,
    side_disabled_categories: [],
    prizes: [],
    team_names: null,
    round_report: null,
  } as Partial<GameForHole> as GameForHole;
  render(
    await renderLeaderboardContent({
      gameId: 'g1',
      game,
      mode: 'netto',
      backHref: '/games/g1',
      supabase: {} as SupabaseClient<Database>,
      includeReactions: false,
      viewerUserId: 'anna',
    }),
  );
}

describe('best ball board: the side tournament of a round that is not 18 holes (#3198)', () => {
  it('nine holes without a hole contest: the board has no side tab', async () => {
    await renderBoard({ from: 1, to: 9 }, 0);
    expect(screen.getAllByTestId('bb-team')).toHaveLength(2);
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it.each([
    ['nine holes with a longest drive: only the hole contests count', { from: 1, to: 9 }, 1, false],
    ['18 holes without a contest: the other categories count', FULL_ROUND, 0, true],
  ])('%s', async (_label, range, ldCount, mainPrizes) => {
    await renderBoard(range, ldCount);
    fireEvent.click(screen.getByRole('tab', { name: 'Sideturnering' }));
    const panel = screen.getByRole('tabpanel');
    expect((panel.textContent ?? '').includes('Hovedkonkurranser')).toBe(mainPrizes);
  });
});
