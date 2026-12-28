import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

// Type C render-test (#2202): «Start runden nå» is offered to the organiser
// only while the game is scheduled. A draft never starts (#1062). #2269: a
// draft's «Rediger» resumes the wizard on «Klar?» (`?step=5`), like admin's.
// #2480: «Flytt runden» only on a scheduled game.

vi.mock('@/app/[locale]/admin/games/[id]/actions', () => ({
  startScheduledGameAction: vi.fn(),
}));

import { CreatorControls } from './CreatorControls';

const ALONE = { is_round_card: false, source_game_id: null };
const OPEN = { start: true, time: true, alone: null };

describe('CreatorControls', () => {
  it.each([
    ['scheduled', true, '/games/g1/rediger', '/games/g1/flytt'],
    ['draft', false, '/games/g1/rediger?step=5', null],
    ['active', false, null, null],
    ['finished', false, null, null],
  ] as const)(
    'status=%s → start button shown: %s, edit link %s, move link %s',
    (status, shown, editHref, moveHref) => {
      render(<CreatorControls gameId="g1" status={status} hasTeeOff game={ALONE} doors={OPEN} />);

      expect(screen.queryByTestId('start-scheduled-game') !== null).toBe(shown);
      expect(screen.queryByTestId('creator-edit-link')?.getAttribute('href') ?? null).toBe(editHref);
      expect(screen.queryByTestId('creator-move-link')?.getAttribute('href') ?? null).toBe(moveHref);
    },
  );

  it.each([
    [true, 'Flytt runden'],
    [false, 'Sett starttid'],
  ])('#3174: with a tee-off (%s) the same door is called «%s»', (hasTeeOff, label) => {
    render(<CreatorControls gameId="g1" status="scheduled" hasTeeOff={hasTeeOff} game={{ is_round_card: true, source_game_id: null }} doors={OPEN} />);
    expect(screen.getByTestId('creator-move-link')).toHaveAttribute('href', '/games/g1/flytt');
    expect(screen.getByTestId('creator-move-link')).toHaveTextContent(label);
  });

  it('#3174: a match that reads another round is not started, changed or cancelled on its own', () => {
    render(<CreatorControls gameId="g1" status="scheduled" hasTeeOff game={{ is_round_card: false, source_game_id: 'card-1' }} doors={{ ...OPEN, start: false }} />);
    expect(screen.queryByTestId('creator-edit-link')).toBeNull();
    expect(screen.queryByTestId('creator-delete-link')).toBeNull();
    expect(screen.queryByTestId('start-scheduled-game')).toBeNull();
    expect(screen.getByTestId('creator-move-link')).toBeInTheDocument();
  });

  it('#3174: a cup group\'s scorecard is moved here, but set up from the cup', () => {
    render(<CreatorControls gameId="g1" status="scheduled" hasTeeOff game={{ is_round_card: true, source_game_id: null }} doors={OPEN} />);
    expect(screen.queryByTestId('creator-edit-link')).toBeNull();
    expect(screen.getByTestId('creator-move-link')).toBeInTheDocument();
  });

  it.each([
    ['match_left_behind', false, 'Runden startet uten denne matchen. Du kan starte den her.'],
    ['match_left_behind', true, 'Runden startet uten denne matchen. Den kan ikke startes før det som står over, er ordnet.'],
    ['match_round_decided', false, 'Runden denne matchen hører til, ble avgjort da noen trakk seg. Du kan starte matchen her.'],
    ['match_round_decided', true, 'Runden denne matchen hører til, ble avgjort da noen trakk seg. Matchen kan ikke startes før det som står over, er ordnet.'],
  ] as const)('#3174: a match started without its round says why over the button: %s, blocked %s', (why, startBlocked, text) => {
    render(<CreatorControls gameId="g1" status="scheduled" hasTeeOff game={{ is_round_card: false, source_game_id: 'card-1' }} doors={{ ...OPEN, alone: { why } }} startBlocked={startBlocked} />);
    const button = screen.getByRole('button', { name: 'Start matchen nå' });
    expect(screen.getByText(text).compareDocumentPosition(button)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.queryByTestId('creator-delete-link')).toBeNull();
  });

  it.each([
    ['an ordinary round', { is_round_card: false, source_game_id: null }],
    ['the round of a cup group', { is_round_card: true, source_game_id: null }],
  ])('#3174: %s is still called a round', (_what, game) => {
    render(<CreatorControls gameId="g1" status="scheduled" hasTeeOff game={game} doors={OPEN} />);
    expect(screen.getByRole('button', { name: 'Start runden nå' })).toBeInTheDocument();
    expect(screen.queryByTestId('start-alone-why')).toBeNull();
  });

  it('#3174: no link to the start time where the move page refuses', () => {
    render(<CreatorControls gameId="g1" status="scheduled" hasTeeOff={false} game={{ is_round_card: true, source_game_id: null }} doors={{ ...OPEN, time: false }} />);
    expect(screen.queryByTestId('creator-move-link')).toBeNull();
    expect(screen.getByTestId('start-scheduled-game')).toBeInTheDocument();
  });
});
