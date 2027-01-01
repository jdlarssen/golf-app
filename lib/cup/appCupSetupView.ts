import type { AppCupStatus } from './appCupView';
import type { CupSessionFormat } from './cupTemplates';
import type { CupJoinDecision } from './joinValidation';
import type { SideAwardConfigInput } from './sideAwardRows';

/**
 * What the app gets to set up a cup and to join one (#2752). The rules and the writes
 * are on the server (`setupCore.ts`, `sideAwardCore.ts`, `cupJoinCore.ts`), the same
 * ones the web uses. Only types, so the app can read this with a relative path.
 */

export type AppCupSetupPlan = {
  courseId: string | null;
  teeBoxId: string | null;
  /** UTC. `null`: the organiser starts the rounds by hand. */
  teeOffAt: string | null;
  presetId: string;
  /** Only for a draft set up on the web with its own sessions, sent back as is. */
  customSessions: CupSessionFormat[] | null;
  strategy: 'handicap' | 'random';
  bestBallAllowancePct: number | null;
};

export type AppCupSetupView = {
  id: string;
  name: string;
  status: AppCupStatus;
  team1Name: string;
  team2Name: string;
  plan: AppCupSetupPlan | null;
  /** One row per kind and hole, as the web's form has them. */
  sideAwards: SideAwardConfigInput[];
};

export type AppCupParticipant = { userId: string; name: string; hcpIndex: number };

/** On the list, with the team, captain and group the organiser has set. */
export type AppCupEnrolled = AppCupParticipant & {
  teamNumber: 1 | 2 | null;
  isCaptain: boolean;
  /** #3174: the group in the round, or `null` (`cupGroups.ts`). */
  groupNumber: number | null;
  /** #3174: a player without an account, added by the organiser. */
  isGuest: boolean;
};

/** «Legg til gjest» (#3174). `hcp` and `tee` as `parseGuestProfile` reads them. */
export type CupGuestBody = {
  name: string;
  hcp: string;
  tee: 'M' | 'D' | 'J';
  teamNumber: 1 | 2;
  groupNumber: number | null;
  /** A guest from before, when nothing was changed: the same guest is used again. */
  guestId?: string;
};

/** The team and the group a guest from before already had on the list. That seat is kept. */
export type CupGuestSeat = { teamNumber: 1 | 2 | null; groupNumber: number | null };

/** `pending`: a friend without a finished profile, shown but not selectable. */
export type AppCupCandidate = AppCupParticipant & { pending: boolean };

export type AppCupParticipantsView = {
  id: string;
  name: string;
  status: AppCupStatus;
  team1Name: string;
  team2Name: string;
  /** Builds the link to share. */
  shortId: string;
  /** `null`: a club cup or a global admin, with no cap. */
  cap: number | null;
  participants: AppCupEnrolled[];
  /** #3174: the cup is a round of matches, so a player's group is a choice. */
  usesGroups: boolean;
  /** The cup has a round with matches. They do not follow a later change to this list, and saving the setup makes them again. */
  matchesMade: boolean;
  /** Empty once the cup has started: the list is locked then. */
  candidates: AppCupCandidate[];
};

export type AppCupJoinView = {
  decision: CupJoinDecision;
  cup: { id: string; name: string; team1Name: string; team2Name: string };
  courseName: string | null;
  /** Oslo time, from the server: Hermes has no time zones. */
  when: { date: string; time: string } | null;
  /** The player cap in «full». */
  cap: number;
  /** Only when the answer is `not_member`. */
  club: { name: string; shortId: string } | null;
  /** The same rule as the cup's page: a club cup is closed to outsiders. */
  canOpenCup: boolean;
};

export type CupSetupCreateBody = {
  /** The cup's id, made on the phone and the same for every try. Build 18 and older send none. */
  id?: string;
  name: string;
  team1Name: string;
  team2Name: string;
  /** Empty: the database's 1 and 0.5 apply. */
  winPoints: string;
  tiePoints: string;
};

export type CupSetupPlanBody = {
  courseId: string;
  teeBoxId: string;
  teeOffAt: string | null;
  presetId: string;
  customSessions: CupSessionFormat[] | null;
  strategy: 'handicap' | 'random';
  bestBallAllowancePct: number | null;
};
