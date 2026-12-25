import { describe, expect, it, vi } from 'vitest';
import type { GameForHole } from '@/lib/games/getGameWithPlayers';

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('./leaderboardContext', () => ({
  getResultReadClient: async () => ({}),
  fetchSideWinners: async () => [],
}));

import { computeSideTournament } from './sideTournament';

const GAME: GameForHole = {
  id: 'g1',
  name: 'Match',
  status: 'finished',
  created_by: 'creator-1',
  tournament_id: null,
  league_round_id: null,
  group_id: null,
  course_id: 'c1',
  tee_box_id: 't1',
  score_visibility: 'live',
  require_peer_approval: false,
  scheduled_tee_off_at: null,
  side_tournament_enabled: true,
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
  game_mode: 'greensome_matchplay',
  mode_config: { kind: 'greensome_matchplay', team_size: 2, teams_count: 2, allowance_pct: 100 },
  tee_box: {
    name: 'Hvit',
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
};

// #3174: `a` is captain again after an undone withdrawal, and `b` entered hole 1-9.
const players = (['a', 'b', 'c', 'd'] as const).map((user_id, i) => ({
  user_id,
  team_number: i < 2 ? 1 : 2,
  course_handicap: i * 9,
  tee_gender: 'mens' as const,
  withdrawn_at: null,
  users: { name: user_id, nickname: null },
}));
const holes = Array.from({ length: 18 }, (_, i) => ({
  hole_number: i + 1,
  par_mens: 4,
  par_ladies: 4,
  par_juniors: 4,
  stroke_index: i + 1,
}));
const row = (user_id: string, strokes: number) =>
  Array.from({ length: 9 }, (_, i) => ({ user_id, hole_number: i + 1, strokes }));

const contest = (sourceGameId: string | null, rows: ReturnType<typeof row>) =>
  computeSideTournament({
    gameId: 'match',
    game: { ...GAME, source_game_id: sourceGameId },
    gwp: { players },
    rawHolesRows: holes,
    rawScoresRows: rows,
    teamGrouping: 'byTeamNumber',
  });

describe('computeSideTournament — the team’s row on a shared ball', () => {
  it('a match on a round card counts the teammate’s strokes as the team’s', async () => {
    const onMate = await contest('card', [...row('b', 3), ...row('c', 5)]);
    expect(onMate).toEqual(await contest('card', [...row('a', 3), ...row('c', 5)]));
  });

  it('the captain’s own strokes win over the ones from before', async () => {
    const both = await contest('card', [...row('a', 5), ...row('b', 3), ...row('c', 5)]);
    expect(both).toEqual(await contest('card', [...row('a', 5), ...row('c', 5)]));
  });
});
