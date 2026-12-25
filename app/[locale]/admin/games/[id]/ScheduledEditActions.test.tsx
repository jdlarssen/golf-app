import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import no from '@/messages/no.json';
import { ScheduledEditActions } from './ScheduledEditActions';

const { errors, cta } = no.admin.game;
const TEE_OFF = '2027-01-04T08:00:00.000Z';

async function show(links: { is_round_card?: boolean; source_game_id?: string | null; scheduled_tee_off_at?: null }, errorCode?: string, canSetTime = true) {
  render(
    await ScheduledEditActions({
      gameId: 'g1',
      game: { scheduled_tee_off_at: TEE_OFF, ...links },
      startsByItself: true,
      errorCode,
      canSetTime,
    }),
  );
}

// #3174: a cup group's scorecard and its matches are set up from the cup.
describe('the edit card of a scheduled game', () => {
  it('an ordinary game is edited here', async () => {
    await show({});
    expect(screen.getByRole('link', { name: cta.scheduledEditButton })).toHaveAttribute('href', '/admin/games/g1/edit');
    expect(screen.getByText(cta.scheduledEditBodyAutoStart)).toBeInTheDocument();
  });

  it.each([
    ['round_card_locked', { is_round_card: true }],
    ['derived_match_locked', { source_game_id: 'card-1' }],
  ] as const)('%s: no edit link, the reason once, and the way to move it', async (code, links) => {
    await show(links);
    expect(screen.queryByRole('link', { name: cta.scheduledEditButton })).toBeNull();
    expect(screen.getByText(errors[code])).toBeInTheDocument();
    expect(screen.getByTestId('admin-move-link')).toHaveAttribute('href', '/games/g1/flytt');
  });

  it('without a stored time the same door sets the first one', async () => {
    await show({ is_round_card: true, scheduled_tee_off_at: null });
    expect(screen.getByTestId('admin-move-link')).toHaveAttribute('href', '/games/g1/flytt');
    expect(screen.getByTestId('admin-move-link')).toHaveTextContent('Sett starttid');
  });

  it('no link to the start time where the move page refuses', async () => {
    await show({ is_round_card: true, scheduled_tee_off_at: null }, undefined, false);
    expect(screen.queryByTestId('admin-move-link')).toBeNull();
    expect(screen.getByText(errors.round_card_locked)).toBeInTheDocument();
  });

  it('the banner on top has just said it: not said again', async () => {
    await show({ is_round_card: true }, 'round_card_locked');
    expect(screen.queryByText(errors.round_card_locked)).toBeNull();
    expect(screen.getByTestId('admin-move-link')).toBeInTheDocument();
  });
});
