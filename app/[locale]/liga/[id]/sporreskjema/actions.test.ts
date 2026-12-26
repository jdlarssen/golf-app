import { beforeEach, describe, expect, it, vi } from 'vitest';

// #3044 (Type C): the player comes from the session, and the page is read again
// only when an answer is in.
const { getUser, submit, revalidatePath, claim } = vi.hoisted(() => ({
  claim: vi.fn(),
  getUser: vi.fn(),
  submit: vi.fn(),
  revalidatePath: vi.fn(),
}));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => ({ auth: { getUser } }) }));
vi.mock('@/lib/league/submitSurveyCore', () => ({ submitLeagueSurvey: submit }));
vi.mock('@/lib/i18n/revalidateLocalePath', () => ({ revalidatePath }));

vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => 'admin' }));
vi.mock('@/lib/league/surveyOpening', () => ({ claimSurveyOpening: claim }));

import { claimSurveyOpeningAction, submitLeagueSurveyAction } from './actions';

const LEAGUE = '44444444-4444-4444-8444-444444444444';
const ANSWERS = { league_satisfaction: 4 };

beforeEach(() => {
  vi.clearAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: 'me' } } });
  submit.mockResolvedValue('saved');
  claim.mockResolvedValue(true);
});

describe('submitLeagueSurveyAction', () => {
  it('sends in as the signed-in player and refreshes the form and the league page', async () => {
    await expect(submitLeagueSurveyAction(LEAGUE, 'me', ANSWERS)).resolves.toBe('saved');
    expect(submit).toHaveBeenCalledWith(LEAGUE, 'me', ANSWERS);
    expect(revalidatePath.mock.calls).toEqual([[`/liga/${LEAGUE}/sporreskjema`], [`/liga/${LEAGUE}`]]);
  });

  it('sends nothing for a form drawn for somebody else', async () => {
    await expect(submitLeagueSurveyAction(LEAGUE, 'the-one-before', ANSWERS)).resolves.toBe('signed_out');
    expect(submit).not.toHaveBeenCalled();
  });

  // The form says what happened. For `already_answered` the page would thank for answers that were not kept.
  it.each(['already_answered', 'failed', 'closed', 'not_participant'])('%s leaves the page alone', async (outcome) => {
    submit.mockResolvedValue(outcome);
    await expect(submitLeagueSurveyAction(LEAGUE, 'me', ANSWERS)).resolves.toBe(outcome);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('sends nothing without a session or with a broken league id', async () => {
    await expect(submitLeagueSurveyAction('nei', 'me', ANSWERS)).resolves.toBe('not_participant');
    getUser.mockResolvedValue({ data: { user: null } });
    await expect(submitLeagueSurveyAction(LEAGUE, 'me', ANSWERS)).resolves.toBe('signed_out');
    expect(submit).not.toHaveBeenCalled();
  });
});

describe('claimSurveyOpeningAction', () => {
  it('claims for the signed-in player, and passes the answer on', async () => {
    await expect(claimSurveyOpeningAction(LEAGUE)).resolves.toBe(true);
    expect(claim).toHaveBeenCalledExactlyOnceWith('admin', 'me', LEAGUE);
    claim.mockResolvedValue(false);
    await expect(claimSurveyOpeningAction(LEAGUE)).resolves.toBe(false);
  });

  it('false without a session or with a broken league id, and nothing is claimed', async () => {
    await expect(claimSurveyOpeningAction('nei')).resolves.toBe(false);
    getUser.mockResolvedValue({ data: { user: null } });
    await expect(claimSurveyOpeningAction(LEAGUE)).resolves.toBe(false);
    expect(claim).not.toHaveBeenCalled();
  });

  it('a failure is false, so the home page stays', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    claim.mockRejectedValue(new Error('boom'));
    await expect(claimSurveyOpeningAction(LEAGUE)).resolves.toBe(false);
  });
});
