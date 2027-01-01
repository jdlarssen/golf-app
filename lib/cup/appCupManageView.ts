/**
 * What the app's organiser and withdrawal screens read (#2752): the wire shapes
 * of `GET /api/cup/[id]/manage`, `/withdrawal` and `/matches/[gameId]/swap-candidates`.
 * The server builds them, and the app never derives an outcome itself.
 *
 * Types only, importing nothing that is not pure: the native app imports this
 * file by relative path.
 */
import type { AppCupMatchStatus, AppCupStatus } from './appCupView';
import type { CupSideReportsResult } from './cupSideReports';
import type { UndecidedMatch } from './undecidedNote';

/** A fourball where a partner can play on alone. `pending`: nobody has answered. */
export type AppCupPlayOnChoice = {
  partnerName: string;
  pending: boolean;
  playOn: boolean;
};

export type AppCupManagePlayer = {
  userId: string;
  name: string;
  team: 1 | 2;
  withdrawn: boolean;
  /** Has a match that has not started, in a running cup: the link means something. */
  canAct: boolean;
};

export type AppCupManageMatch = {
  gameId: string;
  label: string | null;
  side1: string;
  side2: string;
  status: AppCupMatchStatus;
  withdrawnName: string;
  walkoverTeam: string;
  /** Nothing in the bundle stops a swap (`swapBlock`). */
  canSwap: boolean;
  /**
   * #3174: its round started without it, and the viewer may open its page. The one
   * who made it and an admin can start it there; a player in it only sees it.
   * Absent otherwise, and on an older server.
   */
  canOpen?: true;
  choice: AppCupPlayOnChoice | null;
};

/** One side award to register. A winner per slot, or a count per team for GIR. */
export type AppCupSideAward =
  | {
      id: string;
      kind: 'ctp' | 'ld';
      holeNumber: number;
      points: number;
      slot: number;
      slotCount: number;
      winnerUserId: string | null;
      noWinner: boolean;
    }
  | {
      id: string;
      kind: 'gir';
      holeNumber: number;
      points: number;
      maxPerTeam: number;
      team1Count: number | null;
      team2Count: number | null;
    };

/** A match the organiser can finish now: an active host. Derived ones follow it. */
export type AppCupFinishMatch = {
  gameId: string;
  label: string | null;
  side1: string;
  side2: string;
  /** Someone has not delivered, so finishing it takes «Avslutt likevel». */
  blocksFinish: boolean;
  /** #3174: the matches finished with this round, as `matchesFinishNote` on the web. */
  matchesOnIt?: { playing: number; neverStarted: (string | null)[] };
  /** #3174: it, or a match on it, has no result yet. Absent on an older server. */
  undecided?: UndecidedMatch[];
};

export type AppCupManageView = {
  id: string;
  name: string;
  status: AppCupStatus;
  team1Name: string;
  team2Name: string;
  players: AppCupManagePlayer[];
  /** The matches that have not started, in the cup's order. */
  matches: AppCupManageMatch[];
  sideAwards: AppCupSideAward[];
  /**
   * #2283 (V3): what the matches reported for the side awards, for «Meldt inn
   * fra kampene» under each award and under the GIR counters. `null`: nothing
   * to report on (no awards, or the cup has not started). `'failed'`: the
   * server could not read it, and the screen says so while registering works
   * as before. The counters and winners stay the organiser's own: this is text.
   * The route always sends it; it is optional in the type because the app can
   * read a response from a server that has not deployed it yet (read as `null`).
   */
  sideReports?: CupSideReportsResult;
  /** What stands between the cup and its finish. */
  finish: {
    progress: { played: number; total: number };
    missingAwards: { kind: 'ctp' | 'ld' | 'gir'; holeNumber: number }[];
    activeMatches: AppCupFinishMatch[];
    /** #3174: the names (`matchTitle`) of the matches that give no points if the cup is finished now. */
    unstarted?: (string | null)[];
    /** #3174: every started match without a result. Absent on an older server. */
    undecided?: UndecidedMatch[];
  };
};

export type AppCupWithdrawalOutcome =
  | { kind: 'halved' }
  | { kind: 'walkover'; teamName: string }
  | { kind: 'playOn'; partnerName: string };

export type AppCupWithdrawalMatch = {
  gameId: string;
  label: string | null;
  /** «man. 2. nov», formatted on the server as on the web. `null` without a tee time. */
  when: string | null;
  outcome: AppCupWithdrawalOutcome;
  /** Fourball with a partner left: the form asks about this match. */
  canPlayOn: boolean;
  playOn: boolean;
  partnerName: string | null;
  /** #3174: other matches read this round. Absent on an older server. */
  stopsSharedRound?: boolean;
};

/** One confirmation screen: the player's own, the organiser's, or the undo. */
export type AppCupWithdrawalView = {
  cup: {
    id: string;
    name: string;
    status: AppCupStatus;
    team1Name: string;
    team2Name: string;
  };
  player: { userId: string; name: string; isSelf: boolean };
  /** Already withdrawn: the organiser's screen turns into the undo. */
  alreadyWithdrawn: boolean;
  /** What a withdrawal writes. */
  matches: AppCupWithdrawalMatch[];
  /** Started or finished: a withdrawal never touches them. */
  untouched: { gameId: string; label: string | null }[];
  /** #3174: decided by the withdrawal for good. An undo does not bring them back. */
  decided?: { gameId: string; label: string | null }[];
};

/** `team`: the side in the match, or the fixed team on the cup's list. */
export type AppCupSwapOption = { userId: string; name: string; teamName?: string; team?: 1 | 2 };

/** Someone who can go in (#3174). An older app reads only the id and the name. */
export type AppCupSwapReserve = AppCupSwapOption & {
  /** The group whose scorecard this player already stands on. */
  otherGroup?: number;
  /** Set when they cannot be swapped out of that group. */
  otherGroupBlocked?: 'already_started' | 'match_has_withdrawal';
  withdrawn?: boolean;
};

export type AppCupSwapCandidates = {
  gameId: string;
  label: string | null;
  side1: string;
  side2: string;
  /** Why the bundle cannot be swapped, in the guard's own code. `null`: it can. */
  blocked: 'already_started' | 'match_has_withdrawal' | null;
  /** A split day: the swap applies to every match in the bundle. */
  bundled: boolean;
  out: AppCupSwapOption[];
  in: AppCupSwapReserve[];
};
