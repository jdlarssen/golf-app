import { beforeEach, describe, expect, it, vi } from 'vitest';

// #3044 (Type C): the player comes from the session, and the page is read again
// for every outcome but a failure.
const { getUser, submit, revalidatePath } = vi.hoisted(() => ({
  getUser: vi.fn(),
  submit: vi.fn(),
  revalidatePath: vi.fn(),
}));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => ({ auth: { getUser } }) }));
vi.mock('@/lib/league/submitSurveyCore', () => ({ submitLeagueSurvey: submit }));
vi.mock('@/lib/i18n/revalidateLocalePath', () => ({ revalidatePath }));

import { submitLeagueSurveyAction } from './actions';

const LEAGUE = '44444444-4444-4444-8444-444444444444';
const ANSWERS = { league_satisfaction: 4 };

beforeEach(() => {
  vi.clearAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: 'me' } } });
  submit.mockResolvedValue('saved');
});

describe('submitLeagueSurveyAction', () => {
  it('sends in as the signed-in player and refreshes the form and the league page', async () => {
    await expect(submitLeagueSurveyAction(LEAGUE, ANSWERS)).resolves.toBe('saved');
    expect(submit).toHaveBeenCalledWith(LEAGUE, 'me', ANSWERS);
    expect(revalidatePath.mock.calls).toEqual([[`/liga/${LEAGUE}/sporreskjema`], [`/liga/${LEAGUE}`]]);
  });

  it.each(['already_answered', 'closed', 'not_participant'])('%s: the page is read again', async (outcome) => {
    submit.mockResolvedValue(outcome);
    await expect(submitLeagueSurveyAction(LEAGUE, ANSWERS)).resolves.toBe(outcome);
    expect(revalidatePath).toHaveBeenCalled();
  });

  it('a failure leaves the page alone, so the form keeps the answers', async () => {
    submit.mockResolvedValue('failed');
    await expect(submitLeagueSurveyAction(LEAGUE, ANSWERS)).resolves.toBe('failed');
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('sends nothing without a session or with a broken league id', async () => {
    await expect(submitLeagueSurveyAction('nei', ANSWERS)).resolves.toBe('not_participant');
    getUser.mockResolvedValue({ data: { user: null } });
    await expect(submitLeagueSurveyAction(LEAGUE, ANSWERS)).resolves.toBe('signed_out');
    expect(submit).not.toHaveBeenCalled();
  });
});
