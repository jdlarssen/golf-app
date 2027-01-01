'use server';

import { revalidateTag } from 'next/cache';
import { redirect } from '@/i18n/navigation';
import { getLocale } from 'next-intl/server';
import { revalidatePath } from '@/lib/i18n/revalidateLocalePath';
import { expectAffected } from '@/lib/supabase/affectedRows';
import { expireCourseGameCaches } from '@/lib/games/expireCourseGameCaches';
import { getServerClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin/auth';
import { MAX_TEE_BOXES } from '@/app/[locale]/admin/courses/constants';
import { isCourseInUse, readCourseUsage } from '@/lib/courses/courseUsage';
import { parseCourseHolesAndTees, type ParsedCourseForm } from '@/lib/courses/parseCourseForm';
import {
  CourseFormRefusal,
  refuseCourseForm,
  type CourseFormState,
} from '@/lib/courses/courseFormState';
import { textGuardError } from '@/lib/moderation/textGuardError';
import { planTeeRemovals } from '@/lib/courses/teeRemovalPlan';
import { decideCourseProposal, fixCourse } from '@/lib/courses/courseProposals';
import { archiveCourseProposalNotices } from '@/lib/notifications/courseChangeNotices';

/**
 * A refused save comes back as `{ error }` so the form keeps the edits
 * (audit 2026-11-20); before, it redirected to `?error=` and the page reloaded
 * the stored course over them. Success still redirects.
 */
export async function updateCourse(
  courseId: string,
  _prev: CourseFormState,
  formData: FormData,
): Promise<CourseFormState> {
  const supabase = await getServerClient();
  const role = await requireAdmin(supabase);
  const locale = await getLocale();

  let parsed: ParsedCourseForm;
  try {
    parsed = parseCourseHolesAndTees(formData, MAX_TEE_BOXES, refuseCourseForm);
  } catch (err) {
    if (err instanceof CourseFormRefusal) return { error: err.code };
    throw err;
  }
  const { name, nineHoles, holes, teeBoxes } = parsed;

  // #3104 B4: the archive/hard-delete split of removed tees has one home.
  const plan = await planTeeRemovals(
    supabase,
    courseId,
    teeBoxes.flatMap((t) => (t.id ? [t.id] : [])),
  );
  if (!plan.ok) return { error: 'db_load' };

  // #846: all writes (course rename + holes replace + tee updates/inserts/
  // hard-deletes/archives) run in ONE transaction via the RPC, so a mid-sequence
  // failure can't leave the course inconsistent. Most importantly, the holes
  // delete+reinsert no longer has a window where the course has zero holes
  // (#642-class leaderboard crash) — the whole edit either lands or rolls back.
  // The tee diff (archive vs hard-delete, computed above from the games-FK
  // lookup, planTeeRemovals) stays in TS where it's tested; the RPC is a dumb atomic
  // executor. The RPC is SECURITY INVOKER, so RLS gates the write to admins.
  const { error: rpcError } = await supabase.rpc('update_course_with_layout', {
    p_course_id: courseId,
    p_name: name,
    p_updated_by: role.userId,
    p_holes: holes,
    // Tees with an id are updates; without, inserts. The RPC's jsonb_to_recordset
    // reads only the named columns, so passing the parsed rows as-is is safe
    // (a null `id` on an insert row is ignored).
    p_tee_updates: teeBoxes.filter((t) => t.id),
    p_tee_inserts: teeBoxes.filter((t) => !t.id),
    p_tee_hard_delete: plan.hardDelete,
    p_tee_archive: plan.archive,
    p_nine_holes: nineHoles,
  });
  if (rpcError) {
    // #2484: the RPC refuses to change the hole count once the course is used
    // in a round (any status), so par 10–18 of a played course never shift.
    if (rpcError.message?.includes('nine_holes_locked')) {
      return { error: 'hole_count_locked' };
    }
    const guard = textGuardError(rpcError);
    if (guard) return { error: guard };
    console.error('[updateCourse] update_course_with_layout failed', rpcError);
    return { error: 'db_course' };
  }

  // #1045: rename/holes/tees all feed isPubliclyEligible → an edit can (un)qualify
  // a course or change its /baner card. Invalidate before redirect.
  revalidateTag('public-courses', 'max');
  // Audit 2026-11-20: the cached games on this course carry its tee numbers.
  await expireCourseGameCaches(supabase, courseId);
  // Empties what the browser's «back» reads, so the form gets the new values.
  revalidatePath(`/admin/courses/${courseId}/edit`);

  redirect({ href: `/admin/courses?status=updated&name=${encodeURIComponent(name)}`, locale });
}

export async function restoreTee(
  courseId: string,
  teeId: string,
  _formData?: FormData,
) {
  const supabase = await getServerClient();
  const role = await requireAdmin(supabase);
  const locale = await getLocale();
  const editPath = `/admin/courses/${courseId}/edit`;

  // Verify tee belongs to the right course — defends against forged POSTs
  // from outside the edit page.
  const { data: tee, error: loadError } = await supabase
    .from('tee_boxes')
    .select('id, course_id, archived_at')
    .eq('id', teeId)
    .maybeSingle();
  // Error ≠ absence (#1445): a transient query failure throws to the route's
  // error boundary (retryable) instead of claiming the tee does not exist.
  // Only a genuine 0-row result keeps the tee_not_found redirect.
  if (loadError) {
    console.error('[restoreTee] tee fetch failed', { teeId, error: loadError });
    throw loadError;
  }
  if (!tee) redirect({ href: `${editPath}?error=tee_not_found`, locale });
  if (tee.course_id !== courseId) redirect({ href: `${editPath}?error=tee_not_found`, locale });
  if (tee.archived_at === null) redirect({ href: `${editPath}?error=tee_not_archived`, locale });

  // Audit 2026-11-20 (AGENTS.md trap 2): a write RLS refuses, or one whose
  // tee vanished, answers `error: null` with 0 rows. Counted, so the page never
  // says «restored» for nothing.
  let teeRestored = false;
  try {
    expectAffected(
      await supabase
        .from('tee_boxes')
        .update({ archived_at: null })
        .eq('id', teeId)
        .select('id'),
      '[restoreTee] tee restore',
    );
    teeRestored = true;
  } catch (err) {
    console.error('[restoreTee] tee restore failed', err);
  }
  if (!teeRestored) redirect({ href: `${editPath}?error=db_tees`, locale });

  // Restore is a course change → bump audit fields on courses, same pattern
  // as updateCourse.
  let courseBumped = false;
  try {
    expectAffected(
      await supabase
        .from('courses')
        .update({
          updated_at: new Date().toISOString(),
          updated_by: role.userId,
        })
        .eq('id', courseId)
        .select('id'),
      '[restoreTee] course audit update',
    );
    courseBumped = true;
  } catch (err) {
    console.error('[restoreTee] course audit update failed', err);
  }
  if (!courseBumped) redirect({ href: `${editPath}?error=db_course`, locale });

  // Invalidate route caches so CourseForm's tee-list fetch refetches fresh:
  // without this, the next render of the edit page may serve the cached
  // archived_at-IS-NULL response from before restore, which excluded this
  // tee — causing a subsequent Lagre to send a formData missing it, which
  // updateCourse then re-archives. Also invalidate the list-page since
  // tee_count + audit-kicker change for this course.
  revalidatePath(`/admin/courses/${courseId}/edit`);
  revalidatePath('/admin/courses');
  revalidatePath('/admin/games/new');

  // #1045: un-archiving a tee raises the active-tee count and can flip a course
  // from ineligible → eligible (0 → 1 rated active tee), so the public `/baner`
  // cache must invalidate too.
  revalidateTag('public-courses', 'max');

  redirect({ href: `${editPath}?status=restored`, locale });
}

export async function deleteCourse(courseId: string) {
  const supabase = await getServerClient();
  await requireAdmin(supabase);
  const locale = await getLocale();

  // A course in use is not deleted. Same question as the page before the button.
  const usage = await readCourseUsage(supabase, courseId).catch((error: unknown) => {
    console.error('[deleteCourse] usage lookup failed', { courseId, error });
    return null;
  });
  if (!usage) {
    redirect({ href: '/admin/courses?error=delete_failed', locale });
  } else if (isCourseInUse(usage)) {
    redirect({ href: '/admin/courses?error=in_use', locale });
  }

  // course_holes and tee_boxes cascade via FK on the courses table.
  // Audit 2026-11-20 (AGENTS.md trap 2): a delete RLS refuses answers
  // `error: null` with 0 rows; the page must not say «deleted».
  let deleted = false;
  try {
    expectAffected(
      await supabase.from('courses').delete().eq('id', courseId).select('id'),
      '[deleteCourse] delete',
    );
    deleted = true;
  } catch (err) {
    console.error('[deleteCourse] delete failed', { courseId, error: err });
  }
  if (!deleted) {
    // 0 rows can also mean the course was already gone (a double tap, another
    // tab). Then the admin's wish is met: say deleted, not failed.
    const { data: stillThere, error: checkError } = await supabase
      .from('courses')
      .select('id')
      .eq('id', courseId)
      .maybeSingle();
    deleted = !checkError && !stillThere;
  }
  if (!deleted) redirect({ href: '/admin/courses?error=delete_failed', locale });

  // #3104: the course's proposals went with it (cascade); so do the admins'
  // «Godkjenn»-cards for them, which would point at a course that is gone.
  await archiveCourseProposalNotices(courseId);

  // #1045: a deleted course must drop off `/baner` immediately, not after the
  // 24t revalidate. Before redirect.
  revalidateTag('public-courses', 'max');

  redirect({ href: '/admin/courses?status=deleted', locale });
}

/**
 * «Ta inn som fast bane» (#3104 B7). From then on the player who typed the
 * course in proposes changes like everyone else.
 */
export async function fixCourseAction(courseId: string, _formData?: FormData) {
  const supabase = await getServerClient();
  await requireAdmin(supabase);
  const locale = await getLocale();
  const editPath = `/admin/courses/${courseId}/edit`;

  const result = await fixCourse(supabase, courseId);
  if (!result.ok) redirect({ href: `${editPath}?error=fix_failed`, locale });

  revalidatePath(editPath);
  revalidatePath('/admin/courses');
  redirect({ href: `${editPath}?status=fixed`, locale });
}

/**
 * «Godkjenn» / «Avvis» in «Forslag som venter» (#3104 B7): the same core as
 * the inbox card, so the player gets the answer and every admin's card for the
 * proposal is archived either way.
 */
export async function decideProposalAction(
  courseId: string,
  proposalId: string,
  decision: 'approve' | 'reject',
  _formData?: FormData,
) {
  const supabase = await getServerClient();
  await requireAdmin(supabase);
  const locale = await getLocale();
  const editPath = `/admin/courses/${courseId}/edit`;

  const result = await decideCourseProposal({ client: supabase, proposalId, decision });
  if (!result.ok) {
    const code =
      result.reason === 'not_pending' || result.reason === 'proposal_not_found'
        ? 'proposal_not_pending'
        : result.reason === 'hole_count_locked'
          ? 'proposal_hole_count_locked'
          : result.reason === 'course_changed'
            ? 'proposal_course_changed'
            : 'proposal_failed';
    redirect({ href: `${editPath}?error=${code}`, locale });
  }

  revalidatePath(editPath);
  revalidatePath('/admin/courses');
  redirect({
    href: `${editPath}?status=${decision === 'approve' ? 'proposal_approved' : 'proposal_rejected'}`,
    locale,
  });
}
