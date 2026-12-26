// Minicup (#3199): two semifinals on holes 1–9, the final and the bronze final
// on holes 10–18, four players on one card.
//
// The engine finds who plays the finals from the card every time, and stores
// nothing. That is why the app can show the final offline, and why a corrected
// stroke in a semifinal moves the finals with it.
//
// Every match is scored by the singles engine (`singlesMatchplay.compute`) on
// its own holes: the strokes, «2&1» and «1up» are its answer. This module adds
// who meets whom, who goes on from an all square match, and the places.
//
// A ball in a knockout for eight or sixteen is played the same way. Its setup
// says which ball it is (`bracket`), and can say who the organiser let through
// (`awarded`). With eight, the last round is two matches over 18 holes.

import {
  MINI_CUP_DEFAULT_TIE,
  readMiniCupConfig,
  type MatchSideRef,
  type MiniCupConfig,
  type MiniCupMatch,
  type MiniCupMatchId,
  type MiniCupTieRule,
} from '@/lib/games/miniCup';
import type { KnockoutBracket } from '@/lib/knockout/setup';
import { holesForRange } from '../holeSegment';
import { compute as computeSingles } from './singlesMatchplay';
import type { ScoringContext, SinglesMatchplayResult } from './types';

/** What decided a match, with what a screen needs to say it. */
export type MiniCupDecision =
  /** Won on the course. */
  | { by: 'play' }
  /** All square: the winner won a hole last, `holeNumber`. */
  | { by: 'last_hole_won'; holeNumber: number }
  /** All square: fewest net strokes over the match, in the order of the sides. */
  | { by: 'fewest_strokes'; strokes: [number, number] }
  /** All square on both rules: the lowest handicap in the match. */
  | { by: 'lowest_handicap' }
  /** Everything equal: the side listed first in the match. */
  | { by: 'setup_order' }
  /** Open on the course, and the organiser chose who goes through. `match.result` is still `null`. */
  | { by: 'organiser' };

export interface MiniCupMatchLine {
  id: MiniCupMatchId;
  from: number;
  to: number;
  /** `waiting`: a side is not known yet, so nothing is scored. */
  status: 'waiting' | 'playing' | 'decided';
  /** The players, `null` for a side that waits. One side can be known before the other. */
  sides: [string | null, string | null];
  /** The singles engine's answer over the holes of the match; `null` while it waits. */
  match: SinglesMatchplayResult | null;
  winnerUserId: string | null;
  loserUserId: string | null;
  decision: MiniCupDecision | null;
}

export interface MiniCupPlayerLine {
  userId: string;
  /** `game_players.team_number`, 1–4. */
  seat: number;
  /** 1–4, or `null` while the match that gives the place is not decided. */
  rank: 1 | 2 | 3 | 4 | null;
}

export interface MiniCupResult {
  kind: 'mini_cup';
  tie: MiniCupTieRule;
  /** In the order they are set up: semifinals, final, bronze final. Empty on a broken setup. */
  matches: MiniCupMatchLine[];
  /** By place. An open place stands where the match for it is; without one, last by seat. */
  players: MiniCupPlayerLine[];
  /** Only on a ball in a knockout for eight or sixteen. The places above are then places in the ball. */
  bracket?: KnockoutBracket;
}

/** Who won and who lost a match that is decided. */
export interface MatchOutcome {
  winnerUserId: string;
  loserUserId: string;
}

/**
 * The player on a side, or `null` when the seat is free or the match it points
 * to is not decided. Knows nothing about the minicup, so another setup of
 * matches that lead to matches can use it.
 */
export function resolveMatchSide<Id extends string>(
  ref: MatchSideRef<Id>,
  playerBySeat: ReadonlyMap<number, string>,
  outcomes: ReadonlyMap<Id, MatchOutcome>,
): string | null {
  if ('seat' in ref) return playerBySeat.get(ref.seat) ?? null;
  if ('winner_of' in ref) return outcomes.get(ref.winner_of)?.winnerUserId ?? null;
  return outcomes.get(ref.loser_of)?.loserUserId ?? null;
}

export type MiniCupInput = Pick<ScoringContext, 'players' | 'holes' | 'scores'>;

export function compute(ctx: ScoringContext): MiniCupResult {
  return computeMiniCup(ctx.game.mode_config, ctx);
}

/** `rawConfig` is `games.mode_config` as it is stored; a setup the engine can not play gives no matches. */
export function computeMiniCup(rawConfig: unknown, input: MiniCupInput): MiniCupResult {
  const config = readMiniCupConfig(rawConfig);
  const matches = config ? playMatches(config, input) : [];
  return {
    kind: 'mini_cup',
    tie: config?.tie ?? MINI_CUP_DEFAULT_TIE,
    matches,
    players: placedPlayers(input, matches),
    ...(config?.bracket ? { bracket: config.bracket } : {}),
  };
}

/** The matches in the order they are set up. Each decided one gives the players of the matches after it. */
function playMatches(config: MiniCupConfig, input: MiniCupInput): MiniCupMatchLine[] {
  const outcomes = new Map<MiniCupMatchId, MatchOutcome>();
  const playerBySeat = seatedPlayers(input);
  return config.matches.map((setup) => {
    const [side1, side2] = setup.sides.map((ref) => resolveMatchSide(ref, playerBySeat, outcomes));
    const awarded = config.awarded?.find((award) => award.match === setup.id);
    const line = withAward(
      matchLine(config, setup, [side1, side2], input),
      awarded ? (playerBySeat.get(awarded.seat) ?? null) : null,
    );
    if (line.winnerUserId !== null && line.loserUserId !== null) {
      outcomes.set(setup.id, { winnerUserId: line.winnerUserId, loserUserId: line.loserUserId });
    }
    return line;
  });
}

/**
 * The strokes a player gets on a hole, from the match the hole belongs to.
 * `null` when the match is not set up yet: on holes 10–18 nobody knows them
 * before both semifinals are decided.
 */
export function miniCupStrokesOnHole(
  result: MiniCupResult,
  userId: string,
  holeNumber: number,
): number | null {
  for (const { sides, match } of result.matches) {
    const row = match?.holes.find((hole) => hole.holeNumber === holeNumber);
    if (!row) continue;
    if (sides[0] === userId) return row.side1Extra;
    if (sides[1] === userId) return row.side2Extra;
  }
  return null;
}

/**
 * The final as a singles match, or `null` before both finalists are known. A
 * final the tie rule decided has that winner, while `formatted` still says it
 * ended all square. One the organiser decided has no result here: who won it is
 * `winnerUserId` on the final's line. For the surfaces that show one match for the round: the
 * share card and the round report.
 */
export function miniCupFinal({ matches }: MiniCupResult): SinglesMatchplayResult | null {
  const final = matches.find((m) => m.id === 'final');
  if (!final?.match) return null;
  const { match, winnerUserId } = final;
  if (match.result?.winner !== 'tied' || winnerUserId === null) return match;
  const winner = match.sides[0].userId === winnerUserId ? 'side1' : 'side2';
  return { ...match, result: { ...match.result, winner } };
}

/** Seat to player. A seat two players claim belongs to nobody, so its match waits. */
function seatedPlayers({ players }: MiniCupInput): Map<number, string> {
  const bySeat = new Map<number, string>();
  for (const { teamNumber, userId } of players) {
    if (teamNumber === null) continue;
    const alone = players.filter((p) => p.teamNumber === teamNumber).length === 1;
    if (alone) bySeat.set(teamNumber, userId);
  }
  return bySeat;
}

function matchLine(
  config: MiniCupConfig,
  setup: MiniCupMatch,
  sides: [string | null, string | null],
  input: MiniCupInput,
): MiniCupMatchLine {
  const line = { id: setup.id, from: setup.from, to: setup.to, sides };
  const undecided = { winnerUserId: null, loserUserId: null, decision: null };
  if (sides[0] === null || sides[1] === null) {
    return { ...line, ...undecided, status: 'waiting', match: null };
  }

  const match = playSingles(config, setup, [sides[0], sides[1]], input);
  if (match.result === null) return { ...line, ...undecided, status: 'playing', match };

  const { winner, decision } =
    match.result.winner === 'tied'
      ? breakTie(match, config.tie)
      : { winner: match.result.winner, decision: { by: 'play' } as const };
  const [winnerUserId, loserUserId] = winner === 'side1' ? sides : [sides[1], sides[0]];
  return { ...line, status: 'decided', match, winnerUserId, loserUserId, decision };
}

/**
 * The match with the organiser's choice. It only counts in an open match with
 * two known players, for one of them: a match that is decided stands.
 */
function withAward(line: MiniCupMatchLine, chosen: string | null): MiniCupMatchLine {
  const [one, other] = line.sides;
  if (line.status !== 'playing' || chosen === null || !line.sides.includes(chosen)) return line;
  return {
    ...line,
    status: 'decided',
    winnerUserId: chosen,
    loserUserId: chosen === one ? other : one,
    decision: { by: 'organiser' },
  };
}

/**
 * The match as the singles engine scores it, with the same stamps as a singles
 * game. A match that does not have all its holes gets no result: the singles
 * engine calls a match with no holes left all square, and the tie rule would
 * then name a winner nobody played for.
 */
function playSingles(
  config: MiniCupConfig,
  setup: MiniCupMatch,
  sides: [string, string],
  input: MiniCupInput,
): SinglesMatchplayResult {
  const holes = holesForRange(input.holes, setup);
  const match = computeSingles({
    game: {
      id: setup.id,
      game_mode: 'singles_matchplay',
      mode_config: {
        kind: 'singles_matchplay',
        team_size: 1,
        teams_count: 2,
        match_strokes: config.match_strokes,
        ...(config.par_strokes ? { par_strokes: config.par_strokes } : {}),
      },
    },
    players: input.players
      .filter((p) => sides.includes(p.userId))
      .map((p) => ({ ...p, teamNumber: sides.indexOf(p.userId) + 1 })),
    holes,
    scores: input.scores,
  });
  return holes.length < setup.to - setup.from + 1 ? { ...match, result: null } : match;
}

interface TieBreak {
  winner: 'side1' | 'side2';
  decision: MiniCupDecision;
}

/**
 * Who goes on from a match that is all square: the organiser's rule, then the
 * other rule, then the lowest handicap in the match, then the side listed first.
 */
function breakTie(match: SinglesMatchplayResult, rule: MiniCupTieRule): TieBreak {
  const [first, second] =
    rule === 'last_hole_won'
      ? [lastHoleWon(match), fewestStrokes(match)]
      : [fewestStrokes(match), lastHoleWon(match)];
  return first ?? second ?? lowestHandicap(match) ?? { winner: 'side1', decision: { by: 'setup_order' } };
}

function lastHoleWon({ holes }: SinglesMatchplayResult): TieBreak | null {
  const hole = [...holes]
    .reverse()
    .find((h) => h.result === 'side1_wins' || h.result === 'side2_wins');
  if (!hole) return null;
  return {
    winner: hole.result === 'side1_wins' ? 'side1' : 'side2',
    decision: { by: 'last_hole_won', holeNumber: hole.holeNumber },
  };
}

function fewestStrokes({ holes }: SinglesMatchplayResult): TieBreak | null {
  const side1 = holes.reduce((sum, h) => sum + (h.side1Net ?? 0), 0);
  const side2 = holes.reduce((sum, h) => sum + (h.side2Net ?? 0), 0);
  if (side1 === side2) return null;
  return {
    winner: side1 < side2 ? 'side1' : 'side2',
    decision: { by: 'fewest_strokes', strokes: [side1, side2] },
  };
}

function lowestHandicap({ sides }: SinglesMatchplayResult): TieBreak | null {
  const [side1, side2] = sides.map((s) => s.courseHandicap);
  if (side1 === side2) return null;
  return { winner: side1 < side2 ? 'side1' : 'side2', decision: { by: 'lowest_handicap' } };
}

/**
 * The final gives places 1 and 2, the bronze final 3 and 4. When the round stops
 * with a final open, its two players have no place yet, but they stand above
 * those of the bronze final: 1 and 2 are the places they play for.
 */
function placedPlayers(
  { players }: MiniCupInput,
  matches: readonly MiniCupMatchLine[],
): MiniCupPlayerLine[] {
  const final = matches.find((m) => m.id === 'final');
  const bronze = matches.find((m) => m.id === 'bronze');
  const rankOf = (userId: string): MiniCupPlayerLine['rank'] => {
    if (userId === final?.winnerUserId) return 1;
    if (userId === final?.loserUserId) return 2;
    if (userId === bronze?.winnerUserId) return 3;
    if (userId === bronze?.loserUserId) return 4;
    return null;
  };
  const isIn = (match: MiniCupMatchLine | undefined, userId: string) =>
    match !== undefined && match.status !== 'waiting' && match.sides.includes(userId);
  const orderOf = ({ userId, rank }: MiniCupPlayerLine) =>
    rank ?? (isIn(final, userId) ? 2 : isIn(bronze, userId) ? 4 : 5);
  return players
    .map((p) => ({ userId: p.userId, seat: p.teamNumber ?? 0, rank: rankOf(p.userId) }))
    .sort((a, b) => orderOf(a) - orderOf(b) || a.seat - b.seat);
}
