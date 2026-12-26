import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FlightRow } from './FlightRow';

/** Type C (#3199): the round page never says «Flight 1» about a group in a cup. */
describe('FlightRow', () => {
  it.each<[string, { tournament_id: string | null; is_round_card: boolean }, string | undefined]>([
    ['the round card of a group in a cup', { tournament_id: 'cup-1', is_round_card: true }, undefined],
    ['a best ball match in a cup', { tournament_id: 'cup-1', is_round_card: false }, undefined],
    ['a round card whose cup is deleted', { tournament_id: null, is_round_card: true }, undefined],
    ['best ball outside a cup', { tournament_id: null, is_round_card: false }, 'Flight 1'],
  ])('%s', (_label, game, text) => {
    render(<dl><FlightRow game={game} flightNumber={1} /></dl>);
    expect(screen.queryByTestId('game-home-flight-value')?.textContent).toBe(text);
  });
});
