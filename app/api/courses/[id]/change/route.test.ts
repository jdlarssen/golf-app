// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { parsedCourse, savedTee } from '@/lib/courses/__fixtures__/parsedCourse';

/**
 * Type A (#3104 B9): the app's «Rett banen» route. The core (`changeCourse`)
 * has its own suite; here, that a missing token never reaches it, that the
 * body runs through the web's parser before it does, and that each answer
 * of the core becomes its status code.
 */

const authMock = vi.fn<() => Promise<string | null>>();
const caller = { marker: 'caller-client' };
vi.mock('@/lib/api/appAuth', () => ({
  authenticatedUserId: () => authMock(),
  callerScopedClient: () => caller,
}));
const changeMock = vi.fn();
vi.mock('@/lib/courses/courseChange', () => ({
  changeCourse: (opts: unknown) => changeMock(opts),
}));

import { POST } from './route';

const COURSE = '00000000-0000-4000-8000-0000000000c1';

function post(body: unknown, id = COURSE) {
  return POST(
    new NextRequest(`http://local/api/courses/${id}/change`, {
      method: 'POST',
      headers: { authorization: 'Bearer t', 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

const withRedTee = parsedCourse({
  teeBoxes: [savedTee(), savedTee({ id: null, name: 'Rød', color: 'red', par_total_mens: null })],
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  authMock.mockResolvedValue('kari-id');
  changeMock.mockResolvedValue({ ok: true, mode: 'proposed', courseId: COURSE, proposalId: 'p1', teeIds: ['tee-rod'] });
});

describe('POST /api/courses/[id]/change', () => {
  it('without a token: 401, the core is never called', async () => {
    authMock.mockResolvedValue(null);
    const res = await post(withRedTee);
    expect(res.status).toBe(401);
    expect(changeMock).not.toHaveBeenCalled();
  });

  it('a course id that is not a uuid: 404', async () => {
    const res = await post(withRedTee, 'losby');
    expect(res.status).toBe(404);
    expect(changeMock).not.toHaveBeenCalled();
  });

  it.each([
    ['not JSON', '{'],
    ['not a course', { name: 'Losby' }],
  ])('%s: 400 invalid_body', async (_label, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_body' });
    expect(changeMock).not.toHaveBeenCalled();
  });

  it('more tees than the form has rows: 400 too_many_tees, never a silent drop', async () => {
    const course = parsedCourse({
      teeBoxes: Array.from({ length: 8 }, (_, i) => savedTee({ id: null, name: `Tee ${i + 1}`, color: null })),
    });
    const res = await post(course);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'too_many_tees' });
    expect(changeMock).not.toHaveBeenCalled();
  });

  it('the parser\'s rules hold: a duplicate index is 400 si_duplicate', async () => {
    const course = parsedCourse();
    course.holes[1] = { ...course.holes[1], stroke_index: course.holes[0].stroke_index };
    const res = await post(course);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'si_duplicate' });
    expect(changeMock).not.toHaveBeenCalled();
  });

  it('a valid course goes to the core as the caller, parsed (par totals the parser\'s)', async () => {
    const res = await post(withRedTee);
    expect(res.status).toBe(200);
    // #3104 19.12: the new tee's id, so the app can pick it in the round.
    expect(await res.json()).toEqual({ mode: 'proposed', teeIds: ['tee-rod'] });
    const opts = changeMock.mock.calls[0]![0] as { client: unknown; userId: string; courseId: string; parsed: typeof withRedTee };
    expect(opts.client).toBe(caller);
    expect(opts.userId).toBe('kari-id');
    expect(opts.courseId).toBe(COURSE);
    expect(opts.parsed.teeBoxes[1]).toMatchObject({ id: null, name: 'Rød', par_total_mens: 72 });
  });

  // #3104 tillegg 1: the optional loadedAt reaches the core; without it, null.
  it('passes the optional loadedAt to the core, and null when it is missing or not a string', async () => {
    await post({ ...withRedTee, loadedAt: '2026-12-18T20:40:00Z' });
    expect(changeMock.mock.calls.at(-1)![0]).toMatchObject({ loadedAt: '2026-12-18T20:40:00Z' });
    await post(withRedTee);
    expect(changeMock.mock.calls.at(-1)![0]).toMatchObject({ loadedAt: null });
    await post({ ...withRedTee, loadedAt: 42 });
    expect(changeMock.mock.calls.at(-1)![0]).toMatchObject({ loadedAt: null });
  });

  it('a save by the creator: 200 saved', async () => {
    changeMock.mockResolvedValue({ ok: true, mode: 'saved', courseId: COURSE });
    const res = await post(withRedTee);
    expect(await res.json()).toEqual({ mode: 'saved' });
  });

  it.each([
    ['course_not_found', 404, 'not_found'],
    ['hole_count_locked', 409, 'hole_count_locked'],
    ['course_changed', 409, 'course_changed'],
    ['no_changes', 400, 'no_changes'],
    ['rate_limited', 429, 'rate_limited'],
    ['blocked_word', 400, 'blocked_word'],
    ['db_course', 500, 'failed'],
    ['db_load', 500, 'failed'],
  ])('the core\'s %s is %i', async (error, status, body) => {
    changeMock.mockResolvedValue({ ok: false, error });
    const res = await post(withRedTee);
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: body });
  });

  it('a throw in the core is 500, never a half answer', async () => {
    changeMock.mockRejectedValue(new Error('boom'));
    const res = await post(withRedTee);
    expect(res.status).toBe(500);
  });
});
