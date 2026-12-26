import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { GameForHole } from '@/lib/games/getGameWithPlayers';
import type { HoleRange } from '@/lib/scoring/holeSegment';
import type { SideCategoryId } from '@/lib/scoring/sideTournamentConfig';
import { sideCategoriesOff } from '@/lib/games/sideCategories';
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

/** Singles over one nine, side 1 one stroke better on every hole. */
function match(range: HoleRange, slots: { ld: number; off: SideCategoryId[] }) {
  const holes = Array.from({ length: 18 }, (_, i) => i + 1);
  return {
    gameId: 'g1',
    game: {
      status: 'finished',
      game_mode: 'singles_matchplay',
      hole_from: range.from,
      hole_to: range.to,
      side_tournament_enabled: true,
      side_ld_count: slots.ld,
      side_ctp_count: 0,
      side_disabled_categories: slots.off,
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
    rawScoresRows: holes.slice(range.from - 1, range.to).flatMap((hole) => [
      { user_id: 'anna', hole_number: hole, strokes: 3 },
      { user_id: 'bo', hole_number: hole, strokes: 4 },
    ]),
  };
}

const FRONT = { from: 1, to: 9 };
const BACK = { from: 10, to: 18 };

// The result reads what the round stored and nothing else (#3198): the save
// switches categories off for a match over nine the organiser made, never for a
// cup match.
describe('the side tournament of a match over nine holes', () => {
  beforeEach(() => {
    winners.rows = [];
  });
  const points = async (given: ReturnType<typeof match>) => {
    const { result } = await computeSideTournament({ ...given, teamGrouping: 'byTeamNumber' });
    return Object.fromEntries(result.teamStandings.map((team) => [team.teamId, team.totalPoints]));
  };

  it('a finished cup match over 1–9 without a contest gives every category its points', async () => {
    const cupMatch = match(FRONT, { ld: 0, off: [] });
    expect(await points(cupMatch)).toEqual({ 1: 60, 2: 10 });
    render(await renderMatchplaySideSection(cupMatch));
    expect(screen.getByTestId('matchplay-side-tournament')).toHaveTextContent('Hovedkonkurranser');
  });

  it('a match of its own over nine gives points for the contest, and lists no other prize', async () => {
    winners.rows = [{ category: 'longest_drive', position: 1, winner_user_id: 'bo' }];
    const own = match(BACK, { ld: 1, off: sideCategoriesOff([], BACK) });
    expect(await points(own)).toEqual({ 1: 0, 2: 2 });
    render(await renderMatchplaySideSection(own));
    expect(screen.getByTestId('matchplay-side-tournament')).toHaveTextContent('Hull-konkurranser');
    expect(screen.getByTestId('matchplay-side-tournament')).not.toHaveTextContent('Hovedkonkurranser');
  });
});
