/**
 * Who may change a course, and how (#3104 B1). The creator fixes their own
 * course freely until it is a fixed course («fast bane»: an admin took it in,
 * or someone else played a round on it). After that, and on every course
 * someone else typed in, a change is a proposal an admin approves. Admins
 * always change a course directly.
 *
 * The SQL twin is `can_edit_course_directly(course_id)` in 0265, which the
 * RLS policies use. Both are tested on the same rows
 * (`__fixtures__/courseEditCases.json`), so the two layers cannot drift.
 *
 * Relative imports only: the app reads this file through Metro.
 */
export type CourseEditMode = 'direct' | 'propose';

/**
 * Why a change becomes a proposal (#3104 tillegg 1): the course is fixed, or
 * someone else typed it in and it is not fixed yet. «Banen er fast» is said only
 * for the first.
 */
export function proposeReason(course: { fixedAt: string | null }): 'fixed' | 'not_yours' {
  return course.fixedAt !== null ? 'fixed' : 'not_yours';
}

export function courseEditMode(
  course: { createdBy: string | null; fixedAt: string | null },
  viewer: { userId: string; isAdmin: boolean },
): CourseEditMode {
  if (viewer.isAdmin) return 'direct';
  if (course.createdBy !== null && course.createdBy === viewer.userId && course.fixedAt === null) {
    return 'direct';
  }
  return 'propose';
}
