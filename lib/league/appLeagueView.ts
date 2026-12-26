/**
 * The league as the app reads it (#2638): the wire shapes of
 * `GET /api/liga` and `GET /api/liga/[id]`. The server builds them
 * (`buildAppLeagueView.ts`, `getMyLeagues.ts`); the app only renders them and
 * never computes the table or merges settings itself.
 *
 * Types only, importing nothing but the pure league modules: the native app
 * imports this file by relative path.
 */
import type { ScorecardGrid } from '../scorecard/scorecardGrid';
import type { SurveyState } from './survey';
import type { SimSettingKey, SimSettings } from './simSettings';
import type { LateJoinNotice, LeagueJoinDecision } from './joinValidation';
import type { LeagueFormat, LeagueScoring, LeagueStatus, StandingsMetric, StandingsModel } from './types';

/**
 * #2688: a delivered card that names the caller as its marker, as Home lists
 * it: one tap goes straight to the marker page. `playerName` is the name, else
 * the nickname, else null (`playerName` in lib/names, #2813).
 */
export type AppMarkerCard = {
  gameId: string;
  userId: string;
  playerName: string | null;
  roundLabel: string;
};

/** One league on the app's Home («Ligaene dine»), or a club league the caller can join (#2839). */
export type AppLeagueSummary = {
  id: string;
  name: string;
  status: Extract<LeagueStatus, 'draft' | 'active'>;
  /**
   * #2839: the season's first day, `YYYY-MM-DD` (the league's `season_start`).
   * Home's club section files a joinable league under that day.
   */
  seasonStart: string;
  /** The round whose window is open now (the earliest one), or null. */
  openRound: { id: string; label: string; closesAt: string } | null;
  /** The caller has delivered the open round. */
  delivered: boolean;
  /** The caller is playing the open round now. */
  inProgress: boolean;
  /** #2688: cards in this league that wait for the caller as marker. */
  markerCards: AppMarkerCard[];
};

export type AppLeagueListResponse = {
  /** The leagues the caller is in. */
  leagues: AppLeagueSummary[];
  /**
   * #2839: draft club leagues in the caller's clubs that the caller is not in
   * yet. Absent from a server older than #2839.
   */
  joinable: AppLeagueSummary[];
  /**
   * #3044: the league whose questionnaire should open by itself on the home
   * screen, or `null`. Absent from an older server.
   */
  surveyToOpen?: string | null;
};

export type AppLeagueRound = {
  id: string;
  label: string;
  sequence: number;
  opensAt: string;
  closesAt: string;
  /** Course and tee are set, so the round can be started. */
  ready: boolean;
  /** The round's tee, from the course selection (shown on the settings card). */
  teeName: string | null;
  /** The round's course, for the checklist before the start (#2675). */
  courseName: string | null;
  /** Players who have delivered the round. */
  delivered: string[];
  /** The ones in `delivered` whose card does not count. Missing from an older server. */
  notCounting?: string[];
  /** Players who are playing the round now. */
  inProgress: string[];
  /**
   * #2661: delivered cards that wait for their marker (simulator league):
   * «Venter på godkjenning fra …» for the player, «Venter på deg som markør»
   * for the marker.
   */
  awaitingMarker: Array<{ gameId: string; userId: string; markerUserId: string; submittedBy: string | null }>;
  /**
   * The settings that apply to the round (`roundSimSettings`): the
   * organiser's override over the frozen default once the round has started,
   * else over today's league default.
   */
  simSettings: SimSettings;
  /** The keys the organiser overrode for this round («Endret denne runden»). */
  overriddenKeys: SimSettingKey[];
  /** A player has started the round, so its settings are fixed. */
  settingsLocked: boolean;
};

export type AppLeagueStandingCell = {
  roundId: string;
  /** Strokes to par (slagspill) or points (stableford); null = not played. */
  value: number | null;
  /** Points under the 'points' model; null otherwise. */
  points: number | null;
  /** The value is a penalty for a missed round. */
  penalised: boolean;
  /**
   * #2815: the flight behind the value, whose card a tap opens
   * (`GET /api/liga/[id]/kort/[gameId]/[userId]`). null for a round not played
   * and for a penalty. Absent from a server older than #2815.
   */
  gameId: string | null;
};

export type AppLeagueStandingRow = {
  userId: string;
  /** 1-based place among the ranked; null when not ranked. */
  rank: number | null;
  value: number;
  ranked: boolean;
  roundsPlayed: number;
  perRound: AppLeagueStandingCell[];
};

/**
 * What a participant also sees of the others (#2638, the start screen's
 * co-player list): the name for the initials and the HCP. The route reads it
 * only for a caller who is a participant, after the access gate.
 */
export type AppLeagueParticipantDetails = { fullName: string | null; hcpIndex: number | null };

export type AppLeagueParticipant = { userId: string; name: string | null } & AppLeagueParticipantDetails;

/** #3044: the questionnaire as the caller meets it, and its deadline. */
export type AppLeagueSurvey = { state: SurveyState; closesAt: string };

export type AppLeagueView = {
  league: {
    id: string;
    name: string;
    status: LeagueStatus;
    format: LeagueFormat;
    scoring: LeagueScoring;
    standingsModel: StandingsModel;
    bestN: number | null;
    isSimulator: boolean;
    /** The league default, normalised. */
    simSettings: SimSettings;
    seasonStart: string;
    seasonEnd: string;
    /**
     * #2660: the share of the course handicap the flights play on (100 before
     * #2660, and in a gross league) and the cap on the strokes after it
     * (null = no cap). For the format line; the freeze reads the flight game.
     */
    hcpAllowancePct: number;
    hcpMaxStrokes: number | null;
    /**
     * #2748: the link a participant shares («Del lenka»), from the same rule as
     * the web page (`participantShareUrl`). Null for someone not in the league,
     * with the link off, and in a finished league.
     */
    shareUrl: string | null;
  };
  rounds: AppLeagueRound[];
  /**
   * `name` is the name, else the nickname, else null (`playerName`, #2813). `fullName` (the
   * avatar's initials) and `hcpIndex` (the co-player list on «Start runden»)
   * are sent only to a participant of the league, else null
   * (`AppLeagueParticipantDetails`).
   */
  participants: AppLeagueParticipant[];
  /** The table on the league's own axis (net, or gross in a gross league). */
  standings: AppLeagueStandingRow[];
  /**
   * `isOrganizer` (#2661): the league's creator, who may approve in a marker's stead.
   * `canJoin` / `canLeave` (#2839): the web page's self-service buttons
   * (`leagueSelfServiceState`); the SQL functions stay the authority at the tap.
   * `survey` (#3044): for a participant when a questionnaire has been sent.
   * Absent otherwise, from an older server, and when it could not be read.
   */
  me: {
    userId: string;
    isParticipant: boolean;
    isOrganizer: boolean;
    canJoin: boolean;
    canLeave: boolean;
    survey?: AppLeagueSurvey;
  };
};

/**
 * #2661: where a card in a simulator-league flight stands for its marker:
 * waiting for an answer, approved, opened again (sent back, not delivered),
 * the player withdrew, or the flight is finished.
 */
export type MarkerCardState = 'pending' | 'approved' | 'not_delivered' | 'withdrawn' | 'closed';

/** #2661: one hole on the marker's card, with the par for the owner's tee. */
export type MarkerCardHole = {
  number: number;
  par: number;
  strokeIndex: number;
  strokes: number | null;
};

/**
 * #2661: the marker's card as the app reads it, `GET
 * /api/liga/[id]/godkjenn/[gameId]/[userId]`. `role` is `marker` for the
 * named marker, `organizer` for the league's organiser or a global admin.
 */
export type MarkerCardResponse = {
  leagueId: string;
  leagueName: string;
  roundLabel: string;
  gameId: string;
  player: { userId: string; name: string | null };
  role: 'marker' | 'organizer';
  markerName: string | null;
  state: MarkerCardState;
  holes: MarkerCardHole[];
};

/**
 * #2815: a player's card behind a cell in the season table, read-only:
 * `GET /api/liga/[id]/kort/[gameId]/[userId]` for the app, and the web's
 * `/liga/[id]/kort/…`. The server builds all of it (`loadLeagueCard`); the
 * app draws the grid and computes nothing.
 */
export type LeagueCardResponse = {
  leagueId: string;
  leagueName: string;
  roundLabel: string;
  gameId: string;
  player: { userId: string; name: string | null };
  format: LeagueFormat;
  /** The table's axis: gross in a gross league, net otherwise. */
  axis: StandingsMetric;
  /** The course handicap the net axis counted with; null on the gross axis. */
  playingHandicap: number | null;
  /**
   * The round's value in the table: strokes to par in stroke play, points in
   * stableford. The grid's sums add up to it.
   */
  value: number;
  /** The classic card with the net strokes or the points per hole. */
  grid: ScorecardGrid;
};

/**
 * #2661: the marker picker before a delivery, `GET /api/games/[id]/marker-options`.
 * #2814: `marker` (optional, additive) is the card's fixed marker and why
 * (`fixedMarker`: handed over, sent back, or reopened), so there is no
 * picker and the screen can say who gets the card. Older builds ignore it.
 */
export type MarkerOptionsResponse =
  | {
      required: false;
      marker?: { reason: 'handedOver' | 'returned' | 'assigned'; userId: string; name: string | null };
    }
  | { required: true; options: Array<{ userId: string; name: string | null }> };

/**
 * #2748: the league link in the app, `GET /api/liga/bli-med/[code]`. What the
 * web's `/liga/bli-med/[code]` shows, from the same read and the same rule. A
 * count, never names. The caller is always logged in, and an unknown code is a
 * 404, so the two other outcomes of `evaluateLeagueJoin` never reach the app.
 */
export type AppLeagueJoinView = {
  decision: Exclude<LeagueJoinDecision, 'not_found' | 'sign_in'>;
  league: {
    id: string;
    name: string;
    format: LeagueFormat;
    isSimulator: boolean;
    courseName: string | null;
  };
  /** In sequence order. */
  rounds: Array<{ sequence: number; opensAt: string; closesAt: string }>;
  participantCount: number;
  lateJoin: LateJoinNotice;
};
