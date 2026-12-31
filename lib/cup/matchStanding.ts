import { holesForRange, type HoleRange } from '@/lib/scoring/holeSegment';
import { alternateShotSideExtras, matchStrokeField, matchStrokeHandicap } from '@/lib/scoring/allocatedStrokes';
import { strokesForHole } from '@/lib/scoring/strokeAllocation';
import {
  isAlternateShotMatchplay,
  rowModeOf,
  type CardMode,
  type GameMode,
  type GameModeConfig,
} from '@/lib/scoring/modes/types';
import { foldTeamRows } from '@/lib/scoring/context/foldTeamRows';
import { ownedScoresByPlayer } from '@/lib/games/filledHoles';
import { playOrderOf } from '@/lib/games/nextHole';
import type { RoundCardWithdrawal } from './cupWithdrawalOutcome';
import { runCupBestBall } from './computeCupBestBallAward';
import { runCupMatchplay, type CupMatchScoringInput } from './computeCupMatchResult';

/**
 * The matches on one round card (#3174): how each stands, and the strokes each
 * player gets in it. Everything is worked out from the round card's strokes,
 * so the app can do it without a network connection.
 *
 * Pure, and shared: the app's hole page and «Matchene dine» read it from the
 * bundle, and the cup room's route reads it on the server. The numbers come
 * from the engines that decide the cup points, so a standing here and the
 * result later cannot disagree.
 */

export type RoundCardMatchPlayer = {
  userId: string;
  /** The side in the match, and the cup team. */
  team: 1 | 2;
  /** Frozen when the match started; `null` = it has not started. */
  courseHandicap: number | null;
  rawCourseHandicap: number | null;
  teeGender: string | null;
  withdrawnAt: string | null;
};

export type RoundCardMatch = {
  /** The match's own game id. */
  id: string;
  /** «Singel 1». Absent from an older server, which the app may still have stored. */
  label?: string | null;
  gameMode: string;
  modeConfig: unknown;
  holes: HoleRange;
  status: string;
  scoreVisibility: string;
  /** What the match is worth, with the cup's points filled in. */
  winPoints: number;
  tiePoints: number;
  /**
   * A player withdrew before the start and that decided the match: it is never
   * played, and stays not started (#1814). `null` = it is played.
   */
  withdrawal: RoundCardWithdrawal | null;
  players: RoundCardMatchPlayer[];
};

/** One of the course's holes, all 18 of them: each match picks its own. */
export type StandingHole = CupMatchScoringInput['holes'][number];
export type StandingScore = CupMatchScoringInput['scores'][number];

export type MatchStanding =
  /** Kept hidden until the organiser finishes the round. */
  | { state: 'hidden' }
  /** The handicaps are not set, so nothing can be said. */
  | { state: 'unknown' }
  | { state: 'not_started' }
  /** Decided by a withdrawal before the start, never played. */
  | { state: 'withdrawn'; winnerSide: 1 | 2 | 'tied' }
  /** `lead` is side 1's; negative = side 2 is ahead. */
  | { state: 'ongoing'; unit: StandingUnit; lead: number }
  | {
      state: 'decided';
      unit: StandingUnit;
      winnerSide: 1 | 2 | 'tied';
      /** Holes or strokes between the sides. */
      margin: number;
      /** «2&1», «1up», «AS», or the two totals for strokes. */
      formatted: string;
    };

/** Best ball on the fewest strokes is counted in strokes, every other match in holes. */
export type StandingUnit = 'holes' | 'strokes';

/** The side `userId` plays on, or `null` when they are not in the match. */
export function sideOf(match: RoundCardMatch, userId: string): 1 | 2 | null {
  return match.players.find((p) => p.userId === userId)?.team ?? null;
}

export function countsHole(match: Pick<RoundCardMatch, 'holes'>, holeNumber: number): boolean {
  return holeNumber >= match.holes.from && holeNumber <= match.holes.to;
}

/**
 * How the match stands after hole `through`. Later strokes are left out, so the
 * hole page can say «Stillingen etter hull 4» and mean it.
 */
export function computeMatchStanding(
  match: RoundCardMatch,
  courseHoles: readonly StandingHole[],
  scores: readonly StandingScore[],
  through = 18,
): MatchStanding {
  if (match.withdrawal) return { state: 'withdrawn', winnerSide: match.withdrawal.winnerSide };
  if (match.scoreVisibility === 'reveal' && match.status !== 'finished') return { state: 'hidden' };
  if (match.players.some((p) => p.courseHandicap === null)) return { state: 'unknown' };

  // A withdrawn four-ball player is left out, as in the cup points (#1814).
  const side = (team: 1 | 2) =>
    match.players
      .filter((p) => p.team === team)
      .filter((p) => match.gameMode !== 'fourball_matchplay' || p.withdrawnAt === null)
      .map((p) => ({
        userId: p.userId,
        courseHandicap: p.courseHandicap ?? 0,
        rawCourseHandicap: p.rawCourseHandicap,
        teeGender: p.teeGender,
      }));
  // In foursomes and greensome the engine reads the row of the captain. One who
  // deleted the account mid-round has holes on two rows (#2067), and so has one
  // whose withdrawal was undone: the match reads a round card.
  const teamRows = foldTeamRows({
    roster: match.players.map((p) => ({ user_id: p.userId, team_number: p.team, withdrawn_at: p.withdrawnAt })),
    rows: scores.filter((s) => s.holeNumber <= through).map((s) => ({ ...s, strokes: s.gross })),
    mode: rowModeOf(match.gameMode as GameMode, true),
    onto: 'teamCaptain',
  });
  const input = {
    side1: side(1),
    side2: side(2),
    holes: holesForRange(courseHoles, match.holes),
    scores: teamRows.map(({ userId, holeNumber, gross }) => ({ userId, holeNumber, gross })),
  };

  if (match.gameMode === 'best_ball') {
    const run = runCupBestBall(input);
    if (!run) return { state: 'unknown' };
    if (run.holesPlayed === 0) return { state: 'not_started' };
    const lead = run.side2Total - run.side1Total;
    if (run.holesPlayed < input.holes.length) return { state: 'ongoing', unit: 'strokes', lead };
    return {
      state: 'decided',
      unit: 'strokes',
      winnerSide: lead > 0 ? 1 : lead < 0 ? 2 : 'tied',
      margin: Math.abs(lead),
      formatted: `${run.side1Total}–${run.side2Total}`,
    };
  }

  const run = runCupMatchplay({
    ...input,
    gameId: match.id,
    gameMode: match.gameMode,
    modeConfig: match.modeConfig as CupMatchScoringInput['modeConfig'],
  });
  if (!run) return { state: 'unknown' };
  if (run.result) {
    const { winner, marginUp, formatted } = run.result;
    return {
      state: 'decided',
      unit: 'holes',
      winnerSide: winner === 'side1' ? 1 : winner === 'side2' ? 2 : 'tied',
      margin: marginUp,
      formatted,
    };
  }
  if (run.holesPlayed === 0) return { state: 'not_started' };
  return { state: 'ongoing', unit: 'holes', lead: run.holesUp };
}

/**
 * The strokes a player gets on a hole in one match, or `null` when it cannot be
 * said: they are not in the match, or the handicaps are not set yet. In
 * foursomes and greensome it is the team's strokes, the same for both.
 */
export function matchStrokesOnHole(
  match: RoundCardMatch,
  userId: string,
  courseHoles: readonly StandingHole[],
  holeNumber: number,
): number | null {
  const player = match.players.find((p) => p.userId === userId);
  const strokeIndex = courseHoles.find((h) => h.number === holeNumber)?.strokeIndex;
  if (!player || strokeIndex === undefined) return null;
  if (match.players.some((p) => p.courseHandicap === null)) return null;
  const mode = match.gameMode as GameMode;
  if (isAlternateShotMatchplay(mode)) {
    const side = (team: 1 | 2) =>
      match.players.filter((p) => p.team === team).map((p) => ({ ...p, courseHandicap: p.courseHandicap ?? 0 }));
    const { side1Extra, side2Extra } = alternateShotSideExtras(
      mode,
      match.modeConfig as GameModeConfig,
      side(1),
      side(2),
      holesForRange(courseHoles, match.holes),
    );
    return strokesForHole(player.team === 1 ? side1Extra : side2Extra, strokeIndex);
  }
  const roster = match.players.map((p) => ({ ...p, teamNumber: p.team }));
  const field = matchStrokeField(mode, roster, holesForRange(courseHoles, match.holes));
  const handicap = matchStrokeHandicap(mode, match.modeConfig as GameModeConfig, player, field);
  return handicap === null ? null : strokesForHole(handicap, strokeIndex);
}

/**
 * What a player's row on the hole page says about strokes, over all their
 * matches on the hole that are played. `null` = none, or one cannot be said.
 */
export type SeatStrokes =
  | { kind: 'same'; strokes: number }
  /** Strokes in `matches` of the `of` matches, from `min` to `max` in each. */
  | { kind: 'some'; min: number; max: number; matches: number; of: number };

export function seatStrokesOnHole(
  matches: readonly RoundCardMatch[],
  userId: string,
  courseHoles: readonly StandingHole[],
  holeNumber: number,
): SeatStrokes | null {
  const perMatch = matches
    .filter((m) => !m.withdrawal && countsHole(m, holeNumber) && sideOf(m, userId) !== null)
    .map((m) => matchStrokesOnHole(m, userId, courseHoles, holeNumber));
  if (perMatch.length === 0 || perMatch.some((n) => n === null)) return null;
  const strokes = perMatch as number[];
  if (strokes.every((n) => n === strokes[0])) return { kind: 'same', strokes: strokes[0] };
  const given = strokes.filter((n) => n !== 0);
  return {
    kind: 'some',
    min: Math.min(...given),
    max: Math.max(...given),
    matches: given.length,
    of: strokes.length,
  };
}

/**
 * The holes the whole group has a score on: one each with own ball, one per
 * team where the round card shares a ball (`mode`). Withdrawn players are not
 * waited for, and neither are those who have delivered: no more scores come
 * from them. Once everyone has delivered, a hole counts when anyone played it.
 */
export function completeHoles(
  scores: readonly StandingScore[],
  players: readonly {
    userId: string;
    team: number | null;
    withdrawnAt: string | null;
    submittedAt?: string | null;
  }[],
  mode: CardMode,
): ReadonlySet<number> {
  const owned = ownedScoresByPlayer({
    mode,
    players: players.map((p) => ({ user_id: p.userId, team_number: p.team, withdrawn_at: p.withdrawnAt })),
    scores: scores
      .filter((s) => s.gross !== null)
      .map((s) => ({ user_id: s.userId, hole_number: s.holeNumber })),
  });
  const playing = players
    .filter((p) => p.withdrawnAt === null)
    .map((p) => ({
      delivered: p.submittedAt != null,
      holes: new Set((owned.get(p.userId) ?? []).map((row) => row.hole_number)),
    }));
  const waitedFor = playing.filter((p) => !p.delivered);
  const played = new Set(playing.flatMap((p) => [...p.holes]));
  return new Set([...played].filter((hole) => waitedFor.every((p) => p.holes.has(hole))));
}

const COURSE = Array.from({ length: 18 }, (_, i) => i + 1);
/** This many empty holes in a row are holes left to play. Fewer can be holes the group skipped. */
const LEFT_TO_PLAY = 3;

/**
 * The course in the order the group plays it, or `null` when it cannot be known.
 * A cup round does not store where a group starts, so the start is read off the
 * holes where at least one of them has a stroke, as in a shotgun (`playOrderOf`):
 * the round begins after the longest run of empty holes round the course.
 *
 * When that run is shorter than three, «started on hole 10, hole 9 to go» and
 * «started on hole 1 and skipped hole 9» look the same. Only when the last one or
 * two holes on the course are the ones left is the start hole 1.
 *
 * A group that started later on the course and is past hole 1 has played hole 18.
 * If 18 is empty, the longest run is holes the group skipped from hole 1, and the
 * order is not known. Once 18 is scored too, the two look the same.
 */
export function groupPlayOrder(scores: readonly StandingScore[]): readonly number[] | null {
  const begun = new Set(scores.filter((s) => s.gross !== null).map((s) => s.holeNumber));
  const order = playOrderOf(COURSE, 'shotgun', begun);
  if (order[0] !== 1 && begun.has(1) && !begun.has(COURSE.length)) return null;
  // The order ends with the longest empty run.
  const run = order.length - 1 - order.map((hole) => begun.has(hole)).lastIndexOf(true);
  if (run >= LEFT_TO_PLAY) return order;
  const left = COURSE.filter((hole) => !begun.has(hole));
  return left.length > 0 && left[0] === COURSE.length - left.length + 1 ? COURSE : null;
}

/**
 * The order to look for the group's next hole in, or `null` when it cannot be
 * told. Holes the group skipped can hide the order towards the end of the round
 * (`groupPlayOrder`). While hole 18 is empty, the group is taken to be on its way
 * there from hole 1, so the next hole is after the highest one played.
 *
 * Known limit: a group that started on hole 10 and skipped 18 is sent to 18 until
 * it has a score. The holes alone cannot tell it from a start on hole 1.
 */
export function nextHoleOrder(scores: readonly StandingScore[]): readonly number[] | null {
  const lastBegun = scores.some((s) => s.gross !== null && s.holeNumber === COURSE.length);
  return groupPlayOrder(scores) ?? (lastBegun ? null : COURSE);
}

/**
 * The last hole the group finished. `null` before the first, and when the order
 * they play in cannot be known: then no hole is named. A group that started on
 * hole 10 and has played 10–18 and 1–2, is on hole 2, not 18. An empty hole on
 * the way does not hold it back.
 */
export function latestCompleteHole(
  scores: readonly StandingScore[],
  complete: ReadonlySet<number>,
): number | null {
  return groupPlayOrder(scores)?.filter((hole) => complete.has(hole)).at(-1) ?? null;
}

/**
 * The standing to show next to «Etter hull N», where N is `latestCompleteHole`.
 * Two players can be ahead of the rest of the group: their strokes on the holes
 * after N wait until the whole group is there. A decided match stays decided,
 * since that line names no hole.
 *
 * `now`: the match is on, but there is no N, or none of the match's holes is up
 * to N yet. Then it is the standing right now, and the view must not name a hole.
 */
export function standingAtLatestHole(
  match: RoundCardMatch,
  courseHoles: readonly StandingHole[],
  scores: readonly StandingScore[],
  complete: ReadonlySet<number>,
): { standing: MatchStanding; now: boolean } {
  const now = computeMatchStanding(match, courseHoles, scores);
  if (now.state !== 'ongoing') return { standing: now, now: false };
  const order = groupPlayOrder(scores);
  const latest = latestCompleteHole(scores, complete);
  if (order === null || latest === null) return { standing: now, now: true };
  const ahead = new Set(order.slice(order.indexOf(latest) + 1));
  const waiting = computeMatchStanding(match, courseHoles, scores.filter((s) => !ahead.has(s.holeNumber)));
  return waiting.state === 'not_started' ? { standing: now, now: true } : { standing: waiting, now: false };
}

/**
 * Which hole «Stillingen etter hull N» may name on hole `viewed`: the hole
 * itself when everyone has scored it, else the one before. `null` = no hole can
 * be named, and only the standing right now is true:
 *
 * - it is not known where the group started, or it did not start on hole 1
 * - a score is missing on the way
 * - the last hole everyone has scored is more than one behind the hole on screen,
 *   in the order the group plays: someone has stopped scoring, or the hole is
 *   further on than the group
 */
export function standingThrough(
  viewed: number,
  scores: readonly StandingScore[],
  complete: ReadonlySet<number>,
): number | null {
  if (!scores.some((s) => s.gross !== null)) return 0;
  const order = groupPlayOrder(scores);
  if (order === null || order[0] !== 1) return null;
  const latest = latestCompleteHole(scores, complete);
  const behind = order.indexOf(viewed) - (latest === null ? -1 : order.indexOf(latest));
  if (behind > 1) return null;
  for (let hole = 1; hole <= complete.size; hole += 1) if (!complete.has(hole)) return null;
  return Math.min(complete.has(viewed) ? viewed : viewed - 1, complete.size);
}

export type SideResult = 'ahead' | 'level' | 'behind' | 'won' | 'tied' | 'lost';

/** The standing seen from one side; `null` while there is none to see. */
export function resultForSide(standing: MatchStanding, side: 1 | 2): SideResult | null {
  if (standing.state === 'ongoing') {
    const lead = side === 1 ? standing.lead : -standing.lead;
    return lead > 0 ? 'ahead' : lead < 0 ? 'behind' : 'level';
  }
  if (standing.state === 'decided' || standing.state === 'withdrawn') {
    if (standing.winnerSide === 'tied') return 'tied';
    return standing.winnerSide === side ? 'won' : 'lost';
  }
  return null;
}

/** Points have at most one decimal, and 0.7 + 0.7 + 0.7 is not 2.1 in floating point. */
export const roundPoints = (points: number): number => Math.round(points * 10) / 10;

/** The decided matches added up for one player: «Vant 6 · likt 1 · tapte 3» and the points. */
export function tallyStandings(
  rows: readonly { match: RoundCardMatch; standing: MatchStanding; side: 1 | 2 }[],
): { won: number; tied: number; lost: number; points: number } {
  const tally = { won: 0, tied: 0, lost: 0, points: 0 };
  for (const { match, standing, side } of rows) {
    const result = resultForSide(standing, side);
    if (result === 'won') {
      tally.won += 1;
      tally.points += match.winPoints;
    } else if (result === 'tied') {
      tally.tied += 1;
      tally.points += match.tiePoints;
    } else if (result === 'lost') {
      tally.lost += 1;
    }
  }
  return { ...tally, points: roundPoints(tally.points) };
}
