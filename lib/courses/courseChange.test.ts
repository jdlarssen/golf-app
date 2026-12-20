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
const notifyAdminsMock = vi.fn(async (_input: unknown) => 1);
const archiveMock = vi.fn(async (_ids: string[]) => {});
vi.mock('@/lib/notifications/courseChangeNotices', () => ({
  notifyAdminsOfCourseProposal: (input: unknown) => notifyAdminsMock(input),
  archiveProposalNotices: (ids: string[]) => archiveMock(ids),
}));
let adminMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => adminMock }));
const layoutMock = vi.fn();
const finishedMock = vi.fn(async (..._args: unknown[]) => 3 as number | null);
vi.mock('./courseProposals', () => ({
  loadCourseLayout: (...args: unknown[]) => layoutMock(...args),
  countFinishedRounds: (...args: unknown[]) => finishedMock(...args),
}));
const planMock = vi.fn();
vi.mock('./teeRemovalPlan', () => ({ planTeeRemovals: (...args: unknown[]) => planMock(...args) }));

import { changeCourse, changedSince } from './courseChange';

const COURSE = 'course-1';
const KARI = 'kari-id';
const OLA = 'ola-id';

function courseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: COURSE,
    name: 'Losby',
    slug: 'losby',
    created_by: KARI,
    fixed_at: null,
    updated_at: '2026-12-01T10:00:00Z',
    ...overrides,
  };
}

const asClient = (m: ReturnType<typeof buildSupabaseMock>) => m as unknown as SupabaseClient<Database>;
const withRedTee = parsedCourse({ teeBoxes: [savedTee(), savedTee({ id: null, name: 'Rød', color: 'red' })] });
/** The course as propose_course_change stores it: Rød with the id it got (0268). */
const withProposedRed = (id: string) =>
  parsedCourse({ teeBoxes: [savedTee(), savedTee({ id, name: 'Rød', color: 'red' })] });
/** propose_course_change's answer (0268). */
const proposeAnswer = (overrides: Record<string, unknown> = {}) => ({
  proposal_id: 'prop-1',
  tee_ids: ['tee-rod'],
  replaced_ids: [],
  payload: withProposedRed('tee-rod'),
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  layoutMock.mockResolvedValue({ ok: true, course: parsedCourse() });
  planMock.mockResolvedValue({ ok: true, hardDelete: [], archive: [] });
  adminMock = buildSupabaseMock(
    [{ data: { name: 'Ola Nordmann', nickname: null }, error: null }],
    { consume_admin_rate_limit: true },
  );
});

describe('changeCourse (#3104 B5, B9)', () => {
  it('the creator of an unfixed course saves directly, as herself, and the save is checked', async () => {
    const m = buildSupabaseMock([
      { data: courseRow(), error: null },
      { data: { is_admin: false }, error: null },
      { data: { updated_at: '2026-12-18T12:00:00Z', updated_by: KARI }, error: null },
    ]);
    const result = await changeCourse({ client: asClient(m), userId: KARI, courseId: COURSE, parsed: withRedTee });
    expect(result).toEqual({ ok: true, mode: 'saved', courseId: COURSE });
    expect(m.__rpcCalls).toHaveLength(1);
    expect(m.__rpcCalls[0]).toMatchObject({
      name: 'update_course_with_layout',
      params: { p_course_id: COURSE, p_updated_by: KARI, p_tee_inserts: [withRedTee.teeBoxes[1]] },
    });
    expect(revalidateTagMock).toHaveBeenCalledWith('public-courses', 'max');
    expect(expireMock).toHaveBeenCalledTimes(1);
    expect(notifyAdminsMock).not.toHaveBeenCalled();
  });

  it('a save that did not land (updated_at unchanged) is db_course, not saved (trap 2)', async () => {
    const m = buildSupabaseMock([
      { data: courseRow(), error: null },
      { data: { is_admin: false }, error: null },
      { data: { updated_at: '2026-12-01T10:00:00Z', updated_by: KARI }, error: null },
    ]);
    await expect(
      changeCourse({ client: asClient(m), userId: KARI, courseId: COURSE, parsed: withRedTee }),
    ).resolves.toEqual({ ok: false, error: 'db_course' });
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it('a played course refuses a new hole count: hole_count_locked', async () => {
    const m = buildSupabaseMock(
      [
        { data: courseRow(), error: null },
        { data: { is_admin: false }, error: null },
      ],
      {},
      { rpcErrors: { update_course_with_layout: { message: 'nine_holes_locked' } } },
    );
    await expect(
      changeCourse({ client: asClient(m), userId: KARI, courseId: COURSE, parsed: parsedCourse({ nineHoles: true }) }),
    ).resolves.toEqual({ ok: false, error: 'hole_count_locked' });
  });

  // #3104 19.12 (0268): one RPC stores the proposal and its new tees together.
  it('on a fixed course the creator proposes in one call: the new tee comes back, every admin is told', async () => {
    const storedPayload = withProposedRed('tee-rod');
    const m = buildSupabaseMock(
      [
        { data: courseRow({ fixed_at: '2026-12-12T10:00:00Z' }), error: null },
        { data: { is_admin: false }, error: null },
      ],
      { propose_course_change: proposeAnswer({ payload: storedPayload, replaced_ids: ['old-prop'] }) },
    );
    const result = await changeCourse({ client: asClient(m), userId: KARI, courseId: COURSE, parsed: withRedTee });
    expect(result).toEqual({ ok: true, mode: 'proposed', courseId: COURSE, proposalId: 'prop-1', teeIds: ['tee-rod'] });
    expect(m.__rpcCalls).toEqual([
      { name: 'propose_course_change', params: { p_course_id: COURSE, p_payload: withRedTee } },
    ]);
    // Nothing is written outside the one transaction.
    expect(m.__fromCalls.some((c) => ['insert', 'delete', 'update'].includes(c.method))).toBe(false);
    expect(notifyAdminsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        proposalId: 'prop-1',
        courseName: 'Losby',
        requesterId: KARI,
        requesterName: 'Ola Nordmann',
        finishedRounds: 0,
      }),
    );
    // A new tee changes no hole, so no rounds are counted.
    expect(finishedMock).not.toHaveBeenCalled();
    // The replaced proposal's cards leave every admin's inbox.
    expect(archiveMock).toHaveBeenCalledWith(['old-prop']);
  });

  it('the admins are told about the proposal as stored, with a tee kept from the old one', async () => {
    const kept = savedTee({ id: 'tee-bla', name: 'Blå', color: 'blue' });
    const storedPayload = parsedCourse({ teeBoxes: [...withProposedRed('tee-rod').teeBoxes, kept] });
    const m = buildSupabaseMock(
      [
        { data: courseRow({ fixed_at: '2026-12-12T10:00:00Z' }), error: null },
        { data: { is_admin: false }, error: null },
      ],
      { propose_course_change: proposeAnswer({ payload: storedPayload }) },
    );
    await changeCourse({ client: asClient(m), userId: KARI, courseId: COURSE, parsed: withRedTee });
    const { summary } = notifyAdminsMock.mock.calls[0]![0] as { summary: { changes: { kind: string; name?: string }[] } };
    expect(summary.changes.filter((c) => c.kind === 'teeAdded').map((c) => c.name)).toEqual(['Rød', 'Blå']);
  });

  it('someone else\'s course: a proposal, and a par change counts the finished rounds with the admin client', async () => {
    const after = parsedCourse();
    after.holes[6] = { ...after.holes[6], par_mens: 5 };
    const m = buildSupabaseMock(
      [
        { data: courseRow(), error: null },
        { data: { is_admin: false }, error: null },
      ],
      { propose_course_change: proposeAnswer({ payload: after, tee_ids: [] }) },
    );
    await changeCourse({ client: asClient(m), userId: OLA, courseId: COURSE, parsed: after });
    expect(finishedMock).toHaveBeenCalledWith(adminMock, COURSE);
    expect(notifyAdminsMock).toHaveBeenCalledWith(expect.objectContaining({ finishedRounds: 3 }));
  });

  it('a proposal that changes nothing is no_changes, and nothing is written', async () => {
    const m = buildSupabaseMock([
      { data: courseRow(), error: null },
      { data: { is_admin: false }, error: null },
    ]);
    await expect(
      changeCourse({ client: asClient(m), userId: OLA, courseId: COURSE, parsed: parsedCourse() }),
    ).resolves.toEqual({ ok: false, error: 'no_changes' });
    expect(m.__rpcCalls).toEqual([]);
  });

  it('over the hourly cap: rate_limited, nothing written, no admin told', async () => {
    adminMock = buildSupabaseMock([], { consume_admin_rate_limit: false });
    const m = buildSupabaseMock([
      { data: courseRow(), error: null },
      { data: { is_admin: false }, error: null },
    ]);
    await expect(
      changeCourse({ client: asClient(m), userId: OLA, courseId: COURSE, parsed: withRedTee }),
    ).resolves.toEqual({ ok: false, error: 'rate_limited' });
    expect(m.__rpcCalls).toEqual([]);
    expect(notifyAdminsMock).not.toHaveBeenCalled();
  });

  describe('a proposal that cannot be stored: the RPC rolled back, nobody is told', () => {
    const failing = (rpcError: unknown, answer?: unknown) =>
      buildSupabaseMock(
        [
          { data: courseRow({ fixed_at: '2026-12-12T10:00:00Z' }), error: null },
          { data: { is_admin: false }, error: null },
        ],
        answer === undefined ? {} : { propose_course_change: answer },
        rpcError ? { rpcErrors: { propose_course_change: rpcError } } : {},
      );

    it.each([
      ['an error', { message: 'boom' }, undefined, 'db_course'],
      ['an answer without a proposal (trap 2)', null, null, 'db_course'],
      ['an answer missing the tee ids', null, { proposal_id: 'prop-1', replaced_ids: [], payload: withRedTee }, 'db_course'],
      ['a blocked word in the tee name', { message: 'blocked_word' }, undefined, 'blocked_word'],
      ['too many tees with the kept ones', { message: 'too_many_tees' }, undefined, 'too_many_tees'],
    ])('%s', async (_label, rpcError, answer, expected) => {
      const m = failing(rpcError, answer);
      await expect(
        changeCourse({ client: asClient(m), userId: KARI, courseId: COURSE, parsed: withRedTee }),
      ).resolves.toEqual({ ok: false, error: expected });
      expect(archiveMock).not.toHaveBeenCalled();
      expect(notifyAdminsMock).not.toHaveBeenCalled();
    });
  });

  it('an admin changes directly, also a fixed course', async () => {
    const m = buildSupabaseMock([
      { data: courseRow({ created_by: KARI, fixed_at: '2026-12-12T10:00:00Z' }), error: null },
      { data: { is_admin: true }, error: null },
      { data: { updated_at: '2026-12-18T12:00:00Z', updated_by: 'admin-id' }, error: null },
    ]);
    await expect(
      changeCourse({ client: asClient(m), userId: 'admin-id', courseId: COURSE, parsed: withRedTee }),
    ).resolves.toEqual({ ok: true, mode: 'saved', courseId: COURSE });
  });

  it('no such course: course_not_found; a failed read: db_load', async () => {
    const missing = buildSupabaseMock([
      { data: null, error: null },
      { data: { is_admin: false }, error: null },
    ]);
    await expect(
      changeCourse({ client: asClient(missing), userId: OLA, courseId: COURSE, parsed: withRedTee }),
    ).resolves.toEqual({ ok: false, error: 'course_not_found' });
    const failed = buildSupabaseMock([
      { data: null, error: { message: 'boom' } },
      { data: { is_admin: false }, error: null },
    ]);
    await expect(
      changeCourse({ client: asClient(failed), userId: OLA, courseId: COURSE, parsed: withRedTee }),
    ).resolves.toEqual({ ok: false, error: 'db_load' });
  });
});

// #3104 tillegg 1: a proposal built on a course that changed after the form was
// loaded would undo that change on approval (a tee added since would go).
describe('a proposal from a stale form (#3104 tillegg 1)', () => {
  const fixedCourse = (updated_at: string) => courseRow({ fixed_at: '2026-11-01T10:00:00Z', updated_at });

  it('is refused as course_changed when the course changed after the page was loaded, and nothing is written', async () => {
    const m = buildSupabaseMock([
      { data: fixedCourse('2026-12-18T20:46:00Z'), error: null },
      { data: { is_admin: false }, error: null },
    ]);
    await expect(
      changeCourse({ client: asClient(m), userId: OLA, courseId: COURSE, parsed: withRedTee, loadedAt: '2026-12-18T20:40:00Z' }),
    ).resolves.toEqual({ ok: false, error: 'course_changed' });
    expect(m.__rpcCalls).toEqual([]);
    expect(notifyAdminsMock).not.toHaveBeenCalled();
  });

  it('goes through when the course is unchanged since the page was loaded', async () => {
    const m = buildSupabaseMock([
      { data: fixedCourse('2026-12-18T20:40:00Z'), error: null },
      { data: { is_admin: false }, error: null },
    ], { propose_course_change: proposeAnswer({ proposal_id: 'prop-3', tee_ids: [] }) });
    await expect(
      changeCourse({ client: asClient(m), userId: OLA, courseId: COURSE, parsed: withRedTee, loadedAt: '2026-12-18T20:40:00Z' }),
    ).resolves.toEqual({ ok: true, mode: 'proposed', courseId: COURSE, proposalId: 'prop-3', teeIds: [] });
  });

  it('without loadedAt (an older app) it works as before', async () => {
    const m = buildSupabaseMock([
      { data: fixedCourse('2026-12-18T20:46:00Z'), error: null },
      { data: { is_admin: false }, error: null },
    ], { propose_course_change: proposeAnswer({ proposal_id: 'prop-4', tee_ids: [] }) });
    await expect(
      changeCourse({ client: asClient(m), userId: OLA, courseId: COURSE, parsed: withRedTee }),
    ).resolves.toEqual({ ok: true, mode: 'proposed', courseId: COURSE, proposalId: 'prop-4', teeIds: [] });
  });

  it('a direct save from a stale form is refused the same way, so the creator never removes a tee an admin added', async () => {
    const m = buildSupabaseMock([
      { data: courseRow({ updated_at: '2026-12-18T20:46:00Z' }), error: null },
      { data: { is_admin: false }, error: null },
    ]);
    await expect(
      changeCourse({ client: asClient(m), userId: KARI, courseId: COURSE, parsed: withRedTee, loadedAt: '2026-12-18T20:40:00Z' }),
    ).resolves.toEqual({ ok: false, error: 'course_changed' });
    expect(m.__rpcCalls).toEqual([]);
  });

  it('changedSince: later is changed; same, missing or unreadable is not', () => {
    expect(changedSince('2026-12-18T20:46:00Z', '2026-12-18T20:40:00Z')).toBe(true);
    expect(changedSince('2026-12-18T20:40:00Z', '2026-12-18T20:40:00Z')).toBe(false);
    expect(changedSince('2026-12-18T20:46:00Z', null)).toBe(false);
    expect(changedSince('2026-12-18T20:46:00Z', 'not a date')).toBe(false);
  });
});
