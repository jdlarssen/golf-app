import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { GameForHole } from '@/lib/games/getGameWithPlayers';
import type { SideTournamentPlayer, SideWinnerRow } from './leaderboardTypes';

const { winners } = vi.hoisted(() => ({ winners: { rows: [] as unknown[] } }));
vi.mock('./leaderboardContext', () => ({
  getResultReadClient: vi.fn(async () => ({})),
  fetchSideWinners: vi.fn(async () => winners.rows as SideWinnerRow[]),
}));

import { computeSideTournament, renderMatchplaySideSection } from './sideTournament';

const player = (userId: string, team: number) =>
  ({
    user_id: userId,
    team_number: team,
    course_handicap: 0,
    withdrawn_at: null,
    tee_gender: 'mens',
    users: { name: userId, nickname: null },
  }) as SideTournamentPlayer;

/** #3198: singles over the back nine, side 1 one stroke better on every hole. */
function match(slots: { ld: number; ctp: number }) {
  const holes = Array.from({ length: 18 }, (_, i) => i + 1);
  return {
    gameId: 'g1',
    game: {
      status: 'finished',
      game_mode: 'singles_matchplay',
      hole_from: 10,
      hole_to: 18,
      side_tournament_enabled: true,
      side_ld_count: slots.ld,
      side_ctp_count: slots.ctp,
      side_disabled_categories: [],
      team_names: null,
    } as Partial<GameForHole> as GameForHole,
    gwp: { players: [player('anna', 1), player('bo', 2)] },
    rawHolesRows: holes.map((hole) => ({
      hole_number: hole,
      par_mens: 4,
      par_ladies: 4,
      par_juniors: 4,
      stroke_index: hole,
    })),
    rawScoresRows: holes.slice(9).flatMap((hole) => [
      { user_id: 'anna', hole_number: hole, strokes: 3 },
      { user_id: 'bo', hole_number: hole, strokes: 4 },
    ]),
  };
}

describe('the side tournament of a match over nine holes', () => {
  beforeEach(() => {
    winners.rows = [{ category: 'longest_drive', position: 1, winner_user_id: 'bo' }];
  });

  it('gives points for the hole contests only', async () => {
    const data = await computeSideTournament({ ...match({ ld: 1, ctp: 0 }), teamGrouping: 'byTeamNumber' });
    expect(data.result.teamStandings.map((team) => [team.teamId, team.totalPoints]).sort()).toEqual([
      [1, 0],
      [2, 2],
    ]);
  });

  it('lists no other prize in the rules', async () => {
    render(await renderMatchplaySideSection(match({ ld: 1, ctp: 0 })));
    expect(screen.getByTestId('matchplay-side-tournament')).toHaveTextContent('Hull-konkurranser');
    expect(screen.getByTestId('matchplay-side-tournament')).not.toHaveTextContent('Hovedkonkurranser');
  });

  it('is not shown without a hole contest', async () => {
    expect(await renderMatchplaySideSection(match({ ld: 0, ctp: 0 }))).toBeUndefined();
  });
});
