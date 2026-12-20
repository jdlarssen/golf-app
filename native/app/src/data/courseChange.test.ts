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

function rigCourse(): { selects: () => unknown[]; teeFilters: () => unknown[] } {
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
    teeFilters: () => stepArgs(tees, 'is'),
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
    expect(await api().addTeeToCourse(COURSE_ID, RED)).toEqual({ ok: true, mode: 'proposed', teeId: null });
  });

  it('#3104 19.12: et forslag gir id-en til den nye teen', async () => {
    const rig = rigCourse();
    respondWith(200, { mode: 'proposed', teeIds: ['tee-rod'] });
    expect(await api().addTeeToCourse(COURSE_ID, RED)).toEqual({ ok: true, mode: 'proposed', teeId: 'tee-rod' });
    // Banen slik alle ser den: en foreslått tee hører til forslaget sitt.
    expect(rig.teeFilters()).toContainEqual(['proposed_at', null]);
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

// #3101 PR 2: «Rett banen» fra Klubbhuset. Hvem som lagrer og hvem som foreslår,
// avgjør ruta; appen leser regelen (`courseEditMode`) bare for ordene.
describe('fetchCourseForChange', () => {
  useWebRoute();

  function rig({
    access = { created_by: 'me', fixed_at: null as string | null, updated_at: '2026-12-18T20:40:00.123456+00:00' },
    isAdmin = false,
    pending = null as { created_at: string } | null,
    accessError = null as { message: string } | null,
  } = {}) {
    const { queryStub, routeFrom, stepArgs } = mocks();
    const accessStub = queryStub({ data: accessError ? null : access, error: accessError });
    const proposals = queryStub({ data: pending, error: null });
    routeFrom({
      courses: [accessStub, queryStub({ data: { name: 'Losby', nine_holes: false }, error: null })],
      users: [queryStub({ data: { is_admin: isAdmin }, error: null })],
      course_change_proposals: [proposals],
      course_holes: [queryStub({ data: HOLES, error: null })],
      tee_boxes: [queryStub({ data: [YELLOW], error: null })],
    });
    return { proposalFilters: () => stepArgs(proposals, 'eq') };
  }

  it('din egen bane som ikke er fast: direkte, uten forslag å vise', async () => {
    rig({ pending: { created_at: '2026-12-01T10:00:00Z' } });
    const result = await api().fetchCourseForChange(COURSE_ID, 'me');
    expect(result?.mode).toBe('direct');
    expect(result?.asAdmin).toBe(false);
    expect(result?.loadedAt).toBe('2026-12-18T20:40:00.123456+00:00');
    expect(result?.pendingSince).toBeNull();
    expect(result?.layout.teeBoxes).toEqual([YELLOW]);
  });

  it('en fast bane: forslag, med ditt ventende forslag', async () => {
    const r = rig({
      access: { created_by: 'me', fixed_at: '2026-11-01T10:00:00Z', updated_at: '2026-12-02T10:00:00Z' },
      pending: { created_at: '2026-12-01T10:00:00Z' },
    });
    const result = await api().fetchCourseForChange(COURSE_ID, 'me');
    expect(result).toMatchObject({ mode: 'propose', reason: 'fixed', pendingSince: '2026-12-01T10:00:00Z' });
    expect(r.proposalFilters()).toEqual([
      ['course_id', COURSE_ID],
      ['proposed_by', 'me'],
      ['status', 'pending'],
    ]);
  });

  it('en annens bane: forslag; admin retter direkte', async () => {
    rig({ access: { created_by: 'other', fixed_at: null, updated_at: '2026-12-02T10:00:00Z' } });
    // #3104 tillegg 1: en annens bane som ikke er fast, er ikke «fast».
    expect(await api().fetchCourseForChange(COURSE_ID, 'me')).toMatchObject({ mode: 'propose', reason: 'not_yours' });
    rig({ access: { created_by: 'other', fixed_at: '2026-11-01T10:00:00Z', updated_at: '2026-12-02T10:00:00Z' }, isAdmin: true });
    expect(await api().fetchCourseForChange(COURSE_ID, 'me')).toMatchObject({ mode: 'direct', asAdmin: true });
    // Admin på sin egen bane som ikke er fast: «Du la inn …», ikke admin-linja.
    rig({ isAdmin: true });
    expect(await api().fetchCourseForChange(COURSE_ID, 'me')).toMatchObject({ mode: 'direct', asAdmin: false });
  });

  it('en bane som ikke finnes, gir null', async () => {
    const { queryStub, routeFrom } = mocks();
    routeFrom({
      courses: [queryStub({ data: null, error: null })],
      users: [queryStub({ data: { is_admin: false }, error: null })],
      course_change_proposals: [queryStub({ data: null, error: null })],
    });
    expect(await api().fetchCourseForChange(COURSE_ID, 'me')).toBeNull();
  });

  it('en lesing som feiler, kaster', async () => {
    rig({ accessError: { message: 'nede' } });
    await expect(api().fetchCourseForChange(COURSE_ID, 'me')).rejects.toThrow('nede');
  });
});

describe('fetchPendingProposalSince (#3097 tillegg 4, K14-2)', () => {
  useWebRoute();

  function rig({
    access = { created_by: 'me', fixed_at: '2026-11-01T10:00:00Z' as string | null, updated_at: '2026-12-02T10:00:00Z' },
    pending = { created_at: '2026-12-01T10:00:00Z' } as { created_at: string } | null,
    isAdmin = false,
  } = {}) {
    const { queryStub, routeFrom } = mocks();
    // Bare tilgangslesingene: banens hull og tee-er trengs ikke for å vite om arket skal varsle.
    routeFrom({
      courses: [queryStub({ data: access, error: null })],
      users: [queryStub({ data: { is_admin: isAdmin }, error: null })],
      course_change_proposals: [queryStub({ data: pending, error: null })],
    });
  }

  it('et ventende forslag på en fast bane: når det kom', async () => {
    rig();
    expect(await api().fetchPendingProposalSince(COURSE_ID, 'me')).toBe('2026-12-01T10:00:00Z');
  });

  it('ingen forslag: null', async () => {
    rig({ pending: null });
    expect(await api().fetchPendingProposalSince(COURSE_ID, 'me')).toBeNull();
  });

  it('en bane du retter selv lagres direkte og erstatter ikke noe: null selv om en rad finnes', async () => {
    rig({ access: { created_by: 'me', fixed_at: null, updated_at: '2026-12-02T10:00:00Z' } });
    expect(await api().fetchPendingProposalSince(COURSE_ID, 'me')).toBeNull();
  });

  it('en lesing som feiler, kaster', async () => {
    const { queryStub, routeFrom } = mocks();
    routeFrom({
      courses: [queryStub({ data: null, error: { message: 'nede' } })],
      users: [queryStub({ data: { is_admin: false }, error: null })],
      course_change_proposals: [queryStub({ data: null, error: null })],
    });
    await expect(api().fetchPendingProposalSince(COURSE_ID, 'me')).rejects.toThrow('nede');
  });
});

describe('saveCourseChange', () => {
  useWebRoute();

  const COURSE = { name: 'Losby', nineHoles: false, holes: HOLES, teeBoxes: [YELLOW] } as never;

  it('sender hele banen til ruta og sier hva den gjorde', async () => {
    respondWith(200, { mode: 'proposed' });
    expect(await api().saveCourseChange(COURSE_ID, COURSE)).toEqual({ ok: true, mode: 'proposed', teeId: null });
    expect(mockFetch).toHaveBeenCalledWith(
      `${BASE_URL}/api/courses/${COURSE_ID}/change`,
      expect.objectContaining({ method: 'POST' }),
    );
    expect(JSON.parse(requestInit().body as string)).toEqual(COURSE);
  });

  it('uten nett går ingen kall ut', async () => {
    mockNetwork.online = false;
    expect(await api().saveCourseChange(COURSE_ID, COURSE)).toEqual({ ok: false, reason: 'offline' });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('rutas feilkode kommer fram, og 409 skiller låst hulltall fra en bane som er endret', async () => {
    respondWith(409, { error: 'hole_count_locked' });
    expect(await api().saveCourseChange(COURSE_ID, COURSE)).toEqual({ ok: false, reason: 'hole_count_locked' });
    respondWith(409, { error: 'course_changed' });
    expect(await api().saveCourseChange(COURSE_ID, COURSE)).toEqual({ ok: false, reason: 'course_changed' });
  });

  // #3104 tillegg 1: tiden banen ble lest, så ruta nekter et skjema som er gått ut.
  it('sender med loadedAt når skjemaet har den, og ikke ellers', async () => {
    respondWith(200, { mode: 'saved' });
    await api().saveCourseChange(COURSE_ID, COURSE, '2026-12-18T20:40:00Z');
    expect(JSON.parse(requestInit().body as string)).toEqual({ ...(COURSE as object), loadedAt: '2026-12-18T20:40:00Z' });
  });
});
