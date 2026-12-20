// native/app/src/data/courseWeather.test.ts
// #2464 PR 2: været sett fra appen. Appen spør `GET /api/courses/{id}/weather`
// med token, og alt annet enn en liste med steg blir `null`.
/* eslint-disable @typescript-eslint/no-require-imports -- modulene hentes per test, etter jest.resetModules() (se harness.ts) */
import { BASE_URL, mockFetch, mockNetwork, requestInit, respondWith, respondWithHtml, TOKEN, useWebRoute } from '../test/webRouteHarness';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('./syncTriggers', () => ({
  isDeviceOnline: () => mockNetwork.online,
}));

type CourseWeather = typeof import('./courseWeather');
const api = () => require('./courseWeather') as CourseWeather;

const STEP = { time: '2026-12-21T09:00:00Z', symbolCode: 'lightrain', tempC: 2.6, precipMm: 0.2, periodHours: 1 };

describe('fetchCourseWeather', () => {
  useWebRoute();

  it('spør ruta for banen med token og gir stegene', async () => {
    respondWith(200, { steps: [STEP] });
    await expect(api().fetchCourseWeather('course-1')).resolves.toEqual([STEP]);
    expect(mockFetch.mock.calls[0][0]).toBe(`${BASE_URL}/api/courses/course-1/weather`);
    expect(requestInit().method).toBe('GET');
    expect((requestInit().headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('gir null når banen ikke har noe vær', async () => {
    respondWith(200, { steps: null });
    await expect(api().fetchCourseWeather('course-1')).resolves.toBeNull();
  });

  it('gir null for et steg som ikke har riktig form', async () => {
    respondWith(200, { steps: [{ ...STEP, periodHours: 3 }] });
    await expect(api().fetchCourseWeather('course-1')).resolves.toBeNull();
  });

  it.each([401, 404, 500])('gir null når ruta svarer %i', async (status) => {
    respondWith(status, { error: 'x' });
    await expect(api().fetchCourseWeather('course-1')).resolves.toBeNull();
  });

  it('gir null for en HTML-side foran appen', async () => {
    respondWithHtml(502);
    await expect(api().fetchCourseWeather('course-1')).resolves.toBeNull();
  });

  it('gir null uten nett, og spør ikke', async () => {
    mockNetwork.online = false;
    await expect(api().fetchCourseWeather('course-1')).resolves.toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('gir null når kallet kaster', async () => {
    mockFetch.mockRejectedValue(new Error('network down'));
    await expect(api().fetchCourseWeather('course-1')).resolves.toBeNull();
  });
});
