import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { selectAllRows } from '@/lib/supabase/selectAllRows';
import { listPublicCourseSlugs } from '@/lib/courses/publicCourses';
import {
  foldKlubbhusCourses,
  type KlubbhusCourseRow,
  type KlubbhusCourses,
  type KlubbhusPlayedRow,
} from '@/lib/courses/klubbhusCourses';

const COURSE_COLUMNS = 'id, name, slug, created_by, created_at, nine_holes, course_holes(hole_number, par_mens)';
const GAME_COLUMNS = 'id, course_id, status, scheduled_tee_off_at, ended_at, source_game_id';

/**
 * The Baner list in Klubbhuset (#2495): every course, and your rounds to see
 * which of them you played. Read through your own client, so RLS decides:
 * courses are open to every signed-in user, and you see the games you are in.
 * The rounds you only organised are not read; the group says «Du har spilt».
 *
 * Throws on a failed read: the page shows an error box, not «ingen baner»
 * (#2490).
 */
export async function getKlubbhusCourses(
  supabase: SupabaseClient<Database>,
  userId: string,
  today: string,
): Promise<KlubbhusCourses> {
  const [courses, playedRows, publicSlugs] = await Promise.all([
    selectAllRows(
      (from, to) =>
        supabase
          .from('courses')
          .select(COURSE_COLUMNS)
          .order('id')
          .range(from, to)
          .returns<KlubbhusCourseRow[]>(),
      'klubbhusCourses courses',
    ),
    selectAllRows(
      (from, to) =>
        supabase
          .from('game_players')
          .select(`game_id, withdrawn_at, games!inner(${GAME_COLUMNS})`)
          .eq('user_id', userId)
          .order('game_id')
          .range(from, to)
          .returns<(KlubbhusPlayedRow & { game_id: string })[]>(),
      'klubbhusCourses played',
    ),
    listPublicCourseSlugs(),
  ]);
  return foldKlubbhusCourses({ courses, playedRows, userId, today, publicSlugs });
}
