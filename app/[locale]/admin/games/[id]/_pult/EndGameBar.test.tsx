import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('../EndGameButton', () => ({ EndGameButton: ({ result }: { result: string }) => <button data-testid="finish">{result}</button> }));
// Reads the database (`MissingChoicesNote.test.tsx`).
vi.mock('@/components/games/MissingChoicesNote', () => ({
  MissingChoicesNote: ({ gameMode }: { gameMode: string }) => <i data-testid="choices-note">{gameMode}</i>,
}));
vi.mock('@/components/games/OpenMatchesNote', () => ({
  OpenMatchesNote: ({ gameMode }: { gameMode: string }) => <i data-testid="matches-note">{gameMode}</i>,
}));

import { EndGameBar } from './EndGameBar';

// #3174: what the finish takes along is said over the button.
it.each([
  ['cup', 'Runden kan avsluttes. Resultatet kommer når cupen avsluttes. 3 matcher'],
  ['board', 'Spillet kan avsluttes — leaderboard blir åpen for alle deltakere. 3 matcher'],
])('the sentence about the matches on the round, and where the result comes (%s)', async (result, line) => {
  const props = {
    result,
    gameId: 'g1', gameMode: 'singles_matchplay', readiness: 'ready', requirePeerApproval: false, matchesNote: '3 matcher avsluttes samtidig.', lockGameIds: [],
    endAction: vi.fn(), sideTournament: { enabled: false, ldCount: 0, ctpCount: 0 }, forceEndHref: '/x', notSubmitted: 0,
  } as unknown as Parameters<typeof EndGameBar>[0];
  render(await EndGameBar(props));
  expect(screen.getByTestId('pult-end-bar')).toHaveTextContent('3 matcher avsluttes samtidig.');
  expect(screen.getByTestId('pult-end-bar')).toHaveTextContent(line);
  // The question behind the button says it too.
  expect(screen.getByTestId('finish')).toHaveTextContent(result);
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
      result: 'board',
      gameId: 'g',
      gameMode: 'wolf',
      lockGameIds: ['g'],
      endAction: async () => {},
      sideTournament: { enabled: false, ldCount: 0, ctpCount: 0 },
      forceEndHref: '/admin/games/g/avslutt-likevel',
      readyNote: <p data-testid="note" />,
    }),
  );
  expect(screen.queryByTestId('note') !== null).toBe(shown);
  expect(screen.queryByTestId('choices-note')?.textContent).toBe(shown ? 'wolf' : undefined);
  expect(screen.queryByTestId('matches-note')?.textContent).toBe(shown ? 'wolf' : undefined);
  expect(screen.queryByTestId('finish') !== null).toBe(shown);
});
