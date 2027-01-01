import { buildNineHoleFormData } from '@/lib/courses/__fixtures__/courseForm';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildSupabaseMock,
  makeRedirectMock,
  RedirectError,
} from '@/tests/serverActionMocks';

/**
 * Unit tests for restoreTee — Fase 3 av #223. Covers the happy path plus
 * the three rejection paths (tee not found, wrong course, not archived)
 * and the audit-bump on courses.
 */

const redirectMock = makeRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string } | string) =>
    redirectMock(typeof arg === 'string' ? arg : arg.href),
}));
// lib/admin/auth.ts still redirects via next/navigation — route to the same spy.
vi.mock('next/navigation', () => ({
  redirect: (url: string) => redirectMock(url),
}));
vi.mock('next-intl/server', () => ({
  getLocale: async () => 'no',
}));

const revalidatePathMock = vi.fn();
// #1045: course mutations invalidate the public `/baner` cache tag.
const revalidateTagMock = vi.fn();
vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => revalidatePathMock(path),
  revalidateTag: (tag: string, profile?: string) =>
    revalidateTagMock(tag, profile),
}));

let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => supabaseMock,
}));

// getAdminClient is no longer used by the course-edit actions (admin-only
// after the trusted-creator role was removed); this mock stays so the admin
// deleteCourse test can assert the service-role client is never touched.
let adminClientMock: ReturnType<typeof buildSupabaseMock> | null = null;
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => {
    if (!adminClientMock) {
      throw new Error('adminClientMock not configured for this test');
    }
    return adminClientMock;
  },
}));

// #3104: the proposal and fix cores have their own tests; here only what the
// Sekretariat actions do with their answers.
const decideCourseProposalMock = vi.fn();
const fixCourseMock = vi.fn();
const archiveCourseCardsMock = vi.fn(async (_courseId: string) => {});
vi.mock('@/lib/notifications/courseChangeNotices', () => ({
  archiveCourseProposalNotices: (courseId: string) => archiveCourseCardsMock(courseId),
}));
vi.mock('@/lib/courses/courseProposals', () => ({
  decideCourseProposal: (opts: unknown) => decideCourseProposalMock(opts),
  fixCourse: (client: unknown, id: string) => fixCourseMock(client, id),
}));

function lastRedirect(): string | undefined {
  return redirectMock.mock.calls.at(-1)?.[0];
}

beforeEach(() => {
  vi.clearAllMocks();
  adminClientMock = null;
});

const courseId = '11111111-1111-1111-1111-111111111111';
const teeId = '22222222-2222-2222-2222-222222222222';
const adminUserId = '33333333-3333-3333-3333-333333333333';

function setupAdminAuth() {
  supabaseMock.auth.getUser = vi.fn(async () => ({
    data: { user: { id: adminUserId, email: 'admin@example.com' } },
    error: null,
  }));
}

describe('restoreTee', () => {
  it('happy path: clears archived_at + bumps courses audit + redirects to status=restored', async () => {
    supabaseMock = buildSupabaseMock([
      // requireAdmin: users.is_admin lookup
      { data: { is_admin: true }, error: null },
      // tee_boxes.maybeSingle — tee found, belongs to course, is archived
      {
        data: {
          id: teeId,
          course_id: courseId,
          archived_at: '2026-05-20T10:00:00.000Z',
        },
        error: null,
      },
      // tee_boxes.update — restore (row-counted, audit 2026-11-20)
      { data: [{ id: teeId }], error: null },
      // courses.update — audit bump
      { data: [{ id: courseId }], error: null },
    ]);
    setupAdminAuth();

    const { restoreTee } = await import('./actions');

    await expect(restoreTee(courseId, teeId)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(lastRedirect()).toBe(
      `/admin/courses/${courseId}/edit?status=restored`,
    );

    // Regression: revalidatePath must fire for the edit-page so the next
    // render's CourseForm fetch returns the now-active tee. Without this,
    // a subsequent Lagre would send stale formData missing the restored
    // tee and updateCourse would re-archive it.
    expect(revalidatePathMock).toHaveBeenCalledWith(
      `/admin/courses/${courseId}/edit`,
    );
    expect(revalidatePathMock).toHaveBeenCalledWith('/admin/courses');
    expect(revalidatePathMock).toHaveBeenCalledWith('/admin/games/new');

    // #1045: un-archiving a tee can flip eligibility / change the tee count on
    // the /baner card → the public cache tag must invalidate.
    expect(revalidateTagMock).toHaveBeenCalledWith('public-courses', 'max');

    const updateCalls = supabaseMock.__fromCalls.filter(
      (c) => c.method === 'update',
    );
    expect(updateCalls).toHaveLength(2);

    // First update: tee_boxes archived_at = null
    expect(updateCalls[0].table).toBe('tee_boxes');
    expect(updateCalls[0].args[0]).toEqual({ archived_at: null });

    // Second update: courses audit bump with admin user id
    expect(updateCalls[1].table).toBe('courses');
    const courseUpdate = updateCalls[1].args[0] as {
      updated_at: string;
      updated_by: string;
    };
    expect(courseUpdate.updated_by).toBe(adminUserId);
    expect(typeof courseUpdate.updated_at).toBe('string');
    expect(Number.isNaN(Date.parse(courseUpdate.updated_at))).toBe(false);
  });

  it('rejects when tee does not exist: redirects with error=tee_not_found, no mutations', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      // tee_boxes.maybeSingle — null
      { data: null, error: null },
    ], {}, { strictSingle: true });
    setupAdminAuth();

    const { restoreTee } = await import('./actions');

    await expect(restoreTee(courseId, teeId)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(lastRedirect()).toBe(
      `/admin/courses/${courseId}/edit?error=tee_not_found`,
    );

    const updateCalls = supabaseMock.__fromCalls.filter(
      (c) => c.method === 'update',
    );
    expect(updateCalls).toHaveLength(0);
  });

  // #1445: the tee lookup used to fold a failed query into the same
  // tee_not_found redirect as a genuinely missing row. It now throws to the
  // route's error boundary, which is retryable; the 0-row case above is
  // unchanged.
  it('throws instead of redirecting tee_not_found when the tee lookup fails', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      // tee_boxes.maybeSingle — transient failure, not absence
      {
        data: null,
        error: { message: 'AbortError: This operation was aborted', code: '' },
      },
    ]);
    setupAdminAuth();

    const { restoreTee } = await import('./actions');

    await expect(restoreTee(courseId, teeId)).rejects.toMatchObject({
      message: expect.stringContaining('AbortError'),
    });
    // Ikke en redirect — og ingen mutasjoner rakk å skje.
    expect(redirectMock).not.toHaveBeenCalled();
    expect(
      supabaseMock.__fromCalls.filter((c) => c.method === 'update'),
    ).toHaveLength(0);
  });

  it('rejects when tee belongs to a different course: redirects with error=tee_not_found, no mutations', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      {
        data: {
          id: teeId,
          course_id: 'wrong-course-uuid',
          archived_at: '2026-05-20T10:00:00.000Z',
        },
        error: null,
      },
    ]);
    setupAdminAuth();

    const { restoreTee } = await import('./actions');

    await expect(restoreTee(courseId, teeId)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(lastRedirect()).toBe(
      `/admin/courses/${courseId}/edit?error=tee_not_found`,
    );

    const updateCalls = supabaseMock.__fromCalls.filter(
      (c) => c.method === 'update',
    );
    expect(updateCalls).toHaveLength(0);
  });

  it('rejects when tee is not archived: redirects with error=tee_not_archived, no mutations', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      {
        data: {
          id: teeId,
          course_id: courseId,
          archived_at: null,
        },
        error: null,
      },
    ]);
    setupAdminAuth();

    const { restoreTee } = await import('./actions');

    await expect(restoreTee(courseId, teeId)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(lastRedirect()).toBe(
      `/admin/courses/${courseId}/edit?error=tee_not_archived`,
    );

    const updateCalls = supabaseMock.__fromCalls.filter(
      (c) => c.method === 'update',
    );
    expect(updateCalls).toHaveLength(0);
  });

  it('rejects non-admin caller: redirects to /, no tee lookup', async () => {
    supabaseMock = buildSupabaseMock([
      // users lookup — not admin
      { data: { is_admin: false }, error: null },
    ]);
    setupAdminAuth();

    const { restoreTee } = await import('./actions');

    await expect(restoreTee(courseId, teeId)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(lastRedirect()).toBe('/');

    // tee_boxes table never touched
    const teeCalls = supabaseMock.__fromCalls.filter(
      (c) => c.table === 'tee_boxes',
    );
    expect(teeCalls).toHaveLength(0);
  });

  it('rejects unauthenticated caller: redirects to /login, no DB queries', async () => {
    supabaseMock = buildSupabaseMock([]);
    supabaseMock.auth.getUser = vi.fn(async () => ({
      data: { user: null },
      error: null,
    }));

    const { restoreTee } = await import('./actions');

    await expect(restoreTee(courseId, teeId)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(lastRedirect()).toBe('/login');
    expect(supabaseMock.from).not.toHaveBeenCalled();
  });

  it('regression: updateCourse parses the tee loop and sends it to the atomic RPC (v1.26.1 + #846)', async () => {
    // v1.26.1 bug: MAX_TEE_BOXES was exported from a 'use client' module and
    // became a throw-function on the server, so the parsing loop never iterated
    // and every save returned error=tee_required. #846 moved the writes into one
    // atomic RPC; this still guards the parse — the new tee must reach
    // p_tee_inserts. See feedback_use_client_exports_to_server memory.
    supabaseMock = buildSupabaseMock([
      // requireAdmin: users.is_admin lookup
      { data: { is_admin: true }, error: null },
      // SELECT existing tees (toDelete computation) → none
      { data: [], error: null },
    ]);
    setupAdminAuth();

    const formData = new FormData();
    formData.set('name', 'Sjø-bane Trondheim');
    for (let i = 1; i <= 18; i++) {
      formData.set(`hole_${i}_par_mens`, '4');
      formData.set(`hole_${i}_si`, String(i));
    }
    // Single mens-rated tee at index 0; index 1+ left blank (continue-branch).
    formData.set('tee_0_name', 'Gul');
    formData.set('tee_0_length_meters', '5670');
    formData.set('tee_0_slope_mens', '113');
    formData.set('tee_0_cr_mens', '70.0');

    const { updateCourse } = await import('./actions');
    await expect(updateCourse(courseId, { error: null }, formData)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(lastRedirect()).toMatch(/\/admin\/courses\?status=updated/);

    // #846: one atomic RPC, never per-table writes.
    const writes = supabaseMock.__fromCalls.filter(
      (c) =>
        c.method === 'insert' || c.method === 'update' || c.method === 'delete',
    );
    expect(writes).toHaveLength(0);
    // The parsed tee reached the RPC's p_tee_inserts (proves the loop iterated).
    const rpc = supabaseMock.__rpcCalls.find(
      (c) => c.name === 'update_course_with_layout',
    );
    expect(rpc, 'update_course_with_layout invoked').toBeDefined();
    const params = rpc!.params as {
      p_name: string;
      p_holes: unknown[];
      p_tee_inserts: unknown[];
      p_tee_updates: unknown[];
    };
    expect(params.p_name).toBe('Sjø-bane Trondheim');
    expect(params.p_holes).toHaveLength(18);
    expect(params.p_tee_inserts).toHaveLength(1);
    expect(params.p_tee_updates).toHaveLength(0);

    // #1045: an edit can (un)qualify a course → invalidate the /baner cache tag.
    expect(revalidateTagMock).toHaveBeenCalledWith('public-courses', 'max');
  });

  it('#846 chaos: a failed updateCourse RPC shows a localized error and leaks no per-table write', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // gate
      { data: [], error: null }, // existing tees
    ]);
    setupAdminAuth();
    // Force the atomic RPC to fail (shared mock resolves error:null otherwise);
    // still record the call so the assertion can see it.
    supabaseMock.rpc = vi.fn(async (name: string, params?: unknown) => {
      supabaseMock.__rpcCalls.push({ name, params });
      return { data: null, error: { message: 'boom' } };
    }) as unknown as typeof supabaseMock.rpc;

    const formData = new FormData();
    formData.set('name', 'Sjø-bane');
    for (let i = 1; i <= 18; i++) {
      formData.set(`hole_${i}_par_mens`, '4');
      formData.set(`hole_${i}_si`, String(i));
    }
    formData.set('tee_0_name', 'Gul');
    formData.set('tee_0_slope_mens', '113');
    formData.set('tee_0_cr_mens', '70.0');

    const { updateCourse } = await import('./actions');
    // A refusal comes back to the form, which keeps the edits (audit 2026-11-20).
    await expect(updateCourse(courseId, { error: null }, formData)).resolves.toEqual({
      error: 'db_course',
    });

    // Atomicity is enforced in Postgres; here we prove the TS path routes through
    // the RPC and surfaces a localized error rather than a partial multi-write.
    const writes = supabaseMock.__fromCalls.filter(
      (c) =>
        c.method === 'insert' || c.method === 'update' || c.method === 'delete',
    );
    expect(writes).toHaveLength(0);
    expect(
      supabaseMock.__rpcCalls.find(
        (c) => c.name === 'update_course_with_layout',
      ),
    ).toBeDefined();
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('#2484: sends p_nine_holes with the 9-hole course expanded to 18 holes', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // gate
      { data: [], error: null }, // existing tees
    ]);
    setupAdminAuth();

    const { updateCourse } = await import('./actions');
    await expect(updateCourse(courseId, { error: null }, buildNineHoleFormData())).rejects.toBeInstanceOf(
      RedirectError,
    );

    const params = supabaseMock.__rpcCalls.find((c) => c.name === 'update_course_with_layout')!
      .params as { p_nine_holes: boolean; p_holes: unknown[] };
    expect(params.p_nine_holes).toBe(true);
    expect(params.p_holes).toHaveLength(18);
    expect(lastRedirect()).toMatch(/\/admin\/courses\?status=updated/);
    // No unfinished round on the course: only this empties what «back» reads.
    expect(revalidatePathMock).toHaveBeenCalledWith(`/admin/courses/${courseId}/edit`);
  });

  it('#2484: a refused hole-count change on a used course returns hole_count_locked', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // gate
      { data: [], error: null }, // existing tees
    ]);
    setupAdminAuth();
    supabaseMock.rpc = vi.fn(async (name: string, params?: unknown) => {
      supabaseMock.__rpcCalls.push({ name, params });
      return { data: null, error: { code: 'P0001', message: 'nine_holes_locked' } };
    }) as unknown as typeof supabaseMock.rpc;

    const { updateCourse } = await import('./actions');
    await expect(
      updateCourse(courseId, { error: null }, buildNineHoleFormData()),
    ).resolves.toEqual({ error: 'hole_count_locked' });

    expect(redirectMock).not.toHaveBeenCalled();
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it('redirects with error=db_tees when archived_at update fails', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      {
        data: {
          id: teeId,
          course_id: courseId,
          archived_at: '2026-05-20T10:00:00.000Z',
        },
        error: null,
      },
      // tee_boxes.update fails
      { error: { message: 'simulated db error' } },
    ]);
    setupAdminAuth();

    const { restoreTee } = await import('./actions');

    await expect(restoreTee(courseId, teeId)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(lastRedirect()).toBe(
      `/admin/courses/${courseId}/edit?error=db_tees`,
    );

    // courses.update never reached
    const courseCalls = supabaseMock.__fromCalls.filter(
      (c) => c.table === 'courses',
    );
    expect(courseCalls).toHaveLength(0);
  });
});

describe('row checks and game caches (audit 2026-11-20)', () => {
  const archivedTee = {
    data: { id: teeId, course_id: courseId, archived_at: '2026-05-20T10:00:00.000Z' },
    error: null,
  };

  it('restoreTee: a tee restore that touched 0 rows says db_tees, not restored', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      archivedTee,
      // tee_boxes.update — RLS or a concurrent delete: no error, no rows
      { data: [], error: null },
    ]);
    setupAdminAuth();

    const { restoreTee } = await import('./actions');
    await expect(restoreTee(courseId, teeId)).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe(`/admin/courses/${courseId}/edit?error=db_tees`);
    expect(supabaseMock.__fromCalls.filter((c) => c.table === 'courses')).toHaveLength(0);
  });

  it('restoreTee: a course audit bump that touched 0 rows says db_course', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      archivedTee,
      { data: [{ id: teeId }], error: null },
      { data: [], error: null },
    ]);
    setupAdminAuth();

    const { restoreTee } = await import('./actions');
    await expect(restoreTee(courseId, teeId)).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe(`/admin/courses/${courseId}/edit?error=db_course`);
  });

  it('deleteCourse: a delete that removed 0 rows while the course is still there says delete_failed', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true, email: 'admin@example.com', name: 'Jørgen' }, error: null },
      // games, leagues, league_rounds: no usage
      { count: 0, error: null },
      { data: [], error: null },
      { data: [], error: null },
      // courses.delete: 0 rows
      { data: [], error: null },
      // follow-up read: the course still exists (RLS refused the delete)
      { data: { id: courseId }, error: null },
    ]);
    setupAdminAuth();

    const { deleteCourse } = await import('./actions');
    await expect(deleteCourse(courseId)).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/admin/courses?error=delete_failed');
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });
});

describe('deleteCourse — already gone', () => {
  it('a delete that removed 0 rows because the course was already gone says deleted', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true, email: 'admin@example.com', name: 'Jørgen' }, error: null },
      // games, leagues, league_rounds: no usage
      { count: 0, error: null },
      { data: [], error: null },
      { data: [], error: null },
      // courses.delete: 0 rows
      { data: [], error: null },
      // follow-up read: no course
      { data: null, error: null },
    ]);
    setupAdminAuth();

    const { deleteCourse } = await import('./actions');
    await expect(deleteCourse(courseId)).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/admin/courses?status=deleted');
  });
});

describe('deleteCourse — admin path', () => {
  it('admin deletes course not in use: redirects with status=deleted', async () => {
    supabaseMock = buildSupabaseMock([
      // loadRole: users.is_admin lookup
      { data: { is_admin: true, email: 'admin@example.com', name: 'Jørgen' }, error: null },
      // games, leagues, league_rounds: no usage
      { count: 0, error: null },
      { data: [], error: null },
      { data: [], error: null },
      // courses.delete (admin uses request-scoped supabase as writeClient)
      { data: [{ id: courseId }], error: null },
    ]);
    setupAdminAuth();

    const { deleteCourse } = await import('./actions');

    await expect(deleteCourse(courseId)).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/admin/courses?status=deleted');

    // Admin never touches getAdminClient (writeClient = request-scoped).
    expect(adminClientMock).toBeNull();

    const deleteCalls = supabaseMock.__fromCalls.filter(
      (c) => c.method === 'delete' && c.table === 'courses',
    );
    expect(deleteCalls).toHaveLength(1);

    // #1045: a deleted course drops off /baner immediately via the cache tag.
    expect(revalidateTagMock).toHaveBeenCalledWith('public-courses', 'max');

    // #3104: the admins' cards for the course's proposals are archived.
    expect(archiveCourseCardsMock).toHaveBeenCalledWith(courseId);
  });

  // #3192: a round, a league and a league round all hold on to the course.
  it.each([
    ['a round', { count: 1 }, { data: [] }, { data: [] }, 'in_use'],
    ['a league', { count: 0 }, { data: [{ id: 'l1' }] }, { data: [] }, 'in_use'],
    ['a league round', { count: 0 }, { data: [] }, { data: [{ league_id: 'l1' }] }, 'in_use'],
    ['a failed read', { count: 0 }, { data: [] }, { data: null, error: { message: 'nede' } }, 'delete_failed'],
  ])('%s: redirects, no delete', async (_who, games, leagues, leagueRounds, code) => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true, email: 'admin@example.com', name: 'Jørgen' }, error: null },
      { error: null, ...games },
      { error: null, ...leagues },
      { error: null, ...leagueRounds },
    ]);
    setupAdminAuth();

    const { deleteCourse } = await import('./actions');

    await expect(deleteCourse(courseId)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/courses?error=${code}`);

    const deleteCalls = supabaseMock.__fromCalls.filter(
      (c) => c.method === 'delete',
    );
    expect(deleteCalls).toHaveLength(0);

    // #1045: blocked delete changed nothing → no /baner cache invalidation.
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });
});


describe('Sekretariat: fast bane and proposals (#3104 B7)', () => {
  const proposalId = '44444444-4444-4444-4444-444444444444';
  const editPath = `/admin/courses/${courseId}/edit`;

  it('fixCourseAction: an admin takes the course in and is told so', async () => {
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    setupAdminAuth();
    fixCourseMock.mockResolvedValue({ ok: true, fixedAt: '2026-12-18T12:00:00Z' });
    const { fixCourseAction } = await import('./actions');
    await expect(fixCourseAction(courseId)).rejects.toBeInstanceOf(RedirectError);
    expect(fixCourseMock).toHaveBeenCalledWith(supabaseMock, courseId);
    expect(lastRedirect()).toBe(`${editPath}?status=fixed`);
    expect(revalidatePathMock).toHaveBeenCalledWith('/admin/courses');
  });

  it('fixCourseAction: a refused fix says fix_failed', async () => {
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    setupAdminAuth();
    fixCourseMock.mockResolvedValue({ ok: false, reason: 'error' });
    const { fixCourseAction } = await import('./actions');
    await expect(fixCourseAction(courseId)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`${editPath}?error=fix_failed`);
  });

  it('fixCourseAction: a non-admin never reaches the RPC', async () => {
    supabaseMock = buildSupabaseMock([{ data: { is_admin: false }, error: null }]);
    setupAdminAuth();
    const { fixCourseAction } = await import('./actions');
    await expect(fixCourseAction(courseId)).rejects.toBeInstanceOf(RedirectError);
    expect(fixCourseMock).not.toHaveBeenCalled();
    expect(lastRedirect()).toBe('/');
  });

  it.each([
    ['approve', { ok: true, outcome: 'approved' }, `${editPath}?status=proposal_approved`],
    ['reject', { ok: true, outcome: 'rejected' }, `${editPath}?status=proposal_rejected`],
    ['approve', { ok: false, reason: 'not_pending' }, `${editPath}?error=proposal_not_pending`],
    ['approve', { ok: false, reason: 'hole_count_locked' }, `${editPath}?error=proposal_hole_count_locked`],
    ['approve', { ok: false, reason: 'course_changed' }, `${editPath}?error=proposal_course_changed`],
    ['approve', { ok: false, reason: 'error' }, `${editPath}?error=proposal_failed`],
  ] as const)('decideProposalAction %s → %j lands on %s', async (decision, result, href) => {
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    setupAdminAuth();
    decideCourseProposalMock.mockResolvedValue(result);
    const { decideProposalAction } = await import('./actions');
    await expect(decideProposalAction(courseId, proposalId, decision)).rejects.toBeInstanceOf(RedirectError);
    expect(decideCourseProposalMock).toHaveBeenCalledWith({ client: supabaseMock, proposalId, decision });
    expect(lastRedirect()).toBe(href);
  });
});
