import { describe, expect, it } from 'vitest';
import { mateScoringHole, openMates, type MatePlayer } from './mateScoringHole';

const AT = '2026-12-26T10:00:00.000Z';
const player = (user_id: string, over: Partial<MatePlayer> = {}): MatePlayer => ({
  user_id,
  flight_number: 1,
  team_number: null,
  withdrawn_at: null,
  submitted_at: null,
  ...over,
});
const me = player('me', { withdrawn_at: AT });
const rows = (userId: string, holes: number[]) => holes.map((holeNumber) => ({ userId, holeNumber }));
const holes = [1, 2, 3, 4, 5, 6, 7, 8, 9];

describe('openMates', () => {
  it('only the ones in my group who still play and have not delivered', () => {
    const others = [
      player('a'),
      player('b', { submitted_at: AT }),
      player('c', { withdrawn_at: AT }),
      ...['d', 'e', 'f', 'g'].map((id) => player(id, { flight_number: 2 })),
    ];
    expect(openMates('stableford', [me, ...others], me).map((p) => p.user_id)).toEqual(['a']);
  });

  it('nobody left to keep score for', () => {
    expect(openMates('stableford', [me, player('b', { submitted_at: AT })], me)).toEqual([]);
  });

  it('I delivered before I withdrew: the one who has delivered keeps no more score', () => {
    expect(openMates('stableford', [me, player('a')], { ...me, submitted_at: AT })).toEqual([]);
  });
});

describe('mateScoringHole', () => {
  const a = player('a');
  const b = player('b');
  const base = { mates: [a, b], players: [me, a, b], cardMode: 'stableford' as const, holes };

  it('the first hole where one of them has no stroke', () => {
    expect(mateScoringHole({ ...base, rows: [...rows('a', [1, 2, 3, 4]), ...rows('b', [1, 2])] })).toBe(3);
    // My own strokes say nothing about theirs.
    expect(mateScoringHole({ ...base, rows: rows('me', [1, 2, 3]) })).toBe(1);
  });

  it('best ball: my own strokes are not my teammate’s', () => {
    const withdrawn = player('me', { team_number: 1, withdrawn_at: AT });
    const mate = player('b', { team_number: 1 });
    expect(
      mateScoringHole({
        mates: [mate],
        players: [withdrawn, mate],
        cardMode: 'best_ball',
        rows: [...rows('me', holes), ...rows('b', [1, 2, 3, 4, 5, 6, 8, 9])],
        holes,
      }),
    ).toBe(7);
  });

  it('a round card: on an own-ball hole my teammate’s stroke is not the row owner’s', () => {
    const owner = player('a', { team_number: 1 });
    const mate = player('b', { team_number: 1 });
    expect(
      mateScoringHole({
        mates: [owner, mate],
        players: [me, owner, mate],
        cardMode: { mode: 'solo_strokeplay', teamBall: [{ from: 10, to: 18, format: 'greensome_matchplay' }] },
        rows: [...rows('a', [1, 2]), ...rows('b', [1, 2, 3])],
        holes: Array.from({ length: 18 }, (_, i) => i + 1),
      }),
    ).toBe(3);
  });

  it('the first hole when every hole is filled', () => {
    expect(mateScoringHole({ ...base, rows: [...rows('a', holes), ...rows('b', holes)] })).toBe(1);
  });

  it('a shotgun group goes on from where it started', () => {
    const mates = [a];
    expect(mateScoringHole({ ...base, mates, rows: rows('a', [5, 6, 7]), startType: 'shotgun' })).toBe(8);
  });

  it('a shared ball: the strokes I entered as the team’s row owner count for my teammate', () => {
    const captain = player('a', { team_number: 1, withdrawn_at: AT });
    const mate = player('b', { team_number: 1 });
    expect(
      mateScoringHole({
        mates: [mate],
        players: [captain, mate],
        cardMode: 'texas_scramble',
        rows: [...rows('a', [1, 2]), ...rows('b', [3])],
        holes,
      }),
    ).toBe(4);
  });
});
