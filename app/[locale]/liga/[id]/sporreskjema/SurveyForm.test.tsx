import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

// #3044 (Type C): one question at a time. What an answer may hold is tested in
// lib/league/survey.test.ts, and what the database does with it in
// supabase/tests/league_surveys_rls_test.sql.
const action = vi.hoisted(() => vi.fn());
vi.mock('./actions', () => ({ submitLeagueSurveyAction: action }));

import { LEAGUE_SURVEY } from '@/lib/league/survey';
import { SurveyForm } from './SurveyForm';

const LEAGUE = '44444444-4444-4444-8444-444444444444';
const LAST = LEAGUE_SURVEY.questions.length;

const forward = () => fireEvent.click(screen.getByTestId('survey-forward'));
const back = () => fireEvent.click(screen.getByRole('button', { name: 'Tilbake' }));
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
const write = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } });
const status = () =>
  [screen.getByTestId('survey-progress'), screen.getByTestId('survey-minutes-left')].map((el) => el.textContent);

/** Answers the first question and goes on to question `number` without answering more. */
function goToQuestion(number: number) {
  pick('4');
  for (let i = 1; i < number; i++) forward();
}

beforeEach(() => {
  action.mockReset().mockResolvedValue('saved');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

describe('SurveyForm', () => {
  it('says how far you are and about how long is left', () => {
    render(<SurveyForm leagueId={LEAGUE} />);
    expect(screen.getByText('Det tar omtrent 3 minutter.')).toBeInTheDocument();
    expect(status()).toEqual(['Spørsmål 1 av 12', 'Omtrent 3 min igjen']);
    goToQuestion(3);
    expect(status()).toEqual(['Spørsmål 3 av 12', 'Omtrent 2 min igjen']);
    for (let i = 3; i < LAST; i++) forward();
    expect(status()).toEqual(['Spørsmål 12 av 12', 'Under 1 min igjen']);
  });

  it('stops at the first question until it is answered', () => {
    render(<SurveyForm leagueId={LEAGUE} />);
    forward();
    expect(screen.getByTestId('survey-error')).toHaveTextContent('Velg et svar før du går videre.');
    expect(status()[0]).toBe('Spørsmål 1 av 12');
    pick('4');
    expect(screen.queryByTestId('survey-error')).toBeNull();
    forward();
    expect(status()[0]).toBe('Spørsmål 2 av 12');
  });

  it('moves focus to the new question, and «Tilbake» finds the answer again', () => {
    render(<SurveyForm leagueId={LEAGUE} />);
    goToQuestion(2);
    expect(screen.getByRole('heading', { name: 'Hva var det beste med ligaen?' })).toHaveFocus();
    write('Tabellen');
    forward();
    expect(screen.getByRole('textbox')).toHaveValue('');
    back();
    expect(screen.getByRole('textbox')).toHaveValue('Tabellen');
    back();
    expect(screen.getByRole('radio', { name: '4' })).toBeChecked();
  });

  it('sends what was answered, and only when the last question is sent', async () => {
    render(<SurveyForm leagueId={LEAGUE} />);
    goToQuestion(5);
    pick('Har ikke gjort det');
    for (let i = 5; i < LAST; i++) forward();
    pick('Nettsiden');
    expect(action).not.toHaveBeenCalled();
    forward();
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action).toHaveBeenCalledWith(LEAGUE, {
      league_satisfaction: 4,
      marker_ease: 'not_done',
      platform: 'web',
    });
  });

  it.each([
    ['the server could not save', () => action.mockResolvedValueOnce('failed')],
    ['the connection dropped', () => action.mockRejectedValueOnce(new TypeError('Load failed'))],
  ])('keeps the answers when %s, and sends the same ones again', async (_name, fail) => {
    fail();
    render(<SurveyForm leagueId={LEAGUE} />);
    goToQuestion(LAST);
    pick('iPhone-appen');
    forward();
    expect(await screen.findByTestId('survey-error')).toHaveTextContent('Svarene ble ikke lagret. Prøv igjen.');
    expect(screen.getByRole('radio', { name: 'iPhone-appen' })).toBeChecked();
    forward();
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
    expect(action.mock.calls[1]).toEqual(action.mock.calls[0]);
  });
});
