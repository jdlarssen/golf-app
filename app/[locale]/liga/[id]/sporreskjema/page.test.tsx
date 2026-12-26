// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

// #3044 (Type A): when the visit makes the notice read, and when it counts as
// having had the questionnaire open. What the page shows is SurveyForm.test.tsx.
const { load, read, visited, tasks } = vi.hoisted(() => ({
  load: vi.fn(),
  read: vi.fn(),
  visited: vi.fn(),
  tasks: [] as (() => unknown)[],
}));
vi.mock('next/server', () => ({ after: (task: () => unknown) => tasks.push(task) }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => 'me' }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => 'admin' }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: vi.fn() }));
vi.mock('@/lib/league/leagueSurveyStore', () => ({ loadPlayerSurvey: load }));
vi.mock('@/lib/league/surveyOpening', () => ({ markSurveyVisited: visited }));
vi.mock('@/lib/notifications/markRead', () => ({ markReadOnVisit: read }));
vi.mock('./SurveyForm', () => ({ SurveyForm: () => null }));

import LeagueSurveyPage from './page';

const LEAGUE = '44444444-4444-4444-8444-444444444444';

/** Renders the page, then runs what it left for after the response. */
async function visit(apnet?: string) {
  await LeagueSurveyPage({ params: Promise.resolve({ id: LEAGUE }), searchParams: Promise.resolve({ apnet }) }).catch(() => {});
  for (const task of tasks) await task();
  return { read: read.mock.calls.length, visited: visited.mock.calls.length };
}

beforeEach(() => {
  vi.clearAllMocks();
  tasks.length = 0;
});

describe('LeagueSurveyPage', () => {
  it.each([
    ['open', undefined, { read: 1, visited: 1 }],
    ['open', '1', { read: 0, visited: 1 }],
    ['answered', '1', { read: 1, visited: 0 }],
    ['closed', '1', { read: 1, visited: 0 }],
    ['not found', undefined, { read: 1, visited: 0 }],
  ])('%s, apnet=%s', async (state, apnet, expected) => {
    load.mockResolvedValue(
      state === 'not found' ? null : { leagueName: 'Vinterligaen', state, closesAt: '2027-04-11T21:59:59Z' },
    );
    expect(await visit(apnet)).toEqual(expected);
  });
});
