// #3174: matches on any stretch of holes, all read from ONE round card.
//
// Every test runs the same 18-hole score rows through the real scoring path
// (`buildModeResultFromData`), the way a derived match reads its host. The
// stroke index is the course's own, and nothing is spread out again for a
// shorter match (the owner, 21.12: «Handicapslagene ligger der de ligger på
// banens 18 hull»).
import { describe, expect, it } from 'vitest';
import {
  buildModeResultFromData,
  type GameForScoring,
  type GamePlayerRow,
} from './buildModeResultFromData';
import type { CourseHoleRow, ScoreRow } from '@/lib/supabase/queryFragments';
import type {
  BestBallResult,
  FourballMatchplayResult,
  GameMode,
  GameModeConfig,
  SinglesMatchplayResult,
} from './modes/types';

// Index 1 is hole 18, index 2 hole 17 … index 18 hole 1: a player who gets two
// strokes gets them on 18 and 17, and a match that spread them out again over
// its own holes would give them somewhere else.
const COURSE: CourseHoleRow[] = Array.from({ length: 18 }, (_, i) => ({
  hole_number: i + 1,
  par_mens: 4,
  par_ladies: 4,
  par_juniors: 4,
  stroke_index: 18 - i,
}));

const row = (userId: string, team: 1 | 2, courseHandicap = 0): GamePlayerRow => ({
  user_id: userId,
  team_number: team,
  flight_number: 1,
  course_handicap: courseHandicap,
  tee_gender: 'mens',
  withdrawn_at: null,
  users: { name: userId, nickname: null },
});

/** 18 scores from a list of 18, hole 1 first. */
const card = (userId: string, strokes: number[]): ScoreRow[] =>
  strokes.map((s, i) => ({ user_id: userId, hole_number: i + 1, strokes: s }));

const PAR = Array<number>(18).fill(4);
/** Par on every hole, except the ones named. */
const parBut = (changes: Record<number, number>) => PAR.map((p, i) => changes[i + 1] ?? p);

function play<R>(
  mode: GameMode,
  modeConfig: GameModeConfig,
  [from, to]: [number, number],
  players: GamePlayerRow[],
  scores: ScoreRow[],
): R {
  const game: GameForScoring = {
    id: 'match',
    game_mode: mode,
    mode_config: modeConfig,
    course_id: 'course',
    hole_from: from,
    hole_to: to,
    source_game_id: 'round-card',
  };
  return buildModeResultFromData(game, players, COURSE, scores) as R;
}

const SINGLES = { kind: 'singles_matchplay', team_size: 1, teams_count: 2 } as GameModeConfig;
const FOURBALL = {
  kind: 'fourball_matchplay',
  team_size: 2,
  teams_count: 2,
  allowance_pct: 100,
} as GameModeConfig;
const BEST_BALL = { kind: 'best_ball', team_size: 2, teams_count: 2 } as GameModeConfig;

const singles = (range: [number, number], players: GamePlayerRow[], scores: ScoreRow[]) =>
  play<SinglesMatchplayResult>('singles_matchplay', SINGLES, range, players, scores);

describe('a match on one hole', () => {
  it('goes to the one who won the hole on gross when nobody gets strokes', () => {
    const scores = [...card('a', parBut({ 5: 3 })), ...card('b', PAR)];
    const result = singles([5, 5], [row('a', 1), row('b', 2)], scores);
    expect(result.holes).toHaveLength(1);
    expect(result.result).toMatchObject({ winner: 'side1', formatted: '1up', remainingAtDecision: 0 });
  });

  it('counts the stroke the course index puts on that hole', () => {
    // b gets one stroke: index 1 is hole 18. Same gross → b wins hole 18.
    const scores = [...card('a', PAR), ...card('b', PAR)];
    const players = [row('a', 1), row('b', 2, 1)];
    expect(singles([18, 18], players, scores).result).toMatchObject({ winner: 'side2', formatted: '1up' });
    // Hole 1 has index 18: no stroke there, so the hole is shared.
    expect(singles([1, 1], players, scores).result).toMatchObject({ winner: 'tied', formatted: 'AS' });
  });

  it('has no result before the hole is played', () => {
    const scores = card('a', PAR);
    expect(singles([5, 5], [row('a', 1), row('b', 2)], scores).result).toBeNull();
  });
});

describe('the length of the match decides how it is won', () => {
  const players = [row('a', 1), row('b', 2)];

  it('three holes: 2&1 after two', () => {
    const scores = [...card('a', parBut({ 4: 3, 5: 3 })), ...card('b', PAR)];
    expect(singles([4, 6], players, scores).result).toMatchObject({
      winner: 'side1',
      formatted: '2&1',
      remainingAtDecision: 1,
    });
  });

  it('six holes: 4&2 after four', () => {
    const scores = [...card('a', parBut({ 7: 3, 8: 3, 9: 3, 10: 3 })), ...card('b', PAR)];
    expect(singles([7, 12], players, scores).result).toMatchObject({
      winner: 'side1',
      formatted: '4&2',
      remainingAtDecision: 2,
    });
  });

  it('six holes: decided on the last one, 1up', () => {
    const scores = [...card('a', parBut({ 7: 3, 8: 5, 12: 3 })), ...card('b', PAR)];
    expect(singles([7, 12], players, scores).result).toMatchObject({
      winner: 'side1',
      formatted: '1up',
      remainingAtDecision: 0,
    });
  });

  it('nine holes: 5&4 after five', () => {
    const scores = [...card('a', parBut({ 1: 3, 2: 3, 3: 3, 4: 3, 5: 3 })), ...card('b', PAR)];
    expect(singles([1, 9], players, scores).result).toMatchObject({ winner: 'side1', formatted: '5&4' });
  });

  it('18 holes: the same five holes do not decide the match', () => {
    const scores = [...card('a', parBut({ 1: 3, 2: 3, 3: 3, 4: 3, 5: 3 })), ...card('b', PAR)];
    expect(singles([1, 18], players, scores).result).toMatchObject({ winner: 'side1', formatted: '5&4' });
    expect(singles([1, 18], players, scores.filter((s) => s.hole_number <= 5)).result).toBeNull();
  });
});

describe('the strokes stay on the 18-hole index', () => {
  it('a player with two strokes gets both in 13-18, one in 13-17 and none in 1-6', () => {
    const scores = [...card('a', PAR), ...card('b', PAR)];
    const players = [row('a', 1), row('b', 2, 2)];
    const strokesOn = (range: [number, number]) =>
      singles(range, players, scores)
        .holes.filter((h) => h.side2Extra > 0)
        .map((h) => h.holeNumber);

    expect(strokesOn([1, 6])).toEqual([]);
    expect(strokesOn([13, 17])).toEqual([17]);
    expect(strokesOn([13, 18])).toEqual([17, 18]);
    expect(strokesOn([1, 18])).toEqual([17, 18]);
  });
});

describe('matches that overlap', () => {
  it('one over 18 holes and two over nine read the same strokes and get their own results', () => {
    // a wins 1-3, b wins 10-14: over 18 holes b is 2 up with one to play on 17.
    const scores = [
      ...card('a', parBut({ 1: 3, 2: 3, 3: 3 })),
      ...card('b', parBut({ 10: 3, 11: 3, 12: 3, 13: 3, 14: 3 })),
    ];
    const players = [row('a', 1), row('b', 2)];
    const before = JSON.stringify(scores);

    expect(singles([1, 9], players, scores).result).toMatchObject({ winner: 'side1', formatted: '3&2' });
    expect(singles([10, 18], players, scores).result).toMatchObject({ winner: 'side2', formatted: '5&4' });
    expect(singles([1, 18], players, scores).result).toMatchObject({ winner: 'side2', formatted: '2&1' });
    expect(JSON.stringify(scores)).toBe(before);
  });
});

describe('best ball: hole by hole or the sum of the strokes', () => {
  it('the two ways can give each their winner from the same strokes', () => {
    // Side 1 wins holes 1 and 2 by one stroke each, side 2 wins hole 3 by four.
    // Hole by hole: side 1 is 2 up with one to play. The sum: 12 against 10,
    // side 2.
    const scores = [
      ...card('a', parBut({ 1: 3, 2: 3, 3: 6 })),
      ...card('b', parBut({ 1: 5, 2: 5, 3: 6 })),
      ...card('c', parBut({ 1: 4, 2: 4, 3: 2 })),
      ...card('d', parBut({ 1: 5, 2: 5, 3: 6 })),
    ];
    const players = [row('a', 1), row('b', 1), row('c', 2), row('d', 2)];

    const holeByHole = play<FourballMatchplayResult>('fourball_matchplay', FOURBALL, [1, 3], players, scores);
    expect(holeByHole.result).toMatchObject({ winner: 'side1', formatted: '2&1' });

    const sum = play<BestBallResult>('best_ball', BEST_BALL, [1, 3], players, scores);
    expect(sum.teams.map((t) => [t.teamNumber, t.total, t.rank])).toEqual([
      [1, 12, 2],
      [2, 10, 1],
    ]);
  });
});
