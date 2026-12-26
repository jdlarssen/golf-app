import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { GameMode } from '@/lib/scoring/modes/types';
import { SubmitInfoLine } from './SubmitInfoLine';

/**
 * Type C (#3199): the line shows a team only to a player who has one, and a
 * flight only when it is a group on the course.
 */
describe('SubmitInfoLine', () => {
  it.each<[string, GameMode, { team_size?: number; card?: boolean; cup?: boolean }, number | null, number | null, string]>([
    ['a minicup, where the number is a seat', 'mini_cup', { team_size: 1 }, 3, 1, 'Flight 1 · CH 18'],
    ['Byttelag, the same (#3209)', 'mixed_round', { team_size: 1 }, 3, 1, 'Flight 1 · CH 18'],
    ['Wolf, where both numbers are a slot', 'wolf', {}, 3, 3, 'CH 18'],
    ['Round Robin, the same', 'round_robin', { team_size: 1 }, 3, 3, 'CH 18'],
    ['stroke play in two flights', 'solo_strokeplay', {}, null, 2, 'Flight 2 · CH 18'],
    // A cup stores flight 1 for every group.
    ['the round card of group 2 in a cup', 'solo_strokeplay', { card: true, cup: true }, 1, 1, 'Lag 1 · CH 18'],
    ['a best ball match in a cup', 'best_ball', { team_size: 2, cup: true }, 2, 1, 'Lag 2 · CH 18'],
    ['singles matchplay, one on each side', 'singles_matchplay', { team_size: 1 }, 2, 2, 'CH 18'],
    ['a singles match in a cup, where both play in flight 1', 'singles_matchplay', { team_size: 1, cup: true }, 2, 1, 'CH 18'],
    ['fourball matchplay', 'fourball_matchplay', { team_size: 2 }, 2, 2, 'Lag 2 · CH 18'],
    ['best ball, two pairs in a flight', 'best_ball', { team_size: 2 }, 3, 2, 'Lag 3 · Flight 2 · CH 18'],
    ['a scramble, where the flight is the team', 'texas_scramble', { team_size: 4 }, 2, 2, 'Lag 2 · CH 18'],
    ['stableford alone', 'stableford', { team_size: 1 }, null, null, 'Individuell stableford · CH 18'],
    ['stableford in pairs', 'stableford', { team_size: 2 }, 2, 2, 'Lag 2 · CH 18'],
  ])('%s', (_label, game_mode, { card, cup, ...mode_config }, team, flight, line) => {
    render(
      <SubmitInfoLine
        game={{ game_mode, mode_config, is_round_card: card, tournament_id: cup ? 'cup-1' : null }}
        teamNumber={team}
        flightNumber={flight}
        handicap="18"
      />,
    );
    expect(screen.getByTestId('submit-info-line').textContent).toBe(line);
  });
});
