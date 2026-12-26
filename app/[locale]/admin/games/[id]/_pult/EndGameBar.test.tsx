import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('../EndGameButton', () => ({ EndGameButton: () => null }));

import { EndGameBar } from './EndGameBar';

// #3174: what the finish takes along is said over the button.
it('the sentence about the matches on the round', async () => {
  const props = {
    gameId: 'g1', readiness: 'ready', requirePeerApproval: false, matchesNote: '3 matcher avsluttes samtidig.', lockGameIds: [],
    endAction: vi.fn(), sideTournament: { enabled: false, ldCount: 0, ctpCount: 0 }, forceEndHref: '/x', notSubmitted: 0,
  } as unknown as Parameters<typeof EndGameBar>[0];
  render(await EndGameBar(props));
  expect(screen.getByTestId('pult-end-bar')).toHaveTextContent('3 matcher avsluttes samtidig.');
});
