import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { chunks } from '@/lib/stats/chunks';
import { holeRangeForGame } from '@/lib/scoring/holeSegment';
import { resolveMatchPoints } from './pointsToWin';
import { withdrawalOfGameRow } from './cupWithdrawalOutcome';
import type { RoundCardMatch } from './matchStanding';

/**
 * The matches that read one round card (#3174), with players and handicaps, in
 * the order the organiser made them. The admin client: a player may not read
 * their group mates' matches, but the hole page says what strokes each of the
 * four gets in theirs. The caller has checked that the reader may see the card.
 */
export async function loadRoundMatches(
  admin: SupabaseClient<Database>,
  card: { gameId: string; tournamentId: string },
): Promise<{ cupName: string; teamNames: { 1: string; 2: string }; matches: RoundCardMatch[] }> {
  const [cupRes, gamesRes] = await Promise.all([
    admin
      .from('tournaments')
      .select('name, team_1_name, team_2_name, win_points, tie_points')
      .eq('id', card.tournamentId)
      .single(),
    admin
      .from('games')
      .select(
        'id, tournament_match_label, game_mode, mode_config, hole_from, hole_to, status, score_visibility, cup_win_points, cup_tie_points, scheduled_tee_off_at',
      )
      .eq('source_game_id', card.gameId)
      .order('created_at')
      .order('id'),
  ]);
  if (cupRes.error) throw cupRes.error;
  if (gamesRes.error) throw gamesRes.error;

  const cup = {
    winPoints: Number(cupRes.data.win_points),
    tiePoints: Number(cupRes.data.tie_points),
  };
  const games = gamesRes.data;
  const playersByGame = new Map<string, RoundCardMatch['players']>();
  const playerPages = await Promise.all(
    chunks(games.map((g) => g.id)).map((ids) =>
      admin
        .from('game_players')
        .select(
          'game_id, user_id, team_number, course_handicap, raw_course_handicap, tee_gender, withdrawn_at',
        )
        .in('game_id', ids)
        .order('team_number')
        .order('user_id'),
    ),
  );
  const rows = playerPages.flatMap((page) => page.data ?? []);
  for (const page of playerPages) {
    if (page.error) throw page.error;
    for (const row of page.data) {
      if (row.team_number !== 1 && row.team_number !== 2) continue;
      const list = playersByGame.get(row.game_id) ?? [];
      list.push({
        userId: row.user_id,
        team: row.team_number,
        courseHandicap: row.course_handicap,
        rawCourseHandicap: row.raw_course_handicap === null ? null : Number(row.raw_course_handicap),
        teeGender: row.tee_gender,
        withdrawnAt: row.withdrawn_at,
      });
      playersByGame.set(row.game_id, list);
    }
  }

  return {
    cupName: cupRes.data.name,
    teamNames: { 1: cupRes.data.team_1_name, 2: cupRes.data.team_2_name },
    matches: games.map((g) => ({
      id: g.id,
      label: g.tournament_match_label,
      gameMode: g.game_mode,
      modeConfig: g.mode_config,
      holes: holeRangeForGame(g),
      status: g.status,
      scoreVisibility: g.score_visibility,
      ...resolveMatchPoints(
        {
          winPoints: g.cup_win_points === null ? null : Number(g.cup_win_points),
          tiePoints: g.cup_tie_points === null ? null : Number(g.cup_tie_points),
        },
        cup,
      ),
      withdrawal: withdrawalOfGameRow(g, rows.filter((row) => row.game_id === g.id)),
      players: playersByGame.get(g.id) ?? [],
    })),
  };
}
