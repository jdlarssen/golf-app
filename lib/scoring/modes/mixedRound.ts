// A round for four friends with new teams along the way (#3209): 18 holes in
// parts, and each part has its own game and its own teams. Every player
// collects points alone. The setup and who meets whom live in
// `lib/games/mixedRound.ts`; `holeContest` finds who wins a hole. This module
// adds the strokes, the withdrawn players, the points and the places.
//
// Everything is scored from the card every time and nothing is stored. That is
// why a corrected stroke moves the points with it, and why a withdrawal that is
// undone leaves no trace.

import { isFourSeat } from '@/lib/games/fourSeats';
import {
  matchupsForPart,
  MIXED_ROUND_DEFAULTS,
  MIXED_ROUND_PLAYERS,
  readMixedRoundConfig,
  type MixedRoundConfig,
  type MixedRoundGame,
  type MixedRoundPart,
  type MixedRoundScoring,
} from '@/lib/games/mixedRound';
import { applyAllowance, strokeBasis } from '../courseHandicap';
import { matchDifferenceStrokes } from '../matchStrokes';
import { parDifferenceStrokes, withParDifference } from '../parDifference';
import { strokesForHole } from '../strokeAllocation';
import { holeContest, type HoleContest } from './holeContest';
import type { GameModeConfig, ScoringContext, ScoringPlayer } from './types';

export type MixedRoundInput = Pick<ScoringContext, 'players' | 'holes' | 'scores'> & {
  withdrawnUserIds: readonly string[];
};

/** A number for each of the four players, by user id. */
type ByUser = Record<string, number>;

export interface MixedRoundHoleMatch {
  /** The user ids on each side, withdrawn players included. */
  sides: string[][];
  /** Its sides are indexes in `sides`. */
  contest: HoleContest;
}

export interface MixedRoundHoleLine {
  holeNumber: number;
  /** The part the hole is in: an index in `parts`. */
  partIndex: number;
  game: MixedRoundGame;
  /** What the hole gives by itself. 0 in a part with one sum. */
  ownPoints: number;
  /**
   * The points moved here from level holes before it. `null` when the hole
   * before is still open, so nobody knows yet.
   */
  carriedPoints: number | null;
  matches: MixedRoundHoleMatch[];
  /** The strokes each player gets on the hole. Empty when the course has no such hole. */
  strokes: ByUser;
  /** The points each player got on the hole. */
  points: ByUser;
}

export interface MixedRoundPartMatch {
  sides: string[][];
  /**
   * The leader has won more holes than the next best can still reach. A match
   * that ends level is never decided: it has no open holes left instead.
   */
  decided: boolean;
  /** The holes that are neither won nor level. */
  openHoles: number;
  /** The holes each side has won, in the order of `sides`. */
  holesWon: number[];
  /** The holes that can still give points. Unlike `openHoles` without those a withdrawal took them off. */
  holesLeft: number;
}

export interface MixedRoundPartLine {
  /** The part as it is set up. */
  part: MixedRoundPart;
  matches: MixedRoundPartMatch[];
  /** The points each player got in the part, from its holes or as one sum. */
  points: ByUser;
}

export interface MixedRoundPlayerLine {
  userId: string;
  /** `game_players.team_number`, 1–4. */
  seat: number;
  points: number;
  /** 1, 1, 3 when two share the first place. `null` for a withdrawn player, and when nothing is scored. */
  rank: number | null;
  /** The others with the same place. */
  tiedWith: string[];
  withdrawn: boolean;
}

export interface MixedRoundResult {
  kind: 'mixed_round';
  /** `unknown`: this build does not know the setup, and has scored nothing. */
  setup: 'known' | 'unknown';
  scoring: MixedRoundScoring;
  /** Hole 1 to 18. Empty when nothing is scored. */
  holes: MixedRoundHoleLine[];
  parts: MixedRoundPartLine[];
  /** By place, the withdrawn players last. */
  players: MixedRoundPlayerLine[];
  /**
   * «After 12 holes»: how many holes have no open match, and one or more that is
   * won or level.
   */
  holesCounted: number;
}

/**
 * The strokes always come from the difference in the match. The helper decides
 * that from a match play config, so it gets this one, never the round's own.
 */
const DIFFERENCE_CONFIG: GameModeConfig = {
  kind: 'singles_matchplay',
  team_size: 1,
  teams_count: 2,
  match_strokes: 'difference',
};

/** The round from the shared context (`lib/scoring/index.ts`). */
export function compute(ctx: ScoringContext): MixedRoundResult {
  return computeMixedRound(ctx.game.mode_config, {
    ...ctx,
    withdrawnUserIds: ctx.withdrawnUserIds ?? [],
  });
}

/** `rawConfig` is `games.mode_config` as it is stored. */
export function computeMixedRound(rawConfig: unknown, input: MixedRoundInput): MixedRoundResult {
  const config = readMixedRoundConfig(rawConfig);
  const seated = input.players.filter((p) => isFourSeat(p.teamNumber));
  const everySeatOnce =
    seated.length === MIXED_ROUND_PLAYERS &&
    new Set(seated.map((p) => p.teamNumber)).size === MIXED_ROUND_PLAYERS;

  const scored = config !== null && everySeatOnce ? playRound(config, seated, input) : null;
  return {
    kind: 'mixed_round',
    setup: config === null ? 'unknown' : 'known',
    scoring: config?.scoring ?? MIXED_ROUND_DEFAULTS.scoring,
    holes: scored?.holes ?? [],
    parts: scored?.parts ?? [],
    players: placedPlayers(seated, input.withdrawnUserIds, scored?.parts ?? null),
    holesCounted: scored?.holes.filter(isCounted).length ?? 0,
  };
}

/**
 * The strokes a player gets on a hole, from the part the hole is in. `null`
 * when the result does not have the player or the hole.
 */
export function mixedRoundStrokesOnHole(
  result: MixedRoundResult,
  userId: string,
  holeNumber: number,
): number | null {
  const hole = result.holes.find((h) => h.holeNumber === holeNumber);
  return hole?.strokes[userId] ?? null;
}

/** What every part of the round is scored from. */
interface Round {
  config: MixedRoundConfig;
  /** All four, one per seat. */
  players: ScoringPlayer[];
  holes: ScoringContext['holes'];
  grossOf: (userId: string, holeNumber: number) => number | null;
  /** Who the hole is played between. Nobody when a withdrawal takes the points off it. */
  playersIn: (holeNumber: number) => ReadonlySet<string>;
  /**
   * Whether the player shares in the points of a hole: always, until they
   * withdrew. A partner who had picked up keeps the points when they withdraw
   * later.
   */
  sharesIn: (userId: string, holeNumber: number) => boolean;
}

function playRound(
  config: MixedRoundConfig,
  players: ScoringPlayer[],
  { holes, scores, withdrawnUserIds }: MixedRoundInput,
): { holes: MixedRoundHoleLine[]; parts: MixedRoundPartLine[] } {
  const gross = new Map(scores.map((s) => [`${s.userId}#${s.holeNumber}`, s.gross]));
  const grossOf: Round['grossOf'] = (userId, holeNumber) =>
    gross.get(`${userId}#${holeNumber}`) ?? null;

  const withdrawn = players.map((p) => p.userId).filter((id) => withdrawnUserIds.includes(id));
  const lastScoredHole = (userId: string) =>
    Math.max(0, ...scores.filter((s) => s.userId === userId && s.gross !== null).map((s) => s.holeNumber));
  // With «no points», the points end after the last hole with a score from the
  // withdrawn player. With two of them, the one who left first decides.
  const stopsAfter =
    config.withdrawal === 'stop' ? Math.min(Infinity, ...withdrawn.map(lastScoredHole)) : Infinity;

  const playersIn: Round['playersIn'] = (holeNumber) => {
    if (holeNumber > stopsAfter) return new Set();
    const isIn = (userId: string) =>
      config.withdrawal === 'stop' ||
      !withdrawn.includes(userId) ||
      grossOf(userId, holeNumber) !== null;
    const ids = players.map((p) => p.userId).filter(isIn);
    return new Set(ids.length < 2 ? [] : ids);
  };
  // The hole a player withdrew on is not stored: they are taken to have played to
  // the last hole they have a score on.
  const sharesIn: Round['sharesIn'] = (userId, holeNumber) =>
    !withdrawn.includes(userId) || holeNumber <= lastScoredHole(userId);

  const round: Round = { config, players, holes, grossOf, playersIn, sharesIn };
  const played = config.parts.map((part, i) => playPart(round, part, i));
  return { holes: played.flatMap((p) => p.holes), parts: played.map((p) => p.line) };
}

/** A match of a part, with the strokes each player has for the whole course in it. */
interface Match {
  sides: ScoringPlayer[][];
  strokes: ByUser;
}

function playPart(
  round: Round,
  part: MixedRoundPart,
  partIndex: number,
): { holes: MixedRoundHoleLine[]; line: MixedRoundPartLine } {
  const matches: Match[] = matchupsForPart(part).map((seats) => {
    const sides = seats.map((side) =>
      side.map((seat) => round.players.find((p) => p.teamNumber === seat)!),
    );
    return { sides, strokes: matchStrokes(round, part, sides.flat()) };
  });

  const holes: MixedRoundHoleLine[] = [];
  /** The holes each player has won, alone or on the team. */
  const wonByPlayer = zeroFor(round.players);
  for (let holeNumber = part.from; holeNumber <= part.to; holeNumber++) {
    const carriedPoints = carriedFrom(part, holes.at(-1));
    const hole = playHole(round, matches, holeNumber);
    const ownPoints = part.per === 'hole' ? part.points : 0;
    const points = zeroFor(round.players);

    hole.matches.forEach(({ contest }, m) => {
      const sharing = (side: number) =>
        matches[m].sides[side].map((p) => p.userId).filter((id) => round.sharesIn(id, holeNumber));
      if (contest.status === 'won') {
        for (const id of sharing(contest.side)) {
          wonByPlayer[id] += 1;
          points[id] += ownPoints + (carriedPoints ?? 0);
        }
      } else if (contest.status === 'tied' && tieRuleOf(part) === 'half') {
        for (const id of contest.sides.flatMap(sharing)) points[id] += ownPoints / 2;
      }
    });

    holes.push({
      holeNumber,
      partIndex,
      game: part.game,
      ownPoints,
      carriedPoints,
      matches: hole.matches,
      strokes: hole.strokes,
      points,
    });
  }

  const results = matches.map((match, m) => partMatch(match, holes.map((h) => h.matches[m].contest)));
  const points = zeroFor(round.players);
  if (part.per === 'hole') {
    for (const hole of holes) for (const id in hole.points) points[id] += hole.points[id];
  } else {
    results.forEach(({ decided, openHoles, leaders }, m) => {
      const level = openHoles === 0 && leaders.length > 1;
      const sum = decided ? part.points : level && tieRuleOf(part) === 'half' ? part.points / 2 : 0;
      for (const { userId } of leaders.flatMap((side) => matches[m].sides[side])) {
        // A withdrawn player shares in a part they won a hole in, or played to the end.
        if (wonByPlayer[userId] > 0 || round.sharesIn(userId, part.to)) points[userId] += sum;
      }
    });
  }

  const line = {
    part,
    matches: results.map(({ decided, openHoles, holesWon, holesLeft }, m) => ({
      sides: userIds(matches[m]),
      decided,
      openHoles,
      holesWon,
      holesLeft,
    })),
    points,
  };
  return { holes, line };
}

/** The points a hole gets from the one before it in the part. */
function carriedFrom(part: MixedRoundPart, before: MixedRoundHoleLine | undefined): number | null {
  if (tieRuleOf(part) !== 'carry' || before === undefined) return 0;
  // A part that moves points is all against all, with one match.
  switch (before.matches[0].contest.status) {
    case 'open':
      return null;
    case 'tied':
      return before.ownPoints + (before.carriedPoints ?? 0);
    case 'won':
    case 'none':
      return 0;
  }
}

/** Who wins the hole in each match, on the strokes of the part. */
function playHole(
  { holes, grossOf, playersIn }: Round,
  matches: readonly Match[],
  holeNumber: number,
): { matches: MixedRoundHoleMatch[]; strokes: ByUser } {
  const inOnHole = playersIn(holeNumber);
  const course = holes.find((h) => h.number === holeNumber);
  const strokes: ByUser = {};
  if (course) {
    for (const match of matches) {
      for (const id in match.strokes) {
        strokes[id] = strokesForHole(match.strokes[id], course.strokeIndex);
      }
    }
  }

  const contestOf = (match: Match): HoleContest => {
    if (!course) return { status: 'open' };
    return holeContest(
      match.sides.map((side) =>
        side
          .filter((p) => inOnHole.has(p.userId))
          .map(({ userId }) => {
            const gross = grossOf(userId, holeNumber);
            return gross === null ? null : gross - strokes[userId];
          }),
      ),
    );
  };
  return {
    matches: matches.map((match) => ({ sides: userIds(match), contest: contestOf(match) })),
    strokes,
  };
}

/** How the match stands over the holes of the part, and the sides with the most holes won. */
function partMatch(
  { sides }: Match,
  contests: readonly HoleContest[],
): Omit<MixedRoundPartMatch, 'sides'> & { leaders: number[] } {
  const holesWon = sides.map(
    (_, side) => contests.filter((c) => c.status === 'won' && c.side === side).length,
  );
  const holesLeft = contests.filter((c) => c.status === 'open').length;
  const openHoles = holesLeft + contests.filter((c) => c.status === 'none').length;
  const [most, nextMost] = [...holesWon].sort((a, b) => b - a);
  return {
    decided: most - nextMost > openHoles,
    openHoles,
    holesWon,
    holesLeft,
    leaders: holesWon.flatMap((won, side) => (won === most ? [side] : [])),
  };
}

/**
 * The strokes each player in a match has for the whole course: the difference to
 * the lowest in the match, then the difference in par over the 18 holes. The
 * share is taken of the difference in best ball, and of each player's own
 * handicap in the other games.
 */
function matchStrokes({ config, holes }: Round, part: MixedRoundPart, players: ScoringPlayer[]): ByUser {
  if (config.scoring === 'gross') return zeroFor(players);

  const { best_ball, own } = config.allowance;
  const handicaps = players.map((p) => {
    const basis = strokeBasis(p.courseHandicap, p.rawCourseHandicap);
    return part.game === 'best_ball' ? basis : applyAllowance(basis, own);
  });
  const pct = part.game === 'best_ball' ? best_ball : 100;
  const lowest = Math.min(...handicaps);
  const tees = players.map((p) => p.teeGender);
  const strokes = withParDifference(
    handicaps.map((handicap) => matchDifferenceStrokes(DIFFERENCE_CONFIG, handicap, lowest, pct)),
    tees.map((tee) => parDifferenceStrokes(holes, tee, tees)),
  );
  return Object.fromEntries(players.map((p, i) => [p.userId, strokes[i]]));
}

/** `parts` is `null` when nothing is scored: then nobody has a place. */
function placedPlayers(
  players: readonly ScoringPlayer[],
  withdrawnUserIds: readonly string[],
  parts: readonly MixedRoundPartLine[] | null,
): MixedRoundPlayerLine[] {
  const lines = players.map(({ userId, teamNumber }) => ({
    userId,
    seat: teamNumber ?? 0,
    points: (parts ?? []).reduce((sum, part) => sum + part.points[userId], 0),
    withdrawn: withdrawnUserIds.includes(userId),
  }));
  const placed = parts === null ? [] : lines.filter((line) => !line.withdrawn);
  return lines
    .map((line) => {
      const hasPlace = placed.includes(line);
      return {
        userId: line.userId,
        seat: line.seat,
        points: line.points,
        rank: hasPlace ? 1 + placed.filter((other) => other.points > line.points).length : null,
        tiedWith: hasPlace
          ? placed.filter((o) => o !== line && o.points === line.points).map((o) => o.userId)
          : [],
        withdrawn: line.withdrawn,
      };
    })
    .sort(
      (a, b) =>
        Number(a.withdrawn) - Number(b.withdrawn) || b.points - a.points || a.seat - b.seat,
    );
}

/** Whether the hole is one of the `holesCounted`. */
export function isCounted({ matches }: MixedRoundHoleLine): boolean {
  const statuses = matches.map(({ contest }) => contest.status);
  return !statuses.includes('open') && statuses.some((status) => status !== 'none');
}

function tieRuleOf(part: MixedRoundPart): 'none' | 'half' | 'carry' {
  return part.game === 'best_ball' ? 'none' : part.tie;
}

function userIds({ sides }: Match): string[][] {
  return sides.map((side) => side.map((p) => p.userId));
}

function zeroFor(players: readonly ScoringPlayer[]): ByUser {
  return Object.fromEntries(players.map((p) => [p.userId, 0]));
}
