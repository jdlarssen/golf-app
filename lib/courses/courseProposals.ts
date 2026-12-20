import 'server-only';
import { revalidateTag } from 'next/cache';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { expireCourseGameCaches } from '@/lib/games/expireCourseGameCaches';
import { noticeCourseProposalDecided } from '@/lib/notifications/courseChangeNotices';
import type { ParsedCourseForm } from './parseCourseForm';
import { readProposalPayload } from './proposalPayload';
import { planTeeRemovals } from './teeRemovalPlan';

type Client = SupabaseClient<Database>;

export type ProposalDecisionFailure =
  | 'forbidden'
  | 'proposal_not_found'
  | 'not_pending'
  | 'course_not_found'
  | 'hole_count_locked'
  | 'course_changed'
  | 'bad_payload'
  | 'error';

export type ProposalDecisionResult =
  | {
      ok: true;
      outcome: 'approved' | 'rejected';
      courseId: string;
      courseName: string;
      courseSlug: string;
    }
  | { ok: false; reason: ProposalDecisionFailure };

/** The RPCs raise these words (0265); anything else is `error`. */
function rpcFailure(message: string | undefined): ProposalDecisionFailure {
  if (!message) return 'error';
  if (message.includes('forbidden')) return 'forbidden';
  if (message.includes('proposal_not_pending')) return 'not_pending';
  if (message.includes('proposal_not_found')) return 'proposal_not_found';
  if (message.includes('course_not_found')) return 'course_not_found';
  if (message.includes('nine_holes_locked')) return 'hole_count_locked';
  return 'error';
}

/**
 * «Godkjenn» / «Avvis» on a course proposal (#3104 B6, B7): the one core behind
 * the inbox card, the app's inbox route and the Sekretariat list. `client`
 * reads and calls as the caller; the RPCs refuse anyone but an admin, so the
 * caller needs no check of its own.
 *
 * Approve: the tees the proposal leaves out are split into archive and
 * hard-delete here (`planTeeRemovals`, the same split as the admin's edit),
 * then `approve_course_proposal` rewrites the course and marks the proposal in
 * one transaction. A call that answers without error but does not return the
 * course's id is a failure (trap 2). A proposal is the whole course as it
 * should become, so one made before the course last changed would undo that
 * change (a tee added since would be deleted): it is refused as
 * `course_changed`, and the admin rejects it instead. Afterwards, best effort: the course
 * caches, the player's answer and the admins' cards.
 */
export async function decideCourseProposal(opts: {
  client: Client;
  proposalId: string;
  decision: 'approve' | 'reject';
}): Promise<ProposalDecisionResult> {
  const { client, proposalId, decision } = opts;

  const { data: row, error: readError } = await client
    .from('course_change_proposals')
    .select('id, course_id, status, proposed_by, payload, created_at, courses(name, slug, updated_at)')
    .eq('id', proposalId)
    .maybeSingle();
  if (readError) {
    console.error('[decideCourseProposal] read failed', readError);
    return { ok: false, reason: 'error' };
  }
  if (!row || !row.courses) return { ok: false, reason: 'proposal_not_found' };
  if (row.status !== 'pending') return { ok: false, reason: 'not_pending' };

  let returned: string | null;
  let courseName = row.courses.name;
  if (decision === 'approve') {
    const payload = readProposalPayload(row.payload);
    if (!payload) return { ok: false, reason: 'bad_payload' };
    if (Date.parse(row.courses.updated_at) > Date.parse(row.created_at)) {
      return { ok: false, reason: 'course_changed' };
    }
    const plan = await planTeeRemovals(
      client,
      row.course_id,
      payload.teeBoxes.flatMap((t) => (t.id ? [t.id] : [])),
    );
    if (!plan.ok) return { ok: false, reason: 'error' };
    const { data, error } = await client.rpc('approve_course_proposal', {
      p_proposal_id: proposalId,
      p_tee_hard_delete: plan.hardDelete,
      p_tee_archive: plan.archive,
    });
    if (error) {
      console.error('[decideCourseProposal] approve failed', error);
      return { ok: false, reason: rpcFailure(error.message) };
    }
    returned = data;
    courseName = payload.name;
  } else {
    const { data, error } = await client.rpc('reject_course_proposal', {
      p_proposal_id: proposalId,
    });
    if (error) {
      console.error('[decideCourseProposal] reject failed', error);
      return { ok: false, reason: rpcFailure(error.message) };
    }
    returned = data;
  }
  if (returned !== row.course_id) {
    console.error('[decideCourseProposal] the RPC did not return the course', { proposalId, returned });
    return { ok: false, reason: 'error' };
  }

  const outcome = decision === 'approve' ? 'approved' : 'rejected';
  if (outcome === 'approved') {
    // #1045: a course edit can change its /baner card; the cached games on
    // the course carry its tees (audit 2026-11-20).
    revalidateTag('public-courses', 'max');
    await expireCourseGameCaches(client, row.course_id);
  }
  await noticeCourseProposalDecided({
    proposalId,
    proposerId: row.proposed_by,
    courseId: row.course_id,
    courseName,
    courseSlug: row.courses.slug,
    outcome,
  });
  return { ok: true, outcome, courseId: row.course_id, courseName, courseSlug: row.courses.slug };
}

/**
 * «Ta inn som fast bane» (#3104 B7). `fix_course` refuses anyone but an admin
 * and answers the course's `fixed_at` (also when it was fixed already).
 */
export async function fixCourse(
  client: Client,
  courseId: string,
): Promise<{ ok: true; fixedAt: string } | { ok: false; reason: 'forbidden' | 'course_not_found' | 'error' }> {
  const { data, error } = await client.rpc('fix_course', { p_course_id: courseId });
  if (error) {
    console.error('[fixCourse] fix_course failed', error);
    const reason = rpcFailure(error.message);
    return { ok: false, reason: reason === 'forbidden' || reason === 'course_not_found' ? reason : 'error' };
  }
  if (!data) return { ok: false, reason: 'error' };
  return { ok: true, fixedAt: data };
}

/**
 * The course as everyone sees it, in the shape the form parses to. A proposed
 * tee (#3104 19.12, 0268) is not in it: it is new in its proposal, and the
 * proposal decides it.
 */
export async function loadCourseLayout(
  client: Client,
  courseId: string,
): Promise<{ ok: true; course: ParsedCourseForm } | { ok: false }> {
  const [courseRes, holesRes, teesRes] = await Promise.all([
    client.from('courses').select('name, nine_holes').eq('id', courseId).maybeSingle(),
    client
      .from('course_holes')
      .select('hole_number, par_mens, par_ladies, par_juniors, stroke_index')
      .eq('course_id', courseId)
      .order('hole_number'),
    client
      .from('tee_boxes')
      .select(
        'id, name, color, length_meters, slope_mens, course_rating_mens, par_total_mens, slope_ladies, course_rating_ladies, par_total_ladies, slope_juniors, course_rating_juniors, par_total_juniors',
      )
      .eq('course_id', courseId)
      .is('archived_at', null)
      .is('proposed_at', null)
      .order('name'),
  ]);
  if (courseRes.error || holesRes.error || teesRes.error || !courseRes.data) {
    console.error('[loadCourseLayout] read failed', {
      courseId,
      course: courseRes.error,
      holes: holesRes.error,
      tees: teesRes.error,
    });
    return { ok: false };
  }
  const course = readProposalPayload({
    name: courseRes.data.name,
    nineHoles: courseRes.data.nine_holes,
    holes: holesRes.data ?? [],
    teeBoxes: teesRes.data ?? [],
  });
  return course ? { ok: true, course } : { ok: false };
}

/** Finished rounds on the course: they read par and index live (#3104 svar 3). */
export async function countFinishedRounds(client: Client, courseId: string): Promise<number | null> {
  const { count, error } = await client
    .from('games')
    .select('id', { count: 'exact', head: true })
    .eq('course_id', courseId)
    .eq('status', 'finished');
  if (error) {
    console.error('[countFinishedRounds] read failed', { courseId, error });
    return null;
  }
  return count ?? 0;
}
