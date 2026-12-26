import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildCourseFormData } from '@/lib/courses/__fixtures__/courseForm';
import { buildSupabaseMock, makeRedirectMock, RedirectError } from '@/tests/serverActionMocks';

/**
 * Type A (#3104 B5): «Lagre» / «Send forslaget» on /baner/[slug]/rett. The
 * core (`changeCourse`) has its own suite; here, the gate, the parser and
 * where each answer lands.
 */

const { revalidatePath } = vi.hoisted(() => ({ revalidatePath: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath }));
const redirectMock = makeRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string } | string) => redirectMock(typeof arg === 'string' ? arg : arg.href),
}));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'no' }));
let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => supabaseMock }));
const changeMock = vi.fn();
vi.mock('@/lib/courses/courseChange', () => ({ changeCourse: (opts: unknown) => changeMock(opts) }));

import { changeCourseAction } from './actions';

const COURSE = 'course-1';
const IDLE = { error: null };

function signedIn(id: string | null) {
  supabaseMock = buildSupabaseMock([]);
  supabaseMock.auth.getUser = vi.fn(async () => ({ data: { user: id ? { id } : null }, error: null })) as never;
}

/** #3104 tillegg 1: the course's updated_at when the page was drawn. */
const LOADED = '2026-12-01T10:00:00Z';

beforeEach(() => {
  vi.clearAllMocks();
  signedIn('kari-id');
  changeMock.mockResolvedValue({ ok: true, mode: 'proposed', courseId: COURSE, proposalId: 'p1' });
});

describe('changeCourseAction', () => {
  it('signed out: to /login, nothing changed', async () => {
    signedIn(null);
    await expect(changeCourseAction(COURSE, 'losby', null, LOADED, IDLE, buildCourseFormData())).rejects.toBeInstanceOf(RedirectError);
    expect(redirectMock).toHaveBeenCalledWith('/login');
    expect(changeMock).not.toHaveBeenCalled();
  });

  it('a form the parser refuses comes back as its code, the form keeps what was typed', async () => {
    const fd = buildCourseFormData();
    fd.set('name', ' ');
    await expect(changeCourseAction(COURSE, 'losby', null, LOADED, IDLE, fd)).resolves.toEqual({ error: 'name_required' });
    expect(changeMock).not.toHaveBeenCalled();
  });

  it('a proposal lands on the receipt, with the way back to the wizard', async () => {
    await expect(
      changeCourseAction(COURSE, 'losby', '/opprett-spill?step=3', LOADED, IDLE, buildCourseFormData()),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(changeMock).toHaveBeenCalledWith(
      expect.objectContaining({ client: supabaseMock, userId: 'kari-id', courseId: COURSE, loadedAt: LOADED }),
    );
    expect(redirectMock).toHaveBeenCalledWith(
      `/baner/losby/rett?status=proposed&next=${encodeURIComponent('/opprett-spill?step=3')}`,
    );
  });

  it('a save lands on «Banen er lagret»; a foreign next is dropped', async () => {
    changeMock.mockResolvedValue({ ok: true, mode: 'saved', courseId: COURSE });
    await expect(
      changeCourseAction(COURSE, 'losby', 'https://example.com', LOADED, IDLE, buildCourseFormData()),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(redirectMock).toHaveBeenCalledWith('/baner/losby/rett?status=saved');
    // «Back» reads the form from Next's own store, and this empties it.
    expect(revalidatePath).toHaveBeenCalledWith('/baner/losby/rett');
  });

  it.each([
    ['rate_limited', 'rate_limited'],
    ['no_changes', 'no_changes'],
    ['hole_count_locked', 'hole_count_locked'],
    ['course_changed', 'course_changed'],
    ['course_not_found', 'db_course'],
  ])('the core\'s %s shows %s on the form', async (error, code) => {
    changeMock.mockResolvedValue({ ok: false, error });
    await expect(changeCourseAction(COURSE, 'losby', null, LOADED, IDLE, buildCourseFormData())).resolves.toEqual({ error: code });
  });
});
