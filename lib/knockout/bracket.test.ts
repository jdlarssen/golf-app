import { describe, expect, it } from 'vitest';
import {
  drawByHandicap,
  drawRandomly,
  knockoutMatchName,
  knockoutPlace,
  nextRoundBalls,
  sharedPlaceAfterRound1,
  swapPlayers,
  type BallSeats,
} from './bracket';
import type { KnockoutBracket } from '@/lib/games/miniCup';
import { KNOCKOUT_ROUND2_FOR, KNOCKOUT_SIZES, knockoutBallCount } from './setup';

/** Players named by their number in the field: `p1` has the lowest handicap. */
const field = (size: number) =>
  Array.from({ length: size }, (_, i) => ({ userId: `p${i + 1}`, hcpIndex: i + 1 }));
const ids = (size: number) => field(size).map((p) => p.userId);
/** `A1` is the player who came first in ball A in round 1. */
const orders = (letters: string): BallSeats[] =>
  [...letters].map((ball) => [`${ball}1`, `${ball}2`, `${ball}3`, `${ball}4`]);

describe('drawByHandicap', () => {
  it('eight: 1–8 and 4–5 in ball A, 2–7 and 3–6 in ball B', () => {
    expect(drawByHandicap(field(8))).toEqual([
      ['p1', 'p8', 'p4', 'p5'],
      ['p2', 'p7', 'p3', 'p6'],
    ]);
  });

  it('sixteen: the four balls in the contract', () => {
    expect(drawByHandicap(field(16))).toEqual([
      ['p1', 'p16', 'p8', 'p9'],
      ['p4', 'p13', 'p5', 'p12'],
      ['p2', 'p15', 'p7', 'p10'],
      ['p3', 'p14', 'p6', 'p11'],
    ]);
  });

  it('sorts by handicap, and two with the same stand as they do in the list', () => {
    const players = [
      { userId: 'high', hcpIndex: 30 },
      { userId: 'tie-first', hcpIndex: 10 },
      { userId: 'plus', hcpIndex: -2.1 },
      { userId: 'tie-second', hcpIndex: 10 },
      { userId: 'e', hcpIndex: 20 },
      { userId: 'f', hcpIndex: 21 },
      { userId: 'g', hcpIndex: 22 },
      { userId: 'h', hcpIndex: 23 },
    ];
    // Numbers 1–8: plus, tie-first, tie-second, e, f, g, h, high.
    expect(drawByHandicap(players)).toEqual([
      ['plus', 'high', 'e', 'f'],
      ['tie-first', 'h', 'tie-second', 'g'],
    ]);
    expect(players[0].userId).toBe('high');
  });

  it.each(KNOCKOUT_SIZES)('%i: the two lowest can only meet in the final', (size) => {
    const ballOf = (id: string) => drawByHandicap(field(size)).findIndex((b) => b.includes(id));
    expect(ballOf('p1')).not.toBe(ballOf('p2'));
    // They come first in their balls, and so do p3 and p4 with sixteen.
    const first = (ball: BallSeats): BallSeats =>
      [...ball].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))) as BallSeats;
    const [top] = nextRoundBalls(size, 'all', drawByHandicap(field(size)).map(first));
    // Eight: seats 1 and 2 play the final. Sixteen: seats 1 v 2 and 3 v 4 are the semifinals.
    expect(top).toEqual(size === 8 ? ['p1', 'p2', 'p4', 'p3'] : ['p1', 'p4', 'p2', 'p3']);
  });
});

describe('drawRandomly', () => {
  it.each(KNOCKOUT_SIZES)('%i: everybody has one seat', (size) => {
    const balls = drawRandomly(ids(size));
    expect(balls).toHaveLength(knockoutBallCount(size, 1, 'all'));
    expect(balls.every((ball) => ball.length === 4)).toBe(true);
    expect(balls.flat().sort()).toEqual(ids(size).sort());
  });

  it('follows the numbers it is given, and leaves the list alone', () => {
    const players = ids(8);
    // 0 always takes the first of those left, so the order is turned one step.
    expect(drawRandomly(players, () => 0)).toEqual([
      ['p2', 'p3', 'p4', 'p5'],
      ['p6', 'p7', 'p8', 'p1'],
    ]);
    // Just under 1 always leaves the player where they stand.
    expect(drawRandomly(players, () => 0.999)).toEqual([
      ['p1', 'p2', 'p3', 'p4'],
      ['p5', 'p6', 'p7', 'p8'],
    ]);
    expect(players).toEqual(ids(8));
  });
});

describe('a draw needs eight or sixteen different players', () => {
  it.each([0, 4, 7, 9, 12, 15, 17])('%i players: refused', (count) => {
    expect(() => drawRandomly(ids(count))).toThrow();
    expect(() => drawByHandicap(field(count))).toThrow();
  });

  it('the same player twice: refused', () => {
    expect(() => drawRandomly([...ids(7), 'p1'])).toThrow();
  });
});

describe('swapPlayers', () => {
  const balls = drawByHandicap(field(8));

  it('two players change seats, also between two balls', () => {
    expect(swapPlayers(balls, 'p8', 'p3')).toEqual([
      ['p1', 'p3', 'p4', 'p5'],
      ['p2', 'p7', 'p8', 'p6'],
    ]);
    expect(balls).toEqual(drawByHandicap(field(8)));
  });

  it('a player who is not in the draw changes nothing', () => {
    expect(swapPlayers(balls, 'p1', 'stranger')).toEqual(balls);
    expect(swapPlayers(balls, 'p1', 'p1')).toEqual(balls);
  });
});

describe('nextRoundBalls', () => {
  // Eight: seat 1 meets seat 2 (final or 5th place), seat 3 meets seat 4 (bronze or 7th).
  it('eight, everybody plays: 1 v 1 and 2 v 2, then 3 v 3 and 4 v 4', () => {
    expect(nextRoundBalls(8, 'all', orders('AB'))).toEqual([
      ['A1', 'B1', 'A2', 'B2'],
      ['A3', 'B3', 'A4', 'B4'],
    ]);
  });

  it('eight, only the top four: ball 1 alone', () => {
    expect(nextRoundBalls(8, 'top_four', orders('AB'))).toEqual([['A1', 'B1', 'A2', 'B2']]);
  });

  it('sixteen, everybody plays: those with the same place meet, A v B and C v D', () => {
    expect(nextRoundBalls(16, 'all', orders('ABCD'))).toEqual([
      ['A1', 'B1', 'C1', 'D1'],
      ['A2', 'B2', 'C2', 'D2'],
      ['A3', 'B3', 'C3', 'D3'],
      ['A4', 'B4', 'C4', 'D4'],
    ]);
  });

  it('sixteen, only the top four: the four who came first', () => {
    expect(nextRoundBalls(16, 'top_four', orders('ABCD'))).toEqual([['A1', 'B1', 'C1', 'D1']]);
  });

  it('refuses the wrong number of balls', () => {
    expect(() => nextRoundBalls(8, 'all', orders('ABC'))).toThrow();
    expect(() => nextRoundBalls(16, 'top_four', orders('AB'))).toThrow();
  });

  it('gives as many balls as the size and the choice say', () => {
    for (const size of KNOCKOUT_SIZES) {
      for (const round2For of KNOCKOUT_ROUND2_FOR) {
        const balls = nextRoundBalls(size, round2For, orders('ABCD'.slice(0, size / 4)));
        expect(balls).toHaveLength(knockoutBallCount(size, 2, round2For));
      }
    }
  });
});

describe('knockoutMatchName', () => {
  const name = (bracket: KnockoutBracket | null) =>
    (['sf1', 'sf2', 'final', 'bronze'] as const).map((id) => {
      const answer = knockoutMatchName(bracket, id);
      return answer && 'place' in answer ? answer.place : (answer?.name ?? null);
    });

  it.each([
    [8, 1, 1, ['quarter_final', 'quarter_final', 'semifinal', 'placing']],
    [8, 1, 2, ['quarter_final', 'quarter_final', 'semifinal', 'placing']],
    [8, 2, 1, [null, null, 'final', 'bronze_final']],
    [8, 2, 2, [null, null, 5, 7]],
    [16, 1, 1, ['round_of_16', 'round_of_16', 'quarter_final', 'placing']],
    [16, 1, 4, ['round_of_16', 'round_of_16', 'quarter_final', 'placing']],
    [16, 2, 1, ['semifinal', 'semifinal', 'final', 'bronze_final']],
    [16, 2, 2, ['placing', 'placing', 5, 7]],
    [16, 2, 3, ['placing', 'placing', 9, 11]],
    [16, 2, 4, ['placing', 'placing', 13, 15]],
  ] as const)('%i players, round %i, ball %i', (size, round, ball, expected) => {
    expect(name({ size, round, ball })).toEqual(expected);
  });

  it('four players: the names as they are', () => {
    expect(name(null)).toEqual(['semifinal', 'semifinal', 'final', 'bronze_final']);
  });
});

describe('knockoutPlace', () => {
  it('round 1 gives no place', () => {
    for (const size of KNOCKOUT_SIZES) {
      expect(knockoutPlace({ size, round: 1, ball: 1 }, 1)).toBeNull();
    }
  });

  it.each(KNOCKOUT_SIZES)('%i: round 2 gives places 1 to the last, once each', (size) => {
    const balls = Array.from({ length: size / 4 }, (_, i) => i + 1);
    const places = balls.flatMap((ball) =>
      ([1, 2, 3, 4] as const).map((rank) => knockoutPlace({ size, round: 2, ball }, rank)),
    );
    expect(places).toEqual(Array.from({ length: size }, (_, i) => i + 1));
  });

  it('a player without a place in the ball has none in the knockout', () => {
    expect(knockoutPlace({ size: 8, round: 2, ball: 2 }, null)).toBeNull();
  });
});

describe('sharedPlaceAfterRound1', () => {
  const shared = (size: 8 | 16, round2For: 'all' | 'top_four') =>
    ([1, 2, 3, 4] as const).map((rank) => sharedPlaceAfterRound1(size, round2For, rank));

  it('everybody plays round 2: nobody shares a place', () => {
    expect(shared(8, 'all')).toEqual([null, null, null, null]);
    expect(shared(16, 'all')).toEqual([null, null, null, null]);
  });

  it('only the top four: the others share the best place they could have had', () => {
    expect(shared(8, 'top_four')).toEqual([null, null, 5, 5]);
    expect(shared(16, 'top_four')).toEqual([null, 5, 9, 13]);
  });

  it('nobody both plays on and shares a place', () => {
    for (const size of KNOCKOUT_SIZES) {
      const playing = nextRoundBalls(size, 'top_four', orders('ABCD'.slice(0, size / 4))).flat();
      const ranks = new Set(playing.map((id) => Number(id[1])));
      expect(shared(size, 'top_four').map((place) => place === null)).toEqual(
        [1, 2, 3, 4].map((rank) => ranks.has(rank)),
      );
    }
  });
});
