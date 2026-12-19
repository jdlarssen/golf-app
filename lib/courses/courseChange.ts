import 'server-only';
import { revalidateTag } from 'next/cache';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/lib/database.types';
import { getAdminClient } from '@/lib/supabase/admin';
import { expireCourseGameCaches } from '@/lib/games/expireCourseGameCaches';
import { textGuardError } from '@/lib/moderation/textGuardError';
import { playerName } from '@/lib/names/playerName';
import { archiveProposalNotices, notifyAdminsOfCourseProposal } from '@/lib/notifications/courseChangeNotices';
import { courseEditMode, type CourseEditMode } from './courseAccess';
import { summarizeCourseChange } from './courseChangeSummary';
import { countFinishedRounds, loadCourseLayout } from './courseProposals';
import type { ParsedCourseForm } from './parseCourseForm';
import { planTeeRemovals } from './teeRemovalPlan';

type Client = SupabaseClient<Database>;

/** A player may send this many proposals per hour: each one tells every admin. */
export const PROPOSALS_PER_HOUR = 10;

export type CourseChangeFailure =
  | 'course_not_found'
  | 'hole_count_locked'
  | 'no_changes'
  | 'rate_limited'
  | 'blocked_word'
  | 'text_too_long'
  | 'db_load'
  | 'db_course'
  /** #3104 tillegg 1: the course changed after the form was loaded. */
  | 'course_changed';

export type CourseChangeResult =
  | { ok: true; mode: 'saved'; courseId: string }
  | { ok: true; mode: 'proposed'; courseId: string; proposalId: string }
  | { ok: false; error: CourseChangeFailure };

export type CourseForEdit = {
  id: string;
  name: string;
  slug: string;
  createdBy: string | null;
  fixedAt: string | null;
  updatedAt: string;
};

/** The course and how the caller may change it (#3104 B1). Null: no such course. */
export async function loadCourseForEdit(
  client: Client,
  where: { id: string } | { slug: string },
  userId: string,
): Promise<{ course: CourseForEdit; mode: CourseEditMode; isAdmin: boolean } | null> {
  const query = client.from('courses').select('id, name, slug, created_by, fixed_at, updated_at');
  const [courseRes, userRes] = await Promise.all([
    'id' in where ? query.eq('id', where.id).maybeSingle() : query.eq('slug', where.slug).maybeSingle(),
    client.from('users').select('is_admin').eq('id', userId).maybeSingle(),
  ]);
  if (courseRes.error) throw courseRes.error;
  if (userRes.error) throw userRes.error;
  if (!courseRes.data) return null;
  const c = courseRes.data;
  const isAdmin = userRes.data?.is_admin === true;
  const course: CourseForEdit = {
    id: c.id,
    name: c.name,
    slug: c.slug,
    createdBy: c.created_by,
    fixedAt: c.fixed_at,
    updatedAt: c.updated_at,
  };
  return { course, isAdmin, mode: courseEditMode(course, { userId, isAdmin }) };
}

/**
 * One change to a course from the web's «Rett banen» page or the app's route
 * (#3104 B5, B9). The caller has parsed the form (`parseCourseHolesAndTees`)
 * and checked who is signed in; this decides the rest.
 *
 * `direct` (the creator of an unfixed course, or an admin): the course is
 * rewritten as the caller in one transaction (`update_course_with_layout`,
 * RLS lets the creator through while `fixed_at` is null), with the same tee
 * removal split as the admin's edit. The RPC answers nothing, so the course's
 * `updated_at` is read after it: unchanged means nothing landed (trap 2).
 *
 * `propose` (everyone else): the whole course as it should become is stored
 * as a proposal under the caller's RLS, replacing the caller's own pending
 * one on the course, and every admin gets a varsel. Rate-limited, since each
 * proposal reaches every admin.
 */
export async function changeCourse(opts: {
  client: Client;
  userId: string;
  courseId: string;
  parsed: ParsedCourseForm;
  /**
   * #3104 tillegg 1: the course's `updated_at` when the form was loaded. A
   * change is the whole course as the form shows it, so one built on an older
   * course would undo what changed since (a tee an admin added would be removed,
   * at once by a direct save, or on approval of a proposal): it is refused as
   * `course_changed`. Optional, so a caller without it (an older app) works as
   * before.
   */
  loadedAt?: string | null;
}): Promise<CourseChangeResult> {
  const { client, userId, courseId, parsed, loadedAt } = opts;
  let loaded;
  try {
    loaded = await loadCourseForEdit(client, { id: courseId }, userId);
  } catch (err) {
    console.error('[changeCourse] course read failed', err);
    return { ok: false, error: 'db_load' };
  }
  if (!loaded) return { ok: false, error: 'course_not_found' };
  if (changedSince(loaded.course.updatedAt, loadedAt)) {
    return { ok: false, error: 'course_changed' };
  }
  return loaded.mode === 'direct'
    ? saveDirect(client, userId, loaded.course, parsed)
    : propose(client, userId, loaded.course, parsed);
}

/** Has the course changed after `loadedAt`? An unreadable or missing time is «no». */
export function changedSince(updatedAt: string, loadedAt: string | null | undefined): boolean {
  if (!loadedAt) return false;
  const loaded = Date.parse(loadedAt);
  return Number.isFinite(loaded) && Date.parse(updatedAt) > loaded;
}

async function saveDirect(
  client: Client,
  userId: string,
  course: CourseForEdit,
  parsed: ParsedCourseForm,
): Promise<CourseChangeResult> {
  const plan = await planTeeRemovals(
    client,
    course.id,
    parsed.teeBoxes.flatMap((t) => (t.id ? [t.id] : [])),
  );
  if (!plan.ok) return { ok: false, error: 'db_load' };

  const { error } = await client.rpc('update_course_with_layout', {
    p_course_id: course.id,
    p_name: parsed.name,
    p_updated_by: userId,
    p_holes: parsed.holes,
    p_tee_updates: parsed.teeBoxes.filter((t) => t.id),
    p_tee_inserts: parsed.teeBoxes.filter((t) => !t.id),
    p_tee_hard_delete: plan.hardDelete,
    p_tee_archive: plan.archive,
    p_nine_holes: parsed.nineHoles,
  });
  if (error) {
    if (error.message?.includes('nine_holes_locked')) return { ok: false, error: 'hole_count_locked' };
    const guard = textGuardError(error);
    if (guard) return { ok: false, error: guard };
    console.error('[changeCourse] update_course_with_layout failed', error);
    return { ok: false, error: 'db_course' };
  }

  const { data: after, error: afterError } = await client
    .from('courses')
    .select('updated_at, updated_by')
    .eq('id', course.id)
    .maybeSingle();
  if (afterError || !after || after.updated_at === course.updatedAt || after.updated_by !== userId) {
    console.error('[changeCourse] the save did not land', { courseId: course.id, afterError });
    return { ok: false, error: 'db_course' };
  }

  // #1045: the /baner card; audit 2026-11-20: the cached games on the course.
  revalidateTag('public-courses', 'max');
  await expireCourseGameCaches(client, course.id);
  return { ok: true, mode: 'saved', courseId: course.id };
}

async function propose(
  client: Client,
  userId: string,
  course: CourseForEdit,
  parsed: ParsedCourseForm,
): Promise<CourseChangeResult> {
  const layout = await loadCourseLayout(client, course.id);
  if (!layout.ok) return { ok: false, error: 'db_load' };
  const summary = summarizeCourseChange(layout.course, parsed);
  if (summary.changes.length === 0) return { ok: false, error: 'no_changes' };

  const admin = getAdminClient();
  const { data: allowed, error: limitError } = await admin.rpc('consume_admin_rate_limit', {
    p_bucket: `course-proposal:${userId}`,
    p_max: PROPOSALS_PER_HOUR,
    p_window_seconds: 3600,
  });
  if (limitError) console.error('[changeCourse] rate limit failed, letting through', limitError);
  else if (allowed !== true) return { ok: false, error: 'rate_limited' };

  // One pending proposal per player and course (0265): a new one replaces it.
  // The unique index forces delete-then-insert, so the old one is read back
  // (`payload` too) and put back if the new one cannot be stored (#3097 K14-2).
  const { data: replaced, error: deleteError } = await client
    .from('course_change_proposals')
    .delete()
    .eq('course_id', course.id)
    .eq('proposed_by', userId)
    .eq('status', 'pending')
    .select('id, payload');
  if (deleteError) {
    console.error('[changeCourse] old proposal delete failed', deleteError);
    return { ok: false, error: 'db_course' };
  }

  const { data: inserted, error: insertError } = await client
    .from('course_change_proposals')
    .insert({ course_id: course.id, proposed_by: userId, payload: parsed })
    .select('id');
  if (insertError || !inserted || inserted.length !== 1) {
    console.error('[changeCourse] proposal insert failed', insertError);
    await restoreProposals(client, course.id, userId, replaced ?? []);
    return { ok: false, error: 'db_course' };
  }
  // The admins' cards for the old proposal go only now, or «Godkjenn» there
  // would answer «proposal_not_found». A failed save leaves them in place, and
  // the restored proposal has the same id.
  await archiveProposalNotices((replaced ?? []).map((r) => r.id));
  const proposalId = inserted[0]!.id;

  // The admin client counts every finished round, not only those the
  // player can see; the player's name is read the same way.
  const [finished, nameRes] = await Promise.all([
    summary.holesChanged ? countFinishedRounds(admin, course.id) : Promise.resolve(0),
    admin.from('users').select('name, nickname').eq('id', userId).maybeSingle(),
  ]);
  await notifyAdminsOfCourseProposal({
    proposalId,
    courseId: course.id,
    courseName: course.name,
    requesterId: userId,
    requesterName: playerName(nameRes.data),
    summary,
    finishedRounds: finished ?? 0,
  });
  return { ok: true, mode: 'proposed', courseId: course.id, proposalId };
}

/**
 * Put back the proposals `propose` deleted, under their old ids, so the admins'
 * cards still point at them. Best effort: when this fails too, the player has no
 * proposal left, and it is logged with the ids.
 */
async function restoreProposals(
  client: Client,
  courseId: string,
  userId: string,
  old: readonly { id: string; payload: Json }[],
): Promise<void> {
  if (old.length === 0) return;
  // `payload` is not null in the table (0265), but the generated type says `Json`.
  const rows = old.flatMap((r) =>
    r.payload === null ? [] : [{ id: r.id, course_id: courseId, proposed_by: userId, payload: r.payload }],
  );
  const { data, error } = await client.from('course_change_proposals').insert(rows).select('id');
  if (error || (data ?? []).length !== old.length) {
    console.error('[changeCourse] the old proposal could not be put back', { ids: old.map((r) => r.id), error });
  }
}

/** The caller's pending proposal on the course, if any (B5: «Du har alt sendt et forslag»). */
export async function ownPendingProposal(
  client: Client,
  courseId: string,
  userId: string,
): Promise<{ id: string; createdAt: string } | null> {
  const { data, error } = await client
    .from('course_change_proposals')
    .select('id, created_at')
    .eq('course_id', courseId)
    .eq('proposed_by', userId)
    .eq('status', 'pending')
    .maybeSingle();
  if (error) throw error;
  return data ? { id: data.id, createdAt: data.created_at } : null;
}
