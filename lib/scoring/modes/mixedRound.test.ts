// Type A tests for the round with new teams along the way (#3209). The first
// block is the worked example in the contract; its numbers are the answer key.
//
// Four players on seats 1–4: Selma, Aksel, Tuva and Even. A card has one line
// per hole, the gross scores in seat order.

import { describe, expect, it } from 'vitest';
import {
  buildMixedRoundConfig,
  MIXED_ROUND_READY_SETUPS,
  type MixedRoundConfig,
  type MixedRoundPart,
} from '@/lib/games/mixedRound';
import { computeMixedRound, mixedRoundStrokesOnHole, type MixedRoundResult } from './mixedRound';
import type { ScoringHole, ScoringPlayer } from './types';

const NAMES = ['selma', 'aksel', 'tuva', 'even'] as const;

const PLAYERS: ScoringPlayer[] = NAMES.map((userId, i) => ({
  userId,
  teamNumber: i + 1,
  flightNumber: 1,
  courseHandicap: 0,
}));

const HOLES: ScoringHole[] = Array.from({ length: 18 }, (_, i) => ({
  number: i + 1,
  par: 4,
  strokeIndex: i + 1,
}));

type Line = (number | null)[];
type Card = Record<number, Line>;

/** The hole goes to these seats: they have 3, the others 4. */
const won = (...seats: number[]): Line => [1, 2, 3, 4].map((seat) => (seats.includes(seat) ? 3 : 4));
const LEVEL: Line = [4, 4, 4, 4];

const bestBall = (from: number, to: number, fields: object = {}) =>
  ({ from, to, game: 'best_ball', pairing: '12-34', per: 'hole', points: 1, ...fields }) as MixedRoundPart;
const singles = (from: number, to: number, fields: object = {}) =>
  ({ from, to, game: 'singles', pairing: '12-34', per: 'hole', tie: 'none', points: 1, ...fields }) as MixedRoundPart;
const all = (from: number, to: number, fields: object = {}) =>
  ({ from, to, game: 'all', per: 'hole', tie: 'none', points: 1, ...fields }) as MixedRoundPart;

/** A round with one part to look at. The holes around it are best ball, and nobody has played them. */
function around(part: MixedRoundPart): MixedRoundPart[] {
  return [
    ...(part.from > 1 ? [bestBall(1, part.from - 1)] : []),
    part,
    ...(part.to < 18 ? [bestBall(part.to + 1, 18)] : []),
  ];
}

interface Given {
  withdrawn?: string[];
  config?: Partial<MixedRoundConfig>;
  players?: ScoringPlayer[];
  holes?: ScoringHole[];
}

function play(parts: MixedRoundPart[], card: Card, given: Given = {}): MixedRoundResult {
  return computeMixedRound(buildMixedRoundConfig({ parts, ...given.config }), {
    players: given.players ?? PLAYERS,
    holes: given.holes ?? HOLES,
    scores: Object.entries(card).flatMap(([hole, line]) =>
      line.map((gross, i) => ({ userId: NAMES[i], holeNumber: Number(hole), gross })),
    ),
    withdrawnUserIds: given.withdrawn ?? [],
  });
}

/** The points in seat order. */
const pointsOf = ({ players }: MixedRoundResult) =>
  NAMES.map((name) => players.find((p) => p.userId === name)?.points);

const holeOf = (result: MixedRoundResult, holeNumber: number) =>
  result.holes.find((h) => h.holeNumber === holeNumber)!;

const upTo = (card: Card, last: number): Card =>
  Object.fromEntries(Object.entries(card).filter(([hole]) => Number(hole) <= last));

const STOP = { config: { withdrawal: 'stop' } } as const;
const PLAY_ON = { config: { withdrawal: 'play_on' } } as const;

/** 9 + 9 with best ball in both parts: 1+2 against 3+4, then 1+3 against 2+4. */
const NINE_NINE = [bestBall(1, 9), bestBall(10, 18, { pairing: '13-24' })];
const NINE_NINE_SUM = [
  bestBall(1, 9, { per: 'part' }),
  bestBall(10, 18, { pairing: '13-24', per: 'part' }),
];
const EXAMPLE: Card = {
  1: won(1, 2),
  2: LEVEL,
  3: won(3, 4),
  4: won(1, 2),
  5: LEVEL,
  6: won(3, 4),
  7: won(1, 2),
  8: won(1, 2),
  9: LEVEL,
  10: won(1, 3),
  11: won(2, 4),
  12: won(1, 3),
  13: LEVEL,
  14: won(2, 4),
  15: won(1, 3),
  16: won(2, 4),
  17: won(1, 3),
  18: LEVEL,
};

describe('the worked example', () => {
  it.each<[string, MixedRoundPart[], number, number[]]>([
    ['points on every hole, after 12', NINE_NINE, 12, [6, 5, 4, 3]],
    ['points on every hole, the end', NINE_NINE, 18, [8, 7, 6, 5]],
    ['one sum per part, after 12', NINE_NINE_SUM, 12, [1, 1, 0, 0]],
    ['one sum per part, the end', NINE_NINE_SUM, 18, [2, 1, 1, 0]],
  ])('%s', (_name, parts, last, points) => {
    const result = play(parts, upTo(EXAMPLE, last));
    expect(pointsOf(result)).toStrictEqual(points);
    expect(result.holesCounted).toBe(last);
  });

  it.each([
    ['part 1 after 7', 7, 0, { decided: false, openHoles: 2 }],
    ['part 1 after 8: 4–2 with one hole left', 8, 0, { decided: true, openHoles: 1 }],
    ['part 2 after 17: 4–3 with one hole left', 17, 1, { decided: false, openHoles: 1 }],
    ['part 2 after 18', 18, 1, { decided: true, openHoles: 0 }],
  ])('%s', (_name, last, part, expected) => {
    const result = play(NINE_NINE_SUM, upTo(EXAMPLE, last));
    expect(result.parts[part].matches).toHaveLength(1);
    expect(result.parts[part].matches[0]).toMatchObject(expected);
  });

  it('gives the places from the points', () => {
    const { players } = play(NINE_NINE, EXAMPLE);
    expect(players).toStrictEqual([
      { userId: 'selma', seat: 1, points: 8, rank: 1, tiedWith: [], withdrawn: false },
      { userId: 'aksel', seat: 2, points: 7, rank: 2, tiedWith: [], withdrawn: false },
      { userId: 'tuva', seat: 3, points: 6, rank: 3, tiedWith: [], withdrawn: false },
      { userId: 'even', seat: 4, points: 5, rank: 4, tiedWith: [], withdrawn: false },
    ]);
  });

  it('says what each hole and each part gave', () => {
    const result = play(NINE_NINE, EXAMPLE);
    expect(holeOf(result, 11)).toMatchObject({
      partIndex: 1,
      game: 'best_ball',
      ownPoints: 1,
      carriedPoints: 0,
      matches: [{ sides: [['selma', 'tuva'], ['aksel', 'even']], contest: { status: 'won', side: 1 } }],
      points: { selma: 0, aksel: 1, tuva: 0, even: 1 },
    });
    expect(result.parts.map((p) => p.points)).toStrictEqual([
      { selma: 4, aksel: 4, tuva: 2, even: 2 },
      { selma: 4, aksel: 3, tuva: 4, even: 3 },
    ]);
  });

  it('a hole in a part with one sum gives nothing by itself', () => {
    const result = play(NINE_NINE_SUM, EXAMPLE);
    expect(holeOf(result, 1)).toMatchObject({
      ownPoints: 0,
      points: { selma: 0, aksel: 0, tuva: 0, even: 0 },
    });
    expect(result.parts[0].points).toStrictEqual({ selma: 1, aksel: 1, tuva: 0, even: 0 });
  });
});

describe('the ready setup 3 × 6', () => {
  it('gives the points of each part to the right players', () => {
    const { parts } = MIXED_ROUND_READY_SETUPS.three_by_six;
    const result = play(parts, {
      // Best ball, 1+2 against 3+4
      1: won(1, 2),
      2: won(3),
      3: LEVEL,
      // All against all: two on the lowest is level
      4: won(3),
      5: won(1, 2),
      6: won(4),
      // Best ball, 1+3 against 2+4
      7: won(1, 3),
      8: won(2),
      9: LEVEL,
      // Singles, 1 against 4 and 2 against 3
      10: won(1, 3),
      11: won(2),
      12: won(4),
      // Best ball, 1+4 against 2+3
      13: won(4),
      14: won(2, 3),
      15: won(1),
      // All against all
      16: won(2),
      17: LEVEL,
      18: won(1),
    });
    expect(result.parts.map((part) => NAMES.map((name) => part.points[name]))).toStrictEqual([
      [1, 1, 1, 1],
      [0, 0, 1, 1],
      [1, 1, 1, 1],
      [1, 1, 1, 1],
      [2, 1, 1, 2],
      [1, 1, 0, 0],
    ]);
    expect(pointsOf(result)).toStrictEqual([6, 5, 5, 6]);
    expect(result.holesCounted).toBe(18);
  });
});

describe('places', () => {
  it('equal points share the place, and the next place is skipped', () => {
    const { players } = play(NINE_NINE, { 1: won(1, 2) });
    expect(players.map((p) => [p.userId, p.rank, p.tiedWith])).toStrictEqual([
      ['selma', 1, ['aksel']],
      ['aksel', 1, ['selma']],
      ['tuva', 3, ['even']],
      ['even', 3, ['tuva']],
    ]);
  });

  it('lost holes do not separate equal points', () => {
    // Selma and Aksel win one hole each; Aksel loses more of the others.
    const { players } = play(around(all(1, 4)), {
      1: won(1),
      2: won(2),
      3: [3, 4, 3, 4],
      4: [3, 4, 4, 3],
    });
    expect(players.slice(0, 2).map((p) => p.rank)).toStrictEqual([1, 1]);
  });
});

describe('when a hole counts', () => {
  it('best ball: one score per team is enough, and a better one later moves the hole', () => {
    const parts = around(bestBall(1, 9));
    expect(pointsOf(play(parts, { 1: [4, null, null, 5] }))).toStrictEqual([1, 1, 0, 0]);
    expect(pointsOf(play(parts, { 1: [4, null, 3, 5] }))).toStrictEqual([0, 0, 1, 1]);
  });

  it('singles: each match counts by itself, and the hole is counted when both are done', () => {
    const parts = around(singles(1, 9));
    const half = play(parts, { 1: [3, 4, 4, null] });
    expect(pointsOf(half)).toStrictEqual([1, 0, 0, 0]);
    expect(half.holesCounted).toBe(0);

    const both = play(parts, { 1: [3, 4, 4, 4] });
    expect(pointsOf(both)).toStrictEqual([1, 0, 0, 0]);
    expect(both.holesCounted).toBe(1);
  });

  it('all against all: nothing before all four have a score', () => {
    const parts = around(all(1, 9));
    expect(pointsOf(play(parts, { 1: [3, 4, 4, null] }))).toStrictEqual([0, 0, 0, 0]);
    expect(pointsOf(play(parts, { 1: [3, 4, 4, 5] }))).toStrictEqual([1, 0, 0, 0]);
  });
});

describe('half the points on a level hole or part', () => {
  it('a level single worth 3 gives 1.5 to each, and nothing to the other match', () => {
    const parts = around(singles(1, 9, { tie: 'half', points: 3 }));
    expect(pointsOf(play(parts, { 1: [4, 4, null, null] }))).toStrictEqual([1.5, 1.5, 0, 0]);
  });

  it('three on the lowest get half each', () => {
    const parts = around(all(1, 9, { tie: 'half' }));
    expect(pointsOf(play(parts, { 1: [4, 4, 5, 4] }))).toStrictEqual([0.5, 0.5, 0, 0.5]);
  });

  it('without the choice, a level hole gives nothing', () => {
    expect(pointsOf(play(around(all(1, 9)), { 1: LEVEL }))).toStrictEqual([0, 0, 0, 0]);
  });

  const SUM = around(singles(1, 3, { per: 'part', tie: 'half', points: 3 }));

  it('a level part gives half, also when nobody has won a hole', () => {
    // 1 and 2 win a hole each; 3 and 4 are level on all three.
    const card = { 1: [3, 4, 4, 4], 2: [4, 3, 4, 4], 3: LEVEL };
    expect(pointsOf(play(SUM, card))).toStrictEqual([1.5, 1.5, 1.5, 1.5]);
  });

  it('a part that is level with an open hole gives nothing', () => {
    const result = play(SUM, { 1: LEVEL, 2: LEVEL });
    expect(pointsOf(result)).toStrictEqual([0, 0, 0, 0]);
    expect(result.parts[0].matches[0]).toMatchObject({ decided: false, openHoles: 1 });
  });

  it('a level part in best ball gives nothing', () => {
    const parts = around(bestBall(1, 3, { per: 'part' }));
    expect(pointsOf(play(parts, { 1: won(1, 2), 2: won(3, 4), 3: LEVEL }))).toStrictEqual([0, 0, 0, 0]);
  });

  describe('a withdrawn player and half of a level part', () => {
    const three = around(all(1, 3, { per: 'part', tie: 'half', points: 3 }));
    const withoutEven: Line = [4, 4, 4, null];

    it.each<[string, MixedRoundPart[], Card, number[]]>([
      ['the part was played out: a score on its last hole', SUM, { 1: LEVEL, 2: LEVEL, 3: LEVEL }, [1.5, 1.5, 1.5, 1.5]],
      ['no score on the last hole or later, and no hole won', three, { 1: LEVEL, 2: LEVEL, 3: withoutEven }, [1.5, 1.5, 1.5, 0]],
      ['a score on a later hole', three, { 1: LEVEL, 2: LEVEL, 3: withoutEven, 4: LEVEL }, [1.5, 1.5, 1.5, 1.5]],
      ['a hole won in the part', three, { 1: won(4), 2: [4, 4, 3, null], 3: withoutEven }, [0, 0, 1.5, 1.5]],
    ])('%s', (_name, parts, card, points) => {
      expect(pointsOf(play(parts, card, { ...PLAY_ON, withdrawn: ['even'] }))).toStrictEqual(points);
    });
  });
});

describe('one sum for the part, all against all', () => {
  const parts = around(all(1, 4, { per: 'part', points: 5 }));

  it('the lead is counted to the next best of all four', () => {
    // Selma 2, Aksel 1, one hole left: 1 is not more than 1.
    const open = play(parts, { 1: won(1), 2: won(1), 3: won(2) });
    expect(pointsOf(open)).toStrictEqual([0, 0, 0, 0]);
    // Selma 2, the others 0, one hole left.
    const decided = play(parts, { 1: won(1), 2: won(1), 3: LEVEL });
    expect(pointsOf(decided)).toStrictEqual([5, 0, 0, 0]);
  });
});

describe('points that move to the next hole', () => {
  const parts = around(all(4, 9, { tie: 'carry' }));

  it('a level hole gives its point to the next', () => {
    const result = play(parts, { 4: LEVEL, 5: won(3) });
    expect(pointsOf(result)).toStrictEqual([0, 0, 2, 0]);
    expect(holeOf(result, 5)).toMatchObject({ ownPoints: 1, carriedPoints: 1 });
  });

  it('a missing score holds the points back until the hole counts', () => {
    const missing = play(parts, { 4: LEVEL, 6: LEVEL, 7: won(3) });
    expect(pointsOf(missing)).toStrictEqual([0, 0, 2, 0]);
    expect([4, 5, 6, 7, 8].map((n) => holeOf(missing, n).carriedPoints)).toStrictEqual([0, 1, null, 1, 0]);

    const filled = play(parts, { 4: LEVEL, 5: LEVEL, 6: LEVEL, 7: won(3) });
    expect(pointsOf(filled)).toStrictEqual([0, 0, 4, 0]);
    expect(holeOf(filled, 7).carriedPoints).toBe(3);
  });

  it('they fall away after the last hole of the part', () => {
    const twoParts = [bestBall(1, 3), all(4, 9, { tie: 'carry' }), all(10, 18, { tie: 'carry' })];
    const result = play(twoParts, { 8: LEVEL, 9: LEVEL, 10: won(3) });
    expect(pointsOf(result)).toStrictEqual([0, 0, 1, 0]);
    expect(holeOf(result, 10).carriedPoints).toBe(0);
  });

  it('a hole without points because of a withdrawal stops them', () => {
    // Three have withdrawn. On hole 5 only Selma is in; Aksel has a score on hole 6.
    const result = play(
      parts,
      { 4: LEVEL, 5: [4, null, null, null], 6: [3, 4, null, null] },
      { ...PLAY_ON, withdrawn: ['aksel', 'tuva', 'even'] },
    );
    expect([4, 5, 6].map((n) => holeOf(result, n).carriedPoints)).toStrictEqual([0, 1, 0]);
    expect(pointsOf(result)).toStrictEqual([1, 0, 0, 0]);
  });

  it('with «no points» they are not moved past the holes after the withdrawal', () => {
    const result = play(parts, { 4: LEVEL, 5: [3, 4, 4, null] }, { ...STOP, withdrawn: ['even'] });
    expect(pointsOf(result)).toStrictEqual([0, 0, 0, 0]);
    expect(holeOf(result, 6).carriedPoints).toBe(0);
  });
});

describe('strokes', () => {
  /** The unrounded course handicaps in the contract, in seat order. */
  const RAW = [10.4, 17.6, 22.5, 27.3];
  const withHandicaps = (fields: Partial<ScoringPlayer>[] = []): ScoringPlayer[] =>
    PLAYERS.map((p, i) => ({
      ...p,
      courseHandicap: Math.round(RAW[i]),
      rawCourseHandicap: RAW[i],
      ...fields[i],
    }));
  /** Hole 1 is a par 5 for ladies, so they have 1 higher par. */
  const PAR_5_FOR_LADIES = HOLES.map((h) => ({
    ...h,
    parByGender: { mens: 4, ladies: h.number === 1 ? 5 : 4, juniors: 4 },
  }));
  const LADIES = { teeGender: 'ladies' } as const;
  const MENS = { teeGender: 'mens' } as const;

  /** Every stroke a player gets over a round with one part. */
  const strokesOf = (result: MixedRoundResult) =>
    NAMES.map((name) =>
      HOLES.reduce((sum, h) => sum + (mixedRoundStrokesOnHole(result, name, h.number) ?? NaN), 0),
    );
  const allowance = (best_ball: number, own: number) => ({ allowance: { best_ball, own } });

  it.each<[string, MixedRoundPart, Partial<MixedRoundConfig>, number[]]>([
    ['best ball at 90 %: the share of the difference', bestBall(1, 18), allowance(90, 100), [0, 6, 11, 15]],
    ['best ball at 100 %', bestBall(1, 18), allowance(100, 0), [0, 7, 12, 17]],
    // 10.4 against 22.5, and 17.6 against 27.3
    ['singles at 100 %', singles(1, 18, { pairing: '13-24' }), allowance(90, 100), [0, 0, 13, 9]],
    ['singles at 90 %', singles(1, 18, { pairing: '13-24' }), allowance(0, 90), [0, 0, 11, 9]],
    ['all against all at 90 %: each player’s own share', all(1, 18), allowance(0, 90), [0, 7, 11, 16]],
    ['gross', all(1, 18), { scoring: 'gross' }, [0, 0, 0, 0]],
  ])('%s', (_name, part, config, expected) => {
    expect(strokesOf(play([part], {}, { config, players: withHandicaps() }))).toStrictEqual(expected);
  });

  it('best ball at 90 % when the three others have 1 higher par than the 22.5 player', () => {
    const players = withHandicaps([LADIES, LADIES, MENS, LADIES]);
    const result = play([bestBall(1, 18)], {}, { players, holes: PAR_5_FOR_LADIES });
    expect(strokesOf(result)).toStrictEqual([0, 6, 10, 15]);
  });

  it('the difference in par is over the whole course, also in a part without it', () => {
    // Hole 1 has the higher par. Aksel gets the stroke on index 1: hole 2, in the next part.
    const players = PLAYERS.map((p, i) => ({ ...p, ...(i === 1 ? LADIES : MENS) }));
    const holes = PAR_5_FOR_LADIES.map((h) => ({ ...h, strokeIndex: h.number === 1 ? 2 : h.number === 2 ? 1 : h.number }));
    const result = play([bestBall(1, 1), bestBall(2, 18)], {}, { players, holes });
    expect(mixedRoundStrokesOnHole(result, 'aksel', 2)).toBe(1);
  });

  it('in singles the difference in par is between the two in the match', () => {
    // Selma and Tuva have the same par. Aksel has 1 higher than Even.
    const players = withHandicaps([LADIES, LADIES, LADIES, MENS]);
    const result = play([singles(1, 18, { pairing: '13-24' })], {}, { players, holes: PAR_5_FOR_LADIES });
    expect(strokesOf(result)).toStrictEqual([0, 0, 13, 8]);
  });

  it('the result says what the round is scored on', () => {
    const parts = [bestBall(1, 18)];
    expect(play(parts, {}).scoring).toBe('net');
    expect(play(parts, {}, { config: { scoring: 'gross' } }).scoring).toBe('gross');
  });

  it('a round without the unrounded handicap uses the whole one', () => {
    const players = PLAYERS.map((p, i) => ({ ...p, courseHandicap: [10, 18, 23, 27][i] }));
    expect(strokesOf(play([bestBall(1, 18)], {}, { players }))).toStrictEqual([0, 7, 12, 15]);
  });

  it('the strokes follow the game of the part, on the stroke index of the whole course', () => {
    // Off 11 to 0: 10 strokes in best ball at 90 %, 11 in singles. Only index 11 differs.
    const players = PLAYERS.map((p, i) => ({ ...p, courseHandicap: i === 1 ? 11 : 0 }));
    const holes = HOLES.map((h) => ({ ...h, strokeIndex: h.number <= 2 ? 11 : h.number === 3 ? 10 : 12 }));
    const parts = [bestBall(1, 1), singles(2, 2), bestBall(3, 18)];
    const result = play(parts, { 1: LEVEL, 2: LEVEL }, { players, holes });

    expect([1, 2, 3, 4].map((n) => mixedRoundStrokesOnHole(result, 'aksel', n))).toStrictEqual([0, 1, 1, 0]);
    // Level gross: the stroke wins hole 2 and only that.
    expect(pointsOf(result)).toStrictEqual([0, 1, 0, 0]);
  });

  it('stay the same when the lowest withdraws', () => {
    const result = play([bestBall(1, 18)], {}, { players: withHandicaps(), withdrawn: ['selma'] });
    expect(strokesOf(result)).toStrictEqual([0, 6, 11, 15]);
  });

  it('are null for a player or a hole the result does not have', () => {
    const result = play([bestBall(1, 18)], {});
    expect(mixedRoundStrokesOnHole(result, 'nina', 1)).toBeNull();
    expect(mixedRoundStrokesOnHole(result, 'selma', 19)).toBeNull();
  });
});

describe('when a player withdraws', () => {
  const EVEN = { withdrawn: ['even'] };

  it.each<[string, object, number[]]>([
    // Hole 10: Aksel plays alone for 2+4 and wins it. Even has no score there and gets no point.
    ['the others play on', PLAY_ON, [4, 5, 2, 2]],
    ['the holes left give no points', STOP, [4, 4, 2, 2]],
  ])('after hole 9 the points from 1–9 stand: %s', (_name, rule, points) => {
    const card = { ...upTo(EXAMPLE, 9), 10: [4, 3, 4, null] };
    const result = play(NINE_NINE, card, { ...rule, ...EVEN });
    expect(pointsOf(result)).toStrictEqual(points);
    expect(result.holesCounted).toBe(points[1] === 5 ? 10 : 9);
  });

  it.each<[string, object, 'hole' | 'part']>([
    ['play on, every hole', PLAY_ON, 'hole'],
    ['play on, one sum', PLAY_ON, 'part'],
    ['no points, every hole', STOP, 'hole'],
    ['no points, one sum', STOP, 'part'],
  ])('keeps what the team won on a hole where they had picked up (%s)', (_name, rule, per) => {
    // Tuva wins hole 1 for the two of them. Even has a score on every hole after it.
    const parts = around(bestBall(1, 9, { per }));
    const card: Card = { 1: [4, 4, 3, null] };
    for (let hole = 2; hole <= 9; hole++) card[hole] = LEVEL;
    expect(pointsOf(play(parts, card, { ...rule, withdrawn: [] }))).toStrictEqual([0, 0, 1, 1]);
    expect(pointsOf(play(parts, card, { ...rule, ...EVEN }))).toStrictEqual([0, 0, 1, 1]);
  });

  it('shares in nothing after their last score: only the partner gets holes 9 and 10', () => {
    // Even has a score on hole 8, picked up on hole 9 and withdrew.
    const parts = [bestBall(1, 18)];
    const card = { 8: won(3), 9: [4, 4, 3, null], 10: [4, 4, 3, null] };
    expect(pointsOf(play(parts, card, { ...PLAY_ON, ...EVEN }))).toStrictEqual([0, 0, 3, 1]);
  });

  it('has no place, stands last, and does not take a place from the others', () => {
    // Even leads with 2 points.
    const { players } = play(around(all(1, 9)), { 1: won(4), 2: won(4), 3: won(2) }, EVEN);
    expect(players.map((p) => [p.userId, p.points, p.rank, p.withdrawn])).toStrictEqual([
      ['aksel', 1, 1, false],
      ['selma', 0, 2, false],
      ['tuva', 0, 2, false],
      ['even', 2, null, true],
    ]);
    expect(players[3].tiedWith).toStrictEqual([]);
  });

  it('a score the withdrawn player has on the hole counts, with both choices', () => {
    for (const rule of [PLAY_ON, STOP]) {
      expect(pointsOf(play(around(all(1, 9)), { 1: won(4) }, { ...rule, ...EVEN }))).toStrictEqual([0, 0, 0, 1]);
    }
  });

  describe('and the others play on', () => {
    it('the opponent in a single wins the hole with a score, not without', () => {
      const parts = around(singles(1, 9));
      expect(pointsOf(play(parts, { 1: [4, 4, 9, null] }, { ...PLAY_ON, ...EVEN }))).toStrictEqual([0, 0, 1, 0]);
      expect(pointsOf(play(parts, { 1: [4, 4, null, null] }, { ...PLAY_ON, ...EVEN }))).toStrictEqual([0, 0, 0, 0]);
    });

    it('all against all goes on with three', () => {
      const result = play(around(all(1, 9)), { 1: [3, 4, 4, null] }, { ...PLAY_ON, ...EVEN });
      expect(pointsOf(result)).toStrictEqual([1, 0, 0, 0]);
    });

    it('a whole team out: the other team wins the hole with one score', () => {
      const result = play(
        around(bestBall(1, 9)),
        { 1: [null, 6, null, null] },
        { ...PLAY_ON, withdrawn: ['tuva', 'even'] },
      );
      expect(pointsOf(result)).toStrictEqual([1, 1, 0, 0]);
    });

    it('a whole single out: that match gives nothing, the other goes on, and its hole is counted', () => {
      const result = play(
        around(singles(1, 9)),
        { 1: [3, 4, null, null] },
        { ...PLAY_ON, withdrawn: ['tuva', 'even'] },
      );
      expect(pointsOf(result)).toStrictEqual([1, 0, 0, 0]);
      expect(holeOf(result, 1).matches[1].contest).toStrictEqual({ status: 'none' });
      expect(result.holesCounted).toBe(1);
    });

    it('one player left gets nothing', () => {
      const result = play(
        around(bestBall(1, 9)),
        { 1: [3, null, null, null] },
        { ...PLAY_ON, withdrawn: ['aksel', 'tuva', 'even'] },
      );
      expect(pointsOf(result)).toStrictEqual([0, 0, 0, 0]);
      expect(holeOf(result, 1).matches[0].contest).toStrictEqual({ status: 'none' });
      expect(result.holesCounted).toBe(0);
    });
  });

  describe('and the holes left give no points', () => {
    it('without a single score, every hole is one of them', () => {
      const result = play(around(bestBall(1, 9)), { 1: [3, 3, 4, null] }, { ...STOP, ...EVEN });
      expect(pointsOf(result)).toStrictEqual([0, 0, 0, 0]);
    });

    it('an earlier hole without a score is as before: open, and the other single keeps its point', () => {
      // Even has no score on hole 3 and withdraws after hole 12.
      const card: Card = { 3: [3, 4, 4, null], 12: LEVEL };
      const parts = [singles(1, 9), bestBall(10, 18)];
      const result = play(parts, card, { ...STOP, ...EVEN });
      expect(pointsOf(result)).toStrictEqual([1, 0, 0, 0]);
      expect(holeOf(result, 3).matches.map((m) => m.contest.status)).toStrictEqual(['won', 'open']);
      // With the other choice Tuva wins hole 3.
      expect(pointsOf(play(parts, card, { ...PLAY_ON, ...EVEN }))).toStrictEqual([1, 0, 1, 0]);
    });

    it('two withdrawn: the first to leave ends it', () => {
      const card = { 1: LEVEL, 2: [3, 4, 4, null], 3: [3, 4, null, null] };
      const result = play(around(singles(1, 9)), card, { ...STOP, withdrawn: ['tuva', 'even'] });
      expect(pointsOf(result)).toStrictEqual([0, 0, 0, 0]);
    });
  });

  describe('in a part with one sum', () => {
    const sum = around(bestBall(1, 9, { per: 'part' }));
    const evenOut = (line: Line): Line => [line[0], line[1], line[2], null];
    const five = { 1: won(1, 2), 2: won(1, 2), 3: won(1, 2), 4: won(1, 2), 5: won(1, 2) };

    it.each([['play on', PLAY_ON], ['stop', STOP]])('decided before: the points stand (%s)', (_name, rule) => {
      expect(pointsOf(play(sum, five, { ...rule, ...EVEN }))).toStrictEqual([1, 1, 0, 0]);
    });

    it('not decided: with «play on» the others can still decide it, with «no points» nobody gets it', () => {
      const card = { ...upTo(five, 3), 4: evenOut(won(1)), 5: evenOut(won(1)) };
      expect(pointsOf(play(sum, card, { ...PLAY_ON, ...EVEN }))).toStrictEqual([1, 1, 0, 0]);

      const stopped = play(sum, card, { ...STOP, ...EVEN });
      expect(pointsOf(stopped)).toStrictEqual([0, 0, 0, 0]);
      expect(stopped.parts[0].matches[0]).toMatchObject({ decided: false, openHoles: 6 });
    });

    it('one hole up with one hole left is not decided', () => {
      const parts = around(singles(1, 3, { per: 'part' }));
      const card = { 1: won(1, 3), 2: LEVEL, 3: [4, 4, 4, null] };
      const result = play(parts, card, { ...STOP, ...EVEN });
      expect(pointsOf(result)).toStrictEqual([0, 0, 0, 0]);
      expect(result.parts[0].matches[1]).toMatchObject({ decided: false, openHoles: 1 });
    });

    it('three withdrawn: the holes left stay open, so a lead that is too small gives nothing', () => {
      const out = { ...PLAY_ON, withdrawn: ['aksel', 'tuva', 'even'] };
      const alone: Line = [3, null, null, null];
      const rest = { 4: alone, 5: alone, 6: alone, 7: alone, 8: alone, 9: alone };
      const lead3 = play(sum, { ...upTo(five, 3), ...rest }, out);
      expect(pointsOf(lead3)).toStrictEqual([0, 0, 0, 0]);
      expect(lead3.parts[0].matches[0]).toMatchObject({ decided: false, openHoles: 6 });
      // Decided before the three withdrew.
      expect(pointsOf(play(sum, five, out))).toStrictEqual([1, 1, 0, 0]);
    });

    it('a corrected hole can take the points away again, or move them', () => {
      const card = { ...five, 6: won(3, 4), 7: won(3, 4), 8: won(3, 4) };
      expect(pointsOf(play(sum, { ...card, 9: LEVEL }, EVEN))).toStrictEqual([1, 1, 0, 0]);
      // Hole 1 is corrected to 3+4: level at 4, one hole left.
      expect(pointsOf(play(sum, { ...card, 1: won(3, 4) }, EVEN))).toStrictEqual([0, 0, 0, 0]);
      // Two holes corrected: 3+4 win it.
      expect(pointsOf(play(sum, { ...card, 1: won(3, 4), 2: won(3, 4), 9: LEVEL }, EVEN))).toStrictEqual([0, 0, 1, 1]);
    });

    it('a withdrawn player who has won the part keeps the points', () => {
      const parts = around(all(1, 3, { per: 'part', points: 3 }));
      for (const rule of [PLAY_ON, STOP]) {
        const result = play(parts, { 1: won(4), 2: won(4) }, { ...rule, ...EVEN });
        expect(pointsOf(result)).toStrictEqual([0, 0, 0, 3]);
      }
    });

    describe('a withdrawn player and the points of the part', () => {
      // Even is with Tuva in best ball. «play on»: the partner plays alone.
      const team = around(bestBall(4, 6, { per: 'part', points: 3 }));
      const outBefore = { 4: evenOut(won(3)), 5: evenOut(won(3)) };
      const outAfterOne = { 4: won(3), 5: evenOut(won(3)) };
      // Half the points is a choice in all against all, not in best ball.
      const half = around(all(4, 6, { per: 'part', tie: 'half', points: 3 }));
      const levelWithout = { 4: evenOut(LEVEL), 5: evenOut(LEVEL), 6: evenOut(LEVEL) };
      const oneHoleEach = { 4: won(4), 5: evenOut(won(3)), 6: evenOut(LEVEL) };

      it.each<[string, MixedRoundPart[], Card, number[]]>([
        ['out before the part, the partner wins it alone', team, outBefore, [0, 0, 3, 0]],
        ['in on one won hole, the partner wins the part later', team, outAfterOne, [0, 0, 3, 3]],
        ['out before a part that ends level', half, levelWithout, [1.5, 1.5, 1.5, 0]],
        ['won one hole of a part that ends level', half, oneHoleEach, [0, 0, 1.5, 1.5]],
      ])('%s', (_name, parts, card, points) => {
        expect(pointsOf(play(parts, card, { ...PLAY_ON, ...EVEN }))).toStrictEqual(points);
      });

      it('undone: the partners get the same again', () => {
        // Tuva has a score on each hole, so the team has won the part also with Even back.
        expect(pointsOf(play(team, outBefore))).toStrictEqual([0, 0, 3, 3]);
        // All against all waits for the scores Even does not have.
        expect(pointsOf(play(half, levelWithout))).toStrictEqual([0, 0, 0, 0]);
      });
    });
  });

  it('undone: the round is scored as if it never happened', () => {
    // Selma meets Even. She wins hole 10 before he withdraws, and plays 13 and 14 alone.
    const parts = [bestBall(1, 9), singles(10, 18, { pairing: '14-23' })];
    const card: Card = {
      10: won(1),
      11: LEVEL,
      12: LEVEL,
      13: [4, null, null, null],
      14: [4, null, null, null],
    };
    expect(pointsOf(play(parts, card, { ...PLAY_ON, ...EVEN }))).toStrictEqual([3, 0, 0, 0]);
    expect(pointsOf(play(parts, card))).toStrictEqual([1, 0, 0, 0]);
  });
});

describe('points that are won stand when players withdraw', () => {
  /** The same «random» numbers every time (mulberry32), so a failure can be run again. */
  function numbersFrom(seed: number) {
    let state = seed;
    const next = () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    };
    const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
    const pick = <T,>(options: readonly T[]): T => options[int(0, options.length - 1)];
    return { next, int, pick };
  }

  /** A valid setup, and a card played to hole `last`, where every withdrawn player has a score. */
  function randomRound(seed: number) {
    const { next, int, pick } = numbersFrom(seed);
    const parts: MixedRoundPart[] = [];
    for (let from = 1; from <= 18; ) {
      const to = Math.min(18, from + int(0, 8));
      const per = from === to ? 'hole' : pick(['hole', 'part'] as const);
      const fields = { per, points: int(1, 5), pairing: pick(['12-34', '13-24', '14-23'] as const) };
      const ties = per === 'hole' && from < to ? ['none', 'half', 'carry'] : ['none', 'half'];
      parts.push(
        pick([
          bestBall(from, to, fields),
          singles(from, to, { ...fields, tie: pick(['none', 'half']) }),
          { from, to, game: 'all', per, points: fields.points, tie: pick(ties) } as MixedRoundPart,
        ]),
      );
      from = to + 1;
    }
    const withdrawn = NAMES.filter(() => next() < 0.35);
    const last = int(1, 18);
    // Every other round has all its scores and no strokes, so more parts end level.
    const plain = seed % 2 === 0;
    const card: Card = {};
    for (let hole = 1; hole <= last; hole++) {
      card[hole] = NAMES.map((name) =>
        (hole === last && withdrawn.includes(name)) || plain || next() > 0.2 ? int(3, 4) : null,
      );
    }
    const players = PLAYERS.map((p) => ({ ...p, courseHandicap: plain ? 0 : int(-3, 36) }));
    return { parts, card, withdrawn, players };
  }

  const hasWonAHole = ({ holes }: MixedRoundResult, partIndex: number, name: string) =>
    holes
      .filter((hole) => hole.partIndex === partIndex)
      .flatMap((hole) => hole.matches)
      .some(({ sides, contest }) => contest.status === 'won' && sides[contest.side].includes(name));

  it.each([['play on', PLAY_ON], ['no points', STOP]])('over 1500 rounds, with «%s»', (_name, { config }) => {
    // Rounds where a withdrawn player keeps half of a level part without a won hole.
    let halvesKept = 0;
    for (let seed = 1; seed <= 1500; seed++) {
      const { parts, card, withdrawn, players } = randomRound(seed);
      const before = play(parts, card, { config, players });
      expect(before.setup).toBe('known');
      const after = play(parts, card, { config, players, withdrawn });

      const lost = NAMES.flatMap((name) => [
        ...before.holes
          .filter((hole, i) => after.holes[i].points[name] < hole.points[name])
          .map((hole) => ({ seed, name, hole: hole.holeNumber })),
        ...before.parts
          .filter((line, i) => after.parts[i].points[name] < line.points[name])
          .map((line) => ({ seed, name, part: line.part.from })),
      ]);
      expect(lost).toStrictEqual([]);

      after.parts.forEach(({ part, points }, i) => {
        if (part.per !== 'part') return;
        halvesKept += withdrawn.filter(
          (name) => points[name] === part.points / 2 && !hasWonAHole(after, i, name),
        ).length;
      });
    }
    expect(halvesKept).toBeGreaterThan(10);
  });
});

describe('a setup or a list of players the engine cannot play', () => {
  const card = { 1: won(1, 2) };
  const nobody = NAMES.map((userId, i) => ({
    userId,
    seat: i + 1,
    points: 0,
    rank: null,
    tiedWith: [],
    withdrawn: false,
  }));

  it('a setup the reader refuses is unknown and gives no points', () => {
    const later = [{ ...bestBall(1, 18), game: 'foursomes' }] as unknown as MixedRoundPart[];
    expect(play(later, card)).toStrictEqual({
      kind: 'mixed_round',
      setup: 'unknown',
      scoring: 'net',
      holes: [],
      parts: [],
      players: nobody,
      holesCounted: 0,
    });
  });

  it.each<[string, ScoringPlayer[], number]>([
    ['three players', PLAYERS.slice(0, 3), 3],
    ['two players on one seat', PLAYERS.map((p, i) => (i === 3 ? { ...p, teamNumber: 3 } : p)), 4],
    ['five players on four seats', [...PLAYERS, { ...PLAYERS[3], userId: 'nina' }], 5],
  ])('%s: the setup is known, but nothing is scored', (_name, players, count) => {
    const result = play(NINE_NINE, card, { players });
    expect(result).toMatchObject({ setup: 'known', holes: [], parts: [], holesCounted: 0 });
    expect(result.players).toHaveLength(count);
    expect(result.players.every((p) => p.points === 0 && p.rank === null)).toBe(true);
  });

  it.each([null, 0, 5])('a withdrawn fifth player on seat %s changes nothing', (teamNumber) => {
    const fifth: ScoringPlayer = { ...PLAYERS[0], userId: 'nina', teamNumber, courseHandicap: -5 };
    for (const rule of [PLAY_ON, STOP]) {
      const five = play(NINE_NINE, EXAMPLE, { ...rule, players: [fifth, ...PLAYERS], withdrawn: ['nina'] });
      expect(five).toStrictEqual(play(NINE_NINE, EXAMPLE, rule));
      expect(pointsOf(five)).toStrictEqual([8, 7, 6, 5]);
    }
  });

  it('a hole the course does not have is open, and the others count', () => {
    const holes = HOLES.filter((h) => h.number !== 17);
    const result = play(NINE_NINE, EXAMPLE, { holes });
    // Selma and Tuva lose the point from hole 17.
    expect(pointsOf(result)).toStrictEqual([7, 7, 5, 5]);
    expect(result.holesCounted).toBe(17);
    expect(holeOf(result, 17).matches[0].contest).toStrictEqual({ status: 'open' });
    expect(mixedRoundStrokesOnHole(result, 'selma', 17)).toBeNull();
  });

  it('no scores: every hole is open and all four share the first place', () => {
    const result = play(NINE_NINE, {});
    expect(result.holes).toHaveLength(18);
    expect(result.holesCounted).toBe(0);
    expect(result.players.map((p) => p.rank)).toStrictEqual([1, 1, 1, 1]);
  });
});

describe('how a match in a part stands: the holes won and the holes left', () => {
  const standing = (result: MixedRoundResult, partIndex = 0) =>
    result.parts[partIndex].matches.map(({ holesWon, holesLeft }) => ({ holesWon, holesLeft }));

  it('best ball: one number per team, in a part with one sum and in one with points per hole', () => {
    const card = upTo(EXAMPLE, 5);
    expect(standing(play(NINE_NINE_SUM, card))).toStrictEqual([{ holesWon: [2, 1], holesLeft: 4 }]);
    expect(standing(play(NINE_NINE, card))).toStrictEqual([{ holesWon: [2, 1], holesLeft: 4 }]);
    // The second part has not started.
    expect(standing(play(NINE_NINE, card), 1)).toStrictEqual([{ holesWon: [0, 0], holesLeft: 9 }]);
  });

  it('singles: each match has its own', () => {
    const parts = around(singles(1, 4, { per: 'part' }));
    // Hole 3 has no score from Even, so only the first match is done with it.
    const result = play(parts, { 1: won(1), 2: [3, 4, 4, 3], 3: [4, 3, 4, null] });
    expect(standing(result)).toStrictEqual([
      { holesWon: [2, 1], holesLeft: 1 },
      { holesWon: [0, 1], holesLeft: 2 },
    ]);
  });

  it('all against all: one number per player', () => {
    const parts = around(all(1, 4, { per: 'part' }));
    expect(standing(play(parts, { 1: won(1), 2: won(3), 3: won(1, 3) }))).toStrictEqual([
      { holesWon: [1, 0, 1, 0], holesLeft: 1 },
    ]);
  });

  it('a corrected score moves the hole, and a removed one opens it again', () => {
    const parts = around(all(1, 3, { per: 'part' }));
    expect(standing(play(parts, { 1: won(1), 2: won(1) }))).toStrictEqual([{ holesWon: [2, 0, 0, 0], holesLeft: 1 }]);
    expect(standing(play(parts, { 1: won(1), 2: won(2) }))).toStrictEqual([{ holesWon: [1, 1, 0, 0], holesLeft: 1 }]);
    expect(standing(play(parts, { 1: won(1), 2: [3, null, 4, 4] }))).toStrictEqual([{ holesWon: [1, 0, 0, 0], holesLeft: 2 }]);
  });

  it('holes a withdrawal took the points off are open, but not left', () => {
    const parts = around(all(1, 4, { per: 'part' }));
    const result = play(parts, { 1: won(1), 2: [4, 4, 4, null] }, { ...STOP, withdrawn: ['even'] });
    expect(result.parts[0].matches).toStrictEqual([
      { sides: [['selma'], ['aksel'], ['tuva'], ['even']], decided: false, openHoles: 3, holesWon: [1, 0, 0, 0], holesLeft: 0 },
    ]);
    // The others play on: the same card has two holes left.
    const on = play(parts, { 1: won(1), 2: [4, 4, 4, null] }, { ...PLAY_ON, withdrawn: ['even'] });
    expect(standing(on)).toStrictEqual([{ holesWon: [1, 0, 0, 0], holesLeft: 2 }]);
  });
});
