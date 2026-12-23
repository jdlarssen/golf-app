import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { sumSideAwardPoints, type CupMatchOwnPoints } from './pointsToWin';

/**
 * Reads what each of the cup's matches is worth (#3174), for the points target.
 * One entry per match, so the length is the match count. The round card holds
 * a group's strokes and is no match, so it is left out.
 *
 * The admin client: games-RLS shows a match only to the one who made it
 * (#2214). The caller has run the gate.
 */
export async function readCupMatchPoints(
  admin: SupabaseClient<Database>,
  tournamentId: string,
): Promise<
  | { matches: CupMatchOwnPoints[]; error: null }
  | { matches: null; error: { message: string } }
> {
  const { data, error } = await admin
    .from('games')
    .select('cup_win_points, cup_tie_points')
    .eq('tournament_id', tournamentId)
    .eq('is_round_card', false);
  if (error) return { matches: null, error };
  return {
    matches: (data ?? []).map((row) => ({
      winPoints: row.cup_win_points,
      tiePoints: row.cup_tie_points,
    })),
    error: null,
  };
}

/**
 * Reads what the cup's side awards are worth together (#3174), for the points
 * target. `points: null` = no fixed sum, so no target (`sumSideAwardPoints`).
 */
export async function readCupSideAwardPoints(
  admin: SupabaseClient<Database>,
  tournamentId: string,
): Promise<{ points: number | null; error: null } | { points: null; error: { message: string } }> {
  const { data, error } = await admin
    .from('tournament_side_awards')
    .select('kind, points')
    .eq('tournament_id', tournamentId);
  if (error) return { points: null, error };
  return {
    points: sumSideAwardPoints(
      (data ?? []).map((row) => ({ kind: row.kind, points: Number(row.points) })),
    ),
    error: null,
  };
}
