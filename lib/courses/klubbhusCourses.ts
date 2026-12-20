/**
 * The Baner list in Klubbhuset (#2495): every course you can read, the ones
 * you have played and the ones you added. The server reads the rows
 * (`getKlubbhusCourses.ts`); this folds them, and the list filters them while
 * you type. Pure and I/O-free (Type A).
 *
 * A round counts as played when it is finished, you did not withdraw, it is
 * not a derived game (#1449) and it has a course: the filter of
 * `summariseRecentCourses`, but finished only, since the group says «Du har
 * spilt». Its day is `effectiveDate` (tee time, else when it ended) and its
 * year is Oslo's (#648).
 */
import { coursePar } from '@/lib/courses/courseCard';
import { effectiveIso, effectiveYear } from '@/lib/stats/effectiveDate';
import { KLUBBHUS_COURSES_PATH, withKlubbhusOrigin } from '@/lib/url/klubbhusOrigin';

/** A course as the list reads it. */
export type KlubbhusCourseRow = {
  id: string;
  name: string;
  slug: string;
  created_by: string | null;
  created_at: string;
  nine_holes: boolean;
  course_holes: { hole_number: number; par_mens: number }[] | null;
};

/** One of your rows in `game_players`, with its game. */
export type KlubbhusPlayedRow = {
  withdrawn_at: string | null;
  games: {
    id: string;
    course_id: string | null;
    status: string;
    scheduled_tee_off_at: string | null;
    ended_at: string | null;
    source_game_id: string | null;
  };
};

/** One row of the list: the course, its size and where a tap leads. */
export type KlubbhusCourse = {
  courseId: string;
  name: string;
  slug: string;
  holeCount: number;
  par: number;
  href: string;
};

export type PlayedCourse = KlubbhusCourse & {
  /** Finished rounds on the course in the Oslo year `today` is in. */
  roundsThisYear: number;
  /** The last round's instant (`effectiveIso`), or `null` when none is dated. */
  lastPlayedAt: string | null;
};

export type OwnCourse = KlubbhusCourse & { createdAt: string };

export type KlubbhusCourses = {
  played: PlayedCourse[];
  own: OwnCourse[];
  /** Every course, by name: what the search looks through. */
  all: KlubbhusCourse[];
};

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'nb');

/** «Rett banen» (#3104), back to the list afterwards. */
function rettHref(slug: string): string {
  return `/baner/${encodeURIComponent(slug)}/rett?next=${encodeURIComponent(KLUBBHUS_COURSES_PATH)}`;
}

/**
 * Holes and par as the app counts them (`fetchOwnCourses`): a 9-hole course
 * is stored as 18 rows (#2484), so it counts holes 1–9 and their par.
 */
function size(row: KlubbhusCourseRow): { holeCount: number; par: number } {
  const holes = (row.course_holes ?? []).filter((h) => !row.nine_holes || h.hole_number <= 9);
  return { holeCount: holes.length, par: coursePar(holes) };
}

export function foldKlubbhusCourses({
  courses,
  playedRows,
  userId,
  today,
  publicSlugs,
}: {
  courses: readonly KlubbhusCourseRow[];
  playedRows: readonly KlubbhusPlayedRow[];
  userId: string;
  /** The Oslo day, «YYYY-MM-DD». */
  today: string;
  /** Slugs with a public course page (`listPublicCourseSlugs`). */
  publicSlugs: readonly string[];
}): KlubbhusCourses {
  const thisYear = Number(today.slice(0, 4));
  const isPublic = new Set(publicSlugs);

  const all = courses
    .map((row): KlubbhusCourse => ({
      courseId: row.id,
      name: row.name,
      slug: row.slug,
      ...size(row),
      // The course page exists only for public courses; elsewhere a tap
      // opens «Rett banen», which says whether you save or propose.
      href: isPublic.has(row.slug)
        ? withKlubbhusOrigin(`/baner/${encodeURIComponent(row.slug)}`, 'baner')
        : rettHref(row.slug),
    }))
    .sort(byName);
  const byId = new Map(all.map((c) => [c.courseId, c]));

  // One entry per game: a game counts once.
  const rounds = new Map<string, { courseId: string; at: string | null; year: number | null }>();
  for (const { withdrawn_at, games: g } of playedRows) {
    if (g.status !== 'finished' || withdrawn_at || g.source_game_id != null || g.course_id == null) continue;
    if (!byId.has(g.course_id)) continue;
    rounds.set(g.id, { courseId: g.course_id, at: effectiveIso(g), year: effectiveYear(g) });
  }

  const played = new Map<string, PlayedCourse>();
  for (const { courseId, at, year } of rounds.values()) {
    const course = byId.get(courseId);
    if (!course) continue;
    const entry = played.get(courseId) ?? { ...course, roundsThisYear: 0, lastPlayedAt: null };
    if (year === thisYear) entry.roundsThisYear += 1;
    if (at && (!entry.lastPlayedAt || Date.parse(at) > Date.parse(entry.lastPlayedAt))) {
      entry.lastPlayedAt = at;
    }
    played.set(courseId, entry);
  }

  const own = courses
    .filter((row) => row.created_by === userId)
    .map((row): OwnCourse => ({
      courseId: row.id,
      name: row.name,
      slug: row.slug,
      ...size(row),
      // A course you added always offers «Rett banen», as the row says.
      href: rettHref(row.slug),
      createdAt: row.created_at,
    }))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || byName(a, b));

  return {
    played: [...played.values()].sort((a, b) => {
      if (a.lastPlayedAt && b.lastPlayedAt) {
        return Date.parse(b.lastPlayedAt) - Date.parse(a.lastPlayedAt) || byName(a, b);
      }
      if (a.lastPlayedAt) return -1;
      if (b.lastPlayedAt) return 1;
      return byName(a, b);
    }),
    own,
    all,
  };
}

/**
 * The courses whose name holds the query, case-insensitive. An empty query
 * gives none: the list then shows its groups instead.
 */
export function filterCourses<T extends { name: string }>(all: readonly T[], query: string): T[] {
  const q = query.trim().toLocaleLowerCase('nb');
  if (!q) return [];
  return all.filter((c) => c.name.toLocaleLowerCase('nb').includes(q));
}
