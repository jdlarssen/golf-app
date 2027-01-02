import { formatDisplayLabel } from '@/lib/games/formatLabel';
import type { SignupOffer } from '@/lib/games/signupOffer';
import type { JoinEffect } from '@/lib/games/joinEffect';
import type { GameSeats } from '@/lib/games/seatCapacity';
import { signupClosure, type SignupClosure } from '@/lib/games/signupClosed';
import type { GameMode, GameModeConfig } from '@/lib/scoring/modes/types';

/**
 * The wire types of `/api/pamelding/[shortId]` (#2748). Sums and details the
 * invitation card shows a signed-in player on the website; numbers, never a
 * name or an address.
 */

export type AppRoundInviteView = {
  offer: SignupOffer;
  /** Only at `in_game`: the app opens the round. */
  gameId?: string;
  round: {
    name: string;
    modeLabel: string;
    courseName: string | null;
    teeName: string | null;
    teeOffAt: string | null;
    /**
     * #3099: `games.timezone`, the IANA zone the tee-off clock is shown on.
     * Optional: an older server sends none, and the app then shows the
     * device's clock as before.
     */
    timezone?: string;
    entryFeeKr: number;
  };
  playerCount: number;
  /**
   * #2837: the seats on a format with a player cap, for «12 av 12 plasser».
   * Null without a cap, or when the count failed.
   */
  seats: GameSeats | null;
  /** #2837: at `pending`, «Trekk forespørselen» goes through. */
  canCancelRequest: boolean;
  /** The website's form, for `web`. */
  signupPath: string;
  /**
   * #2840: the app's own team screens. Null when neither applies; `offer`
   * stays `web` on a team round, so an old build (which ignores this) shows
   * the website's button as before. Optional: an older server sends none.
   */
  teamSignup?: AppTeamSignup | null;
  /** #2840: you are captain or teammate on a team in this round («Se laget»). */
  hasTeamPage?: boolean;
  /**
   * #2482: at `closed`, why and since when: by hand, or the organiser's
   * deadline. At `pending` too (#3174), `null` while the signup is open: in a
   * cup the request can never be approved. Optional: an older server sends none, and an older build ignores
   * it (the app's text for this is the next build's).
   */
  closure?: SignupClosure | null;
  /**
   * #3192: only the organiser can let the player in, so a request or a team from
   * them is refused. Only where the player would ask (`request`, or the team
   * form); the offer stays, for an older build. Absent otherwise.
   */
  refusal?: SignupRefusal;
};

/** #3192: why a new request is refused: turned down, or out of the round after a yes. */
export type SignupRefusal = 'request_rejected' | 'organiser_must_add';

/**
 * #2840: the team form. `unavailableFriendIds` are your friends who are on the
 * list already or have a request of any status (a declined one still holds the
 * row), so the picker can grey them out; never anyone else's id, never an
 * address. The friends themselves come from `GET /api/friends`.
 */
export type AppTeamSignupForm = {
  kind: 'form';
  /** Players per team, the captain included: pick `teamSize - 1` friends. */
  teamSize: number;
  nameMin: number;
  nameMax: number;
  /** «Martins lag», from your first name (`suggestTeamName`). */
  suggestedName: string;
  unavailableFriendIds: string[];
  /** #3192: those of them with a place in the round. An older server does not send it. */
  inRoundFriendIds?: string[];
};

/** One person on the team you were put on. Names as the team page shows them. */
export type AppTeamSignupMember = {
  /** The name, or the masked address (#2207); null when the user row is gone. */
  name: string | null;
  isCaptain: boolean;
  /** #2840: this row is the viewer's own, so the lineup can mark «Deg». */
  isYou: boolean;
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn';
};

/** #2840: a captain put you on their team; yes is `accept_team`, no is `decline_team`. */
export type AppTeamSignupInvited = {
  kind: 'invited';
  /** Your own request row, for the answer. */
  requestId: string;
  captainName: string | null;
  teamName: string | null;
  /** `instant`: yes puts you on the list. `approval`: the organiser decides. */
  joinEffect: JoinEffect;
  /** The captain first, then the teammates, you among them. */
  members: AppTeamSignupMember[];
  /**
   * #3192: nobody can answer now, and why: signups are closed, the round is in
   * a cup, or it has started. Absent while an answer goes through.
   */
  closed?: 'closed' | 'cup' | 'started';
};

export type AppTeamSignup = AppTeamSignupForm | AppTeamSignupInvited;

export type AppRoundInviteAnswer =
  | { status: 'joined'; gameId: string }
  | { status: 'requested' }
  | { status: 'cancelled' };

/** #2840: one picked friend after the team submit, keyed on the id the app sent. */
export type AppTeamSlotResult =
  | { ok: true; userId: string; name: string | null }
  | {
      ok: false;
      userId: string;
      name: string | null;
      reason: 'alreadyRegistered' | 'unavailable' | 'dbError' | 'unexpected';
    };

/**
 * #2840: the answers to `team`, `accept_team` and `decline_team`. Apart from
 * `AppRoundInviteAnswer`, so the screens already shipped read exactly the
 * answers their intents can get.
 */
export type AppTeamSignupAnswer =
  | {
      status: 'team_registered';
      captainRequestId: string;
      joinEffect: JoinEffect;
      /** A friend who could not be added leaves an open seat, filled from the team page. */
      slotResults: AppTeamSlotResult[];
    }
  | { status: 'team_accepted' }
  | { status: 'team_declined' };

/** #2840: the answers of `POST /api/pamelding/[shortId]/lag`. */
export type AppTeamPageAnswer =
  | { status: 'removed' }
  | { status: 'resent' }
  | { status: 'transferred' }
  | { status: 'attached' }
  /** `replaced` only with `replaceRequestId`: whether the old row is gone. */
  | { status: 'added'; replaced?: boolean };

/**
 * #2840: the team page's view (`loadTeamDashboard` in `teamDashboardCore.ts`),
 * spelled out here because the app reads this file's types and cannot import a
 * server-only module. The core's `TeamDashboard*` types are these.
 */
export type TeamRequestStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn';

export type AppTeamPagePerson = {
  requestId: string;
  userId: string;
  /** Name, or the masked address (#2207); null when the user row is missing. */
  displayName: string | null;
  status: TeamRequestStatus;
  /**
   * #3192: who closed the request: the player's own no, or the organiser's.
   * Absent on an open one, and when it closed without an answer from either.
   */
  closedBy?: 'self' | 'organiser';
  /**
   * #3192: `status` is `approved`, but they are not in the round. For a teammate
   * the team has seats, and the row holds one until the captain removes it. A
   * captain has no seat to fill or swap. Reads «Ikke påmeldt» and is no yes.
   * Absent otherwise.
   */
  notInRound?: true;
  /**
   * #3192: in the round now. For a teammate always, and a new captain must be
   * (0228). For a captain only when their request is closed: the organiser added
   * them again. Absent otherwise.
   */
  hasSeat?: true;
};

export type AppTeamPageMember = AppTeamPagePerson & {
  /** #2607: no captaincy for a guest; an unknown user reads as a guest. */
  isGuest: boolean;
  /**
   * #3192: somebody else turned this teammate down (`wasTurnedDown`). The row
   * stays: no «Bytt med en venn», and it holds no seat. Absent otherwise.
   */
  turnedDown?: true;
  /**
   * #3192: on the team by the seat the organiser gave them, not by an open
   * request to it. `status` is then `approved`, and the captain cannot change
   * them. Without any request to the team, `requestId` is the user's id. Absent
   * otherwise.
   */
  seatOnly?: true;
  /**
   * #3192: in the round now, on another team, with a request to this one that is
   * open. Only on the viewer's own row: the others leave the team. Absent
   * otherwise.
   */
  onOtherTeam?: true;
};

export type AppTeamPageGame = {
  id: string;
  shortId: string;
  name: string;
  courseName: string | null;
  /** With a team: what a yes to it does (#3192). Without one: what a new team does. */
  joinEffect: JoinEffect;
  /**
   * #543: the team can no longer change — signups closed or past the
   * deadline, or the round has started (then `started` is true too).
   */
  signupsClosed: boolean;
  /** The round has started or finished (`status !== 'scheduled'`). */
  started: boolean;
  /** #3174: closed because the round belongs to a cup. Optional: an older server sends none. */
  inCup?: boolean;
  /**
   * #2840: players per team, the captain included (`resolveTeamSize`), so the
   * app can show the free seats. Null when the format has no team size.
   */
  teamSize: number | null;
  /** #2840: `games.scheduled_tee_off_at`, for the line under the title. */
  teeOffAt: string | null;
  /** #3099: `games.timezone`, the zone of that clock. Optional: an older server sends none. */
  timezone?: string;
};

export type AppTeamPageView =
  | { kind: 'no_team'; game: AppTeamPageGame }
  /** An e-mail invitation whose team we cannot tell (#1343). */
  | { kind: 'team_unknown'; game: AppTeamPageGame; noCaptain: boolean }
  | {
      kind: 'invited_unknown';
      game: AppTeamPageGame;
      invitationId: string;
      captainName: string | null;
      teamName: string | null;
    }
  /** A solo request; it does not belong on the team page. */
  | { kind: 'solo'; game: AppTeamPageGame }
  | AppTeamPageTeam;

/** Captain or teammate: the team with every teammate's status. */
export type AppTeamPageTeam = {
  kind: 'captain' | 'member';
  game: AppTeamPageGame;
  myRowId: string;
  myStatus: TeamRequestStatus;
  /** The captain's team name, else the caller's; null = none. */
  teamName: string | null;
  captain: AppTeamPagePerson | null;
  members: AppTeamPageMember[];
  /**
   * #3192: not on this team any more, and the round's signup page takes a team
   * of your own from you now. Absent otherwise.
   */
  canSignUpOwnTeam?: true;
};

/**
 * #2840: what `GET /api/pamelding/[shortId]/lag` answers. Only the captain gets
 * `unavailableFriendIds` (as in `AppTeamSignupForm`), so «Velg en venn» can
 * grey out friends who are in the round already.
 */
export type AppTeamPageResponse = AppTeamPageView &
  Partial<Pick<AppTeamSignupForm, 'unavailableFriendIds' | 'inRoundFriendIds'>>;

/** What the view reads of a game. Spelled out: the app reads this file's types. */
export type AppRoundInviteViewGame = {
  id: string;
  name: string;
  short_id: string;
  game_mode: GameMode;
  mode_config: GameModeConfig;
  courses: { name: string } | null;
  tee_box: { name: string } | null;
  scheduled_tee_off_at: string | null;
  /** #3099: optional, as on `ShortIdGame`. */
  timezone?: string;
  entry_fee_kr: number;
  /** #2482: for `closure`. Optional, as on `ShortIdGame`. */
  signups_closed_at?: string | null;
  signup_deadline?: string | null;
};

export function buildAppRoundInviteView(
  game: AppRoundInviteViewGame,
  offer: SignupOffer,
  playerCount: number,
  {
    seats,
    ownRequestCancellable,
    refusal,
  }: { seats: GameSeats | null; ownRequestCancellable: boolean; refusal?: SignupRefusal | null },
  team: { teamSignup: AppTeamSignup | null; hasTeamPage: boolean } = {
    teamSignup: null,
    hasTeamPage: false,
  },
): AppRoundInviteView {
  const asks = offer === 'request' || team.teamSignup?.kind === 'form';
  return {
    offer,
    ...(offer === 'in_game' ? { gameId: game.id } : {}),
    round: {
      name: game.name,
      modeLabel: formatDisplayLabel(game.game_mode, game.mode_config),
      courseName: game.courses?.name ?? null,
      teeName: game.tee_box?.name ?? null,
      teeOffAt: game.scheduled_tee_off_at,
      ...(game.timezone ? { timezone: game.timezone } : {}),
      entryFeeKr: game.entry_fee_kr,
    },
    playerCount,
    seats,
    canCancelRequest: offer === 'pending' && ownRequestCancellable,
    signupPath: `/signup/${game.short_id}`,
    teamSignup: team.teamSignup,
    hasTeamPage: team.hasTeamPage,
    ...(offer === 'closed' || offer === 'pending' ? { closure: signupClosure(game) } : {}),
    ...(asks && refusal ? { refusal } : {}),
  };
}
