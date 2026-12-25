import { describe, expect, it } from 'vitest';
import { isGroupScorecard } from './groupScorecard';

const PLAIN = { kind: 'solo_strokeplay', team_size: 1 };
const TEAM_BALL = { kind: 'solo_strokeplay', team_size: 1, team_ball: [{ from: 1, to: 6, format: 'foursomes_matchplay' }] };

describe('isGroupScorecard (#3174)', () => {
  it.each([
    ['a round card', { is_round_card: true, mode_config: PLAIN }, true],
    ['a team-ball card whose cup is deleted: 0274 clears the flag', { is_round_card: false, mode_config: TEAM_BALL }, true],
    ['an ordinary stroke play', { is_round_card: false, mode_config: PLAIN }, false],
    ['a caller that did not read the flag', { mode_config: PLAIN }, false],
  ])('%s', (_name, game, expected) => {
    expect(isGroupScorecard({ game_mode: 'solo_strokeplay', ...game })).toBe(expected);
  });
});
