import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { AdminSurvey } from '@/lib/league/leagueSurveyStore';

// #3044 (Type C): what the admin reads while notices go out. When that is, and
// when the reminder can go, is tested in lib/league/leagueSurveyStore.test.ts.
const load = vi.hoisted(() => vi.fn());
vi.mock('@/lib/league/leagueSurveyStore', () => ({ loadAdminSurvey: load }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => ({}) }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => ({}) }));
vi.mock('@/lib/admin/auth', () => ({ requireAdmin: async () => ({ userId: 'admin' }) }));
vi.mock('./actions', () => ({
  sendLeagueSurveyAction: vi.fn(),
  finishLeagueSurveySendAction: vi.fn(),
  remindLeagueSurveyAction: vi.fn(),
}));

import AdminLeagueSurveyPage from './page';

const LEAGUE = '44444444-4444-4444-8444-444444444444';
const SENDING = 'Varslene sendes nå. Last siden på nytt om to minutter.';

function view(survey: Partial<NonNullable<AdminSurvey['survey']>>): AdminSurvey {
  return {
    leagueName: 'Vinterligaen',
    canSend: true,
    enoughPlayers: true,
    survey: {
      closesAt: '2027-04-11T21:59:00+00:00',
      isOpen: true,
      remindedAt: null,
      isSending: false,
      canRemind: false,
      waiting: 0,
      ...survey,
    },
    recipients: 5,
    answered: 2,
    held: 'open',
    answers: [],
  };
}

async function show(query: Record<string, string>) {
  render(
    await AdminLeagueSurveyPage({
      params: Promise.resolve({ id: LEAGUE }),
      searchParams: Promise.resolve(query) as Parameters<typeof AdminLeagueSurveyPage>[0]['searchParams'],
    }),
  );
}
/** Everything on the page that says something about sending. */
const about = () =>
  ['survey-sending', 'survey-outcome', 'survey-reminded', 'survey-waiting', 'survey-remind'].filter((id) =>
    screen.queryByTestId(id),
  );

beforeEach(() => {
  cleanup();
  load.mockReset();
});

describe('while notices are going out', () => {
  it.each([
    ['the first notice', {}, {}],
    ['the reminder', { remindedAt: '2027-04-05T10:00:00+00:00' }, {}],
    ['a second tap on the first send', {}, { error: 'already_sent' }],
    ['a second tap on the reminder', { remindedAt: '2027-04-05T10:00:00+00:00' }, { error: 'sending' }],
  ])('%s: one message, and no button', async (_name, survey, query) => {
    load.mockResolvedValue(view({ ...survey, isSending: true }));
    await show(query);
    expect(about()).toEqual(['survey-sending']);
    expect(screen.getByTestId('survey-sending')).toHaveTextContent(SENDING);
  });

  it('the last answer comes in meanwhile: still only one word on when to reload', async () => {
    load.mockResolvedValue({ ...view({ isOpen: false, isSending: true }), held: 'soon' });
    await show({});
    expect(about()).toEqual(['survey-sending']);
    expect(screen.queryByTestId('survey-held')).toBeNull();
  });

  it('a send that stopped: the card offers the rest, and no old «already sent» contradicts it', async () => {
    load.mockResolvedValue(view({ waiting: 3 }));
    await show({ error: 'already_sent' });
    expect(about()).toEqual(['survey-waiting']);
  });

  it('afterwards the message is gone, and the rest is back', async () => {
    load.mockResolvedValue(view({ remindedAt: '2027-04-05T10:00:00+00:00' }));
    await show({ error: 'already_sent' });
    expect(about()).toEqual(['survey-outcome', 'survey-reminded']);
  });
});
