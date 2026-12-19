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

  it('on a fixed course the creator proposes: the old pending one goes, the new one is inserted, every admin is told', async () => {
    const m = buildSupabaseMock([
      { data: courseRow({ fixed_at: '2026-12-12T10:00:00Z' }), error: null },
      { data: { is_admin: false }, error: null },
      { data: [{ id: 'old-prop' }], error: null }, // delete of an old pending proposal
      { data: [{ id: 'prop-1' }], error: null }, // insert
    ]);
    const result = await changeCourse({ client: asClient(m), userId: KARI, courseId: COURSE, parsed: withRedTee });
    expect(result).toEqual({ ok: true, mode: 'proposed', courseId: COURSE, proposalId: 'prop-1' });
    expect(m.__rpcCalls).toEqual([]);
    const writes = m.__fromCalls.filter((c) => c.method === 'delete' || c.method === 'insert');
    expect(writes.map((c) => `${c.table}.${c.method}`)).toEqual([
      'course_change_proposals.delete',
      'course_change_proposals.insert',
    ]);
    expect(writes[1]!.args[0]).toEqual({ course_id: COURSE, proposed_by: KARI, payload: withRedTee });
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

  it('someone else\'s course: a proposal, and a par change counts the finished rounds with the admin client', async () => {
    const m = buildSupabaseMock([
      { data: courseRow(), error: null },
      { data: { is_admin: false }, error: null },
      { data: null, error: null },
      { data: [{ id: 'prop-2' }], error: null },
    ]);
    const after = parsedCourse();
    after.holes[6] = { ...after.holes[6], par_mens: 5 };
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
    expect(m.__fromCalls.some((c) => c.method === 'insert')).toBe(false);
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
    expect(m.__fromCalls.some((c) => c.method === 'insert' || c.method === 'delete')).toBe(false);
    expect(notifyAdminsMock).not.toHaveBeenCalled();
  });

  it('an insert RLS refuses (0 rows) is db_course, and no admin is told (trap 2)', async () => {
    const m = buildSupabaseMock([
      { data: courseRow(), error: null },
      { data: { is_admin: false }, error: null },
      { data: null, error: null },
      { data: [], error: null },
    ]);
    await expect(
      changeCourse({ client: asClient(m), userId: OLA, courseId: COURSE, parsed: withRedTee }),
    ).resolves.toEqual({ ok: false, error: 'db_course' });
    expect(notifyAdminsMock).not.toHaveBeenCalled();
  });

  // #3097 tillegg 4 (K14-2): the old pending proposal is deleted before the new
  // one goes in (0265 allows one per player and course), so a failed insert must
  // put the old one back. Otherwise the player loses a proposal and is told nothing.
  describe('a new proposal that cannot be stored keeps the old one', () => {
    const OLD_PAYLOAD = parsedCourse();
    const stored = (
      insertAnswer: { data: unknown; error: unknown },
      restoreAnswer: { data: unknown; error: unknown } = { data: [{ id: 'old-prop' }], error: null },
    ) =>
      buildSupabaseMock([
        { data: courseRow({ fixed_at: '2026-12-12T10:00:00Z' }), error: null },
        { data: { is_admin: false }, error: null },
        { data: [{ id: 'old-prop', payload: OLD_PAYLOAD }], error: null }, // delete of the old one
        insertAnswer,
        restoreAnswer,
      ]);
    const inserts = (m: ReturnType<typeof buildSupabaseMock>) =>
      m.__fromCalls.filter((c) => c.table === 'course_change_proposals' && c.method === 'insert');

    it.each([
      ['an error', { data: null, error: { message: 'boom' } }],
      ['0 rows without an error (trap 2)', { data: [], error: null }],
    ])('%s on the insert: the old proposal is inserted again with its id, its cards stay, no admin is told', async (_label, answer) => {
      const m = stored(answer);
      await expect(
        changeCourse({ client: asClient(m), userId: KARI, courseId: COURSE, parsed: withRedTee }),
      ).resolves.toEqual({ ok: false, error: 'db_course' });

      const [attempt, restore] = inserts(m);
      expect(attempt!.args[0]).toEqual({ course_id: COURSE, proposed_by: KARI, payload: withRedTee });
      expect(restore!.args[0]).toEqual([
        { id: 'old-prop', course_id: COURSE, proposed_by: KARI, payload: OLD_PAYLOAD },
      ]);
      expect(archiveMock).not.toHaveBeenCalled();
      expect(notifyAdminsMock).not.toHaveBeenCalled();
    });

    it('when putting the old one back fails too, it is logged and the answer is still db_course', async () => {
      const m = stored({ data: null, error: { message: 'boom' } }, { data: null, error: { message: 'nektet' } });
      await expect(
        changeCourse({ client: asClient(m), userId: KARI, courseId: COURSE, parsed: withRedTee }),
      ).resolves.toEqual({ ok: false, error: 'db_course' });
      expect(console.error).toHaveBeenCalledWith(
        '[changeCourse] the old proposal could not be put back',
        expect.anything(),
      );
    });

    it('with no old proposal, a failed insert has nothing to put back', async () => {
      const m = buildSupabaseMock([
        { data: courseRow({ fixed_at: '2026-12-12T10:00:00Z' }), error: null },
        { data: { is_admin: false }, error: null },
        { data: [], error: null },
        { data: null, error: { message: 'boom' } },
      ]);
      await expect(
        changeCourse({ client: asClient(m), userId: KARI, courseId: COURSE, parsed: withRedTee }),
      ).resolves.toEqual({ ok: false, error: 'db_course' });
      expect(inserts(m)).toHaveLength(1);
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
    expect(m.__fromCalls.some((c) => c.method === 'insert' || c.method === 'delete')).toBe(false);
    expect(notifyAdminsMock).not.toHaveBeenCalled();
  });

  it('goes through when the course is unchanged since the page was loaded', async () => {
    const m = buildSupabaseMock([
      { data: fixedCourse('2026-12-18T20:40:00Z'), error: null },
      { data: { is_admin: false }, error: null },
      { data: null, error: null },
      { data: [{ id: 'prop-3' }], error: null },
    ]);
    await expect(
      changeCourse({ client: asClient(m), userId: OLA, courseId: COURSE, parsed: withRedTee, loadedAt: '2026-12-18T20:40:00Z' }),
    ).resolves.toEqual({ ok: true, mode: 'proposed', courseId: COURSE, proposalId: 'prop-3' });
  });

  it('without loadedAt (an older app) it works as before', async () => {
    const m = buildSupabaseMock([
      { data: fixedCourse('2026-12-18T20:46:00Z'), error: null },
      { data: { is_admin: false }, error: null },
      { data: null, error: null },
      { data: [{ id: 'prop-4' }], error: null },
    ]);
    await expect(
      changeCourse({ client: asClient(m), userId: OLA, courseId: COURSE, parsed: withRedTee }),
    ).resolves.toEqual({ ok: true, mode: 'proposed', courseId: COURSE, proposalId: 'prop-4' });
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
