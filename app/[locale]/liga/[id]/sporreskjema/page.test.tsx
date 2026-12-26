// @vitest-environment node
import { isValidElement, type ReactElement, type ReactNode } from 'react';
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
const NOT_FOUND = new Error('NOT_FOUND');
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw NOT_FOUND;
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
vi.mock('@/components/ui/TopBar', () => ({ TopBar: () => null }));

import { TopBar } from '@/components/ui/TopBar';
import LeagueSurveyPage from './page';
import { SurveyForm } from './SurveyForm';

const LEAGUE = '44444444-4444-4444-8444-444444444444';

/** The component in what the page renders. */
function find(node: ReactNode, type: unknown): ReactElement<{ children?: ReactNode }> | undefined {
  if (Array.isArray(node)) return node.map((child) => find(child, type)).find(Boolean);
  if (!isValidElement<{ children?: ReactNode }>(node)) return undefined;
  return node.type === type ? node : find(node.props.children, type);
}

const pageFor = (apnet?: string) =>
  LeagueSurveyPage({ params: Promise.resolve({ id: LEAGUE }), searchParams: Promise.resolve({ apnet }) });

/** Renders the page, then runs what it left for after the response. */
async function visit(apnet?: string) {
  await pageFor(apnet).catch((err: unknown) => {
    if (err !== NOT_FOUND) throw err;
  });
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

  it.each([
    ['1', { selfOpened: true, backHref: '/' }],
    [undefined, { selfOpened: false, backHref: `/liga/${LEAGUE}` }],
  ])('apnet=%s: tells the form whether it opened by itself, and where the arrow goes', async (apnet, expected) => {
    load.mockResolvedValue({ leagueName: 'Vinterligaen', state: 'open', closesAt: '2027-04-11T21:59:59Z' });
    // The key: a form drawn for the next player starts afresh.
    expect(find(await pageFor(apnet), SurveyForm)).toMatchObject({ key: 'me', props: { playerId: 'me', ...expected } });
    load.mockResolvedValue({ leagueName: 'Vinterligaen', state: 'closed', closesAt: '2027-04-11T21:59:59Z' });
    expect(find(await pageFor(apnet), TopBar)?.props).toMatchObject({ backHref: expected.backHref });
  });
});
