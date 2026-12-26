import { describe, expect, it } from 'vitest';
import { stepFourPlayers } from './stepFourPlayers';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);
const teamsOf = (sizes: number[]) => {
  const map: Record<string, number> = {};
  let i = 1;
  sizes.forEach((size, t) => {
    for (let k = 0; k < size; k++) map[`p${i++}`] = t + 1;
  });
  return map;
};
const run = (gameMode: Parameters<typeof stepFourPlayers>[0]['gameMode'], teamSize: number, n: number, teams = {}, flights = {}) =>
  stepFourPlayers({ gameMode, teamSize, shambleCount: 2, selectedPlayerIds: ids(n), teamByPlayer: teams, flightByPlayer: flights });

describe('stepFourPlayers (#3097: the web\'s step-4 rule, one home)', () => {
  it('best ball: count, odd, pairs, then flights', () => {
    expect(run('best_ball', 2, 1).missing).toEqual({ key: 'bestBallMin' });
    expect(run('best_ball', 2, 3).missing).toEqual({ key: 'bestBallOdd' });
    expect(run('best_ball', 2, 4).missing).toEqual({ key: 'bestBallAssign' });
    expect(run('best_ball', 2, 4, teamsOf([2, 2])).missing).toEqual({ key: 'flightAssign' });
    const done = run('best_ball', 2, 4, teamsOf([2, 2]), { p1: 1, p2: 1, p3: 1, p4: 1 });
    expect(done).toEqual({ valid: true, missing: null });
  });

  it('scramble: the count, the split (one short allowed), then the teams', () => {
    expect(run('texas_scramble', 4, 3).missing).toEqual({ key: 'minCountPlayers', values: { count: 4 } });
    expect(run('texas_scramble', 4, 9).missing).toEqual({ key: 'teamOdd4Short' });
    expect(run('texas_scramble', 4, 11).missing).toEqual({ key: 'teamAssign4' });
    expect(run('texas_scramble', 4, 11, teamsOf([4, 4, 3]))).toEqual({ valid: true, missing: null });
  });

  it('singles, team matchplay, the fixed counts and solo', () => {
    expect(run('singles_matchplay', 1, 2).missing).toEqual({ key: 'onePerSide' });
    expect(run('singles_matchplay', 1, 2, { p1: 1, p2: 2 }).valid).toBe(true);
    expect(run('greensome_matchplay', 2, 3).missing).toEqual({ key: 'teamMatchplayUnderMin', values: { remaining: 1 } });
    expect(run('wolf', 1, 2).missing).toEqual({ key: 'wolfUnderMin', values: { remaining: 1 } });
    expect(run('wolf', 1, 6).missing).toEqual({ key: 'wolfTooMany' });
    expect(run('mini_cup', 1, 3).missing).toEqual({ key: 'rrUnderMin', values: { remaining: 1 } });
    expect(run('mini_cup', 1, 4)).toEqual({ valid: true, missing: null });
    expect(run('mini_cup', 1, 5).missing).toEqual({ key: 'miniCupTooMany' });
    expect(run('mixed_round', 1, 3).missing).toEqual({ key: 'rrUnderMin', values: { remaining: 1 } });
    expect(run('mixed_round', 1, 4)).toEqual({ valid: true, missing: null });
    expect(run('mixed_round', 1, 5).missing).toEqual({ key: 'mixedRoundTooMany' });
    expect(run('skins', 1, 1).missing).toEqual({ key: 'nassauMin', values: { remaining: 1 } });
    expect(run('stableford', 1, 0)).toEqual({ valid: false, missing: { key: 'soloMin' } });
    expect(run('stableford', 1, 3)).toEqual({ valid: true, missing: null });
  });
});
