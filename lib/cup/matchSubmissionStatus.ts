import { rowOnRound } from '@/lib/games/roundBundle';

/**
 * Pure per-cup-match submission-status derivation (#1488, K4/K5). Extracted from
 * `getCupSnapshot` so the levert-logic is directly Type-A testable.
 *
 * Two facts drive the match card + the one-tap-finish gate:
 *  - `allScorecardsSubmitted` — every non-withdrawn player has submitted. Drives
 *    the «Scorekort levert»-label (#1502).
 *  - a DERIVED match (`source_game_id` set, #1441) owns no submissions of its
 *    own, so its players' deliveries are read on the host — otherwise it shows
 *    «Pågår» forever (owner prod finding on #1502).
 *
 * The host of a derived match is always in the same tournament fetch (#1441 D4:
 * the split-day bundle is generated together under one tournament), so the host
 * lookup normally hits. The `?? own` fallback is defensive only.
 */

export type MatchPlayerRow = {
  user_id: string;
  submitted_at: string | null;
  withdrawn_at: string | null;
};

export type MatchSubmissionStatus = {
  /** ≥1 non-withdrawn player exists AND all of them have submitted. */
  allScorecardsSubmitted: boolean;
  /**
   * The match HAS players but every one of them is withdrawn (#1488, K5). Such a
   * match never becomes «levert» (there is no card to hand in), yet the one-tap
   * finish should still close it — `endGameCore` skips withdrawn players. A
   * match with no players at all is `false` (it would fail with `no_players`
   * and must keep blocking).
   */
  allPlayersWithdrawn: boolean;
  /** How many are withdrawn from the match or from its round (#3174). Missing = none. */
  withdrawnPlayers?: number;
};

export type GameSubmissionInput = {
  gameId: string;
  /** `null` for a host match; the host's game id for a derived match (#1441). */
  sourceGameId: string | null;
  players: MatchPlayerRow[];
};

/** Status computed from a single game's own player rows (no inheritance). */
function computeOwnStatus(players: MatchPlayerRow[]): MatchSubmissionStatus {
  // Withdrawn (WD, #386) are out of the ranking — they never count as a missing
  // submission, and a match with no non-withdrawn players is never «levert».
  const nonWithdrawn = players.filter((p) => !p.withdrawn_at);
  return {
    allScorecardsSubmitted:
      nonWithdrawn.length > 0 && nonWithdrawn.every((p) => p.submitted_at != null),
    allPlayersWithdrawn: players.length > 0 && nonWithdrawn.length === 0,
    ...(nonWithdrawn.length < players.length && { withdrawnPlayers: players.length - nonWithdrawn.length }),
  };
}

/**
 * Does this match block the cup's one-tap finish (#1488, K5)? The single home
 * of that rule, consumed by BOTH the `finishTournament` gate and the
 * CupManagement banner list. A match blocks only when it is neither fully
 * submitted NOR fully withdrawn: a fully-withdrawn active host match passes
 * (`endGameCore` closes it via the WD-skip), while a match with no players at
 * all still blocks (it would fail with `no_players`).
 */
export function matchBlocksOneTapFinish(m: {
  allScorecardsSubmitted?: boolean;
  allPlayersWithdrawn?: boolean;
}): boolean {
  return !(m.allScorecardsSubmitted ?? false) && !(m.allPlayersWithdrawn ?? false);
}

/**
 * Per-game submission status for every game in a cup. The players of a derived
 * match are read with their host's deliveries and withdrawals (`rowOnRound`), as
 * the finish itself reads them. Returns a `Map` keyed by `gameId`.
 */
export function computeSubmissionStatusByGame(
  games: GameSubmissionInput[],
): Map<string, MatchSubmissionStatus> {
  const rowsOf = new Map(games.map((g) => [g.gameId, g.players]));
  return new Map(
    games.map((g) => {
      const onRound = new Map((rowsOf.get(g.sourceGameId ?? '') ?? []).map((row) => [row.user_id, row]));
      return [g.gameId, computeOwnStatus(g.players.map((row) => rowOnRound(row, onRound.get(row.user_id))))];
    }),
  );
}

/**
 * The games of a cup that are still being played and are ended on their own:
 * the hosts. A derived match follows its host, unless the host is no longer
 * played and the match was left open: then it is ended here too (#3174). A built round's scorecard
 * (#3174) is the host of all its matches, so it stands here although it is no
 * match itself. The one-tap finish ends these, and both screens list them.
 */
export function activeCupHosts<
  T extends { gameId: string; sourceGameId?: string | null; status: string },
>(snapshot: {
  roundCards: readonly T[];
  leaderboard: { matches: readonly T[] };
}): T[] {
  const active = [...snapshot.roundCards, ...snapshot.leaderboard.matches].filter((game) => game.status === 'active');
  return active.filter((game) => !active.some((host) => host.gameId === game.sourceGameId));
}
