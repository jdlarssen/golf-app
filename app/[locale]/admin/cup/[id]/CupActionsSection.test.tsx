import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/cup/actions', () => ({ startTournament: vi.fn(), finishTournament: vi.fn() }));
vi.mock('@/components/ui/SmartLink', () => ({ SmartLink: () => null }));
vi.mock('@/components/sync/QueueGatedSubmitButton', () => ({ QueueGatedSubmitButton: () => null }));

import { CupActionsSection } from './CupActionsSection';

/** #3174: the points of a match that has not started are gone for good when the cup is finished. */
describe('matches that have not started, before the cup is finished', () => {
  const show = async (status: 'active' | 'finished', unstartedMatches: string[], undecidedNote: string | null = null, errorCode?: string) =>
    render(
      await CupActionsSection({
        tournament: { id: 'cup', status },
        canStart: false,
        showStartHint: false,
        canFinish: true,
        sideAwardsRegistered: true,
        missingAwardsList: '',
        notSubmittedMatchesList: '',
        failedMatchesList: '',
        unstartedMatches,
        undecidedNote,
        errorCode,
        deleteHref: '/slett',
        lockedGameIds: [],
      }),
    );

  it.each([
    ['names up to five', 'active', ['A', 'B', 'C', 'D', 'E'], 'Ikke startet ennå: A, B, C, D, E. Avslutter du cupen nå, gir matchene ingen poeng.'],
    ['names the only one', 'active', ['Singel 3'], 'Ikke startet ennå: Singel 3. Avslutter du cupen nå, gir matchen ingen poeng.'],
    ['only counts more than five', 'active', ['A', 'B', 'C', 'D', 'E', 'F'], '6 matcher er ikke startet ennå. Avslutter du cupen nå, gir de ingen poeng.'],
    ['says nothing when all have started', 'active', [], null],
    ['says nothing in a finished cup', 'finished', ['Singel 3'], null],
  ] as const)('%s', async (_what, status, matches, text) => {
    await show(status, [...matches]);
    expect(screen.queryByTestId('cup-finish-unstarted')?.textContent ?? null).toBe(text);
  });

  it('the matches without a result stand as a warning of their own', async () => {
    await show('active', ['Singel 3'], 'Ikke avgjort: Singel 1.');
    expect(screen.getByTestId('cup-finish-undecided')).toHaveTextContent('Ikke avgjort: Singel 1.');
  });

  it('they stand above «Avslutt likevel», the button that ends them', async () => {
    await show('active', [], 'Ikke avgjort: Singel 2.', 'matches_not_submitted');
    const button = screen.getByTestId('cup-finish-anyway-form');
    expect(screen.getByTestId('cup-finish-undecided').compareDocumentPosition(button)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});
