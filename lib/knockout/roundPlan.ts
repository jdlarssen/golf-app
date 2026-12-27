// A round of a knockout as the app sends it, and what each ball is called and
// when it goes out (#3199). The server and the app read the same shape.
//
// Pure file, no server imports: the app bundles it through Metro.
import { isTimeZone } from '@/lib/format/zoneTime';
import { isTeeInterval, startGroupTeeOffAt, type TeeInterval } from '@/lib/games/flightTeeTimes';
import { MINI_CUP_TIE_RULES, type MiniCupTieRule } from '@/lib/games/miniCup';
import { isUuid } from '@/lib/url/isUuid';
import type { BallSeats } from './bracket';
import {
  BALL_PLAYERS,
  KNOCKOUT_DRAWS,
  KNOCKOUT_ROUND2_FOR,
  KNOCKOUT_SIZES,
  type KnockoutBracket,
  type KnockoutDraw,
  type KnockoutRound,
  type KnockoutRound2For,
  type KnockoutSize,
} from './setup';

/** Who plays in each ball, and where and when they play. */
export type RoundPlan = {
  /** Ball by ball, the players on seat 1–4. */
  balls: BallSeats[];
  courseId: string;
  teeBoxId: string;
  /** The first ball. The others follow, `intervalMinutes` apart. */
  firstTeeOffAt: string;
  intervalMinutes: TeeInterval;
  timezone: string;
};

/** A new knockout with its first round. */
export type KnockoutRequest = RoundPlan & {
  /** Made on the phone, so a second tap finds the knockout from the first. */
  id: string;
  name: string;
  size: KnockoutSize;
  tie: MiniCupTieRule;
  draw: KnockoutDraw;
  round2For: KnockoutRound2For;
  /** The share of the handicap, the same in every ball. */
  allowancePct: number;
  /** The players hear about their ball the evening before. */
  eveningReminder: boolean;
};

/** The balls have letters in round 1 and numbers in round 2, so «ball A» is always from round 1. */
export function ballLabel(round: KnockoutRound, ball: number): string {
  return round === 1 ? String.fromCharCode(64 + ball) : String(ball);
}

/** The name of the game a ball is. It stands in the invitation, on Home and in the history. */
export function ballGameName(name: string, round: KnockoutRound, ball: number): string {
  return `${name}, runde ${round}, ball ${ballLabel(round, ball)}`;
}

/**
 * The name of the knockout and the «, runde 1, ball A» behind it, from the name
 * of the game. A ball the organiser has given another name is all name.
 */
export function splitBallName(gameName: string, bracket: KnockoutBracket): { name: string; ball: string } {
  const ball = ballGameName('', bracket.round, bracket.ball);
  return gameName.endsWith(ball) && gameName !== ball
    ? { name: gameName.slice(0, -ball.length), ball }
    : { name: gameName, ball: '' };
}

export function ballTeeOffs(firstTeeOffAt: string, intervalMinutes: TeeInterval, balls: number): string[] {
  return Array.from({ length: balls }, (_, i) => startGroupTeeOffAt(firstTeeOffAt, i + 1, intervalMinutes));
}

/** `null` when something is missing or is not one of the choices: the app never sends that. */
export function readRoundPlan(body: Record<string, unknown>): RoundPlan | null {
  const { balls, courseId, teeBoxId, firstTeeOffAt, intervalMinutes, timezone } = body;
  if (!Array.isArray(balls) || balls.length === 0) return null;
  const seats = balls.map(readBall).filter((ball) => ball !== null);
  const course = readId(courseId);
  const tee = readId(teeBoxId);
  const time = readTime(firstTeeOffAt);
  if (seats.length !== balls.length || !course || !tee || !time) return null;
  if (!isTeeInterval(intervalMinutes) || !isTimeZone(timezone)) return null;
  return { balls: seats, courseId: course, teeBoxId: tee, firstTeeOffAt: time, intervalMinutes, timezone };
}

export function readKnockoutRequest(body: Record<string, unknown>): KnockoutRequest | null {
  const plan = readRoundPlan(body);
  const size = KNOCKOUT_SIZES.find((s) => s === (plan?.balls.length ?? 0) * BALL_PLAYERS);
  const tie = MINI_CUP_TIE_RULES.find((rule) => rule === body.tie);
  const draw = KNOCKOUT_DRAWS.find((way) => way === body.draw);
  const round2For = KNOCKOUT_ROUND2_FOR.find((choice) => choice === body.round2For);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const id = readId(body.id);
  const { allowancePct, eveningReminder } = body;
  if (!plan || !size || !tie || !draw || !round2For || !name || !id) return null;
  if (typeof allowancePct !== 'number' || !Number.isInteger(allowancePct)) return null;
  if (allowancePct < 0 || allowancePct > 100 || typeof eveningReminder !== 'boolean') return null;
  return { ...plan, id, name, size, tie, draw, round2For, allowancePct, eveningReminder };
}

/** An id the way the database writes it, so two of them can be compared. `null` for anything else. */
export function readId(value: unknown): string | null {
  return typeof value === 'string' && isUuid(value) ? value.toLowerCase() : null;
}

/** A moment with its zone, as `toISOString` writes it. `null` for anything else. */
function readTime(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d.*(Z|[+-]\d\d:\d\d)$/.test(value)) return null;
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? null : time.toISOString();
}

function readBall(value: unknown): BallSeats | null {
  if (!Array.isArray(value) || value.length !== BALL_PLAYERS) return null;
  const ids = value.flatMap((id) => readId(id) ?? []);
  return ids.length === BALL_PLAYERS ? (ids as BallSeats) : null;
}
