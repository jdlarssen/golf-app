import { describe, expect, it } from 'vitest';
import { offersRematch } from './rematch';

const round = { status: 'finished', tournament_id: null, league_round_id: null, game_mode: 'stableford' };

// «Revansje?» and «Som sist» open the web wizard with the round filled in (#1007, #2446).
describe('offersRematch', () => {
  it.each([
    ['a finished round of its own', {}, true],
    ['a round that is not finished', { status: 'active' }, false],
    ['a cup match', { tournament_id: 'cup-1' }, false],
    ['a league round', { league_round_id: 'league-1' }, false],
    // #3199, #3209: the web wizard cannot set them up.
    ['a minicup, set up in the app', { game_mode: 'mini_cup' }, false],
    ['a round with new teams, set up in the app', { game_mode: 'mixed_round' }, false],
  ])('%s: %s', (_name, over, expected) => {
    expect(offersRematch({ ...round, ...over })).toBe(expected);
  });
});
