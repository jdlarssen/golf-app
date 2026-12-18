import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

let adminMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => adminMock }));
const notifyMock = vi.fn(async (_opts: unknown) => ({ shouldAlsoSendMail: false, inserted: true }));
vi.mock('./notify', () => ({ notify: (opts: unknown) => notifyMock(opts) }));

import {
  archiveCourseProposalNotices,
  archiveProposalNotices,
  noticeCourseProposalDecided,
  notifyAdminsOfCourseProposal,
} from './courseChangeNotices';

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('courseChangeNotices (#3104 B6)', () => {
  it('every admin gets the varsel, with three lines and the rest counted', async () => {
    adminMock = buildSupabaseMock([{ data: [{ id: 'a1' }, { id: 'a2' }], error: null }]);
    const changes = [1, 2, 3, 4].map((hole) => ({ kind: 'index' as const, hole, from: hole, to: hole + 1 }));
    const sent = await notifyAdminsOfCourseProposal({
      proposalId: '00000000-0000-4000-8000-000000000001',
      courseId: '00000000-0000-4000-8000-000000000002',
      courseName: 'Losby',
      requesterId: '00000000-0000-4000-8000-000000000003',
      requesterName: 'Ola N.',
      summary: { changes, holesChanged: true },
      finishedRounds: 2,
    });
    expect(sent).toBe(2);
    expect(notifyMock.mock.calls.map(([o]) => (o as { userId: string }).userId)).toEqual(['a1', 'a2']);
    expect((notifyMock.mock.calls[0]![0] as { payload: object }).payload).toMatchObject({
      changes: changes.slice(0, 3),
      more_changes: 1,
      finished_rounds: 2,
    });
  });

  it('no par or index change: no finished-rounds line', async () => {
    adminMock = buildSupabaseMock([{ data: [{ id: 'a1' }], error: null }]);
    await notifyAdminsOfCourseProposal({
      proposalId: '00000000-0000-4000-8000-000000000001',
      courseId: '00000000-0000-4000-8000-000000000002',
      courseName: 'Losby',
      requesterId: '00000000-0000-4000-8000-000000000003',
      requesterName: null,
      summary: { changes: [{ kind: 'teeRemoved', name: 'Hvit' }], holesChanged: false },
      finishedRounds: 5,
    });
    expect((notifyMock.mock.calls[0]![0] as { payload: { finished_rounds: number } }).payload.finished_rounds).toBe(0);
  });

  it('archives the admin cards of the given proposals, and does nothing for none', async () => {
    adminMock = buildSupabaseMock([{ data: null, error: null }]);
    await archiveProposalNotices([]);
    expect(adminMock.__fromCalls).toEqual([]);
    await archiveProposalNotices(['p1', 'p2']);
    const calls = adminMock.__fromCalls.map((c) => `${c.method}:${JSON.stringify(c.args)}`);
    expect(calls).toContain(`in:${JSON.stringify(['payload->>proposal_id', ['p1', 'p2']])}`);
    expect(calls).toContain(`eq:${JSON.stringify(['kind', 'course_change_proposed'])}`);
  });

  it('a deleted course: its cards are found by the course, not by proposal ids', async () => {
    adminMock = buildSupabaseMock([{ data: null, error: null }]);
    await archiveCourseProposalNotices('c1');
    const calls = adminMock.__fromCalls.map((c) => `${c.method}:${JSON.stringify(c.args)}`);
    expect(calls).toContain(`eq:${JSON.stringify(['payload->>course_id', 'c1'])}`);
  });

  it('a decision archives the cards and tells the player', async () => {
    adminMock = buildSupabaseMock([{ data: null, error: null }]);
    await noticeCourseProposalDecided({
      proposalId: 'p1',
      proposerId: 'ola',
      courseId: 'c1',
      courseName: 'Losby',
      courseSlug: 'losby',
      outcome: 'rejected',
    });
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'ola', kind: 'course_change_decided', payload: expect.objectContaining({ outcome: 'rejected' }) }),
    );
    expect(adminMock.__fromCalls.some((c) => c.method === 'update')).toBe(true);
  });
});
