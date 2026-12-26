import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import no from '@/messages/no.json';
import { ScheduledEditActions } from './ScheduledEditActions';

const { errors, cta } = no.admin.game;
const TEE_OFF = '2027-01-04T08:00:00.000Z';

async function show(links: { is_round_card?: boolean; source_game_id?: string | null; scheduled_tee_off_at?: null }, errorCode?: string, canSetTime = true, now: Partial<Pick<Parameters<typeof ScheduledEditActions>[0], 'blockReason' | 'leftBehind' | 'roundDecided' | 'hasMatches'>> = {}) {
  render(
    await ScheduledEditActions({
      gameId: 'g1',
      game: { scheduled_tee_off_at: TEE_OFF, ...links },
      startsByItself: true,
      blockReason: now.blockReason,
      leftBehind: now.leftBehind ?? false,
      roundDecided: now.roundDecided ?? false,
      hasMatches: now.hasMatches ?? false,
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

  // What stands there is about this very game, and promises no start that will
  // not come.
  it.each([
    ['a match its round started without', { source_game_id: 'card-1' }, { leftBehind: true }, 'match_left_behind'],
    ['the same match, short of a player', { source_game_id: 'card-1' }, { leftBehind: true, blockReason: 'incomplete_sides' }, 'match_left_behind_blocked'],
    ['the same match, decided by a withdrawal', { source_game_id: 'card-1' }, { leftBehind: true, blockReason: 'decided_by_withdrawal' }, 'decided_by_withdrawal'],
    ['the same match, waiting for a choice about the partner', { source_game_id: 'card-1' }, { leftBehind: true, blockReason: 'play_on_pending' }, 'play_on_pending'],
    ['a match whose round a withdrawal decided', { source_game_id: 'card-1' }, { roundDecided: true }, 'match_round_decided'],
    ['the same match, short of a player too', { source_game_id: 'card-1' }, { roundDecided: true, blockReason: 'incomplete_sides' }, 'match_round_decided_blocked'],
    ['the same match, in a finished cup', { source_game_id: 'card-1' }, { leftBehind: true, blockReason: 'cup_finished' }, 'finished_cup_time'],
    ['a match that waits for its round', { source_game_id: 'card-1' }, { blockReason: 'waits_for_round' }, 'derived_match_locked'],
    ['the scorecard, in a finished cup', { is_round_card: true }, { hasMatches: true, blockReason: 'cup_finished' }, 'finished_cup_time'],
    ['a round with matches on it', {}, { hasMatches: true }, 'bundle_host_locked'],
  ] as const)('%s: %s', async (_what, links, now, key) => {
    await show(links, undefined, true, now);
    expect(screen.getByText(errors[key])).toBeInTheDocument();
    expect(screen.queryByText(cta.scheduledEditBodyAutoStart)).toBeNull();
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
