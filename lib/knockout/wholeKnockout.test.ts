import { describe, expect, it } from 'vitest';
import {
  buildKnockoutBallConfig,
  readMiniCupConfig,
  type KnockoutBracket,
  type MiniCupAward,
  type MiniCupConfig,
} from '@/lib/games/miniCup';
import { computeMiniCup, type MiniCupResult } from '@/lib/scoring/modes/miniCup';
import type { ScoringHoleScore } from '@/lib/scoring/modes/types';
import {
  drawByHandicap,
  drawRandomly,
  knockoutPlace,
  nextRoundBalls,
  sharedPlaceAfterRound1,
  type BallSeats,
} from './bracket';
import { KNOCKOUT_ROUND2_FOR, KNOCKOUT_SIZES, type KnockoutSize } from './setup';

// The draw, the engine and the places together, from the first ball to the last
// place (#3199). Each round is scored by the engine from strokes, not from names.

const HOLES = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 }));

type GrossOf = (userId: string, hole: number) => number | null;

function playBall(seats: BallSeats, bracket: KnockoutBracket, gross: GrossOf, awarded: MiniCupAward[] = []): MiniCupResult {
  const config: MiniCupConfig = { ...buildKnockoutBallConfig({ bracket }), awarded };
  expect(readMiniCupConfig(config)).not.toBeNull();
  const scores: ScoringHoleScore[] = seats.flatMap((userId) =>
    HOLES.map(({ number }) => ({ userId, holeNumber: number, gross: gross(userId, number) })),
  );
  const players = seats.map((userId, i) => ({ userId, teamNumber: i + 1, flightNumber: 1, courseHandicap: 0 }));
  return computeMiniCup(config, { players, holes: HOLES, scores });
}

const orderOf = (result: MiniCupResult): BallSeats => {
  expect(result.players.map((p) => p.rank)).toEqual([1, 2, 3, 4]);
  return result.players.map((p) => p.userId) as BallSeats;
};
const pairs = (result: MiniCupResult) => result.matches.map((m) => m.sides.join('–'));

describe('a whole knockout, worked out by hand', () => {
  it('eight: who meets in round 2, and places 1–8', () => {
    // The strokes on every hole. The lower one wins the match.
    const day1: Record<string, number> = { anna: 3, dina: 6, bo: 4, cato: 5, eva: 4, hanne: 6, finn: 5, geir: 7 };
    const round1 = [
      playBall(['anna', 'dina', 'bo', 'cato'], { size: 8, round: 1, ball: 1 }, (id) => day1[id]),
      playBall(['eva', 'hanne', 'finn', 'geir'], { size: 8, round: 1, ball: 2 }, (id) => day1[id]),
    ];
    // Ball A: Anna beats Bo, Cato beats Dina. Ball B: Eva beats Finn, Hanne beats Geir.
    expect(round1.map(orderOf)).toEqual([
      ['anna', 'bo', 'cato', 'dina'],
      ['eva', 'finn', 'hanne', 'geir'],
    ]);

    const balls = nextRoundBalls(8, 'all', round1.map(orderOf));
    const day2: Record<string, number> = { anna: 5, eva: 4, bo: 4, finn: 5, cato: 4, hanne: 5, dina: 6, geir: 5 };
    const round2 = balls.map((seats, i) =>
      playBall(seats, { size: 8, round: 2, ball: i + 1 }, (id) => day2[id]),
    );
    expect(round2.map(pairs)).toEqual([
      ['anna–eva', 'bo–finn'],
      ['cato–hanne', 'dina–geir'],
    ]);
    expect(round2.flatMap(orderOf)).toEqual(['eva', 'anna', 'bo', 'finn', 'cato', 'hanne', 'geir', 'dina']);
  });

  it('sixteen: who meets in round 2, and places 1–16', () => {
    // In round 1 the players finish in the order 1–4 in every ball.
    const round1 = ['a', 'b', 'c', 'd'].map((letter, i) => {
      const [first, second, third, fourth] = [1, 2, 3, 4].map((n) => `${letter}${n}`);
      return playBall([first, fourth, second, third], { size: 16, round: 1, ball: i + 1 }, (id) => 2 + Number(id[1]));
    });
    const balls = nextRoundBalls(16, 'all', round1.map(orderOf));
    // In round 2 d beats b, and b beats c, and c beats a.
    const strength: Record<string, number> = { d: 3, b: 4, c: 5, a: 6 };
    const round2 = balls.map((seats, i) =>
      playBall(seats, { size: 16, round: 2, ball: i + 1 }, (id) => strength[id[0]]),
    );
    expect(pairs(round2[0])).toEqual(['a1–b1', 'c1–d1', 'b1–d1', 'a1–c1']);
    expect(pairs(round2[3])).toEqual(['a4–b4', 'c4–d4', 'b4–d4', 'a4–c4']);
    expect(round2.flatMap(orderOf)).toEqual(
      [1, 2, 3, 4].flatMap((n) => [`d${n}`, `b${n}`, `c${n}`, `a${n}`]),
    );
  });
});

describe('random strokes, empty holes and matches the organiser decides', () => {
  /** A small seeded generator, so a failure can be run again. */
  const seeded = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };

  function playToTheEnd(seats: BallSeats, bracket: KnockoutBracket, random: () => number): BallSeats {
    const card = new Map(
      seats.flatMap((id) =>
        HOLES.map(({ number }) => [`${id} ${number}`, random() < 0.04 ? null : 3 + Math.floor(random() * 3)] as const),
      ),
    );
    const awarded: MiniCupAward[] = [];
    // Every match that is open gets a winner, as the organiser would do it.
    for (;;) {
      const result = playBall(seats, bracket, (id, hole) => card.get(`${id} ${hole}`) ?? null, awarded);
      const open = result.matches.find((m) => m.status === 'playing');
      if (!open) return orderOf(result);
      const chosen = open.sides[random() < 0.5 ? 0 : 1]!;
      awarded.push({ match: open.id, seat: seats.indexOf(chosen) + 1 });
    }
  }

  function placesAtTheEnd(size: KnockoutSize, round2For: 'all' | 'top_four', seed: number) {
    const random = seeded(seed);
    const ids = Array.from({ length: size }, (_, i) => `p${i + 1}`);
    const draw =
      seed % 2 === 0
        ? drawRandomly(ids, random)
        : drawByHandicap(ids.map((userId) => ({ userId, hcpIndex: random() * 36 })));
    const orders = draw.map((seats, i) => playToTheEnd(seats, { size, round: 1, ball: i + 1 }, random));
    const places = new Map<string, number | null>();
    for (const order of orders) {
      order.forEach((id, i) => places.set(id, sharedPlaceAfterRound1(size, round2For, (i + 1) as 1 | 2 | 3 | 4)));
    }
    nextRoundBalls(size, round2For, orders).forEach((seats, i) => {
      const bracket: KnockoutBracket = { size, round: 2, ball: i + 1 };
      playToTheEnd(seats, bracket, random).forEach((id, r) => {
        expect(places.get(id)).toBeNull();
        places.set(id, knockoutPlace(bracket, (r + 1) as 1 | 2 | 3 | 4));
      });
    });
    return places;
  }

  const SHARED = {
    8: { all: [1, 2, 3, 4, 5, 6, 7, 8], top_four: [1, 2, 3, 4, 5, 5, 5, 5] },
    16: {
      all: Array.from({ length: 16 }, (_, i) => i + 1),
      top_four: [1, 2, 3, 4, 5, 5, 5, 5, 9, 9, 9, 9, 13, 13, 13, 13],
    },
  };

  it.each(KNOCKOUT_SIZES.flatMap((size) => KNOCKOUT_ROUND2_FOR.map((round2For) => [size, round2For] as const)))(
    '%i players, round 2 for %s: everybody has the place they should, and the same play gives the same places',
    (size, round2For) => {
      for (let seed = 1; seed <= 100; seed++) {
        const places = placesAtTheEnd(size, round2For, seed);
        expect([...places.values()].map(Number).sort((a, b) => a - b)).toEqual(SHARED[size][round2For]);
        expect(placesAtTheEnd(size, round2For, seed)).toEqual(places);
      }
    },
  );
});
