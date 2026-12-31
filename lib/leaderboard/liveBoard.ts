// Tavla (#2253): the live board for solo stableford (incl. modified) and solo
// strokeplay. Pure code — no React, next-intl or server imports — so the web
// board, the app (native/app) and the surfaces that build on it (#2254, #2275,
// #2286, #2299) all read the same numbers.
//
// It never ranks by itself. Every rank, total and tie comes from the scoring
// engine (`computeLeaderboard`) with the game's own mode_config, so the board
// and the podium read one rule (a net-to-par game ranks on net to par on both).

import { computeLeaderboard } from '@/lib/scoring';
import {
  buildStablefordContext,
  type StablefordContextHoleRow,
  type StablefordContextPlayerRow,
  type StablefordContextScoreRow,
} from '@/lib/scoring/context/buildStablefordContext';
import { buildSoloStrokeplayContext } from '@/lib/scoring/context/buildSoloStrokeplayContext';
import { maxHolesPlayed } from '@/lib/scoring/holesPlayed';
import { isSoloFormat, isStablefordFamily } from '@/lib/scoring/modes/types';
import type {
  GameMode,
  GameModeConfig,
  SoloStrokeplayResult,
  StablefordSoloResult,
} from '@/lib/scoring/modes/types';
import { scoreTone, type ScoreTone } from '@/lib/scoring/scoreTone';
import { FULL_ROUND, holeRangeForGame, type HoleRange } from '@/lib/scoring/holeSegment';
import { resolveActiveCardState } from '@/lib/games/activeCardState';
import { leagueFlightHasNoPlace } from '@/lib/games/finishedResultBadge';
import { holeNumbersForRange } from '@/lib/games/holeScope';
import { enteredHoles, groupOrder, nextUnfilledHole } from '@/lib/games/nextHole';
import type { StartType } from '@/lib/games/startType';
import type { GameStatus } from '@/lib/games/status';
import { revealState, shouldHideNetto, type ScoreVisibility } from '@/lib/games/visibility';

/**
 * What the number column counts: stableford points, net to par, or net
 * strokes. #2738: a points game always shows its points, never to par.
 */
export type LiveBoardUnit = 'points' | 'toPar' | 'net';

export type LiveBoardRow = {
  userId: string;
  /** Raw `users.name`; the component formats it. */
  name: string | null;
  nickname: string | null;
  rank: number;
  /** Another row shares this rank. */
  tied: boolean;
  /**
   * points: totalPoints · toPar: netToPar · net: totalNetStrokes. `null` until
   * the player has played a hole.
   */
  total: number | null;
  holesPlayed: number;
  /**
   * Rank before each player's latest hole − rank now (positive = up). `null`
   * under `minHolesForMovement` played holes (default 2).
   */
  movement: number | null;
  /** Gross colour of up to the last five played holes, oldest first. */
  recent: ScoreTone[];
  /**
   * The same holes as `recent` (#2286): strokes, the player's own par, and the
   * hole's stableford points or net strokes (`null` in the other unit).
   */
  recentHoles: LiveBoardRecentHole[];
};

export type LiveBoardRecentHole = {
  holeNumber: number;
  gross: number;
  par: number;
  points: number | null;
  net: number | null;
};

export type LiveBoard = {
  unit: LiveBoardUnit;
  /** The furthest-along player's number of played holes («LIVE · ETTER 7 HULL»). */
  holesPlayed: number;
  /** In the engine's order — the board never sorts on its own. */
  rows: LiveBoardRow[];
  /**
   * #2712, #2850 (owner 12.11): a league flight has no place, alone or with
   * others. Every view reads `boardShowsPlace`: no rank, no leader's gold, and
   * the strip says the score instead of «1. plass». The rows keep the engine's
   * order: that is the result of the strokes, not a place.
   */
  leagueFlight?: boolean;
};

export type LiveBoardPlayerRow = StablefordContextPlayerRow;

export type LiveBoardGame = {
  game_mode: GameMode;
  mode_config: GameModeConfig;
  status: GameStatus;
  score_visibility: ScoreVisibility;
  /**
   * #2286: the order the holes are played in (`groupOrder`) — the last five
   * holes and the movement read it.
   */
  hole_from: number;
  hole_to: number;
  start_type?: StartType;
  /**
   * #2712: a league flight; it shows no place
   * (`LiveBoard.leagueFlight`). Required so a caller can't forget it; a game
   * outside a league passes null.
   */
  league_round_id: string | null;
};

type SoloResult = StablefordSoloResult | SoloStrokeplayResult;

/**
 * The engine says which rule it ranked on; the board shows that number. One
 * home for the live board and the finished board (#2579).
 */
export function boardUnit(result: SoloResult): LiveBoardUnit {
  if (result.kind === 'stableford') return 'points';
  return result.ranking === 'net_to_par' ? 'toPar' : 'net';
}

const RECENT_HOLES = 5;

/** A score row for the board. The time says which nine came first (`groupOrder`, #3174). */
export type LiveBoardScoreRow = StablefordContextScoreRow & { client_updated_at?: string | null };

/** Each player's holes with strokes, in the order they are played. */
function playedInOrder(
  rows: ReadonlyArray<LiveBoardScoreRow>,
  range: HoleRange,
  startType: StartType,
): Map<string, number[]> {
  const byPlayer = new Map<string, LiveBoardScoreRow[]>();
  for (const r of rows) {
    if (r.strokes == null) continue;
    byPlayer.set(r.user_id, [...(byPlayer.get(r.user_id) ?? []), r]);
  }
  return new Map(
    [...byPlayer].map(([userId, own]) => {
      const entered = enteredHoles(own);
      const order = groupOrder(holeNumbersForRange(range), startType, entered);
      return [userId, order.filter((h) => entered.has(h))];
    }),
  );
}

/**
 * Removes each player's latest played hole: the last hole with strokes in the
 * order the player plays them (`groupOrder` — hole order from the first tee,
 * the group's own start in a shotgun, #2286, or on hole 10, #3174). Rows without strokes stay; they
 * count for nothing either way.
 */
export function withoutLatestHolePerPlayer<
  T extends LiveBoardScoreRow,
>(rows: T[], range: HoleRange = FULL_ROUND, startType: StartType = 'first_tee'): T[] {
  const latest = new Map<string, number>();
  for (const [userId, played] of playedInOrder(rows, range, startType)) {
    latest.set(userId, played[played.length - 1]);
  }
  return rows.filter((r) => r.strokes == null || latest.get(r.user_id) !== r.hole_number);
}

/**
 * The formats with a live board (#2330): solo strokeplay and the solo
 * stableford family. The one home for the rule — `computeLiveBoard` reads it,
 * and so do the embed card and the embed snippet's frame height.
 */
export function liveBoardCovers(game: Pick<LiveBoardGame, 'game_mode' | 'mode_config'>): boolean {
  if (game.game_mode === 'solo_strokeplay') return true;
  return isStablefordFamily(game.game_mode) && isSoloFormat(game.game_mode, game.mode_config.team_size ?? 1);
}

/**
 * The engine's result for a solo board, or `null` for any other format. It
 * does not look at the status, so a finished game gets its result here too
 * (#2330: the embed card's finished board, via `soloResultBoard`).
 */
export function soloResult(opts: {
  gameId: string;
  game: Pick<LiveBoardGame, 'game_mode' | 'mode_config'>;
  players: LiveBoardPlayerRow[];
  holesRows: StablefordContextHoleRow[];
  scoresRows: StablefordContextScoreRow[];
}): SoloResult | null {
  const { gameId, game, players, holesRows, scoresRows } = opts;
  if (isStablefordFamily(game.game_mode)) {
    const result = computeLeaderboard(
      buildStablefordContext({
        gameId,
        gameMode: game.game_mode === 'modified_stableford' ? 'modified_stableford' : 'stableford',
        modeConfig: game.mode_config,
        players,
        holesRows,
        scoresRows,
      }),
    );
    return result.kind === 'stableford' && result.variant === 'solo' ? result : null;
  }
  if (game.game_mode === 'solo_strokeplay') {
    const result = computeLeaderboard(
      buildSoloStrokeplayContext({
        gameId,
        modeConfig: game.mode_config,
        players,
        holesRows,
        scoresRows,
      }),
    );
    return result.kind === 'solo_strokeplay' ? result : null;
  }
  return null;
}

/**
 * The live board, or `null` when the game should not show it: another format,
 * team stableford, a finished game (podium or duel) or a reveal game that is
 * still hiding net results.
 */
export function computeLiveBoard(opts: {
  gameId: string;
  game: LiveBoardGame;
  players: LiveBoardPlayerRow[];
  holesRows: StablefordContextHoleRow[];
  scoresRows: LiveBoardScoreRow[];
  /**
   * Played holes before a row gets movement. The demo (#2281) passes 1 so the
   * arrow shows from the first hole; every real board keeps the default 2.
   */
  minHolesForMovement?: number;
}): LiveBoard | null {
  const { gameId, game, players, holesRows, scoresRows, minHolesForMovement = 2 } = opts;
  if (!liveBoardCovers(game)) return null;
  if (game.status === 'finished') return null;
  if (shouldHideNetto(revealState(game.score_visibility, game.status))) return null;

  const resultFor = (scores: StablefordContextScoreRow[]): SoloResult | null =>
    soloResult({ gameId, game, players, holesRows, scoresRows: scores });

  const result = resultFor(scoresRows);
  if (!result) return null;
  const range = holeRangeForGame(game);
  const startType = game.start_type ?? 'first_tee';
  const played = playedInOrder(scoresRows, range, startType);
  const previous = resultFor(withoutLatestHolePerPlayer(scoresRows, range, startType));
  const previousRank = new Map(previous?.players.map((p) => [p.userId, p.rank]) ?? []);

  const unit = boardUnit(result);

  const lines: { userId: string; rank: number; holesPlayed: number; total: number | null }[] =
    result.kind === 'stableford'
      ? result.players.map((p) => ({ ...p, total: p.totalPoints }))
      : result.players.map((p) => ({
          ...p,
          total: unit === 'toPar' ? p.netToPar : p.totalNetStrokes,
        }));

  const userById = new Map(players.map((p) => [p.user_id, p.users]));
  const rankCount = new Map<number, number>();
  for (const l of lines) rankCount.set(l.rank, (rankCount.get(l.rank) ?? 0) + 1);

  const rows = lines.map((l): LiveBoardRow => {
    const user = userById.get(l.userId) ?? null;
    const before = previousRank.get(l.userId);
    const recentHoles = lastPlayedHoles(
      result.holes,
      l.userId,
      played.get(l.userId) ?? [],
    );
    return {
      userId: l.userId,
      name: user?.name ?? null,
      nickname: user?.nickname ?? null,
      rank: l.rank,
      tied: (rankCount.get(l.rank) ?? 0) > 1,
      total: l.holesPlayed > 0 ? l.total : null,
      holesPlayed: l.holesPlayed,
      movement: l.holesPlayed < minHolesForMovement || before === undefined ? null : before - l.rank,
      recent: recentHoles.map((h) => scoreTone(h.gross, h.par)),
      recentHoles,
    };
  });

  const activeIds = new Set(rows.map((r) => r.userId));
  return {
    unit,
    holesPlayed: maxHolesPlayed(scoresRows.filter((s) => activeIds.has(s.user_id))),
    rows,
    leagueFlight: leagueFlightHasNoPlace(game.league_round_id != null),
  };
}

/**
 * Up to the last five played holes in the order played (`order`, from
 * `groupOrder`), oldest first — the one source of `recent` and `recentHoles`.
 */
function lastPlayedHoles(
  holes: ReadonlyArray<{
    holeNumber: number;
    perPlayer: ReadonlyArray<{
      userId: string;
      gross: number | null;
      par: number;
      points?: number;
      net?: number | null;
    }>;
  }>,
  userId: string,
  order: readonly number[],
): LiveBoardRecentHole[] {
  const played: LiveBoardRecentHole[] = [];
  for (const hole of holes) {
    const cell = hole.perPlayer.find((c) => c.userId === userId);
    if (cell && cell.gross != null) {
      played.push({
        holeNumber: hole.holeNumber,
        gross: cell.gross,
        par: cell.par,
        points: cell.points ?? null,
        net: cell.net ?? null,
      });
    }
  }
  const position = (hole: number) => {
    const i = order.indexOf(hole);
    return i === -1 ? order.length + hole : i;
  };
  played.sort((a, b) => position(a.holeNumber) - position(b.holeNumber));
  return played.slice(-RECENT_HOLES);
}

export type ViewerStanding = {
  rank: number;
  tied: boolean;
  fieldSize: number;
  total: number | null;
  holesPlayed: number;
  /** Everyone on rank 1 (more than one on a shared lead). */
  leaderUserIds: string[];
  /**
   * Points or strokes behind the lead; `null` when the viewer leads or the
   * numbers cannot be compared. Net to par compares across holes played
   * («thru»); points and net strokes only when the viewer and every leader
   * have played the same number of holes.
   */
  gap: number | null;
};

/** Where the viewer stands on the board, or `null` when they are not on it (organizer, withdrawn). */
export function viewerStanding(board: LiveBoard, userId: string): ViewerStanding | null {
  const me = board.rows.find((r) => r.userId === userId);
  if (!me) return null;
  const leaders = board.rows.filter((r) => r.rank === 1);
  return {
    rank: me.rank,
    tied: me.tied,
    fieldSize: board.rows.length,
    total: me.total,
    holesPlayed: me.holesPlayed,
    leaderUserIds: leaders.map((r) => r.userId),
    gap: gapToLead(board.unit, me, leaders),
  };
}

type GapRow = Pick<LiveBoardRow, 'rank' | 'total' | 'holesPlayed'>;

/**
 * Points or strokes behind the lead, or `null` when the row leads or a
 * leader cannot be compared (`comparableGap`). The live strip and the
 * finished board's strip (#2579) read this one rule.
 */
export function gapToLead(unit: LiveBoardUnit, me: GapRow, leaders: readonly GapRow[]): number | null {
  if (me.rank === 1 || me.total === null || leaders.length === 0) return null;
  const gaps = leaders.map((l) => comparableGap(unit, me, l));
  return gaps.some((g) => g === null) ? null : gaps[0];
}

/**
 * The distance between two rows' numbers, or `null` when they cannot be
 * compared: a row without a total, or — in points and net strokes — a
 * different number of holes played. Net to par compares across holes
 * («thru»). The one rule behind the gap to the lead and the follow page's
 * lead over number two (#2286).
 */
export function comparableGap(
  unit: LiveBoardUnit,
  a: Pick<LiveBoardRow, 'total' | 'holesPlayed'>,
  b: Pick<LiveBoardRow, 'total' | 'holesPlayed'>,
): number | null {
  if (a.total === null || b.total === null) return null;
  if (unit !== 'toPar' && a.holesPlayed !== b.holesPlayed) return null;
  return Math.abs(a.total - b.total);
}

/** What the strip's button does: the next hole, «Lever scorekort», or nothing after delivery. */
export type LiveBoardStripAction =
  | { kind: 'hole'; holeNumber: number; href: string }
  | { kind: 'submit'; href: string }
  | { kind: 'none' };

/**
 * The strip's button for the viewer, or `null` when the viewer gets no strip:
 * the game is not being played (a scheduled game's holes are closed), the
 * viewer has no player row (an organizer who does not play) or has withdrawn.
 *
 * Same state machine as the Home card (`resolveActiveCardState`) and the same
 * next-hole rule (`nextUnfilledHole`), so the two cannot send a player to
 * different places. `viewerScores` are the viewer's own rows in the game's
 * segment; only rows with strokes count as filled.
 *
 * #2316: a team board passes `filledHoles` instead, the holes the viewer's
 * card has (`scoredHoleNumbers`, the Home card's rule). In the scramble family
 * the captain owns the team's rows, so a teammate's own rows would send them
 * to hole 1 all round.
 */
export function liveBoardStripAction(opts: {
  gameId: string;
  status: GameStatus;
  holeRange: HoleRange;
  /** #2286: a shotgun group plays on from its own start (`playOrder`). */
  startType?: StartType;
  requirePeerApproval: boolean;
  viewer:
    | { submitted_at: string | null; approved_at: string | null; withdrawn_at: string | null }
    | undefined;
  viewerScores: ReadonlyArray<{ hole_number: number; strokes: number | null }>;
  filledHoles?: readonly number[];
}): LiveBoardStripAction | null {
  const { gameId, status, holeRange, startType, requirePeerApproval, viewer, viewerScores, filledHoles } = opts;
  if (status !== 'active' || !viewer) return null;
  const state = resolveActiveCardState({
    ...viewer,
    require_peer_approval: requirePeerApproval,
  });
  if (state === 'withdrawn') return null;
  if (state !== 'continue') return { kind: 'none' };
  const filled = new Set(
    filledHoles ?? viewerScores.filter((s) => s.strokes != null).map((s) => s.hole_number),
  );
  const next = nextUnfilledHole(holeRange, filled, startType);
  return next === null
    ? { kind: 'submit', href: `/games/${gameId}/submit` }
    : { kind: 'hole', holeNumber: next, href: `/games/${gameId}/holes/${next}` };
}
