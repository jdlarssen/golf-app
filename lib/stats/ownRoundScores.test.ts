import { describe, it, expect } from 'vitest';
import { cardModeOf, type GameMode } from '@/lib/scoring/modes/types';
import { hasOwnRoundTotal, isTeamBallRound, ownRoundScores } from './ownRoundScores';

const rows = [
  { hole_number: 1, strokes: 4 },
  { hole_number: 2, strokes: 5 },
];

describe('ownRoundScores', () => {
  it.each<GameMode>([
    'texas_scramble',
    'ambrose',
    'florida_scramble',
    'foursomes_matchplay',
    'greensome_matchplay',
    'chapman_matchplay',
    'gruesome_matchplay',
    'patsome',
  ])('gives no own strokes when the team shares one ball (%s)', (mode) => {
    expect(isTeamBallRound(mode)).toBe(true);
    expect(hasOwnRoundTotal(mode)).toBe(false);
    expect(ownRoundScores(mode, rows, (r) => r.hole_number)).toEqual([]);
  });

  it.each<GameMode>([
    'solo_strokeplay',
    'stableford',
    'best_ball',
    'shamble',
    'singles_matchplay',
    'fourball_matchplay',
    'wolf',
  ])('keeps the rows when every player plays their own ball (%s)', (mode) => {
    expect(isTeamBallRound(mode)).toBe(false);
    expect(hasOwnRoundTotal(mode)).toBe(true);
    expect(ownRoundScores(mode, rows, (r) => r.hole_number)).toBe(rows);
  });

  it('a round card keeps the own-ball holes only (#3174)', () => {
    const card = (from: number, to: number) =>
      cardModeOf('solo_strokeplay', {
        kind: 'solo_strokeplay',
        team_size: 1,
        team_ball: [{ from, to, format: 'foursomes_matchplay' }],
      });
    // One shared hole is enough: the sum of the rest is not a round score.
    expect(hasOwnRoundTotal(card(1, 1))).toBe(false);
    expect(isTeamBallRound(card(1, 1))).toBe(false);
    expect(ownRoundScores(card(1, 1), rows, (r) => r.hole_number)).toEqual([rows[1]]);
    expect(isTeamBallRound(card(1, 18))).toBe(true);
    expect(ownRoundScores(card(1, 18), rows, (r) => r.hole_number)).toEqual([]);
  });
});
