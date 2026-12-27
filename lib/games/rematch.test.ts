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
    // #3199: the web wizard cannot set up a minicup.
    ['a format that is set up in the app', { game_mode: 'mini_cup' }, false],
  ])('%s: %s', (_name, over, expected) => {
    expect(offersRematch({ ...round, ...over })).toBe(expected);
  });
});
