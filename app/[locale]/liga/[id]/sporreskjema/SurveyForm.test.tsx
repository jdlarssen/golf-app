import { Activity } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

// #3044 (Type C): one question at a time. What an answer may hold is tested in
// lib/league/survey.test.ts, and what the database does with it in
// supabase/tests/league_surveys_rls_test.sql.
const action = vi.hoisted(() => vi.fn());
vi.mock('./actions', () => ({ submitLeagueSurveyAction: action }));
const replace = vi.hoisted(() => vi.fn());
const gate = vi.fn();
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ replace }) }));

import { LEAGUE_SURVEY } from '@/lib/league/survey';
import { SurveyForm } from './SurveyForm';

/** The clock the form reads. `later()`: the player has had time to see the question. */
let skew = 0;
const now = Date.now;
const later = () => (skew += 2000);

const LEAGUE = '44444444-4444-4444-8444-444444444444';
const PLAYER = 'spiller-1';
const LAST = LEAGUE_SURVEY.questions.length;

function Form({ playerId = PLAYER, selfOpened = false }: { playerId?: string; selfOpened?: boolean }) {
  const closesAt = Date.parse('2027-04-11T21:59:59Z');
  return (
    <SurveyForm
      leagueId={LEAGUE}
      leagueName="Vinterligaen"
      playerId={playerId}
      backHref="/liga/x"
      selfOpened={selfOpened}
      closesAt={closesAt}
    />
  );
}

const forward = () => fireEvent.click(screen.getByTestId('survey-forward'));
/** «Tilbake» goes through the browser's history, which answers a moment later. */
async function back(step: () => void = () => fireEvent.click(screen.getByRole('button', { name: 'Tilbake' }))) {
  const before = status()[0];
  step();
  await waitFor(() => expect(status()[0]).not.toBe(before));
}
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
const write = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } });
const status = () =>
  [screen.getByTestId('survey-progress'), screen.getByTestId('survey-minutes-left')].map((el) => el.textContent);

/** Where «Logg inn» sends the player once they are signed in. */
const afterSignIn = () =>
  new URL(screen.getByRole<HTMLAnchorElement>('link', { name: 'Logg inn' }).href).searchParams.get('next');

/** Answers the first question and goes on to question `number` without answering more. */
function goToQuestion(number: number) {
  pick('4');
  for (let i = 1; i < number; i++) forward();
  later();
}

beforeEach(() => {
  // Unmounted before the history is put back, so a late step back finds nobody.
  cleanup();
  action.mockReset().mockResolvedValue('saved');
  replace.mockReset();
  // The page asks the sign-in gate when a send gets no answer: here, no net.
  gate.mockReset().mockRejectedValue(new TypeError('Load failed'));
  vi.stubGlobal('fetch', gate);
  skew = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => now() + skew);
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  window.sessionStorage.clear();
  window.history.replaceState(null, '', `/liga/${LEAGUE}/sporreskjema`);
});

describe('SurveyForm', () => {
  it('says how far you are and about how long is left', () => {
    render(<Form />);
    expect(screen.getByText('Det tar omtrent 3 minutter.')).toBeInTheDocument();
    expect(status()).toEqual(['Spørsmål 1 av 12', 'Omtrent 3 min igjen']);
    goToQuestion(3);
    expect(status()).toEqual(['Spørsmål 3 av 12', 'Omtrent 2 min igjen']);
    for (let i = 3; i < LAST; i++) forward();
    expect(status()).toEqual(['Spørsmål 12 av 12', 'Under 1 min igjen']);
  });

  it('stops at the first question until it is answered', () => {
    render(<Form />);
    forward();
    expect(screen.getByTestId('survey-error')).toHaveTextContent('Velg et svar før du går videre.');
    expect(status()[0]).toBe('Spørsmål 1 av 12');
    pick('4');
    expect(screen.queryByTestId('survey-error')).toBeNull();
    forward();
    expect(status()[0]).toBe('Spørsmål 2 av 12');
  });

  it('moves focus to the new question, and «Tilbake» finds the answer again', async () => {
    render(<Form />);
    goToQuestion(2);
    expect(screen.getByRole('heading', { name: 'Hva var det beste med ligaen?' })).toHaveFocus();
    write('Tabellen');
    forward();
    expect(screen.getByRole('textbox')).toHaveValue('');
    await back();
    expect(screen.getByRole('textbox')).toHaveValue('Tabellen');
    // The browser's own back, and a swipe on the iPhone.
    await back(() => window.history.back());
    expect(screen.getByRole('radio', { name: '4' })).toBeChecked();
  });

  it('sends what was answered, and only when the last question is sent', async () => {
    render(<Form />);
    goToQuestion(5);
    pick('Har ikke gjort det');
    for (let i = 5; i < LAST; i++) forward();
    later();
    pick('Nettsiden');
    expect(action).not.toHaveBeenCalled();
    forward();
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action).toHaveBeenCalledWith(LEAGUE, PLAYER, {
      league_satisfaction: 4,
      marker_ease: 'not_done',
      platform: 'web',
    });
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('a reload keeps the answers and the question, for this player only', () => {
    render(<Form />);
    goToQuestion(2);
    write('Tabellen');
    cleanup();
    render(<Form playerId="spiller-2" />);
    expect(status()[0]).toBe('Spørsmål 1 av 12');
    expect(screen.getByRole('radio', { name: '4' })).not.toBeChecked();
    cleanup();
    render(<Form />);
    expect(status()[0]).toBe('Spørsmål 2 av 12');
    expect(screen.getByRole('textbox')).toHaveValue('Tabellen');
  });

  it('drawn again for another player, without a reload: none of the answers follow', () => {
    const { rerender } = render(<Form />);
    goToQuestion(2);
    write('Tabellen');
    rerender(<Form playerId="spiller-2" />);
    expect(status()[0]).toBe('Spørsmål 1 av 12');
    expect(screen.getByRole('radio', { name: '4' })).not.toBeChecked();
    pick('2');
    forward();
    expect(screen.getByRole('textbox')).toHaveValue('');
  });

  it('back from the sign-in, with no question behind it, «Tilbake» still finds the one before', async () => {
    window.sessionStorage.setItem(`torny:league-survey:${LEAGUE}:${PLAYER}`, '{"league_satisfaction":4}');
    window.history.replaceState(null, '', '?sporsmal=12');
    render(<Form />);
    expect(status()[0]).toBe('Spørsmål 12 av 12');
    await back();
    expect(status()[0]).toBe('Spørsmål 11 av 12');
  });

  it('an optional answer can be taken away, and the required one cannot', async () => {
    render(<Form />);
    pick('4');
    expect(screen.queryByRole('button', { name: 'Fjern svaret' })).toBeNull();
    goToQuestion(LAST);
    pick('Nettsiden');
    fireEvent.click(screen.getByRole('button', { name: 'Fjern svaret' }));
    expect(screen.getByRole('radio', { name: 'Nettsiden' })).not.toBeChecked();
    forward();
    await waitFor(() => expect(action).toHaveBeenCalledWith(LEAGUE, PLAYER, { league_satisfaction: 4 }));
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('two quick presses on question 11 show question 12 and send nothing', async () => {
    render(<Form />);
    goToQuestion(LAST - 1);
    forward();
    forward();
    expect(status()[0]).toBe('Spørsmål 12 av 12');
    expect(action).not.toHaveBeenCalled();
    later();
    forward();
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('already answered: says that the first answers count, and not that these were saved', async () => {
    action.mockResolvedValueOnce('already_answered');
    render(<Form />);
    goToQuestion(LAST);
    forward();
    expect(await screen.findByTestId('survey-receipt')).toHaveTextContent(
      'Du har alt svart. Det er de første svarene dine som gjelder.',
    );
    expect(screen.queryByText('De er lagret uten navnet ditt.')).toBeNull();
    expect(screen.queryByTestId('survey-form')).toBeNull();
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('the arrow leads nowhere while the answers are being sent, and works again after a failure', async () => {
    let finish: (result: string) => void = () => {};
    action.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    render(<Form />);
    goToQuestion(LAST);
    forward();
    await waitFor(() => expect(screen.getByTestId('survey-forward')).toBeDisabled());
    // `false`: the click was stopped before the link could follow it.
    const arrow = () => fireEvent.click(screen.getByRole('link', { name: 'Tilbake' }));
    expect(arrow()).toBe(false);
    finish('failed');
    expect(await screen.findByTestId('survey-error')).toHaveTextContent('Vi fikk ikke bekreftet');
    expect(arrow()).toBe(true);
  });

  it('once sent, nothing is left in the browser', async () => {
    render(<Form />);
    goToQuestion(LAST);
    expect(window.sessionStorage).toHaveLength(1);
    forward();
    await waitFor(() => expect(window.sessionStorage).toHaveLength(0));
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(status()[0]).toBe('Spørsmål 12 av 12');
  });

  it.each([
    ['the action says it', () => action.mockResolvedValueOnce('signed_out')],
    [
      'the sign-in gate stops the call',
      () => {
        action.mockRejectedValueOnce(new Error('An unexpected response was received from the server.'));
        // Followed, or asked about a page that is open to all, the redirect is lost.
        gate.mockImplementationOnce(async (url, init) => ({
          type: url === window.location.href && init?.redirect === 'manual' && init.method === 'HEAD' ? 'opaqueredirect' : 'basic',
        }));
      },
    ],
  ])('signed out (%s): says so, points to the sign-in, and keeps the answers', async (_name, setUp) => {
    setUp();
    render(<Form />);
    goToQuestion(LAST);
    forward();
    expect(await screen.findByTestId('survey-error')).toHaveTextContent('Du er logget ut');
    expect(afterSignIn()).toBe(`/liga/${LEAGUE}/sporreskjema?sporsmal=12`);
    expect(window.sessionStorage).toHaveLength(1);
  });

  it.each([
    ['closed', 'Svarene ble ikke lagret, fordi skjemaet er stengt.'],
    ['not_participant', 'Svarene ble ikke lagret, fordi du ikke kan svare på dette skjemaet lenger.'],
  ])('refused (%s): says that nothing was saved, and keeps the answers', async (outcome, message) => {
    action.mockResolvedValueOnce(outcome);
    render(<Form />);
    goToQuestion(LAST);
    forward();
    expect(await screen.findByTestId('survey-error')).toHaveTextContent(message);
    expect(status()[0]).toBe('Spørsmål 12 av 12');
    expect(window.sessionStorage).toHaveLength(1);
    // Also for a player who swiped back while it was sending.
    await back();
    expect(screen.getByTestId('survey-error')).toHaveTextContent(message);
  });

  it.each([
    ['the server could not save', () => action.mockResolvedValueOnce('failed')],
    ['the connection dropped', () => action.mockRejectedValueOnce(new TypeError('Load failed'))],
    [
      'the call failed for a player who is signed in',
      () => {
        action.mockRejectedValueOnce(new Error('An unexpected response was received from the server.'));
        gate.mockResolvedValueOnce({ type: 'basic' });
      },
    ],
  ])('keeps the answers when %s, and sends the same ones again', async (_name, fail) => {
    fail();
    render(<Form />);
    goToQuestion(LAST);
    pick('iPhone-appen');
    forward();
    expect(await screen.findByTestId('survey-error')).toHaveTextContent('Vi fikk ikke bekreftet at svarene ble lagret. Prøv igjen.');
    expect(screen.getByRole('radio', { name: 'iPhone-appen' })).toBeChecked();
    forward();
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
    expect(action.mock.calls[1]).toEqual(action.mock.calls[0]);
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('«Ikke nå» is there only when it opened by itself, on every question, with the hint on the first', () => {
    render(<Form />);
    expect(screen.queryByRole('button', { name: 'Ikke nå' })).toBeNull();
    expect(screen.queryByTestId('survey-not-now-hint')).toBeNull();
    cleanup();
    render(<Form selfOpened />);
    expect(screen.getByTestId('survey-not-now-hint')).toHaveTextContent(
      'Du kan svare til 11. april. Du finner skjemaet i innboksen i Tørny.',
    );
    goToQuestion(5);
    expect(screen.queryByTestId('survey-not-now-hint')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ikke nå' }));
    expect(replace).toHaveBeenCalledExactlyOnceWith('/');
    expect(action).not.toHaveBeenCalled();
  });

  it('signed out: the way back from the sign-in still has «Ikke nå»', async () => {
    action.mockResolvedValueOnce('signed_out');
    render(<Form selfOpened />);
    goToQuestion(LAST);
    forward();
    await screen.findByTestId('survey-error');
    expect(afterSignIn()).toBe(`/liga/${LEAGUE}/sporreskjema?apnet=1&sporsmal=12`);
  });

  // Next hides a page one leaves, and shows it again as it was (`cacheComponents`).
  it.each([
    ['signed_out', 'Du er logget ut', false],
    ['failed', 'Vi fikk ikke bekreftet', true],
    ['closed', 'fordi skjemaet er stengt', true],
  ])('left and shown again after %s: the message stands only while it is still true', async (outcome, message, stands) => {
    action.mockResolvedValueOnce(outcome);
    const page = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <Form />
      </Activity>
    );
    const { rerender } = render(page('visible'));
    goToQuestion(LAST);
    pick('Nettsiden');
    // Handled to the end before the page is hidden: see GenerateMatchesWizard.test.tsx.
    await act(async () => forward());
    expect(screen.getByTestId('survey-error')).toHaveTextContent(message);
    rerender(page('hidden'));
    rerender(page('visible'));
    expect(screen.queryAllByTestId('survey-error')).toHaveLength(stands ? 1 : 0);
    expect(status()[0]).toBe('Spørsmål 12 av 12');
    expect(screen.getByRole('radio', { name: 'Nettsiden' })).toBeChecked();
  });

  it('«Ikke nå» is off while the answers are being sent', async () => {
    let finish: (result: string) => void = () => {};
    action.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    render(<Form selfOpened />);
    goToQuestion(LAST);
    forward();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ikke nå' })).toBeDisabled());
    finish('failed');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ikke nå' })).toBeEnabled());
  });
});
