// #3101: «Lagt inn av deg» (Type A over datalaget). Spørringen er kontrakten: bare
// dine baner, sortert på navn, og hull, par og tee-er telt som `similar_courses`.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { queryStub, routeFrom, stepArgs } from '../test/supabaseMock';
import { fetchOwnCourses } from './courses';

jest.mock('../supabase', () => require('../test/supabaseMock'));

const holes = (pars: number[]) => pars.map((par_mens, i) => ({ hole_number: i + 1, par_mens }));

it('henter banene du har lagt inn, med hull, par og tee-er som ikke er arkivert', async () => {
  const stub = queryStub({
    data: [
      {
        id: 'c-1',
        name: 'Byneset North',
        nine_holes: true,
        // En 9-hullsbane har 18 rader; 10–18 er de samme hullene en gang til.
        course_holes: [...holes([4, 4, 3, 5, 4, 4, 3, 4, 4]), ...holes([4, 4, 3, 5, 4, 4, 3, 4, 4]).map((h, i) => ({ ...h, hole_number: i + 10 }))],
        tee_boxes: [{ archived_at: null }, { archived_at: null }],
      },
      {
        id: 'c-2',
        name: 'Losby GK',
        nine_holes: false,
        course_holes: holes(Array.from({ length: 18 }, () => 4)),
        tee_boxes: [{ archived_at: null }, { archived_at: '2026-05-01T10:00:00Z' }],
      },
    ],
    error: null,
  });
  routeFrom({ courses: [stub] });

  expect(await fetchOwnCourses('me')).toEqual([
    { id: 'c-1', name: 'Byneset North', holeCount: 9, par: 35, teeCount: 2 },
    { id: 'c-2', name: 'Losby GK', holeCount: 18, par: 72, teeCount: 1 },
  ]);
  expect(stepArgs(stub, 'eq')).toEqual([['created_by', 'me']]);
  expect(stepArgs(stub, 'order')).toEqual([['name', { ascending: true }]]);
});

it('ingen baner gir en tom liste', async () => {
  routeFrom({ courses: [queryStub({ data: [], error: null })] });
  expect(await fetchOwnCourses('me')).toEqual([]);
});

it('kaster når spørringen feiler', async () => {
  routeFrom({ courses: [queryStub({ data: null, error: { message: 'nett borte' } })] });
  await expect(fetchOwnCourses('me')).rejects.toThrow('fetchOwnCourses: nett borte');
});
