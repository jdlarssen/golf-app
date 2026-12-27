// What comes next for one player in a knockout (#3199): the match they are in,
// the match they wait for, or the place they ended on. Home, the hole page and
// the knockout's own page all ask here.
//
// Pure file, no server imports: the app bundles it through Metro.
import { buildKnockoutBallConfig, type MiniCupMatchId } from '@/lib/games/miniCup';
import { ballInRound2, knockoutMatchName, type BallRank, type KnockoutMatchName } from './bracket';
import type { KnockoutRound } from './setup';
import type { KnockoutBallView, KnockoutView, UpcomingSeat } from './view';

export type KnockoutStep =
  | {
      kind: 'match';
      round: KnockoutRound;
      ball: number;
      /** `null` until round 2 is set up. */
      gameId: string | null;
      matchId: MiniCupMatchId;
      name: KnockoutMatchName;
      /** `null`: another match in the same ball decides it. */
      opponent: UpcomingSeat | null;
    }
  /** The player has nothing left to play in the ball, and the ball is not decided. */
  | { kind: 'waiting' }
  | { kind: 'done'; place: number; shared: boolean }
  /** Somebody else plays round 2 instead. */
  | { kind: 'out' }
  /** A ball the player needs is deleted. */
  | { kind: 'stopped' };

/** `null`: the player is not in this knockout. */
export function knockoutStepFor(view: KnockoutView, userId: string): KnockoutStep | null {
  const ballIn = (round: KnockoutRound) =>
    view.balls.find((b) => b.round === round && b.players.some((p) => p.userId === userId));
  const last = ballIn(2) ?? ballIn(1);
  if (!last) return null;
  const ended = view.places.find((p) => p.userId === userId);
  if (ended) return { kind: 'done', place: ended.place, shared: ended.shared };
  if (view.state === 'stopped') return { kind: 'stopped' };
  if (last.round === 1 && view.balls.some((b) => b.round === 2)) return notInRound2(view, last, userId);
  if (!last.order) return last.status === 'finished' ? { kind: 'waiting' } : openMatch(last, userId);
  return matchInRound2(view, userId) ?? { kind: 'waiting' };
}

/** Round 2 is set up without the player: their ball there is deleted, or somebody took the seat. */
function notInRound2(view: KnockoutView, { order }: KnockoutBallView, userId: string): KnockoutStep {
  const rank = ((order?.indexOf(userId) ?? -1) + 1) as BallRank | 0;
  const ball = rank === 0 ? null : ballInRound2(view.size, rank);
  const isDeleted = view.missing.some((m) => m.round === 2 && m.ball === ball);
  return { kind: isDeleted ? 'stopped' : 'out' };
}

function openMatch(ball: KnockoutBallView, userId: string): KnockoutStep {
  const match = ball.matches.find((m) => m.status !== 'decided' && m.sides.includes(userId));
  if (!match) return { kind: 'waiting' };
  const other = match.sides[0] === userId ? match.sides[1] : match.sides[0];
  return {
    kind: 'match',
    round: ball.round,
    ball: ball.ball,
    gameId: ball.gameId,
    matchId: match.id,
    name: match.name,
    opponent: other === null ? null : { userId: other },
  };
}

/** The first match in a round 2 nobody has set up yet. */
function matchInRound2(view: KnockoutView, userId: string): KnockoutStep | null {
  const index = view.upcoming.findIndex((seats) => seats.some((s) => 'userId' in s && s.userId === userId));
  if (index < 0) return null;
  const seats = view.upcoming[index];
  const seat = seats.findIndex((s) => 'userId' in s && s.userId === userId) + 1;
  const bracket = { size: view.size, round: 2, ball: index + 1 } as const;
  for (const { id, sides } of buildKnockoutBallConfig({ bracket }).matches) {
    const inMatch = sides.flatMap((side) => ('seat' in side ? side.seat : []));
    const name = knockoutMatchName(bracket, id);
    if (!name || !inMatch.includes(seat)) continue;
    const other = inMatch.find((s) => s !== seat)!;
    return { kind: 'match', round: 2, ball: index + 1, gameId: null, matchId: id, name, opponent: seats[other - 1] };
  }
  return null;
}
