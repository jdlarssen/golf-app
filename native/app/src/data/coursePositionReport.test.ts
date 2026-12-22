// native/app/src/data/coursePositionReport.test.ts
// #2464 del 3: appen sender posisjonen til `POST /api/courses/{id}/position-report` med token.
/* eslint-disable @typescript-eslint/no-require-imports -- modulene hentes per test, etter jest.resetModules() (se harness.ts) */
import { BASE_URL, mockFetch, mockNetwork, requestInit, respondWith, TOKEN, useWebRoute } from '../test/webRouteHarness';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('./syncTriggers', () => ({
  isDeviceOnline: () => mockNetwork.online,
}));

type Api = typeof import('./coursePositionReport');
const api = () => require('./coursePositionReport') as Api;
const REPORT = { lat: 63.81734, lng: 11.41455, accuracyM: 1200 };

describe('sendCoursePositionReport', () => {
  useWebRoute();

  it('sender posisjonen med token og gir «sent» på 200', async () => {
    respondWith(200, { changed: true });
    await expect(api().sendCoursePositionReport('course-1', REPORT)).resolves.toBe('sent');
    expect(mockFetch.mock.calls[0][0]).toBe(`${BASE_URL}/api/courses/course-1/position-report`);
    expect(requestInit().method).toBe('POST');
    expect((requestInit().headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(String(requestInit().body))).toEqual(REPORT);
  });

  it.each([403, 400, 404])('gir «refused» på %i, som ikke blir bedre av et nytt forsøk', async (status) => {
    respondWith(status, { error: 'x' });
    await expect(api().sendCoursePositionReport('course-1', REPORT)).resolves.toBe('refused');
  });

  it.each([401, 500])('gir «failed» på %i', async (status) => {
    respondWith(status, { error: 'x' });
    await expect(api().sendCoursePositionReport('course-1', REPORT)).resolves.toBe('failed');
  });

  it('gir «failed» uten nett, og spør ikke', async () => {
    mockNetwork.online = false;
    await expect(api().sendCoursePositionReport('course-1', REPORT)).resolves.toBe('failed');
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
