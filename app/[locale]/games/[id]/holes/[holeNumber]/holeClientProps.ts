// Props-kontrakten for hull-flaten (`HoleClient`) + laget som påfører
// default-verdiene. Interfacet vokser med hver spillemodus, så det bor her i
// stedet for å presse komponenten under seg (#1716 — ren flytting).
//
// `resolveHoleClientProps` er ETT sted for alle back-compat-defaultene som
// JSDoc-en under beskriver («Default X holder eldre callsites bakoverkompatible»).
// Den bruker destructuring-defaults, ikke `??`, slik at semantikken er identisk
// med den inlinede varianten den erstattet: default slår kun inn på `undefined`.

import type { StartType } from '@/lib/games/startType';
import type { LatLng } from '@/lib/geo/distance';
import type { HoleParByGender } from '@/lib/games/parDisplay';
import type { GirClaim, SideClaim } from '@/lib/games/sideClaims';
import type { HoleContest } from '@/lib/games/sideContest';
import { FULL_ROUND, type HoleRange } from '@/lib/scoring/holeSegment';
import type { RoundRobinConstellationPlayer } from '@/lib/scoring/modes/roundRobin';
import type {
  CardMode,
  GameMode,
  ScoringGender,
  WolfHoleChoice,
  BingoBangoBongoHoleInput,
} from '@/lib/scoring/modes/types';
import type { WolfRotationRule, WolfTurn } from '@/lib/scoring/modes/wolfTurn';
import type { SegmentSibling } from '@/lib/games/segmentSiblingRules';
import type { MiniCupHoleProps } from './useMiniCupHole';
import type { MixedRoundHoleProps } from './useMixedRoundHole';
import type { TeeShotPickerTeam } from './TeeShotPicker';

export type ClientPlayer = {
  userId: string;
  /** The name the card shows (`playerName`, #2813), else the unknown-player text. */
  name: string;
  initial: string;
  extraStrokes: number;
  initialStrokes: number | null;
  initialPutts: number | null;
  initialClientUpdatedAt: string | null;
  initialServerUpdatedAt: string | null;
  submitted: boolean;
  /**
   * Laget kortet representerer (kun satt for team-collapsed moduser — Texas-
   * familien og alternate-shot-matchplay-familien — der server bygger ETT
   * kort per lag, keyed på lag-kapteinens userId). Brukes sammen med
   * `myTeamNumber` til å finne "mitt kort" når `myUserId` ikke matcher
   * kort-userId-en (jeg er ikke kapteinen). Null/undefined for
   * per-spiller-moduser der `userId` alltid er meg selv. #1058.
   */
  teamNumber?: number | null;
};

/**
 * #1441 (owner-QA finding B): server-resolved bridge to the OTHER half of
 * a split-day cup round (front9 ⇄ back9), only ever set at the segment's
 * boundary hole (front9's hole 9, back9's hole 10) — see
 * `findSegmentSibling`. Null everywhere else, including 'full'-segment
 * games. Renders a secondary link below the primary CTA; never replaces
 * this game's own submit/completeness flow.
 */
export type SegmentSiblingLink = {
  gameId: string;
  holeNumber: number;
  gameMode: GameMode;
  /** #3174: no hole is left there: the link is to the delivery. */
  deliver?: true;
};

/**
 * #1466 (eier-tillegget): the sibling half's own holes on a split cup day,
 * for the full 1–18 hole strip. Own holes stay linked to this game; sibling
 * holes link across to the other host. Null → today's segment-only strip.
 *
 * #1578: `scoredHoles` is the sibling half's server snapshot of entered holes
 * (already owner-filtered), unioned with this device's unsynced Dexie rows
 * below — a split day is normally played on one phone, so the front9 rows may
 * only exist locally. `gameMode` + `teamOwnerId` are what that union needs to
 * ask who owns each row over there. `scoredHoles: null` = we couldn't read
 * the half; the strip then keeps its positional derivation.
 */
export type HoleStripSibling = {
  gameId: string;
  holes: number[];
  gameMode: GameMode;
  teamOwnerId: string | null;
  /** #2067: withdrawn teammates over there whose entered holes still count. */
  formerTeamRowOwnerIds: string[];
  scoredHoles: number[] | null;
  /** When I delivered over there. Null: holes 1–9 come before the delivery on hole 18 (#3174). */
  mySubmittedAt: string | null;
  /** Holes 1–9 do not come first once that game is finished (#3174). */
  status: SegmentSibling['status'];
};

/**
 * #2283 (part D): a player in my claim flight, as the side contest sheet needs
 * them. `players` on `HoleClientProps` are the score cards, one per team in the
 * team-collapsed modes, so they cannot stand in for this.
 */
export type SideContestPlayer = {
  userId: string;
  /** The name in the sheet (`playerName`, #2813), else the unknown-player text. */
  name: string;
  /** The row's name: the first name, the full name when another here shares it (#2286). */
  shortName: string;
  initial: string;
  /** The side in a matchplay or team format, for the GIR balls (`girBallsForGame`). */
  teamNumber: number | null;
  /** Withdrawn after a report may name them. No line in the sheet, but the name still resolves. */
  withdrawn: boolean;
};

/**
 * What the server read of the flight's reports on this hole. `failed` = the
 * read did not succeed and nothing is known («Fikk ikke hentet»); `side`/`gir`
 * are then undefined. An empty list is a real answer: nobody has reported.
 * A table the hole does not report into (`claimsNeeded`) is undefined too.
 */
export type SideContestClaimsSnapshot = {
  failed: boolean;
  side: SideClaim[] | undefined;
  gir: GirClaim[] | undefined;
};

/**
 * #2283 (part D): the side contests on this hole. Null on a hole without one,
 * and on a game that cannot have them, so a normal round carries nothing.
 */
export type HoleSideContestProps = {
  /** At most one per category, in card order: closest to pin, longest drive, GIR. */
  contests: HoleContest[];
  /**
   * An active round, and I am an active player with a claim flight
   * (`sideClaimFlightKey`, the rpc's own rule). False for a withdrawn player:
   * the rpcs answer `not_player`, and the app shows no row at all then.
   */
  canReport: boolean;
  /** Null when I cannot report: the read is skipped, RLS would show me nothing. */
  claims: SideContestClaimsSnapshot | null;
  /**
   * Everyone in my claim flight, withdrawn ones included and flagged. Names
   * the winners and `entered_by` («Lagret av Tore»). Empty when I cannot report.
   */
  players: SideContestPlayer[];
  /**
   * The first name of everyone in the game, by user id: withdrawn players and
   * the other flights too. «Lagret av Tore» names whoever saved, and after a
   * mid-round flight move (#2891) that is no longer someone in my flight. The
   * same lookup the app does over its bundle's players. Empty when I cannot report.
   */
  names: Record<string, string>;
};

export interface HoleClientProps {
  gameId: string;
  gameName: string;
  gameStatus: 'draft' | 'scheduled' | 'active' | 'finished';
  /**
   * True when the current player has been withdrawn (WD) from the game (#386).
   * When set, a locked-banner is shown above the score cards and the player's
   * own ScoreCard is disabled. Other players' cards remain interactive so
   * flight-mates can still enter scores.
   */
  withdrawn?: boolean;
  /**
   * #2358: the current player withdrew themself (`withdrawn_by_user_id` is
   * them). Only then does the withdrawn banner link to «Angre»; a withdrawal
   * the organiser set is theirs to undo. Unknown → false, as the server
   * refuses the undo then too.
   */
  selfWithdrawn?: boolean;
  /**
   * Spillets modus. Stableford bytter ut «Lever lagets scorekort» med
   * «Lever ditt scorekort». Hullsiden viser ingen poeng mens slag føres
   * (#2735). Default-prop
   * `best_ball` holder eldre callsites bakoverkompatible inntil
   * de oppdateres.
   */
  gameMode?: GameMode;
  /** `cardModeOf` of the game: a round card (#3174) shares a ball on some holes. Left out = `gameMode`. */
  cardMode?: CardMode;
  /**
   * #1441 (splittet cup-dag): hullene spillet teller (#3174: et hvilket
   * som helst strekk), eller hele runden når feltet utelates. Styrer
   * isLastHole/roundComplete-grensa, HoleStrip sitt hull-utvalg og
   * HoleHero sin «hull N av total»-tekst. Defaulten holder eldre
   * callsites bakoverkompatible inntil de oppdateres.
   */
  holeRange?: HoleRange;
  /** #3174: the holes a teammate's delivery has locked (`holesLockedByTeam`). They are done for me. */
  lockedHoles?: readonly number[];
  /**
   * #3174: the holes with strokes in my group, and in the other half of a split
   * cup day, with the time of the first stroke on each (`enteredHoles`). The
   * strip and the way on from hole 18 read the order the group plays from it.
   */
  entered?: readonly (readonly [hole: number, at: number])[];
  /** `games.start_type`. Left out = from the first tee. */
  startType?: StartType;
  currentHole: number;
  par: number;
  /**
   * Per-kjønn-par for hullet (`course_holes.par_<gender>`). Brukes til å
   * vise avvik-indikator i `HoleHero` når hullet har annerledes par for
   * medspillere av andre kjønn. Optional — uten den vises ingen indikator. #240.
   */
  parByGender?: HoleParByGender;
  /**
   * Spillerens tee-gender (fra `game_players.tee_gender`). Brukes til å
   * ekskludere egen kjønn fra avvik-tooltip-en. #240.
   */
  playerGender?: ScoringGender;
  strokeIndex: number;
  myUserId: string;
  /**
   * Innlogget spillers `game_players.team_number` (fra `me.team_number`
   * server-side). Kun relevant for team-collapsed moduser — brukes til å
   * finne "mitt kort" blant lag-kortene når jeg ikke er lag-kapteinen (og
   * derfor ikke matcher noe kort-userId direkte). Null/undefined for
   * per-spiller-moduser og for spillere uten lag. #1058.
   */
  myTeamNumber?: number | null;
  /**
   * Who owns the team's shared scores rows (`teamScoreOwnerId`, server-side),
   * or null when I own my own rows — no team, unreadable roster, everyone
   * withdrawn. Only differs from `myUserId` for a non-captain in a
   * team-collapsed mode; that's exactly the seat whose completion set has to
   * count the captain's rows instead of its own. #1577.
   */
  myTeamScoreOwnerId?: string | null;
  /**
   * #2067: my withdrawn teammates (`formerTeamRowOwnerIds`). A captain who
   * deleted their account mid-round still holds the holes entered before; the
   * local completion set reads and folds their rows onto `myTeamScoreOwnerId`.
   */
  myFormerTeamRowOwnerIds?: string[];
  /**
   * WHICH of the player's holes already have a score recorded (server-side
   * snapshot at render, #1352 — used to be a bare count). Unioned with the
   * live Dexie set below: it drives both the hole strip's «missing score»
   * marking and the bottom CTA, which becomes 'Lever scorekort' on every hole
   * once the round is complete — you don't need to navigate back to the last
   * hole to find the submit action. Already owner-filtered server-side (#1577).
   */
  myScoredHoles: number[];
  /**
   * Banens course_id (#1210) — trengs av green-pin-chippen for insert.
   * Null når spillet mangler bane (chip og avstandslinje skjules da).
   */
  courseId?: string | null;
  /**
   * Crowdsourcet green-senter for hullet (#1210): per-akse-median av
   * green_pins, ferdigregnet server-side i page.tsx (lib/geo/greenCenter.ts).
   * Null når hullet ikke har pins — da vises ingen avstandslinje.
   */
  greenCenter?: LatLng | null;
  /**
   * Antall pins nyere enn PIN_GATE_WINDOW_DAYS for hullet, server-talt ved
   * page-load (#1210). Chip-gaten: vises kun når < PIN_GATE_MAX_PINS. Stale
   * i løpet av runden er akseptert (verste fall pin #4 — DB-triggeren
   * green_pins_gate er ytre vakt).
   */
  freshPinCount?: number;
  /**
   * Reveal-modus flag forwarded from the server: true only when
   * `score_visibility='reveal'` AND status is still pre-finished. Forwarded
   * to each ScoreCard so the net figures stay hidden until admin avslutter;
   * the strokes badge stays (#1447).
   */
  hideNetto?: boolean;
  /**
   * Wolf-mode-spesifikt: liste av de n spillerne (3-5, #465) med team_number
   * 1..n. Brukes til å regne ut hvem som er Wolf på hvilket hull (rotasjon) og
   * til å rendre partner-valg i WolfChoiceModal. Kun satt når gameMode === 'wolf'.
   */
  wolfPlayers?: Array<{ userId: string; teamNumber: number; name: string }>;
  /**
   * Wolf-mode-spesifikt: alle eksisterende valg fra `wolf_hole_choices` for
   * dette spillet, lest server-side ved page-render. Brukes som initial state
   * for realtime-merged client state. Empty array tilsvarer "ingen valg ennå".
   */
  wolfChoices?: WolfHoleChoice[];
  /**
   * Wolf-mode-spesifikt: akkumulerte poeng per userId før gjeldende hull,
   * server-computert via `computeLeaderboard()`. Reserve for regelen når
   * motoren ikke kjørte, og avstanden i catch-up-linja. Empty record = alle
   * spillere på 0.
   */
  wolfPointsByUser?: Record<string, number>;
  /**
   * #2314: ulven på hullet slik motoren valgte den, og om catch-up-regelen ga
   * hullet til den som ligger sist. Mangler når motoren ikke kunne kjøre.
   */
  wolfTurn?: WolfTurn;
  /** #2314: spillets wolf-regel, til reserven når motoren mangler. */
  wolfRule?: WolfRotationRule;
  /**
   * Wolf-mode-spesifikt: innsatsen på dette hullet (1 som grunn, 2 etter ett
   * delt hull, 3 etter to), server-computert via `computeLeaderboard()`.
   * Wolf-valget og kontekstlinja ganger gevinsten med den (#2313). Mangler i
   * et reveal-spill som pågår, fordi innsatsen røper at et hull ble delt.
   */
  wolfStake?: number;
  /**
   * Skins-modus: antall skins på spill på dette hullet (`atStake` fra
   * `skins.compute(ctx).holes[holeNumber]`). Server-computert ved render.
   * Vises som informasjons-banner over score-input. Undefined for andre modi.
   */
  skinsAtStake?: number;
  /**
   * Skins-modus: antall skins båret inn i dette hullet fra tidligere delte hull
   * (`carriedIn`). 0 = friskt hull. Brukes til å vise «potten har rullet videre»-
   * hint når > 0. Undefined for andre modi.
   */
  skinsCarriedIn?: number;
  /**
   * Bingo Bango Bongo-modus: alle lagrede rader for dette spillet, lest
   * server-side ved page-render. Brukes som initial state for realtime-merged
   * client state. Empty array = ingen rader ennå.
   */
  bingoBangoBongoHoles?: BingoBangoBongoHoleInput[];
  /**
   * Round Robin-modus: de 4 spillerne med teamNumber 1-4 og visningsnavn.
   * Brukes til å beregne og vise partner-konstellasjon-badge per hull.
   * Kun satt når gameMode === 'round_robin'.
   */
  roundRobinPlayers?: RoundRobinConstellationPlayer[];
  /** Se `SegmentSiblingLink`. */
  segmentSibling?: SegmentSiblingLink | null;
  /** Se `HoleStripSibling`. */
  holeStripSibling?: HoleStripSibling | null;
  /**
   * #1466 §2 (broModus): the front9 host's bridge to the sibling's hole 10,
   * set only when this is a front9 host whose back9 sibling is still
   * undelivered. When present it REPLACES every «Lever scorekort» in the bottom
   * CTA (both the isLastHole and roundComplete branches) with the bridge —
   * delivery happens once, on the back9 host — and suppresses the duplicate
   * secondary bridge link. Null on the back9 side and off broModus.
   */
  broBridge?: SegmentSiblingLink | null;
  /**
   * #2580 «Hvem sitt utslag»: the minimum and the flight's teams for the tee
   * shot picker (`buildTeeShotTeams`). Null when the game does not have the
   * setting; the picker is not shown then.
   */
  teeShots?: { minimum: number; teams: TeeShotPickerTeam[] } | null;
  /** Se `HoleSideContestProps` (#2283). Null = hullet har ingen sidekonkurranse. */
  sideContest?: HoleSideContestProps | null;
  /** Se `MiniCupHoleProps` (#3199). Null = ikke en minicup. */
  miniCup?: MiniCupHoleProps | null;
  /** Se `MixedRoundHoleProps` (#3209). Null = ikke Byttelag. */
  mixedRound?: MixedRoundHoleProps | null;
  players: ClientPlayer[];
}

/**
 * `HoleClientProps` etter at defaultene er påført — de valgfrie feltene er
 * garantert tilstede (men kan fortsatt være `null` der null er en gyldig
 * verdi).
 */
export type ResolvedHoleClientProps = HoleClientProps &
  Required<
    Pick<
      HoleClientProps,
      | 'gameMode'
      | 'cardMode'
      | 'holeRange'
      | 'withdrawn'
      | 'selfWithdrawn'
      | 'myTeamNumber'
      | 'myTeamScoreOwnerId'
      | 'myFormerTeamRowOwnerIds'
      | 'courseId'
      | 'greenCenter'
      | 'freshPinCount'
      | 'hideNetto'
      | 'segmentSibling'
      | 'holeStripSibling'
      | 'broBridge'
      | 'teeShots'
      | 'sideContest'
      | 'miniCup'
      | 'mixedRound'
    >
  >;

/** Påfør back-compat-defaultene én gang, før komponenten leser noe. */
export function resolveHoleClientProps(
  props: HoleClientProps,
): ResolvedHoleClientProps {
  const {
    gameMode = 'best_ball',
    cardMode = gameMode,
    holeRange = FULL_ROUND,
    withdrawn = false,
    selfWithdrawn = false,
    myTeamNumber = null,
    myTeamScoreOwnerId = null,
    myFormerTeamRowOwnerIds = [],
    courseId = null,
    greenCenter = null,
    freshPinCount = 0,
    hideNetto = false,
    segmentSibling = null,
    holeStripSibling = null,
    broBridge = null,
    teeShots = null,
    sideContest = null,
    miniCup = null,
    mixedRound = null,
  } = props;
  return {
    ...props,
    gameMode,
    cardMode,
    holeRange,
    withdrawn,
    selfWithdrawn,
    myTeamNumber,
    myTeamScoreOwnerId,
    myFormerTeamRowOwnerIds,
    courseId,
    greenCenter,
    freshPinCount,
    hideNetto,
    segmentSibling,
    holeStripSibling,
    broBridge,
    teeShots,
    sideContest,
    miniCup,
    mixedRound,
  };
}
