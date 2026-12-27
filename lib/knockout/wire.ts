// What the app gets from the routes under `app/api/sluttspill` (#3199).
//
// Pure file, no server imports: the app bundles it through Metro.
import type { KnockoutStep } from './knockoutStep';
import type { KnockoutSize } from './setup';
import type { KnockoutState, KnockoutView } from './view';

/** A knockout that is being played, as Home shows it to one player. */
export type MyKnockout = {
  id: string;
  name: string;
  state: KnockoutState;
  /** They made it, so round 2 is theirs to set up. */
  isOrganiser: boolean;
  /** The game of every ball, so a card for one of them can lead here. */
  gameIds: string[];
  /** `null` for an organiser who does not play. */
  step: KnockoutStep | null;
  opponentName: string | null;
};

export type KnockoutListResponse = {
  knockouts: MyKnockout[];
  /** How many a new knockout can have. Empty: only four, which is a round alone. */
  sizes: readonly KnockoutSize[];
};

export type KnockoutResponse = { knockout: KnockoutView; canManage: boolean };

/** The organiser's choice in a match nobody won. */
export type AwardMatchRequest = {
  gameId: string;
  matchId: string;
  winnerUserId: string;
  /** The winner the screen shows now, or `null` when the match is open. */
  shownWinnerUserId: string | null;
};
