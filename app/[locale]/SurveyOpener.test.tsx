import { Activity, StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';

// #3044 (Type C): the home page opens the questionnaire by itself, once.
const { claim, push } = vi.hoisted(() => ({ claim: vi.fn(), push: vi.fn() }));
vi.mock('./liga/[id]/sporreskjema/actions', () => ({ claimSurveyOpeningAction: claim }));
const router = { push };
vi.mock('@/i18n/navigation', () => ({ useRouter: () => router }));

import { SurveyOpener } from './SurveyOpener';

const settle = () => act(async () => {});

const show = (state: DocumentVisibilityState) => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
};

beforeEach(() => {
  claim.mockReset().mockResolvedValue(true);
  push.mockReset();
  show('visible');
});

describe('SurveyOpener', () => {
  it.each([
    ['', (ui: React.ReactNode) => ui],
    [' in StrictMode', (ui: React.ReactNode) => <StrictMode>{ui}</StrictMode>],
  ])('opens once when it may%s', async (_name, wrap) => {
    const { rerender } = render(wrap(<SurveyOpener leagueId="l1" />));
    await settle();
    rerender(wrap(<SurveyOpener leagueId="l1" />));
    await settle();
    expect(claim).toHaveBeenCalledExactlyOnceWith('l1');
    expect(push).toHaveBeenCalledExactlyOnceWith('/liga/l1/sporreskjema?apnet=1');
  });

  it.each([
    ['it may not', () => claim.mockResolvedValue(false)],
    ['the call fails', () => claim.mockRejectedValue(new TypeError('Load failed'))],
  ])('stays when %s', async (_name, setUp) => {
    setUp();
    render(<SurveyOpener leagueId="l1" />);
    await settle();
    expect(push).not.toHaveBeenCalled();
  });

  it('opens nothing over the page a player has gone on to', async () => {
    let answer: (open: boolean) => void = () => {};
    claim.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<SurveyOpener leagueId="l1" />).unmount();
    await act(async () => answer(true));
    expect(push).not.toHaveBeenCalled();
  });

  // Next keeps the home page behind the next one, hidden, and shows it again on «Back».
  it('a yes that came while the home page was hidden opens it when it shows again, once', async () => {
    let answer: (open: boolean) => void = () => {};
    claim.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const home = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <SurveyOpener leagueId="l1" />
      </Activity>
    );
    const { rerender } = render(home('visible'));
    rerender(home('hidden'));
    await act(async () => answer(true));
    expect(push).not.toHaveBeenCalled();
    rerender(home('visible'));
    expect(push).toHaveBeenCalledExactlyOnceWith('/liga/l1/sporreskjema?apnet=1');
    rerender(home('hidden'));
    rerender(home('visible'));
    await settle();
    expect(push).toHaveBeenCalledTimes(1);
    expect(claim).toHaveBeenCalledTimes(1);
  });

  it('a yes that came while the tab was hidden opens it when the player is back, once', async () => {
    let answer: (open: boolean) => void = () => {};
    claim.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<SurveyOpener leagueId="l1" />);
    show('hidden');
    await act(async () => answer(true));
    expect(push).not.toHaveBeenCalled();
    show('visible');
    show('hidden');
    show('visible');
    expect(push).toHaveBeenCalledExactlyOnceWith('/liga/l1/sporreskjema?apnet=1');
  });

  it('a tab the player cannot see waits, and asks once when they can', async () => {
    show('hidden');
    render(<SurveyOpener leagueId="l1" />);
    await settle();
    expect(claim).not.toHaveBeenCalled();
    show('visible');
    show('hidden');
    show('visible');
    await settle();
    expect(claim).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('left before it was ever seen: never asks', async () => {
    show('hidden');
    render(<SurveyOpener leagueId="l1" />).unmount();
    show('visible');
    await settle();
    expect(claim).not.toHaveBeenCalled();
  });
});
