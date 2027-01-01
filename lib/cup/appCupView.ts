import type { AppCupLineupSummary } from './appCupLineupView';
/**
 * The cup as the app reads it (#2752): the wire shapes of `GET /api/cup` and
 * `GET /api/cup/[id]`. The server builds them (`buildAppCupView.ts`); the app
 * only renders them and never computes points or a winner itself.
 *
 * Types only, importing nothing that is not pure: the native app imports this
 * file by relative path.
 *
 * **Nothing about the result before the cup is finished**, with one exception:
 * `live` (#3174). A built round where every match reads a scorecard shows its
 * standing while it is played (the owner, 23.12.2026). For every other cup the
 * owner's rule from #1468 stands: the cup page shows the matches without results, and the result
 * comes when the organiser ends the cup. `results` and every match's `outcome`
 * are `null` until then, so a player reading the response learns no more than
 * the screen shows.
 */
import type { CupMvpAward, CupUnderperformerAward } from './computeCupAwards';
import type { CupPlayerPointsRow } from './computeCupPlayerPoints';
import type { CupMatchStatusKey } from './cupMatchStatusLabel';
import type { MatchStanding } from './matchStanding';
import type { CupSideAwardHoleGroup } from './sideAwardDetails';

export type AppCupStatus = 'draft' | 'active' | 'finished';

/** «X av N kamper spilt» (`cupProgress`). */
export type AppCupProgress = { played: number; total: number };

/** One cup on the app's Home («Cupene dine»). */
export type AppCupSummary = {
  id: string;
  name: string;
  status: AppCupStatus;
  /** `null` when the cup could not be read, and on a finished cup. */
  progress: AppCupProgress | null;
};

export type AppCupListResponse = { cups: AppCupSummary[] };

export type AppCupMatchStatus = CupMatchStatusKey | 'playOnPending';

/** A match's result. Only on a finished match in a finished cup. */
export type AppCupMatchOutcome = {
  points1: number;
  points2: number;
  tied: boolean;
  /** «3&2». `null` when no result was computed. */
  formatted: string | null;
  /** The side's name: the team in team formats, the player in singles. */
  winnerName: string | null;
};

export type AppCupMatch = {
  gameId: string;
  /** «Greensome 1». `null` falls back to the app's own word for a match. */
  label: string | null;
  side1: string;
  side2: string;
  status: AppCupMatchStatus;
  /** Who withdrew, for «Halvert: Kari trakk seg». Empty otherwise. */
  withdrawnName: string;
  /** The team that got a walkover. Empty otherwise. */
  walkoverTeam: string;
  /** The partner playing on alone, or `null`. */
  soloPartnerName: string | null;
  /** The caller plays this match. Their own come first in the room. */
  mine: boolean;
  /**
   * RLS lets the caller read this game, so the app can open it: a player their
   * own once it is out of draft, the creator and a global admin all of them
   * (#1542). The answer comes from RLS itself, not from a copy of the rule.
   */
  canOpen: boolean;
  /**
   * A finished match the caller cannot open: the app shows its board, read through
   * the server, as the web's cup page links to it (#1456, the owner's answer 02.11).
   */
  boardOpen: boolean;
  outcome: AppCupMatchOutcome | null;
};

export type AppCupPlayerGroup = {
  team: 1 | 2;
  teamName: string;
  rows: CupPlayerPointsRow[];
};

/** The result page (`/cup/[id]/resultater`). `null` until the cup is finished. */
export type AppCupResults = {
  winner: 1 | 2 | null;
  winnerName: string | null;
  team1Points: number;
  team2Points: number;
  /** `null` for a cup without side awards. */
  sideAwardPoints: { team1: number; team2: number } | null;
  mvp: CupMvpAward | null;
  underperformer: CupUnderperformerAward | null;
  playerGroups: AppCupPlayerGroup[];
  sideAwards: CupSideAwardHoleGroup[];
};

/** One group's scorecard in a built round (#3174). */
export type AppCupLiveGroup = {
  /** «Gruppe 1». */
  label: string;
  /** The players, first names where they tell them apart. */
  names: string[];
  /** The last hole the whole group has scored. */
  through: number | null;
  /** The points this group's decided matches give. `null` = not shown yet. */
  points: { team1: number; team2: number } | null;
  mine: boolean;
  /** The round card. */
  gameId: string;
  /** A finished cup: the caller sends a guest's result from this round. */
  guestResult?: true;
};

export type AppCupLiveMatch = {
  /** Index in `groups`. */
  group: number;
  /** «Best ball». */
  type: string;
  /** «hull 10–18». */
  holes: string;
  firstHole: number;
  lastHole: number;
  side1: string;
  side2: string;
  winPoints: number;
  /** `null` before the round starts, and when the standing is not shown. */
  standing: MatchStanding | null;
  /** The standing right now, and not after the group's `through`: leave the hole out. */
  standingNow?: true;
  /** `null` until the match is decided. */
  points: { team1: number; team2: number } | null;
};

/** A built round (#3174). `null` for a cup without one. */
export type AppCupLive = {
  groups: AppCupLiveGroup[];
  /** By game id. A match outside every round card has no entry. */
  matches: Record<string, AppCupLiveMatch>;
  /** The points now, side awards included. `null` = not shown before the cup ends. */
  score: { team1: number; team2: number; decided: number } | null;
};

export type AppCupView = {
  id: string;
  name: string;
  status: AppCupStatus;
  team1Name: string;
  team2Name: string;
  /** `null` until the cup starts. */
  pointsToWin: number | null;
  progress: AppCupProgress;
  /** Line-up sessions are open: «Kapteinene setter opp lagene». */
  lineupPending: boolean;
  /** The way into the line-up, and what has been revealed. Never who was picked. */
  lineup: AppCupLineupSummary;
  /** Mine first, then by status. */
  matches: AppCupMatch[];
  /** The caller runs this cup: the room has «Styr cupen». */
  canManage: boolean;
  /** Only for the organiser of a draft: the door to the player list. */
  participantCount: number | null;
  /** The caller has a match left to withdraw from: «Trekk meg fra cupen». */
  canWithdrawSelf: boolean;
  /** The caller has withdrawn from the cup. */
  selfWithdrawn: boolean;
  results: AppCupResults | null;
  /** #3174: absent from a server older than the app. */
  live?: AppCupLive | null;
  /** #3174: the side awards while the round is played. Only when `live.score` is. */
  sideAwards?: CupSideAwardHoleGroup[] | null;
};
