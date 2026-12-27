// Who meets whom in a knockout for eight or sixteen players (#3199): the draw,
// round 2, what a match is called, and the place in the whole knockout.
//
// Inside a ball the engine decides everything (`lib/scoring/modes/miniCup.ts`).
// This module only knows what goes on between the balls, so it works on places
// 1–4 and never on strokes. The database counts the balls itself
// (`link_knockout_round`, 0289).
//
// Pure file, no server imports: the app bundles it through Metro.
import type { MiniCupMatchId } from '@/lib/games/miniCup';
import {
  BALL_PLAYERS,
  KNOCKOUT_SIZES,
  type KnockoutBracket,
  type KnockoutRound2For,
  type KnockoutSize,
} from './setup';

/**
 * The players in one ball, by seat 1–4. In a ball with four matches seat 1
 * meets 2 and seat 3 meets 4 on the first nine. In a ball with two matches
 * seats 1 and 2 play the first one, seats 3 and 4 the other.
 */
export type BallSeats = [string, string, string, string];

/** The places in one ball. */
export const BALL_RANKS = [1, 2, 3, 4] as const;
export type BallRank = (typeof BALL_RANKS)[number];

/**
 * Handicap numbers by seat, ball by ball. The two lowest can only meet in the
 * final, and the four lowest only in the semifinals.
 */
const SEEDS: Record<KnockoutSize, readonly (readonly [number, number, number, number])[]> = {
  8: [
    [1, 8, 4, 5],
    [2, 7, 3, 6],
  ],
  16: [
    [1, 16, 8, 9],
    [4, 13, 5, 12],
    [2, 15, 7, 10],
    [3, 14, 6, 11],
  ],
};

/** The lowest handicap is number 1. Players with the same handicap are numbered as they stand in the list. */
export function drawByHandicap(
  players: readonly { userId: string; hcpIndex: number }[],
): BallSeats[] {
  const size = sizeOf(players.map((p) => p.userId));
  const sorted = [...players].sort((a, b) => a.hcpIndex - b.hcpIndex);
  return SEEDS[size].map((ball) => ball.map((seed) => sorted[seed - 1].userId) as BallSeats);
}

/** `random` gives a number from 0 up to 1, as `Math.random`. */
export function drawRandomly(
  userIds: readonly string[],
  random: () => number = Math.random,
): BallSeats[] {
  sizeOf(userIds);
  const order = [...userIds];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return inBalls(order);
}

/** Two players change seats, in the same ball or between two. Unknown players change nothing. */
export function swapPlayers(balls: readonly BallSeats[], one: string, other: string): BallSeats[] {
  const seats = balls.flat();
  if (!seats.includes(one) || !seats.includes(other)) return [...balls];
  return inBalls(seats.map((id) => (id === one ? other : id === other ? one : id)));
}

/**
 * The balls in round 2. `orders` is the players in each ball in round 1 by
 * their place there, ball A first.
 *
 * Eight: the winners play the final and those who came second the bronze final,
 * and in ball 2 third meets third and fourth meets fourth. Sixteen: those with
 * the same place go together, A meets B and C meets D.
 */
export function nextRoundBalls(
  size: KnockoutSize,
  round2For: KnockoutRound2For,
  orders: readonly BallSeats[],
): BallSeats[] {
  if (orders.length !== size / BALL_PLAYERS) {
    throw new Error(`Round 1 has ${size / BALL_PLAYERS} balls, got ${orders.length}`);
  }
  const byRank = BALL_RANKS.flatMap((rank) => orders.map((order) => order[rank - 1]));
  const balls = inBalls(byRank);
  return round2For === 'top_four' ? balls.slice(0, 1) : balls;
}

/** What a match is called. `for_place` is the match for one place, 5 and down. */
export type KnockoutMatchName =
  | { name: 'round_of_16' | 'quarter_final' | 'semifinal' | 'final' | 'bronze_final' | 'placing' }
  | { name: 'for_place'; place: number };

/**
 * The name of a match in a ball. The id says only where the match stands in its
 * ball: `final` in round 1 is not the final. `null`: the ball has no such match.
 * Without a bracket it is a knockout for four.
 */
export function knockoutMatchName(
  bracket: KnockoutBracket | null | undefined,
  matchId: 'final' | 'bronze',
): KnockoutMatchName;
export function knockoutMatchName(
  bracket: KnockoutBracket | null | undefined,
  matchId: MiniCupMatchId,
): KnockoutMatchName | null;
export function knockoutMatchName(
  bracket: KnockoutBracket | null | undefined,
  matchId: MiniCupMatchId,
): KnockoutMatchName | null {
  const isFirstNine = matchId === 'sf1' || matchId === 'sf2';
  if (bracket?.round === 1) {
    if (matchId === 'bronze') return { name: 'placing' };
    if (bracket.size === 8) return { name: isFirstNine ? 'quarter_final' : 'semifinal' };
    return { name: isFirstNine ? 'round_of_16' : 'quarter_final' };
  }
  if (isFirstNine && bracket?.size === 8) return null;
  if (bracket && bracket.ball > 1) {
    if (isFirstNine) return { name: 'placing' };
    return { name: 'for_place', place: placeInRound2(bracket.ball, matchId === 'final' ? 1 : 3) };
  }
  if (isFirstNine) return { name: 'semifinal' };
  return { name: matchId === 'final' ? 'final' : 'bronze_final' };
}

/** What the winner of a ball in round 1 plays next. */
export function matchAfterRound1(size: KnockoutSize): 'final' | 'semifinal' {
  return size === 8 ? 'final' : 'semifinal';
}

/** The place in the whole knockout, from the place in the ball. Round 1 gives none. */
export function knockoutPlace(bracket: KnockoutBracket, rank: BallRank | null): number | null {
  return bracket.round === 1 || rank === null ? null : placeInRound2(bracket.ball, rank);
}

/**
 * The place a player shares when only the top four play round 2, from the place
 * in the ball in round 1. It is the best place they would have played for.
 * `null` for a player who plays round 2.
 */
export function sharedPlaceAfterRound1(
  size: KnockoutSize,
  round2For: KnockoutRound2For,
  rank: BallRank,
): number | null {
  const ball = ballInRound2(size, rank);
  return round2For === 'all' || ball === 1 ? null : placeInRound2(ball, 1);
}

/** The ball in round 2 a place in a ball in round 1 leads to, when everybody plays on. */
export function ballInRound2(size: KnockoutSize, rank: BallRank): number {
  return Math.ceil((rank * (size / BALL_PLAYERS)) / BALL_PLAYERS);
}

function placeInRound2(ball: number, rank: BallRank): number {
  return BALL_PLAYERS * (ball - 1) + rank;
}

function inBalls(userIds: readonly string[]): BallSeats[] {
  return Array.from(
    { length: userIds.length / BALL_PLAYERS },
    (_, i) => userIds.slice(i * BALL_PLAYERS, (i + 1) * BALL_PLAYERS) as BallSeats,
  );
}

/** The size the players make up. Any other number, or the same player twice, is a mistake in the caller. */
function sizeOf(userIds: readonly string[]): KnockoutSize {
  const size = KNOCKOUT_SIZES.find((s) => s === new Set(userIds).size);
  if (size === undefined || userIds.length !== size) {
    throw new Error(`A knockout is drawn from ${KNOCKOUT_SIZES.join(' or ')} different players`);
  }
  return size;
}
