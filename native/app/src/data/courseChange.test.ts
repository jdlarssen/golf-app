// native/app/src/data/courseChange.test.ts
// #3097 PR 4: «Legg til tee» sett fra appen. Appen leser banen, legger teen til
// og sender hele banen til `POST /api/courses/{id}/change` (#3104 PR 2). Reglene
// for hvem som lagrer og hvem som foreslår, er rutas; fila her kjenner bare
// kroppen, kodene og at ingenting skrives til banetabellene fra telefonen.
/* eslint-disable @typescript-eslint/no-require-imports -- modulene hentes per test, etter jest.resetModules() (se harness.ts) */
import { emptyTee } from '../../../../lib/courses/teeChips';
import { BASE_URL, mockFetch, mockNetwork, requestInit, respondWith, useWebRoute } from '../test/webRouteHarness';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('./syncTriggers', () => ({
  isDeviceOnline: () => mockNetwork.online,
}));

type CourseChange = typeof import('./courseChange');
type Mocks = typeof import('../test/supabaseMock');

const api = () => require('./courseChange') as CourseChange;
const mocks = () => require('../test/supabaseMock') as Mocks;

const COURSE_ID = 'course-1';
const HOLES = Array.from({ length: 18 }, (_, i) => ({
  hole_number: i + 1,
  par_mens: 4,
  par_ladies: 4,
  par_juniors: 4,
  stroke_index: i + 1,
}));
const YELLOW = {
  id: 'tee-yellow',
  name: 'Gul',
  color: 'yellow',
  length_meters: 5800,
  slope_mens: 125,
  course_rating_mens: 70.5,
  par_total_mens: 72,
  slope_ladies: null,
  course_rating_ladies: null,
  par_total_ladies: null,
  slope_juniors: null,
  course_rating_juniors: null,
  par_total_juniors: null,
};
const RED = { ...emptyTee('Rød', 'red'), slope_ladies: '126', course_rating_ladies: '71,4' };

function rigCourse(): { selects: () => unknown[] } {
  const { queryStub, routeFrom, stepArgs } = mocks();
  const course = queryStub({ data: { name: 'Losby', nine_holes: false }, error: null });
  const holes = queryStub({ data: HOLES, error: null });
  const tees = queryStub({ data: [YELLOW], error: null });
  routeFrom({ courses: [course], course_holes: [holes], tee_boxes: [tees] });
  return {
    selects: () => [course, holes, tees].flatMap((stub) => [
      ...stepArgs(stub, 'insert'),
      ...stepArgs(stub, 'update'),
      ...stepArgs(stub, 'upsert'),
      ...stepArgs(stub, 'delete'),
    ]),
  };
}

describe('addTeeToCourse', () => {
  useWebRoute();

  it('sender hele banen med teen som står og den nye på slutten, og skriver ingenting selv', async () => {
    const rig = rigCourse();
    respondWith(200, { mode: 'saved' });

    expect(await api().addTeeToCourse(COURSE_ID, RED)).toEqual({ ok: true, mode: 'saved' });

    expect(mockFetch).toHaveBeenCalledWith(
      `${BASE_URL}/api/courses/${COURSE_ID}/change`,
      expect.objectContaining({ method: 'POST' }),
    );
    const body = JSON.parse(requestInit().body as string);
    expect(body.name).toBe('Losby');
    expect(body.nineHoles).toBe(false);
    expect(body.holes).toHaveLength(18);
    expect(body.teeBoxes).toEqual([
      YELLOW,
      expect.objectContaining({
        id: null,
        name: 'Rød',
        color: 'red',
        slope_ladies: 126,
        course_rating_ladies: 71.4,
        slope_mens: null,
        course_rating_mens: null,
      }),
    ]);
    // Banetabellene skrives av ruta, aldri av telefonen.
    expect(rig.selects()).toEqual([]);
  });

  it('et forslag til admin er også et ok svar', async () => {
    rigCourse();
    respondWith(200, { mode: 'proposed' });
    expect(await api().addTeeToCourse(COURSE_ID, RED)).toEqual({ ok: true, mode: 'proposed' });
  });

  it.each([
    [200, { mode: 'something' }, 'failed'],
    [400, { error: 'no_changes' }, 'no_changes'],
    [400, { error: 'blocked_word' }, 'blocked_word'],
    [400, { error: 'tee_partial_rating' }, 'invalid'],
    [401, { error: 'unauthorized' }, 'unauthorized'],
    [404, { error: 'not_found' }, 'not_found'],
    [409, { error: 'hole_count_locked' }, 'hole_count_locked'],
    [429, { error: 'rate_limited' }, 'rate_limited'],
    [500, { error: 'failed' }, 'failed'],
  ])('svar %i %j blir %s', async (status, body, reason) => {
    rigCourse();
    respondWith(status, body);
    expect(await api().addTeeToCourse(COURSE_ID, RED)).toEqual({ ok: false, reason });
  });

  it('uten nett går ingen kall ut', async () => {
    rigCourse();
    mockNetwork.online = false;
    expect(await api().addTeeToCourse(COURSE_ID, RED)).toEqual({ ok: false, reason: 'offline' });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('feiler lesingen av banen, sendes ingenting (ellers kunne en tee forsvunnet)', async () => {
    const { queryStub, routeFrom } = mocks();
    routeFrom({
      courses: [queryStub({ data: null, error: { message: 'nede' } })],
      course_holes: [queryStub({ data: HOLES, error: null })],
      tee_boxes: [queryStub({ data: [YELLOW], error: null })],
    });
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(await api().addTeeToCourse(COURSE_ID, RED)).toEqual({ ok: false, reason: 'read_failed' });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalled();
  });
});
