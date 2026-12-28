// @vitest-environment node
// Type A: the holes of one match, from the engine's own line.
import { describe, expect, it } from 'vitest';
import { matchCard, type MatchHole } from './matchCard';
import { BALL_A, BALL_B, drawnBall, type DrawnBall } from './testing/drawnKnockout';

const ballB = (over?: DrawnBall) => {
  const { matches } = drawnBall(1, 2, BALL_B, over).result;
  return Object.fromEntries(matches.map((line) => [line.id, matchCard(line)]));
};
const at = (holes: MatchHole[], hole: number) => holes.find((h) => h.hole === hole);
const standings = (holes: MatchHole[]) => holes.map((h) => h.up);

describe('the card of a match', () => {
  it('has par, strokes, strokes received, the winner of the hole and the standing', () => {
    const { holes } = ballB().sf1;
    expect(holes.map((h) => h.hole)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(at(holes, 1)).toEqual({ hole: 1, par: [4, 4], strokes: [4, 4], gets: [0, 0], won: null, up: 0 });
    expect(at(holes, 2)).toEqual({ hole: 2, par: [5, 5], strokes: [5, 5], gets: [0, 1], won: 1, up: -1 });
    expect(at(holes, 3)).toEqual({ hole: 3, par: [3, 3], strokes: [4, 5], gets: [0, 0], won: 0, up: 0 });
  });

  it('won before the last hole: the holes after it keep strokes, and have no winner and no standing', () => {
    const { decidedOn, holes } = ballB().sf1;
    expect(decidedOn).toBe(8);
    expect(standings(holes)).toEqual([0, -1, 0, -1, 0, 1, 1, 2, null]);
    expect(at(holes, 9)).toEqual({ hole: 9, par: [4, 4], strokes: [5, 3], gets: [0, 0], won: null, up: null });
  });

  it('on holes 10–18 it is the number of the hole, also with a hole nobody entered before it', () => {
    // Bo wins every hole from 10, so it is over after five. Hole 12 has no score.
    const cards = { Anna: Array(18).fill(9), Dina: Array(18).fill(8), Bo: Array(18).fill(3), Cato: Array(18).fill(4) };
    const final = (lacks?: DrawnBall['lacks']) => matchCard(drawnBall(1, 1, BALL_A, { cards, lacks }).result.matches[2]);
    expect(final().decidedOn).toBe(14);
    const { decidedOn, holes } = final({ Bo: [12] });
    expect(decidedOn).toBe(15);
    expect(at(holes, 12)).toMatchObject({ won: null, up: null });
    expect(at(holes, 13)?.up).toBe(-3);
    expect(standings(holes).slice(6)).toEqual([null, null, null]);
  });

  it('won on the last hole and level: every hole counts', () => {
    const { result } = drawnBall(2, 1, ['Anna', 'Eva', 'Bo', 'Finn']);
    const { decidedOn, holes } = matchCard(result.matches.find((m) => m.id === 'final')!);
    expect(decidedOn).toBeNull();
    expect(holes).toHaveLength(18);
    expect(standings(holes)).toEqual([-1, 0, 0, 0, -1, -1, -1, 0, 0, -1, -2, -1, 0, -1, -1, -1, 0, 0]);
  });

  it('a hole not played has the strokes the player gets there', () => {
    const { holes } = ballB({ through: 5 }).sf2;
    expect(at(holes, 7)).toEqual({ hole: 7, par: [5, 5], strokes: [null, null], gets: [0, 1], won: null, up: null });
  });

  it('two strokes on a hole, and a par each', () => {
    const { holes } = ballB({ handicaps: { Hanne: 30 }, women: ['Hanne'] }).sf1;
    expect(at(holes, 4)?.gets).toEqual([0, 2]);
    expect(at(holes, 2)?.par).toEqual([5, 4]);
  });

  it('a match without both players has no holes', () => {
    expect(ballB({ through: 5 }).final).toEqual({ decidedOn: null, holes: [] });
  });
});
