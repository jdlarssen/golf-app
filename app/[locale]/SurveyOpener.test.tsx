import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';

// #3044 (Type C): the home page opens the questionnaire by itself, once.
const { claim, push } = vi.hoisted(() => ({ claim: vi.fn(), push: vi.fn() }));
vi.mock('./liga/[id]/sporreskjema/actions', () => ({ claimSurveyOpeningAction: claim }));
const router = { push };
vi.mock('@/i18n/navigation', () => ({ useRouter: () => router }));

import { SurveyOpener } from './SurveyOpener';

const settle = () => act(async () => {});

beforeEach(() => {
  claim.mockReset().mockResolvedValue(true);
  push.mockReset();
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
});
