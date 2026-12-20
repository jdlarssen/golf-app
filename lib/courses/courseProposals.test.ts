import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { buildSupabaseMock } from '@/tests/serverActionMocks';
import { parsedCourse, savedTee } from './__fixtures__/parsedCourse';

const revalidateTagMock = vi.fn();
vi.mock('next/cache', () => ({
  revalidateTag: (tag: string, profile?: string) => revalidateTagMock(tag, profile),
}));
const expireMock = vi.fn(async (..._args: unknown[]) => {});
vi.mock('@/lib/games/expireCourseGameCaches', () => ({
  expireCourseGameCaches: (...args: unknown[]) => expireMock(...args),
}));
const decidedMock = vi.fn(async (_input: unknown) => {});
vi.mock('@/lib/notifications/courseChangeNotices', () => ({
  noticeCourseProposalDecided: (input: unknown) => decidedMock(input),
}));

import { decideCourseProposal, fixCourse, loadCourseLayout } from './courseProposals';

const PROPOSAL = 'prop-1';
const COURSE = 'course-1';
const OLA = 'ola-id';

function proposalRow(overrides: Record<string, unknown> = {}) {
  return {
    id: PROPOSAL,
    course_id: COURSE,
    status: 'pending',
    proposed_by: OLA,
    created_at: '2026-12-12T10:00:00Z',
    payload: parsedCourse({
      name: 'Losby GK',
      teeBoxes: [savedTee(), savedTee({ id: null, name: 'Rød', color: 'red' })],
    }),
    courses: { name: 'Losby', slug: 'losby', updated_at: '2026-12-01T10:00:00Z' },
    ...overrides,
  };
}

type Mock = ReturnType<typeof buildSupabaseMock>;
const asClient = (m: Mock) => m as unknown as SupabaseClient<Database>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('decideCourseProposal (#3104 B6)', () => {
  it('approve: plans the tee removals, calls the RPC once, then tells the player', async () => {
    const m = buildSupabaseMock(
      [
        { data: proposalRow(), error: null },
        // planTeeRemovals: the course has Gul (kept) and Hvit (left out, unused)
        { data: [{ id: 'tee-gul' }, { id: 'tee-hvit' }], error: null },
        { data: [], error: null },
      ],
      { approve_course_proposal: COURSE },
    );
    const result = await decideCourseProposal({ client: asClient(m), proposalId: PROPOSAL, decision: 'approve' });
    expect(result).toEqual({
      ok: true,
      outcome: 'approved',
      courseId: COURSE,
      courseName: 'Losby GK',
      courseSlug: 'losby',
    });
    expect(m.__rpcCalls).toEqual([
      {
        name: 'approve_course_proposal',
        params: { p_proposal_id: PROPOSAL, p_tee_hard_delete: ['tee-hvit'], p_tee_archive: [] },
      },
    ]);
    expect(revalidateTagMock).toHaveBeenCalledWith('public-courses', 'max');
    expect(expireMock).toHaveBeenCalledTimes(1);
    expect(decidedMock).toHaveBeenCalledWith({
      proposalId: PROPOSAL,
      proposerId: OLA,
      courseId: COURSE,
      courseName: 'Losby GK',
      courseSlug: 'losby',
      outcome: 'approved',
    });
  });

  it('reject: no tee plan, no cache work, the player hears «not taken in»', async () => {
    const m = buildSupabaseMock([{ data: proposalRow(), error: null }], { reject_course_proposal: COURSE });
    const result = await decideCourseProposal({ client: asClient(m), proposalId: PROPOSAL, decision: 'reject' });
    expect(result).toMatchObject({ ok: true, outcome: 'rejected', courseName: 'Losby' });
    expect(m.__rpcCalls.map((c) => c.name)).toEqual(['reject_course_proposal']);
    expect(m.__fromCalls.some((c) => c.table === 'tee_boxes')).toBe(false);
    expect(revalidateTagMock).not.toHaveBeenCalled();
    expect(decidedMock).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'rejected' }));
  });

  it('a decided proposal is not_pending, and nothing is called', async () => {
    const m = buildSupabaseMock([{ data: proposalRow({ status: 'approved' }), error: null }]);
    await expect(
      decideCourseProposal({ client: asClient(m), proposalId: PROPOSAL, decision: 'approve' }),
    ).resolves.toEqual({ ok: false, reason: 'not_pending' });
    expect(m.__rpcCalls).toEqual([]);
    expect(decidedMock).not.toHaveBeenCalled();
  });

  it('a proposal made before the course last changed is refused: it would undo that change', async () => {
    const m = buildSupabaseMock([
      {
        data: proposalRow({ courses: { name: 'Losby', slug: 'losby', updated_at: '2026-12-13T10:00:00Z' } }),
        error: null,
      },
    ]);
    await expect(
      decideCourseProposal({ client: asClient(m), proposalId: PROPOSAL, decision: 'approve' }),
    ).resolves.toEqual({ ok: false, reason: 'course_changed' });
    expect(m.__rpcCalls).toEqual([]);
  });

  it('…but it can still be rejected', async () => {
    const m = buildSupabaseMock(
      [
        {
          data: proposalRow({ courses: { name: 'Losby', slug: 'losby', updated_at: '2026-12-13T10:00:00Z' } }),
          error: null,
        },
      ],
      { reject_course_proposal: COURSE },
    );
    await expect(
      decideCourseProposal({ client: asClient(m), proposalId: PROPOSAL, decision: 'reject' }),
    ).resolves.toMatchObject({ ok: true, outcome: 'rejected' });
  });

  it('an RPC that answers without the course id is a failure (trap 2)', async () => {
    const m = buildSupabaseMock([{ data: proposalRow(), error: null }], { reject_course_proposal: null });
    await expect(
      decideCourseProposal({ client: asClient(m), proposalId: PROPOSAL, decision: 'reject' }),
    ).resolves.toEqual({ ok: false, reason: 'error' });
    expect(decidedMock).not.toHaveBeenCalled();
  });

  it.each([
    ['forbidden', 'forbidden'],
    ['proposal_not_pending', 'not_pending'],
    ['nine_holes_locked', 'hole_count_locked'],
    ['something else', 'error'],
  ])('the RPC raising «%s» is %s', async (message, reason) => {
    const m = buildSupabaseMock(
      [
        { data: proposalRow(), error: null },
        { data: [{ id: 'tee-gul' }], error: null },
      ],
      {},
      { rpcErrors: { approve_course_proposal: { message } } },
    );
    await expect(
      decideCourseProposal({ client: asClient(m), proposalId: PROPOSAL, decision: 'approve' }),
    ).resolves.toEqual({ ok: false, reason });
    expect(decidedMock).not.toHaveBeenCalled();
  });

  it('a payload that is not a course is bad_payload, never half-applied', async () => {
    const m = buildSupabaseMock([{ data: proposalRow({ payload: { name: 'Losby' } }), error: null }]);
    await expect(
      decideCourseProposal({ client: asClient(m), proposalId: PROPOSAL, decision: 'approve' }),
    ).resolves.toEqual({ ok: false, reason: 'bad_payload' });
    expect(m.__rpcCalls).toEqual([]);
  });

  it('a failed read is error, a missing row is proposal_not_found', async () => {
    const failed = buildSupabaseMock([{ data: null, error: { message: 'boom' } }]);
    await expect(
      decideCourseProposal({ client: asClient(failed), proposalId: PROPOSAL, decision: 'reject' }),
    ).resolves.toEqual({ ok: false, reason: 'error' });
    const missing = buildSupabaseMock([{ data: null, error: null }]);
    await expect(
      decideCourseProposal({ client: asClient(missing), proposalId: PROPOSAL, decision: 'reject' }),
    ).resolves.toEqual({ ok: false, reason: 'proposal_not_found' });
  });
});

describe('fixCourse (#3104 B7)', () => {
  it('answers fixed_at', async () => {
    const m = buildSupabaseMock([], { fix_course: '2026-12-18T12:00:00Z' });
    await expect(fixCourse(asClient(m), COURSE)).resolves.toEqual({ ok: true, fixedAt: '2026-12-18T12:00:00Z' });
  });

  it('a non-admin is forbidden; no answer is an error', async () => {
    const refused = buildSupabaseMock([], {}, { rpcErrors: { fix_course: { message: 'forbidden' } } });
    await expect(fixCourse(asClient(refused), COURSE)).resolves.toEqual({ ok: false, reason: 'forbidden' });
    const empty = buildSupabaseMock([], { fix_course: null });
    await expect(fixCourse(asClient(empty), COURSE)).resolves.toEqual({ ok: false, reason: 'error' });
  });
});

describe('loadCourseLayout (#3104 19.12)', () => {
  it('reads the course as everyone sees it: active, ordinary tees only', async () => {
    const m = buildSupabaseMock([
      { data: { name: 'Losby', nine_holes: false }, error: null },
      { data: parsedCourse().holes, error: null },
      { data: [savedTee()], error: null },
    ]);
    await expect(loadCourseLayout(m as unknown as SupabaseClient<Database>, COURSE)).resolves.toEqual({
      ok: true,
      course: parsedCourse(),
    });
    expect(m.__fromCalls).toContainEqual({ table: 'tee_boxes', method: 'is', args: ['proposed_at', null] });
  });
});
