// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Type A (#3044): the answers are checked before the database is asked, the
// database's own words come through, and an answer never reaches the log. What
// the function in the database decides: supabase/tests/league_surveys_rls_test.sql.

const rpc = vi.fn();
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => ({ rpc }) }));

import { submitLeagueSurvey } from './submitSurveyCore';

const errorLog = vi.spyOn(console, 'error');

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: 'saved', error: null });
  errorLog.mockReset().mockImplementation(() => {});
});
afterEach(() => {
  errorLog.mockReset();
});

const send = (raw: unknown) => submitLeagueSurvey('liga-1', 'kari', raw);

describe('submitLeagueSurvey', () => {
  it('sends the checked answers with the player from the session', async () => {
    await expect(send({ league_satisfaction: 5, league_best: ' Bra ', annoyances: '' })).resolves.toBe('saved');
    expect(rpc).toHaveBeenCalledExactlyOnceWith('submit_league_survey', {
      p_league_id: 'liga-1',
      p_user_id: 'kari',
      p_answers: { league_satisfaction: 5, league_best: 'Bra' },
    });
  });

  it.each(['already_answered', 'closed', 'not_participant'])('passes on «%s»', async (outcome) => {
    rpc.mockResolvedValue({ data: outcome, error: null });
    await expect(send({ league_satisfaction: 5 })).resolves.toBe(outcome);
  });

  it.each([
    [{}, 'required_missing'],
    [{ league_satisfaction: 9 }, 'invalid'],
    [null, 'invalid'],
  ])('%j never reaches the database', async (raw, expected) => {
    await expect(send(raw)).resolves.toBe(expected);
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['an error', { data: null, error: { code: '23514', message: 'boom', details: 'Failing row: hemmelig svar' } }],
    ['a word it does not know', { data: 'later', error: null }],
    ['nothing', { data: null, error: null }],
  ])('%s from the database is «failed», and the log holds neither the answer nor the player', async (_n, answer) => {
    rpc.mockResolvedValue(answer);
    await expect(send({ league_satisfaction: 5, league_best: 'hemmelig svar' })).resolves.toBe('failed');
    const logged = JSON.stringify(errorLog.mock.calls);
    expect(errorLog).toHaveBeenCalledTimes(1);
    expect(logged).not.toContain('hemmelig');
    expect(logged).not.toContain('kari');
  });
});
