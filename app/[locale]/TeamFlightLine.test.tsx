import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { TeamFlightLine } from './TeamFlightLine';

/** Type C (#3199): a cup stores flight 1 for every group, so its rows show the team only. */
describe('TeamFlightLine', () => {
  it.each<[string, string | null, number, string]>([
    ['a cup round, played in group 2', 'cup-1', 1, 'Lag 2'],
    ['a round outside a cup', null, 1, 'Lag 2 · Flight 1'],
    ['a round in several flights', null, 3, 'Lag 2 · Flight 3'],
  ])('%s', (_label, tournament_id, flightNumber, line) => {
    const { container } = render(<TeamFlightLine round={{ teamNumber: 2, flightNumber, tournament_id }} />);
    expect(container.textContent).toBe(line);
  });
});
