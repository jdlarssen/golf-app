import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../EndGameButton', () => ({ EndGameButton: () => <button data-testid="finish" /> }));
// Reads the database (`MissingChoicesNote.test.tsx`).
vi.mock('@/components/games/MissingChoicesNote', () => ({
  MissingChoicesNote: ({ gameMode }: { gameMode: string }) => <i data-testid="choices-note">{gameMode}</i>,
}));

import { EndGameBar } from './EndGameBar';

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
  expect(screen.queryByTestId('finish') !== null).toBe(shown);
});
