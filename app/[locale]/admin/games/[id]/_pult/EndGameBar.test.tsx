import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('../EndGameButton', () => ({ EndGameButton: () => <button data-testid="finish" /> }));

import { EndGameBar } from './EndGameBar';

// #3174: what the finish takes along is said over the button.
it('the sentence about the matches on the round', async () => {
  const props = {
    gameId: 'g1', gameMode: 'singles_matchplay', readiness: 'ready', requirePeerApproval: false, matchesNote: '3 matcher avsluttes samtidig.', lockGameIds: [],
    endAction: vi.fn(), sideTournament: { enabled: false, ldCount: 0, ctpCount: 0 }, forceEndHref: '/x', notSubmitted: 0,
  } as unknown as Parameters<typeof EndGameBar>[0];
  render(await EndGameBar(props));
  expect(screen.getByTestId('pult-end-bar')).toHaveTextContent('3 matcher avsluttes samtidig.');
});

// The league note belongs to the button that finishes straight from the desk.
// The other states lead to a page that has the note itself.
it.each([
  ['ready', true],
  ['only_missing', false],
  ['blocked', false],
] as const)('%s: the note over the button is there: %s', async (readiness, shown) => {
  render(
    await EndGameBar({
      readiness,
      total: 2,
      requirePeerApproval: false,
      matchesNote: null,
      gameId: 'g',
      lockGameIds: ['g'],
      endAction: async () => {},
      sideTournament: { enabled: false, ldCount: 0, ctpCount: 0 },
      forceEndHref: '/admin/games/g/avslutt-likevel',
      readyNote: <p data-testid="note" />,
    }),
  );
  expect(screen.queryByTestId('note') !== null).toBe(shown);
  expect(screen.queryByTestId('finish') !== null).toBe(shown);
});
