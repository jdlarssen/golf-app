/**
 * The knockout in the drawings (#3199), stroke by stroke: eight players, two balls,
 * a course with its own index, and handicaps from 10 to 20. A test asks for a hole
 * and gets what the drawing shows there.
 */
import { buildKnockoutBallConfig, type MiniCupAward } from '@/lib/games/miniCup';
import { stampNewGameModeConfig } from '@/lib/games/modeConfigEdit';
import type { GameStatus } from '@/lib/games/status';
import { computeMiniCup, type MiniCupResult } from '@/lib/scoring/modes/miniCup';
import type { BallSeats } from '../bracket';
import type { KnockoutRound } from '../setup';
import { buildKnockoutView, type BallInput, type KnockoutView } from '../view';

const PAR = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const INDEX = [9, 3, 15, 1, 11, 17, 5, 7, 13, 8, 16, 4, 2, 12, 10, 18, 6, 14];
const HANDICAP: Record<string, number> = { Anna: 12, Bo: 15, Cato: 20, Dina: 17, Eva: 10, Finn: 14, Geir: 19, Hanne: 16 };

type Card = readonly (number | null)[];
const ROUND_1: Record<string, Card> = {
  Anna: [4, 5, 4, 4, 6, 3, 4, 4, 5, 4, 2, 6, 4, 5, 5, 5, 5, 4],
  Bo: [5, 5, 2, 4, 5, 3, 7, 5, 5, 6, 4, 7, 3, 5, 5, 3, 6, 4],
  Cato: [4, 7, 2, 5, 5, 4, 6, 6, 5, 6, 4, 4, 6, 4, 5, 3, 6, 6],
  Dina: [5, 7, 3, 6, 4, 4, 6, 4, 4, 5, 3, 7, 5, 5, 5, 4, 4, 5],
  Eva: [4, 5, 4, 5, 4, 3, 6, 4, 5, 4, 3, 6, 5, 3, 3, 3, 5, 5],
  Finn: [3, 6, 4, 5, 4, 4, 5, 5, 4, 4, 3, 6, 5, 4, 4, 4, 5, 5],
  Geir: [6, 6, 5, 5, 5, 4, 6, 5, 6, 6, 5, 5, 5, 5, 4, 4, 6, 5],
  Hanne: [4, 5, 5, 4, 5, 5, 7, 5, 3, 3, 4, 4, 5, 6, 3, 4, 5, 5],
};
const ROUND_2: Record<string, Card> = {
  Anna: [5, 6, 3, 5, 5, 4, 6, 4, 4, 5, 4, 5, 4, 6, 5, 4, 5, 4],
  Bo: [4, 5, 3, 5, 6, 4, 5, 5, 5, 5, 3, 6, 5, 5, 5, 5, 4, 6],
  Cato: [4, 6, 5, 6, 5, 4, 6, 5, 6, 6, 4, 4, 5, 5, 5, 4, 6, 5],
  Dina: [4, 6, 5, 6, 5, 3, 6, 5, 5, 4, 4, 6, 3, 4, 5, 4, 5, 4],
  Eva: [4, 7, 3, 4, 4, 4, 6, 5, 4, 4, 3, 6, 5, 3, 5, 4, 6, 4],
  Finn: [4, 5, 4, 6, 5, 2, 7, 4, 6, 5, 4, 5, 4, 4, 4, 4, 5, 4],
  Geir: [4, 5, 3, 5, 4, 5, 6, 4, 6, 5, 4, 6, 5, 3, 5, 4, 6, 5],
  Hanne: [4, 6, 4, 6, 5, 3, 6, 6, 3, 6, 4, 6, 5, 4, 3, 2, 6, 5],
};

export type DrawnBall = {
  /** The last hole the ball has played. The rest of the card is empty. */
  through?: number;
  /** Holes a player never entered. */
  lacks?: Partial<Record<string, readonly number[]>>;
  /** Another card than the one in the drawing. */
  cards?: Partial<Record<string, Card>>;
  handicaps?: Partial<Record<string, number>>;
  /** Players from the women's tees, where hole 2 is a par 4. */
  women?: readonly string[];
  awarded?: MiniCupAward[];
  status?: GameStatus;
  locked?: BallSeats;
};

/** One ball with the engine's answer. */
export function drawnBall(round: KnockoutRound, ball: number, players: BallSeats, over: DrawnBall = {}): BallInput & { result: MiniCupResult } {
  const { through = 18, lacks = {}, cards = {}, handicaps = {}, women = [], awarded, status = through === 18 ? 'finished' : 'active' } = over;
  const config = stampNewGameModeConfig(buildKnockoutBallConfig({ bracket: { size: 8, round, ball }, tie: 'last_hole_won' }));
  const cardOf = (id: string) => cards[id] ?? (round === 1 ? ROUND_1 : ROUND_2)[id];
  return {
    round,
    ball,
    gameId: `r${round}-${ball}`,
    status,
    teeOffAt: `2027-10-${round === 1 ? '09' : '10'}T07:${ball + 1}0:00Z`,
    startedAt: null,
    timeZone: 'Europe/Oslo',
    lockedOrder: over.locked ?? null,
    result: computeMiniCup(awarded ? { ...config, awarded } : config, {
      players: players.map((userId, i) => ({
        userId,
        teamNumber: i + 1,
        flightNumber: 1,
        courseHandicap: handicaps[userId] ?? HANDICAP[userId],
        teeGender: women.includes(userId) ? ('ladies' as const) : ('mens' as const),
      })),
      holes: PAR.map((par, i) => ({
        number: i + 1,
        par,
        strokeIndex: INDEX[i],
        ...(i === 1 && { parByGender: { mens: par, ladies: 4, juniors: par } }),
      })),
      scores: players.flatMap((userId) =>
        cardOf(userId).flatMap((gross, i) =>
          gross === null || i >= through || lacks[userId]?.includes(i + 1) ? [] : [{ userId, holeNumber: i + 1, gross }],
        ),
      ),
    }) as MiniCupResult,
  };
}

export const BALL_A: BallSeats = ['Anna', 'Dina', 'Bo', 'Cato'];
export const BALL_B: BallSeats = ['Eva', 'Hanne', 'Finn', 'Geir'];

/** «Helgecupen» for eight, as the server sends it. Everybody has their own name as id. */
export function drawnKnockout({ a, b, final, places }: { a?: DrawnBall; b?: DrawnBall; final?: DrawnBall; places?: DrawnBall } = {}): KnockoutView {
  return buildKnockoutView({
    id: 'k1',
    name: 'Helgecupen',
    createdBy: 'Anna',
    organiserGone: false,
    size: 8,
    round2For: 'all',
    players: Object.fromEntries(Object.keys(HANDICAP).map((name) => [name, { name }])),
    balls: [
      drawnBall(1, 1, BALL_A, { ...(final && { locked: ['Anna', 'Bo', 'Dina', 'Cato'] }), ...a }),
      drawnBall(1, 2, BALL_B, { ...(final && { locked: ['Eva', 'Finn', 'Hanne', 'Geir'] }), ...b }),
      ...(final ? [drawnBall(2, 1, ['Anna', 'Eva', 'Bo', 'Finn'], final)] : []),
      ...(places ? [drawnBall(2, 2, ['Dina', 'Hanne', 'Cato', 'Geir'], places)] : []),
    ],
  });
}
