import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import type { GameMode } from '@/lib/scoring/modes/types';
import { TeamFlightLine } from './TeamFlightLine';

/**
 * Type C (#3199): the row on the home page names the team and the flight the player
 * has, by the round page's rule. Without any of them there is no line at all.
 */
describe('TeamFlightLine', () => {
  it.each<[string, GameMode, number, string | null, number | null, number | null, string]>([
    // A cup stores flight 1 for every group, so its rows show the team only.
    ['a cup round, played in group 2', 'best_ball', 2, 'cup-1', 2, 1, 'Lag 2'],
    ['a cup round without a team yet', 'best_ball', 2, 'cup-1', null, null, ''],
    ['a round outside a cup', 'best_ball', 2, null, 2, 1, 'Lag 2 · Flight 1'],
    ['a scramble', 'texas_scramble', 4, null, 2, 2, 'Lag 2 · Flight 2'],
    // Added or signed up before the start: both numbers are empty until the round starts.
    ['a team round, neither set', 'best_ball', 2, null, null, null, ''],
    ['a team round, only the team set', 'best_ball', 2, null, 2, null, 'Lag 2'],
    ['a team round, only the flight set', 'best_ball', 2, null, null, 3, 'Flight 3'],
    ['pairs stableford', 'stableford', 2, null, 2, 2, 'Lag 2 · Flight 2'],
    ['stableford alone', 'stableford', 1, null, null, 3, 'Flight 3'],
    ['stroke play without a flight', 'solo_strokeplay', 1, null, null, null, ''],
    // The number is a seat or a slot here, not a team.
    ['a mini cup', 'mini_cup', 1, null, 3, 1, 'Flight 1'],
    ['Byttelag', 'mixed_round', 1, null, 3, 1, 'Flight 1'],
    ['Byttelag before anyone has a seat', 'mixed_round', 1, null, null, null, ''],
    ['Wolf', 'wolf', 1, null, 3, 3, ''],
    ['Round Robin', 'round_robin', 1, null, 3, 3, ''],
    // …and a side in a match.
    ['a match', 'singles_matchplay', 1, null, 2, 1, 'Side 2'],
    ['a match without a side yet', 'fourball_matchplay', 2, null, null, null, ''],
    ['a match with a stale side', 'singles_matchplay', 1, null, 3, 1, ''],
  ])('%s', (_label, game_mode, team_size, tournament_id, teamNumber, flightNumber, line) => {
    const { container } = render(
      <TeamFlightLine round={{ teamNumber, flightNumber, tournament_id, game_mode, mode_config: { team_size } }} />,
    );
    expect(container.textContent).toBe(line);
    expect(container.childElementCount).toBe(line ? 1 : 0);
  });
});
