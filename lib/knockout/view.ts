// A whole knockout as the screens get it (#3199): every ball with its matches,
// who meets whom next, and the places. The strokes are there only as the holes of a
// match: everybody in the knockout sees every match hole by hole, while it is played too.
//
// Pure file, no server imports: the app bundles it through Metro.
import { buildKnockoutBallConfig, buildMiniCupConfig, type MiniCupMatchId } from '@/lib/games/miniCup';
import type { GameStatus } from '@/lib/games/status';
import type { MiniCupDecision, MiniCupMatchLine, MiniCupResult } from '@/lib/scoring/modes/miniCup';
import {
  BALL_RANKS,
  knockoutMatchName,
  knockoutPlace,
  nextRoundBalls,
  sharedPlaceAfterRound1,
  type BallRank,
  type BallSeats,
  type KnockoutMatchName,
} from './bracket';
import {
  BALL_PLAYERS,
  knockoutBallCount,
  type KnockoutBracket,
  type KnockoutRound,
  type KnockoutRound2For,
  type KnockoutSize,
} from './setup';
import { matchCard, type MatchCard } from './matchCard';

export type KnockoutMatchView = {
  id: MiniCupMatchId;
  name: KnockoutMatchName;
  from: number;
  to: number;
  status: MiniCupMatchLine['status'];
  sides: [string | null, string | null];
  /** Nobody sits where a player should be. The other `null` in `sides` is a match that is not decided. */
  isSeatEmpty: boolean;
  winnerUserId: string | null;
  decision: MiniCupDecision | null;
  /** Counted over every hole played, also after the match was won. `result` is «2&1» when it was won on the course. */
  score: { holesUp: number; holesPlayed: number; holesRemaining: number; result: string | null } | null;
  /** The holes at least one of the two has no score on. Empty while a player is unknown. */
  openHoles: number[];
  /** The match hole by hole. A server older than the app does not send the two. */
} & Partial<MatchCard>;

export type KnockoutBallView = {
  round: KnockoutRound;
  /** From 1. Ball A in round 1 is 1. */
  ball: number;
  gameId: string;
  status: GameStatus;
  teeOffAt: string | null;
  /** When it went out. `null` before that. */
  startedAt: string | null;
  /** The zone the tee-off is shown in. `null` for a round without one. */
  timeZone: string | null;
  players: { userId: string; seat: number; rank: BallRank | null }[];
  matches: KnockoutMatchView[];
  /**
   * The players by place, once the places stand: the ball is finished and every
   * match has a winner. After round 2 is set up it is the order round 2 came from.
   */
  order: BallSeats | null;
  /** The card gives another order now than the one round 2 was set up from. */
  changedAfterLock: boolean;
};

/** A seat in round 2 before it is set up: the player, or the place in a ball that is still out. */
export type UpcomingSeat = { userId: string } | { rank: BallRank; ball: number };

export type KnockoutState =
  | 'round1'
  /** Every match in round 1 has a winner, and round 2 is not set up. */
  | 'round1_done'
  | 'round2'
  | 'finished'
  /** A ball in round 1 is deleted before round 2 was set up. */
  | 'stopped';

export type KnockoutView = {
  id: string;
  name: string;
  createdBy: string;
  size: KnockoutSize;
  round2For: KnockoutRound2For;
  state: KnockoutState;
  /** The one who made it has deleted the account, so only an admin can set up round 2. */
  organiserGone: boolean;
  balls: KnockoutBallView[];
  /** The balls that are deleted. */
  missing: { round: KnockoutRound; ball: number }[];
  /** Round 2, ball by ball and seat by seat. Empty once it is set up, and when it cannot be. */
  upcoming: UpcomingSeat[][];
  /** By place. `shared`: the player did not go on to round 2. */
  places: { userId: string; place: number; shared: boolean }[];
  players: Record<string, { name: string | null }>;
};

/** One ball as the database and the engine have it. */
export type BallInput = {
  round: KnockoutRound;
  ball: number;
  gameId: string;
  status: GameStatus;
  teeOffAt: string | null;
  startedAt: string | null;
  timeZone: string | null;
  lockedOrder: BallSeats | null;
  result: MiniCupResult | null;
};

export type KnockoutInput = Pick<KnockoutView, 'id' | 'name' | 'createdBy' | 'size' | 'round2For' | 'organiserGone' | 'players'> & {
  balls: BallInput[];
};

export function buildKnockoutView(input: KnockoutInput): KnockoutView {
  const { size, round2For, balls: rows, ...rest } = input;
  // The lock belongs to round 2: when round 2 is deleted, the cards count again.
  const isLocked = rows.some((row) => row.round === 2);
  const balls = rows
    .map((row) => ballView(size, isLocked ? row : { ...row, lockedOrder: null }))
    .sort((a, b) => a.round - b.round || a.ball - b.ball);
  const missing = missingBalls(size, round2For, balls);
  const state = stateOf(balls, missing);
  return {
    ...rest,
    size,
    round2For,
    state,
    balls,
    missing,
    upcoming: state === 'round1' || state === 'round1_done' ? upcomingBalls(size, round2For, balls) : [],
    places: placesSoFar(size, round2For, balls),
  };
}

function ballView(size: KnockoutSize, { result, lockedOrder, ...ball }: BallInput): KnockoutBallView {
  const bracket: KnockoutBracket = { size, round: ball.round, ball: ball.ball };
  const players = result?.players ?? [];
  return {
    ...ball,
    players: players.map(({ userId, seat, rank }) => ({ userId, seat, rank })),
    matches: (result?.matches ?? []).flatMap((match) => matchView(bracket, match)),
    order: lockedOrder ?? (ball.status === 'finished' ? orderOf(players) : null),
    changedAfterLock: lockedOrder !== null && isAnotherOrder(lockedOrder, players),
  };
}

/** The players stand in other places now than in `order`. */
export function isAnotherOrder(order: BallSeats, players: MiniCupResult['players']): boolean {
  return order.some((userId, i) => players.find((p) => p.userId === userId)?.rank !== i + 1);
}

/** The four by place, or `null` while a place is open. */
function orderOf(players: MiniCupResult['players']): BallSeats | null {
  const order = BALL_RANKS.flatMap((rank) => players.find((p) => p.rank === rank)?.userId ?? []);
  return order.length === BALL_PLAYERS ? (order as BallSeats) : null;
}

/** One match, or nothing when the ball has no such match. Without a bracket it is a knockout for four. */
export function matchView(bracket: KnockoutBracket | null, line: MiniCupMatchLine): KnockoutMatchView[] {
  const name = knockoutMatchName(bracket, line.id);
  if (!name) return [];
  const { id, from, to, status, sides, winnerUserId, decision, match: played } = line;
  const score = played && {
    holesUp: played.holesUp,
    holesPlayed: played.holesPlayed,
    holesRemaining: played.holesRemaining,
    result: played.result?.formatted ?? null,
  };
  const openHoles = (played?.holes ?? [])
    .filter((hole) => hole.side1Gross === null || hole.side2Gross === null)
    .map((hole) => hole.holeNumber);
  const config = bracket ? buildKnockoutBallConfig({ bracket }) : buildMiniCupConfig();
  const setup = config.matches.find((match) => match.id === id);
  const isSeatEmpty = sides.some((side, i) => side === null && setup !== undefined && 'seat' in setup.sides[i]);
  return [{ id, name, from, to, status, sides, isSeatEmpty, winnerUserId, decision, score, openHoles, ...matchCard(line) }];
}

/** The balls that should be there. Round 2 is asked for as soon as one of its balls is. */
function missingBalls(size: KnockoutSize, round2For: KnockoutRound2For, balls: KnockoutBallView[]) {
  const rounds: KnockoutRound[] = balls.some((b) => b.round === 2) ? [1, 2] : [1];
  return rounds.flatMap((round) =>
    Array.from({ length: knockoutBallCount(size, round, round2For) }, (_, i) => ({ round, ball: i + 1 })).filter(
      ({ ball }) => !balls.some((b) => b.round === round && b.ball === ball),
    ),
  );
}

function stateOf(balls: KnockoutBallView[], missing: KnockoutView['missing']): KnockoutState {
  const round2 = balls.filter((b) => b.round === 2);
  if (round2.length > 0) return round2.every((b) => b.order) ? 'finished' : 'round2';
  if (missing.length > 0) return 'stopped';
  return balls.every((b) => b.order) ? 'round1_done' : 'round1';
}

/** The rule for round 2 works on names, so each seat goes through it as a key. */
function upcomingBalls(size: KnockoutSize, round2For: KnockoutRound2For, balls: KnockoutBallView[]): UpcomingSeat[][] {
  const seats = new Map<string, UpcomingSeat>();
  const orders = balls.map(({ ball, order }) =>
    BALL_RANKS.map((rank) => {
      const key = `${ball}:${rank}`;
      seats.set(key, order ? { userId: order[rank - 1] } : { rank, ball });
      return key;
    }),
  );
  return nextRoundBalls(size, round2For, orders as BallSeats[]).map((ball) => ball.map((key) => seats.get(key)!));
}

/**
 * A place counts when the ball that gives it is finished. A player who took a
 * seat in round 2 plays for a place there, and shares none from round 1.
 */
function placesSoFar(size: KnockoutSize, round2For: KnockoutRound2For, balls: KnockoutBallView[]): KnockoutView['places'] {
  const inRound2 = new Set(balls.filter((b) => b.round === 2).flatMap((b) => b.players.map((p) => p.userId)));
  return balls
    .flatMap(({ round, ball, order }) =>
      (order ?? []).flatMap((userId, i) => {
        const rank = (i + 1) as BallRank;
        const own = knockoutPlace({ size, round, ball }, rank);
        const place = own ?? (inRound2.has(userId) ? null : sharedPlaceAfterRound1(size, round2For, rank));
        return place === null ? [] : [{ userId, place, shared: own === null }];
      }),
    )
    .sort((a, b) => a.place - b.place);
}

/** It has a winner the organiser did not choose, so there is nothing to decide. */
export const isWonOnTheCourse = ({ status, decision }: Pick<MiniCupMatchLine, 'status' | 'decision'>): boolean =>
  status === 'decided' && decision?.by !== 'organiser';

/**
 * Whether the organiser can say who won. Nobody has won it on the course, both
 * players are known, and round 2 is not made from it. The server has the same
 * rule, word by word (`awardMatch.ts`).
 */
export function canDecideMatch(view: KnockoutView, ball: KnockoutBallView, match: KnockoutMatchView): boolean {
  const isStarted = ball.status === 'active' || ball.status === 'finished';
  const isLocked = view.balls.some((other) => other.round > ball.round);
  return isStarted && !isLocked && !match.sides.includes(null) && !isWonOnTheCourse(match);
}

/**
 * Only the organiser and a global admin run a knockout. A player in it is told
 * so. Anybody else gets the answer for one that does not exist, as when they read it.
 */
export function organiserRefusal(
  view: KnockoutView,
  { actorId, isAdmin }: { actorId: string; isAdmin: boolean },
): 'not_organiser' | 'not_found' | null {
  if (isAdmin || view.createdBy === actorId) return null;
  const isPlayer = view.balls.some((ball) => ball.players.some((p) => p.userId === actorId));
  return isPlayer ? 'not_organiser' : 'not_found';
}
