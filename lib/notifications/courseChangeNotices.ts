import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { SHOWN_CHANGES, type CourseChangeSummary } from '@/lib/courses/courseChangeSummary';
import { notify } from './notify';

const LOG_PREFIX = 'courseChangeNotices';

/**
 * #3104 B6: a player sent a course proposal. Every admin (not deleted) gets
 * one varsel with «Godkjenn» and «Avvis». No mail: the admin reads the inbox
 * daily (#3043), and the contract keeps it to the inbox and push.
 *
 * Best effort, like every varsel: the proposal is saved when this runs, and
 * it waits in the Sekretariat list even when no varsel lands. Returns how
 * many admins got the varsel.
 */
export async function notifyAdminsOfCourseProposal(input: {
  proposalId: string;
  courseId: string;
  courseName: string;
  requesterId: string;
  requesterName: string | null;
  summary: CourseChangeSummary;
  finishedRounds: number;
}): Promise<number> {
  const admin = getAdminClient();
  const { data, error } = await admin
    .from('users')
    .select('id')
    .eq('is_admin', true)
    .is('deleted_at', null);
  if (error) {
    console.error(`[${LOG_PREFIX}] admin list read failed`, error);
    return 0;
  }
  const payload = {
    proposal_id: input.proposalId,
    course_id: input.courseId,
    course_name: input.courseName,
    requester_id: input.requesterId,
    requester_name: input.requesterName,
    changes: input.summary.changes.slice(0, SHOWN_CHANGES),
    more_changes: Math.max(0, input.summary.changes.length - SHOWN_CHANGES),
    finished_rounds: input.summary.holesChanged ? input.finishedRounds : 0,
  };
  const results = await Promise.allSettled(
    (data ?? []).map((row) => notify({ userId: row.id, kind: 'course_change_proposed', payload })),
  );
  let sent = 0;
  results.forEach((r, i) => {
    if (r.status === 'rejected') {
      console.error(`[${LOG_PREFIX}] varsel to admin ${data![i]!.id} failed`, r.reason);
    } else if (r.value.inserted !== false) {
      sent += 1;
    }
  });
  return sent;
}

/**
 * Archives every admin's «Godkjenn»-card for these proposals: decided, or
 * replaced by a newer one from the same player. Best effort.
 */
export async function archiveProposalNotices(proposalIds: string[]): Promise<void> {
  if (proposalIds.length === 0) return;
  const nowIso = new Date().toISOString();
  const { error } = await getAdminClient()
    .from('notifications')
    .update({ archived_at: nowIso, read_at: nowIso })
    .eq('kind', 'course_change_proposed')
    .in('payload->>proposal_id', proposalIds)
    .is('archived_at', null);
  if (error) console.error(`[${LOG_PREFIX}] archive admin cards failed`, error);
}

/**
 * #3104 B6: the proposal is decided. The player who sent it gets the answer,
 * and every admin's «Godkjenn»-card for it is archived, so a second admin
 * never taps a proposal that is already settled. Both best effort: the
 * decision has landed when this runs.
 */
export async function noticeCourseProposalDecided(input: {
  proposalId: string;
  proposerId: string | null;
  courseId: string;
  courseName: string;
  courseSlug: string;
  outcome: 'approved' | 'rejected';
}): Promise<void> {
  const tasks: Promise<unknown>[] = [archiveProposalNotices([input.proposalId])];
  if (input.proposerId) {
    tasks.push(
      notify({
        userId: input.proposerId,
        kind: 'course_change_decided',
        payload: {
          course_id: input.courseId,
          course_name: input.courseName,
          course_slug: input.courseSlug,
          outcome: input.outcome,
        },
      }),
    );
  }
  const results = await Promise.allSettled(tasks);
  for (const r of results) {
    if (r.status === 'rejected') console.error(`[${LOG_PREFIX}] decided notice failed`, r.reason);
  }
}
