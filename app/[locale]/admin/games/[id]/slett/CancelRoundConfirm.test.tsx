import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import no from '@/messages/no.json';

vi.mock('./actions', () => ({ deleteGame: vi.fn() }));

import { CancelRoundConfirm } from './CancelRoundConfirm';

const { cancel, home } = no.game;

async function show(teeOffAt: string | null, matchCount: number) {
  render(
    await CancelRoundConfirm({
      header: null, gameId: 'g1', teeOffAt, courseName: null, recipientNames: ['Kari Prøve'],
      errorCode: undefined, keepHref: '/games/g1', matchCount,
    }),
  );
}

// #3174. The delete itself is covered in actions.test.ts.
describe('«Avlys runden?»', () => {
  it.each([
    ['2027-01-04T08:00:00.000Z', cancel.moveQuestion, home.moveGameLink],
    [null, cancel.setTimeQuestion, home.setTeeOffLink],
  ])('tee-off %s: %s → %s', async (teeOffAt, question, link) => {
    await show(teeOffAt, 0);
    expect(screen.getByTestId('cancel-round-move')).toHaveAttribute('href', '/games/g1/flytt');
    expect(screen.getByTestId('cancel-round-move')).toHaveTextContent(link);
    expect(screen.getByText(new RegExp(question.replace('?', '\\?')))).toBeInTheDocument();
    expect(screen.queryByTestId('cancel-round-matches')).toBeNull();
  });

  it('says that the matches on the round are deleted too', async () => {
    await show(null, 2);
    expect(screen.getByTestId('cancel-round-matches')).toHaveTextContent('2 matcher');
  });
});
