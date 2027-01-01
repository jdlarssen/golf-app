import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { throwOnReadError } from '@/lib/supabase/throwOnReadError';

/** How many rounds and leagues use a course. */
export type CourseUsage = { games: number; leagues: number };

/**
 * What holds on to a course: rounds, and leagues that have it as their course
 * or on one of their rounds. The one home of the rule «a course in use is not
 * deleted» (#3192): the page that asks and `deleteCourse` both read it here.
 * A failed read throws.
 */
export async function readCourseUsage(
  supabase: SupabaseClient<Database>,
  courseId: string,
): Promise<CourseUsage> {
  const [games, leagues, leagueRounds] = await Promise.all([
    supabase.from('games').select('id', { count: 'exact', head: true }).eq('course_id', courseId),
    supabase.from('leagues').select('id').eq('course_id', courseId),
    supabase.from('league_rounds').select('league_id').eq('course_id', courseId),
  ]);
  throwOnReadError(games, leagues, leagueRounds);

  const leagueIds = new Set([
    ...(leagues.data ?? []).map((l) => l.id),
    ...(leagueRounds.data ?? []).map((r) => r.league_id),
  ]);
  return { games: games.count ?? 0, leagues: leagueIds.size };
}

export function isCourseInUse(usage: CourseUsage): boolean {
  return usage.games > 0 || usage.leagues > 0;
}
