// Native N3 (#1825): all metadata en spillerskjerm trenger om ETT spill, hentet
// i én bølge og lagret som JSON i `cache_entries`.
//
// Mønsteret er stale-while-revalidate: skjermene tegner cachen med én gang og
// ber om en refetch i bakgrunnen. Det er derfor hull-føring virker i flymodus
// midt i runden — bundelen ligger alt på enheten, og resten av føringen går mot
// den lokale basen uansett.
//
// Hvorfor JSON og ikke normaliserte tabeller: skjermene trenger hele bundelen
// samlet, og normalisering er støy helt til noe faktisk spør om delene hver for
// seg. Ingen scores her — de eier `scores`-tabellen og LWW-regelen.
import {
  isSegmentSiblingCandidate,
  type SegmentSibling,
} from '../../../../lib/games/segmentSiblingRules';
import { safeParsePrizes, type GamePrize } from '../../../../lib/games/prizes';
import {
  CUP_SIDE_AWARD_SELECT,
  toCupSideAwards,
  type CupSideAward,
  type CupSideAwardRow,
} from '../../../../lib/games/sideContest';
import { holeRangeForGame, type HoleRange } from '../../../../lib/scoring/holeSegment';
import { parseStartType, type StartType } from '../../../../lib/games/startType';
import { parseTeamNames, type TeamNames } from '../../../../lib/games/teamNames';
import type { ResultSummary } from '../../../../lib/scoring/resultSummary';
import {
  GAME_SELECT,
  PLAYER_SELECT,
  type GameRow,
  type PlayerRow,
  type TeeBoxRow,
} from '../../../../lib/games/gameBundleRows';
import { withdrawalOfGameRow } from '../../../../lib/cup/cupWithdrawalOutcome';
import { currentDeviceUserId, supabase } from '../supabase';
import { deleteCacheEntry, getCacheEntry, getDb, putCacheEntry, withTxn } from './db';
import { GameNotFoundError } from './gameNotFound';
import { fetchRoundMatches, type RoundMatches } from './roundMatches';
import { fetchSegmentSibling } from './segmentSibling';
import { rangeFromStoredSegment } from './storedHoleRange';

/**
 * Nyttelast-versjonen som ligger lagret sammen med bundelen.
 *
 * Hver gang `BundleGame`/`BundlePlayer`/`BundleHole` får et NYTT felt som
 * koden narrower på, bumpes dette tallet. En cache-oppføring fra før bumpen
 * leses som «ingen cache» (se `loadGameBundle`) og hentes på nytt — i stedet
 * for å levere `undefined` inn i en `revealState(...)` eller en gate som tror
 * feltet alltid finnes. Alternativet, å lese gammel payload og fylle inn
 * defaults, er verre: da ville et manglende `score_visibility` stille blitt
 * til «live» og kunne lekket netto i et reveal-spill.
 *
 * v2 (N4, #1828): la til `scoreVisibility`, `tournamentId` og de to
 * foursomes-tee-starter-feltene.
 * v3 (#1850): la til `sideTournamentEnabled`, de to slot-tellerne og
 * `sideDisabledCategories`. En v2-oppføring mangler dem, og et `undefined`
 * inn i sideturnerings-gaten ville skrudd seksjonen av på et spill som
 * faktisk har LD/CTP — den leses derfor som «ingen cache».
 * v4 (N6b, #1855): la til `acceptedAt` på spiller-radene. En v3-oppføring
 * mangler feltet, og `undefined` er falsy — hele rosteret ville stått som
 * «Ikke bekreftet» i arrangør-visningen, også spillere som har sagt ja.
 * v5 (#2200): la til `isGuest` og `submittedByUserId` på spiller-radene. En
 * v4-oppføring mangler dem: en gjest ville stått som vanlig spiller, og
 * scorekortet ville ikke tilbudt å levere kortet hens.
 * v6 (#2262): la til `approvedByUserId` på spiller-radene, og tar med
 * `withdrawnByUserId` (#2358), som kom uten egen versjon. En v5-oppføring
 * mangler begge: stempelet på scorekortet ville sagt «Godkjent» i stedet for
 * «Markør: Anders har godkjent», og trukket-banneret ville ikke visst hvem som
 * trakk spilleren.
 * v7 (#2255): la til `teeRatings`, `hcpAllowancePct` og `resultSummary` for
 * startbilletten. En v6-oppføring mangler dem: billetten ville stått uten
 * faktalinje, uten «85 % handicap» og uten plassen i en avsluttet runde.
 * v8 (#2255, design): la til `spectateToken`. En v7-oppføring mangler det, og
 * Del-knappen på billetten ville stått skjult selv om arrangøren har slått på
 * live-følging.
 * v9 (#2632): la til `roundReport`, historien fra pressetribunen. En v8-oppføring
 * mangler den: et avsluttet spill med historie ville stått uten sitat og kort
 * til neste henting.
 * v10 (#2660): la til `hcpMaxStrokes`, ligaflightens tak på slag. En
 * v9-oppføring mangler det: billetten ville stått uten «maks 32 slag», og DINE
 * SLAG før start ville vist slagene uten taket.
 * v11 (#2661): la til `markerUserId`, markøren spilleren valgte i en
 * simulatorliga. En v10-oppføring mangler den: en flightkamerat ville fått
 * «Godkjenn» på et kort bare markøren kan godkjenne.
 * v12 (#2688): la til `leagueRoundId`. En v11-oppføring mangler det: spilleren
 * som startet en ligaflight ville fått arrangørseksjonen (Trekk medspiller,
 * Avslutt runden) på startbilletten til neste henting.
 * v13 (#2752): la til `segmentSibling` og `sourceGameName`. En v12-oppføring
 * mangler dem: broen fra hull 9 til hull 10 ville ikke funnet den andre halvdelen,
 * og «Lever» ville stått på første halvdel til neste henting.
 * v14 (#2751): la til `patsomeTeeStarters`, lagenes utslagsvalg. En v13-oppføring
 * mangler det: velgeren ville spurt et lag som alt har valgt på nettet.
 * v15 (#2749): la til `entryFeeKr`, `paymentLink`, `prizes` og `myPaidAt`. En
 * v14-oppføring mangler dem: venterommet ville stått uten kontingentkort og
 * premiebord til neste henting.
 * v16 (#2997): la til `rawCourseHandicap` per spiller, det urundede
 * banehandicapet starten fryser. En v15-oppføring mangler det: hullsiden ville
 * gitt slag av heltallet, ikke regelens tall, til neste henting.
 * v17 (#3174): `holeSegment` ble `holeRange`, hullene spillet teller. En
 * v16-oppføring kastes ikke: navnet sier hvilke hull det er, så den gjøres om
 * når den leses (`fromV16`). Ellers ville en spiller uten nett mistet runden sin
 * rett etter oppdateringen.
 */
export const BUNDLE_PAYLOAD_VERSION = 17;

/** Spillet selv. Feltene er nøyaktig de skjermene gater og viser på. */
export interface BundleGame {
  id: string;
  name: string;
  status: string;
  gameMode: string;
  modeConfig: unknown;
  courseId: string | null;
  teeBoxId: string | null;
  requirePeerApproval: boolean;
  scheduledTeeOffAt: string | null;
  /**
   * #3099: `games.timezone`, sona rundens tee-off står i (IANA-navn). Valgfri
   * og uten ny versjon, som `startedAt`: en bundel i cachen fra før feltet
   * fantes har den ikke, og da viser klokka enhetens tid som før.
   */
  timezone?: string | null;
  /**
   * Når arrangøren startet runden (`games.started_at`, K7-5), til billetten og
   * dagboka. Valgfri: en bundel i cachen fra før feltet fantes leses fortsatt;
   * da står planlagt tid, som før.
   */
  startedAt?: string | null;
  holeRange: HoleRange;
  /**
   * `games.is_round_card` (#3174): scorekortet gruppa fører for flere matcher.
   * Valgfri og uten ny versjon, som `startedAt`: en bundel i cachen fra før
   * feltet fantes har den ikke, og leses som «ikke rundekort».
   */
  isRoundCard?: boolean;
  /**
   * Første tee eller shotgun (`games.start_type`). Mangler i en bundel som ble
   * lagret av en eldre versjon av appen; da leses den som første tee til neste
   * henting skriver den om.
   */
  startType?: StartType;
  sourceGameId: string | null;
  createdBy: string | null;
  /**
   * `'live'` eller `'reveal'`. Kolonnen er NOT NULL med default `'live'`, så
   * den er alltid satt — men typen holdes bred (`string`) her og smalnes ved
   * bruk, som `status` og `gameMode`.
   */
  scoreVisibility: string;
  /** Satt når spillet hører til en cup/turnering. N5 eier etikettene. */
  tournamentId: string | null;
  /** #3174: statusen til cupen. `null`/mangler: ingen cup, eller ukjent. */
  cupStatus?: string | null;
  /** Satt når spillet er en flight i en ligarunde; ingen spiller er da arrangør. */
  leagueRoundId: string | null;
  /**
   * Når spillet ble avsluttet (#2756), til datoen på resultatkortet. Valgfri, så
   * en bundel i cachen fra før feltet fantes fortsatt leses; mangler den, står
   * kortet uten dato, som på nettet.
   */
  endedAt?: string | null;
  /**
   * Hvem som slår ut på odde hull for hver side i foursomes. Valget kan også
   * gjøres i appen (#2751), og da ligger det på telefonen til det er sendt:
   * `useTeeStarters` leser begge.
   */
  foursomesSide1TeeStarterUserId: string | null;
  foursomesSide2TeeStarterUserId: string | null;
  /**
   * #2751: det samme valget i Patsome, ett per lag (`patsome_tee_starters`).
   * Valgfri, som `approvedByUserId`: kode som bygger et spill uten den (Hjem,
   * testene), står som før.
   */
  patsomeTeeStarters?: { teamNumber: number; teeStarterUserId: string }[];
  /** Slår sideturneringen av eller på for hele spillet. */
  sideTournamentEnabled: boolean;
  /**
   * Hvor mange LD-/CTP-hull runden har, 0–2 hver.
   *
   * Dette er SLOTS — hull sideturneringen spilles på — ikke medaljeplasser.
   * `sideLdCount: 2` betyr to ULIKE hull med lengste drive, hvert med sin egen
   * vinner, ikke en første- og andreplass på samme hull. Leses den som
   * plassering, blir poengtabellen feil: hver slot gir 2p til én spiller.
   */
  sideLdCount: number;
  sideCtpCount: number;
  /**
   * Kategorier som er slått AV. Legacy: kategori-valget ble fjernet i #1139, og
   * nye spill får alltid tom liste = alle kategorier aktive. Kolonnen leses
   * fortsatt fordi gamle spill kan ha verdier her.
   */
  sideDisabledCategories: string[];
  /**
   * #2283: hullet for hver LD-/CTP-plass, lest med `holeForSlot`
   * (`lib/games/sideContest.ts`). `null` = ingen hull valgt. Valgfri og uten ny
   * versjon: en bundel i cachen uten feltene leses som «ingen hull», og da viser
   * hullet ikke kortet før neste henting.
   */
  sideLdHoles?: (number | null)[] | null;
  sideCtpHoles?: (number | null)[] | null;
  /**
   * `games.hcp_allowance_pct` (#2255): «85 % handicap» i billetthodet og
   * andelen DINE SLAG regnes med før start. Bare formatene i
   * `usesGameHcpAllowance` bruker den. Valgfri, som `approvedByUserId`: kode
   * som bygger et spill uten den (testene), står som før.
   */
  hcpAllowancePct?: number;
  /**
   * `games.hcp_max_strokes` (#2660): ligaflightens tak på slag etter
   * prosenten, «maks 32 slag» i billetthodet. `null` = ingen tak. Valgfri
   * av samme grunn som `hcpAllowancePct`.
   */
  hcpMaxStrokes?: number | null;
  /**
   * `games.spectate_token` (#2255): satt når arrangøren har slått på
   * live-følging, og da deler Del-knappen på billetten lenka
   * `/spectate/<token>`. Spillere har lesetilgang til kolonnen. `null` = av.
   */
  spectateToken?: string | null;
  /**
   * `games.round_report` (#2632): historien fra pressetribunen. `null` når den
   * ikke finnes (ingen sa ja til AI-tekster, runden var for kort, eller den er
   * ikke skrevet ennå), også når kolonnen er tom eller bare mellomrom.
   */
  roundReport?: string | null;
  /**
   * #2749: `games.entry_fee_kr`, startkontingenten i hele kroner. 0 = ingen.
   * Valgfri, som `hcpAllowancePct`: kode som bygger et spill uten den (testene),
   * står som før.
   */
  entryFeeKr?: number;
  /**
   * #2749: `games.payment_link`, fritekst: en betalingslenke eller et
   * Vipps-nummer. Tolkes ved visning (`isPaymentUrl`), aldri her.
   */
  paymentLink?: string | null;
  /** #2749: premiebordet, gjennom `safeParsePrizes`; ugyldig blob gir `[]`. */
  prizes?: GamePrize[];
  /**
   * #2840 del 3: `games.short_id` og `games.registration_type`, så en planlagt lagrunde
   * kan vise raden til lagsiden. Valgfri og uten ny versjon: en bundel i cachen uten
   * dem viser bare ikke raden før neste henting, som skjer når skjermen åpnes.
   */
  shortId?: string | null;
  registrationType?: string | null;
  /**
   * #2840 del 4: `games.registration_mode`, så arrangøren av en lagrunde med påmelding
   * får «Meld på laget ditt». Valgfri på samme måte som de to over.
   */
  registrationMode?: string | null;
  /**
   * #2451: `games.tee_interval_minutes`, minuttene mellom startgruppene, så
   * startbilletten kan si «Du går ut 09:10 i flight 2.». Valgfri og uten ny
   * versjon, som de over: en bundel i cachen fra før feltet fantes, har det
   * ikke, og da står ingen linje til neste henting. En ny versjon ville kastet
   * cachen, og da kunne ikke spillet åpnes uten nett.
   */
  teeIntervalMinutes?: number | null;
  /**
   * #2479: `games.team_names` through `parseTeamNames`, team number → name. A
   * team without a key is «Lag N» (`teamNameOf`). Optional and without a new
   * version, like the field above: a cached bundle from before has none, and
   * the teams are «Lag N» until the next fetch.
   */
  teamNames?: TeamNames;
  /**
   * #3199: the cup's own team names, for a round or a match in a cup, where the
   * players' team number is the cup's side. Optional and without a new version,
   * like the field above.
   */
  cupTeamNames?: TeamNames;
}

/**
 * Én spiller i rosteret. `courseHandicap` er den FROSNE kolonnen fra
 * `game_players` — den regnes aldri om her.
 */
export interface BundlePlayer {
  userId: string;
  name: string | null;
  /**
   * #1954 A3: `false` når spillerens `users`-rad ikke kunne leses. Valgfri, så
   * en bundel i cachen fra før feltet fantes leses som «lest» (ikke skjult).
   */
  hasProfile?: boolean;
  nickname: string | null;
  teamNumber: number | null;
  flightNumber: number | null;
  courseHandicap: number | null;
  /**
   * #2997: det urundede banehandicapet starten frøs (`raw_course_handicap`),
   * eller null når runden ble startet før kolonnen fantes. Formatene med egen
   * prosent (four-ball, Round Robin, lagformatene) tar prosenten av det.
   */
  rawCourseHandicap?: number | null;
  /**
   * #3042 K16-5: spillerens fulle banehandicap (100 %), frosset ved start
   * (`full_course_handicap`), eller null. Valgfri og uten ny versjon: en
   * bundel i cachen fra før feltet fantes, viser ingen «Netto 100 %» til
   * neste henting, og ingen tall gjettes.
   */
  fullCourseHandicap?: number | null;
  teeGender: string;
  /**
   * #3105: spillerens EGEN tee (`game_players.tee_box_id`), eller null = rundens
   * tee. Valgfri og uten ny versjon: en bundel i cachen fra før feltet fantes
   * leses som «rundens tee», som den var, og neste henting retter det. Les den
   * effektive teen med `effectiveTee` (`lib/effectiveTee.ts`), aldri disse tre
   * hver for seg.
   */
  teeBoxId?: string | null;
  teeBoxName?: string | null;
  teeRatings?: BundleTeeRatings | null;
  /**
   * Når spilleren bekreftet at hen blir med (#463), eller null.
   *
   * Arrangør-flatene gater bekreftet/ubekreftet på den, og
   * `confirmParticipation` (`rosterActions.ts`) er det som setter den.
   */
  acceptedAt: string | null;
  submittedAt: string | null;
  /**
   * Hvem som leverte kortet (#2200, 0191), eller null. En trigger fyller den;
   * er det en annen enn spilleren selv, står det «Levert av …» i rosteret, og
   * den som leverte kan ikke også godkjenne kortet.
   */
  submittedByUserId: string | null;
  approvedAt: string | null;
  /**
   * Hvem som godkjente kortet, eller null. Stempelet på scorekortet (#2262)
   * sier «Markør: Anders har godkjent» når det er en flightkamerat, og
   * «Godkjent av arrangøren» ellers. Valgfri, så kode som bygger en spiller
   * uten den (Hjem, testene), står som før.
   */
  approvedByUserId?: string | null;
  /**
   * #2661: markøren spilleren valgte i en simulatorliga (0220), eller null.
   * Et kort med markør har ingen attestant i flighten
   * (`canApproveScorecardFor`); markøren godkjenner gjennom serveren.
   */
  markerUserId?: string | null;
  rejectionReason: string | null;
  withdrawnAt: string | null;
  /**
   * Hvem som trakk spilleren (#2358), eller null. Bare den som trakk seg selv
   * kan angre; et trekk arrangøren satte, er arrangørens å angre. Serveren
   * nekter uansett (`withdrawn_by_other`), så trukket-banneret skjuler knappen
   * i stedet for å tilby et trykk som alltid feiler.
   */
  withdrawnByUserId: string | null;
  /**
   * `users.is_guest` (#1009). En gjest kan ikke logge inn og levere selv, så
   * kortet hens kan leveres av hvem som helst i flighten når det er fullt.
   */
  isGuest: boolean;
  /**
   * `game_players.result_summary` (#2255, kolonnen fra 0096): plassen som
   * settes når runden avsluttes. Stubben på billetten viser den. `null` før
   * runden er avsluttet, og når utfallet ikke gir mening (en uavgjort duell).
   */
  resultSummary?: ResultSummary | null;
}

/**
 * Teens rating og lengde (#2255), til DINE SLAG før start. Lengden brukes
 * ikke lenger (faktalinja er borte fra billetten), men står i bundelen.
 * Én trio (slope, CR, par) per kjønn; `getRatingForGender` velger. Alt kan
 * mangle på en bane som er lagt inn uten rating.
 */
export interface BundleTeeRatings {
  lengthMeters: number | null;
  slopeMens: number | null;
  courseRatingMens: number | null;
  parTotalMens: number | null;
  slopeLadies: number | null;
  courseRatingLadies: number | null;
  parTotalLadies: number | null;
  slopeJuniors: number | null;
  courseRatingJuniors: number | null;
  parTotalJuniors: number | null;
}

export interface BundleHole {
  holeNumber: number;
  parMens: number;
  parLadies: number;
  parJuniors: number;
  strokeIndex: number;
}

/** #3174: runden en match leser. Det den delte trekk-regelen og avslutningen trenger. */
export interface SourceRound {
  status: string;
  gameMode: string;
  modeConfig: unknown;
  isRoundCard: boolean;
  scheduledTeeOffAt: string | null;
  roster: { userId: string; teamNumber: number | null; withdrawnAt: string | null }[];
}

export interface GameBundle {
  game: BundleGame;
  players: BundlePlayer[];
  courseName: string | null;
  /** #3198: ni-hulls bane. Valgfri av samme grunn som `teeRatings`. */
  courseNineHoles?: boolean;
  teeBoxName: string | null;
  /** `null` når spillet ikke har tee. Valgfri av samme grunn som over. */
  teeRatings?: BundleTeeRatings | null;
  holes: BundleHole[];
  /**
   * #2752: den andre halvdelen av en delt cup-dag, for denne spilleren. `null`
   * for alle andre spill, og for en spiller uten rad i den andre halvdelen.
   * Ligger her så broen fra hull 9 til hull 10 virker uten nett. Valgfri av samme
   * grunn som `teeRatings`.
   */
  segmentSibling?: SegmentSibling | null;
  /**
   * #2752: navnet på kampen slagene føres i, når spillet er en avledet kamp.
   * `null` for alle andre spill, og når raden ikke kunne leses.
   */
  sourceGameName?: string | null;
  /**
   * #3174: runden matchen leser slagene fra. `null` for alle andre spill, og når
   * raden ikke kunne leses. Mangler på en bundel lagret av en eldre app: «ukjent».
   */
  sourceRound?: SourceRound | null;
  /**
   * #2749: når arrangøren huket av spilleren selv som betalt (`game_players.paid_at`
   * på egen rad), eller `null`. Hentes for seg, så `PLAYER_SELECT` (delt med
   * cup-tavla) står urørt. Valgfri av samme grunn som `teeRatings`.
   */
  myPaidAt?: string | null;
  /**
   * #2283: cupens sidepoeng (nærmest pinnen, lengste drive og GIR) med hull og
   * poeng, uten vinnere og tellere, så hullet ikke røper noe fra de andre kampene.
   * Tom for et spill utenfor en cup. Ligger her så kortet virker uten nett.
   * Valgfri av samme grunn som `teeRatings`: mangler den, er det ingen cup-hull.
   */
  cupSideAwards?: CupSideAward[];
  /**
   * #3174: matchene som leser slagene fra dette rundekortet, og navnet på cupen.
   * `null` for alle andre spill. Valgfri og uten ny versjon: mangler den, vet
   * appen ikke hvilke matcher det er, og da sier den ingenting om stilling eller
   * slag. Å kaste cachen ville tatt banen fra en spiller uten nett.
   */
  roundMatches?: RoundMatches | null;
  /** Når bundelen sist ble hentet fra serveren (ISO). */
  fetchedAt: string;
}

export function gameBundleCacheKey(gameId: string): string {
  return `game:${gameId}`;
}

// De rå radene og spørringene bor i `lib/games/gameBundleRows.ts`, delt med tavla
// til andres ferdige kamper (#2752). Mappingen til camelCase bor her.

function toNumber(value: number | string | null): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toTeeRatings(tee: TeeBoxRow | null): BundleTeeRatings | null {
  if (!tee) return null;
  return {
    lengthMeters: tee.length_meters,
    slopeMens: tee.slope_mens,
    courseRatingMens: toNumber(tee.course_rating_mens),
    parTotalMens: tee.par_total_mens,
    slopeLadies: tee.slope_ladies,
    courseRatingLadies: toNumber(tee.course_rating_ladies),
    parTotalLadies: tee.par_total_ladies,
    slopeJuniors: tee.slope_juniors,
    courseRatingJuniors: toNumber(tee.course_rating_juniors),
    parTotalJuniors: tee.par_total_juniors,
  };
}

/**
 * K7-5: appen leser også `started_at` (og `timezone`, #3099, til rundens
 * klokke). Den delte `GAME_SELECT` og `GameRow`
 * (`lib/games/gameBundleRows.ts`) deles med cup-tavla, som ikke trenger den;
 * kolonnen legges til her, valgfri på raden.
 */
type AppGameRow = GameRow & {
  started_at?: string | null;
  timezone?: string | null;
  is_round_card?: boolean;
  tournament?: { status: string; team_1_name: string; team_2_name: string } | null;
};
const APP_GAME_SELECT = `${GAME_SELECT}, started_at, timezone, is_round_card, tournament:tournaments(status, team_1_name, team_2_name)`;

export function toBundle(
  game: AppGameRow,
  players: PlayerRow[],
  related: Pick<
    GameBundle,
    'segmentSibling' | 'sourceGameName' | 'sourceRound' | 'myPaidAt' | 'cupSideAwards' | 'roundMatches'
  >,
): GameBundle {
  return {
    ...related,
    game: {
      id: game.id,
      name: game.name,
      status: game.status,
      gameMode: game.game_mode,
      modeConfig: game.mode_config,
      courseId: game.course_id,
      teeBoxId: game.tee_box_id,
      requirePeerApproval: game.require_peer_approval,
      scheduledTeeOffAt: game.scheduled_tee_off_at,
      timezone: game.timezone ?? undefined,
      startedAt: game.started_at,
      holeRange: holeRangeForGame(game),
      isRoundCard: game.is_round_card === true,
      startType: parseStartType(game.start_type),
      sourceGameId: game.source_game_id,
      createdBy: game.created_by,
      scoreVisibility: game.score_visibility,
      tournamentId: game.tournament_id,
      cupStatus: game.tournament?.status ?? null,
      cupTeamNames: game.tournament
        ? { 1: game.tournament.team_1_name, 2: game.tournament.team_2_name }
        : undefined,
      leagueRoundId: game.league_round_id,
      endedAt: game.ended_at,
      foursomesSide1TeeStarterUserId: game.foursomes_side1_tee_starter_user_id,
      foursomesSide2TeeStarterUserId: game.foursomes_side2_tee_starter_user_id,
      patsomeTeeStarters: (game.patsome_tee_starters ?? []).map((row) => ({
        teamNumber: row.team_number,
        teeStarterUserId: row.tee_starter_user_id,
      })),
      sideTournamentEnabled: game.side_tournament_enabled,
      sideLdCount: game.side_ld_count,
      sideCtpCount: game.side_ctp_count,
      // NOT NULL i skjemaet, men en eldre cache-rad eller en select som mister
      // kolonnen skal gi tom liste — ikke `undefined` inn i kategori-filteret.
      sideDisabledCategories: game.side_disabled_categories ?? [],
      sideLdHoles: game.side_ld_holes ?? null,
      sideCtpHoles: game.side_ctp_holes ?? null,
      hcpAllowancePct: game.hcp_allowance_pct,
      hcpMaxStrokes: game.hcp_max_strokes ?? null,
      spectateToken: game.spectate_token ?? null,
      roundReport: game.round_report?.trim() ? game.round_report : null,
      entryFeeKr: game.entry_fee_kr ?? 0,
      paymentLink: game.payment_link ?? null,
      prizes: safeParsePrizes(game.prizes),
      shortId: game.short_id ?? null,
      registrationType: game.registration_type ?? null,
      registrationMode: game.registration_mode ?? null,
      teeIntervalMinutes: game.tee_interval_minutes ?? null,
      teamNames: parseTeamNames(game.team_names),
    },
    players: players.map((row) => ({
      userId: row.user_id,
      name: row.users?.name ?? null,
      // #1954 A3: om profilen kunne leses. Tavlas «Trukne spillere» viser,
      // som webben, bare spillere med en lesbar `users`-rad.
      hasProfile: row.users != null,
      nickname: row.users?.nickname ?? null,
      teamNumber: row.team_number,
      flightNumber: row.flight_number,
      courseHandicap: row.course_handicap,
      rawCourseHandicap: row.raw_course_handicap ?? null,
      fullCourseHandicap: row.full_course_handicap ?? null,
      teeGender: row.tee_gender,
      teeBoxId: row.tee_box_id ?? null,
      teeBoxName: row.tee_box?.name ?? null,
      teeRatings: toTeeRatings(row.tee_box ?? null),
      acceptedAt: row.accepted_at,
      submittedAt: row.submitted_at,
      submittedByUserId: row.submitted_by_user_id ?? null,
      approvedAt: row.approved_at,
      approvedByUserId: row.approved_by_user_id ?? null,
      markerUserId: row.marker_user_id ?? null,
      rejectionReason: row.rejection_reason,
      withdrawnAt: row.withdrawn_at,
      withdrawnByUserId: row.withdrawn_by_user_id ?? null,
      isGuest: row.users?.is_guest === true,
      resultSummary: row.result_summary ?? null,
    })),
    courseName: game.courses?.name ?? null,
    courseNineHoles: game.courses?.nine_holes === true,
    teeBoxName: game.tee_boxes?.name ?? null,
    teeRatings: toTeeRatings(game.tee_boxes),
    holes: (game.courses?.course_holes ?? [])
      .map((hole) => ({
        holeNumber: hole.hole_number,
        parMens: hole.par_mens,
        parLadies: hole.par_ladies,
        parJuniors: hole.par_juniors,
        strokeIndex: hole.stroke_index,
      }))
      .sort((a, b) => a.holeNumber - b.holeNumber),
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Hent bundelen fra serveren. Alt går under vanlig RLS — appen har ingen
 * service-role. Kaster ved feil, slik at kalleren kan velge: vise cachen videre
 * eller si fra.
 */
export async function fetchGameBundle(
  gameId: string,
  { signal }: { signal?: AbortSignal } = {},
): Promise<GameBundle> {
  let gameQuery = supabase.from('games').select(APP_GAME_SELECT).eq('id', gameId);
  let playersQuery = supabase.from('game_players').select(PLAYER_SELECT).eq('game_id', gameId);
  // #1954 Del B: tidstaket i `useGameBundle` avbryter selve forespørslene.
  if (signal) {
    gameQuery = gameQuery.abortSignal(signal);
    playersQuery = playersQuery.abortSignal(signal);
  }
  const [gameRes, playersRes] = await Promise.all([
    gameQuery.maybeSingle<AppGameRow>(),
    playersQuery.returns<PlayerRow[]>(),
  ]);

  if (gameRes.error) throw new Error(gameRes.error.message);
  if (playersRes.error) throw new Error(playersRes.error.message);
  if (!gameRes.data) {
    // #1954 Del B: 0 rader betyr «borte eller skjult av RLS» bare når spørringen
    // gikk som spilleren. Et kall uten spillerens innlogging stoppes i
    // `supabase.ts` (#3044). Mangler innloggingen når svaret er her, er det en feil.
    if (!(await currentDeviceUserId())) {
      throw new Error(`Spillet ${gameId} ble hentet uten økt`);
    }
    throw new GameNotFoundError(gameId);
  }

  const [related, myPaidAt, cupSideAwards, roundMatches] = await Promise.all([
    fetchRelated(gameRes.data, signal),
    fetchMyPaidAt(gameId, signal),
    fetchCupSideAwards(gameRes.data, signal),
    gameRes.data.is_round_card === true ? roundMatchesOrLast(gameRes.data, playersRes.data ?? []) : null,
  ]);
  return toBundle(gameRes.data, playersRes.data ?? [], {
    ...related,
    myPaidAt,
    cupSideAwards,
    roundMatches,
  });
}

/**
 * #2752: det spillet trenger fra de andre spillene i bunten. Bare for dem som har
 * noen: et vanlig spill koster ikke et eneste ekstra kall.
 *
 * En feil fra søsken-ruta slipper ut og lar den forrige bundelen stå (se
 * `refreshGameBundle`). Navnet er bare pynt: uten det står «en annen runde».
 */
async function fetchRelated(
  game: GameRow,
  signal: AbortSignal | undefined,
): Promise<Pick<GameBundle, 'segmentSibling' | 'sourceGameName' | 'sourceRound'>> {
  const candidate = isSegmentSiblingCandidate({
    holeRange: holeRangeForGame(game),
    sourceGameId: game.source_game_id,
    tournamentId: game.tournament_id,
  });
  const segmentSibling = candidate ? await fetchSegmentSibling(game.id) : null;
  const round = game.source_game_id ? await fetchSourceRound(game.source_game_id, signal) : null;
  return {
    segmentSibling,
    sourceGameName: round?.name ?? null,
    sourceRound: round && {
      status: round.status,
      gameMode: round.game_mode,
      modeConfig: round.mode_config,
      isRoundCard: round.is_round_card,
      scheduledTeeOffAt: round.scheduled_tee_off_at,
      roster: round.game_players.map((row) => ({
        userId: row.user_id,
        teamNumber: row.team_number,
        withdrawnAt: row.withdrawn_at,
      })),
    },
  };
}

/**
 * Hvor lenge runden venter på matchene. Må være godt under spillsidens eget tak
 * (`GAME_BUNDLE_TIMEOUT_MS`, 12 s): nettkallet har 15 s, og ville alene fått
 * spillsiden til å gi opp hele runden.
 */
const ROUND_MATCHES_TIMEOUT_MS = 4_000;

/**
 * #3174: matchene på rundekortet. Svarer ikke ruta, eller svarer den ikke i tide,
 * brukes de som alt ligger på telefonen; har den ingen, åpnes runden uten
 * stilling. Føringen skal aldri vente på en stilling, så feilen stopper ikke
 * resten av bundelen.
 */
async function roundMatchesOrLast(card: AppGameRow, players: PlayerRow[]): Promise<RoundMatches | undefined> {
  const gameId = card.id;
  const turn = ++roundMatchesTurn;
  // Et svar som kommer etter grensen, er fortsatt det nyeste vi vet.
  const answer = fetchRoundMatches(gameId).then((matches) => {
    if (turn > (newestRoundMatches.get(gameId)?.turn ?? 0)) {
      newestRoundMatches.set(gameId, { turn, matches, roundStatus: card.status });
    }
    return matches;
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      answer,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Ga opp å vente på matchene')), ROUND_MATCHES_TIMEOUT_MS);
      }),
    ]);
  } catch (err: unknown) {
    console.error('[gameBundle] matchene på rundekortet ble ikke hentet', err);
    const newest = newestRoundMatches.get(gameId);
    if (newest) return startedWith(card, players, newest.roundStatus, newest.matches);
    const stored = await loadGameBundle(gameId);
    return stored?.roundMatches ? startedWith(card, players, stored.game.status, stored.roundMatches) : undefined;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Det nyeste svaret på matchene per runde, så lenge appen er åpen, og statusen
 * runden hadde da vi spurte. Svaret er likt for alle som får åpne runden.
 */
const newestRoundMatches = new Map<string, { turn: number; matches: RoundMatches; roundStatus: string }>();
let roundMatchesTurn = 0;

/**
 * Matchene slik de er på runden nå, lest da den hadde status `then`. Matchene
 * starter med runden, så en match som ikke var startet før runden var det, er i
 * gang nå. Var runden alt i gang, startet den uten matchen. En match som et
 * frafall avgjorde, starter aldri, og det kan ha skjedd etter at vi spurte.
 */
function startedWith(card: AppGameRow, rows: PlayerRow[], then: string, round: RoundMatches): RoundMatches {
  if (!hasStarted(card.status) || hasStarted(then)) return round;
  // Den som trakk seg underveis, var med da matchen startet.
  const start = Date.parse(card.started_at ?? '');
  const withdrawnAt = new Map(
    rows.flatMap((row) =>
      row.withdrawn_at && Date.parse(row.withdrawn_at) < start ? [[row.user_id, row.withdrawn_at] as const] : [],
    ),
  );
  return {
    ...round,
    matches: round.matches.map((match) => {
      if (match.withdrawal || hasStarted(match.status)) return match;
      const players = match.players.map((p) => ({ ...p, withdrawnAt: p.withdrawnAt ?? withdrawnAt.get(p.userId) ?? null }));
      // Arrangøren kan ha latt makkeren spille alene. Da spilles matchen.
      const withdrawal = withdrawalOfGameRow(
        {
          status: match.status,
          game_mode: match.gameMode,
          mode_config: { withdrawal_play_on: true },
          scheduled_tee_off_at: card.scheduled_tee_off_at,
        },
        players.map((p) => ({ user_id: p.userId, team_number: p.team, withdrawn_at: p.withdrawnAt })),
      );
      return { ...match, players, withdrawal, status: withdrawal ? match.status : 'active' };
    }),
  };
}

const hasStarted = (status: string) => status === 'active' || status === 'finished';

/**
 * #2749: om arrangøren har huket av spilleren selv som betalt. Bare egen rad, så
 * ingen ser andres status. En feil gir `null` (kortet viser da betal-knappen, som
 * før avhukingen), aldri en feilet bundel: kortet er pynt, banen er det viktige.
 */
async function fetchMyPaidAt(gameId: string, signal: AbortSignal | undefined): Promise<string | null> {
  try {
    const me = await currentDeviceUserId();
    if (!me) return null;
    let query = supabase.from('game_players').select('paid_at').eq('game_id', gameId).eq('user_id', me);
    if (signal) query = query.abortSignal(signal);
    const { data, error } = await query.maybeSingle<{ paid_at: string | null }>();
    return error ? null : (data?.paid_at ?? null);
  } catch {
    return null;
  }
}

/**
 * #2283: hullene der cupen har nærmest pinnen, lengste drive eller GIR. Bare for
 * en cup-kamp som fører egne slag: et vanlig spill og en avledet kamp (0151, ingen
 * konkurransehull) koster ikke et ekstra kall. En feil slipper ut og lar den
 * forrige bundelen stå, som feilen fra søsken-ruta: uten hullene ville kortet
 * forsvunnet midt i runden.
 */
async function fetchCupSideAwards(
  game: GameRow,
  signal: AbortSignal | undefined,
): Promise<CupSideAward[]> {
  if (!game.tournament_id || game.source_game_id) return [];
  let query = supabase
    .from('tournament_side_awards')
    .select(CUP_SIDE_AWARD_SELECT)
    .eq('tournament_id', game.tournament_id)
    .in('kind', ['ctp', 'ld', 'gir']);
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query.returns<CupSideAwardRow[]>();
  if (error) throw new Error(error.message);
  return toCupSideAwards(data ?? []);
}

interface SourceRoundRow {
  name: string;
  status: string;
  game_mode: string;
  mode_config: unknown;
  is_round_card: boolean;
  scheduled_tee_off_at: string | null;
  game_players: { user_id: string; team_number: number | null; withdrawn_at: string | null }[];
}

/** Runden en avledet kamp leser slagene fra, og spillerne på den. */
async function fetchSourceRound(gameId: string, signal: AbortSignal | undefined): Promise<SourceRoundRow | null> {
  let query = supabase
    .from('games')
    .select(
      'name, status, game_mode, mode_config, is_round_card, scheduled_tee_off_at, game_players(user_id, team_number, withdrawn_at)',
    )
    .eq('id', gameId);
  if (signal) query = query.abortSignal(signal);
  const { data } = await query.maybeSingle<SourceRoundRow>();
  return data;
}

/**
 * Slik bundelen ligger i `cache_entries`: versjonen utenpå, bundelen inni.
 * Versjonen står i selve nyttelasten (ikke i nøkkelen) slik at en ny versjon
 * overskriver den gamle oppføringen i stedet for å legge seg ved siden av den.
 */
interface CachedBundlePayload {
  v: typeof BUNDLE_PAYLOAD_VERSION;
  bundle: GameBundle;
}

/** Bundelen slik bygg 18 lagret den: alt er likt, bortsett fra navnet på hullene. */
type BundleV16 = Omit<GameBundle, 'game'> & {
  game: Omit<BundleGame, 'holeRange'> & { holeSegment?: unknown };
};

/** Sant kun for en nyttelast skrevet av denne versjonen av fila, eller av v16. */
function isReadablePayload(parsed: unknown): parsed is CachedBundlePayload | { v: 16; bundle: BundleV16 } {
  if (typeof parsed !== 'object' || parsed === null) return false;
  const { v, bundle } = parsed as { v?: unknown; bundle?: unknown };
  return (v === BUNDLE_PAYLOAD_VERSION || v === 16) && typeof bundle === 'object' && bundle !== null;
}

/** v16 → v17. `undefined` når navnet ikke sier hvilke hull det er. */
function fromV16({ game, ...bundle }: BundleV16): GameBundle | undefined {
  const { holeSegment, ...rest } = game;
  const holeRange = rangeFromStoredSegment(holeSegment);
  return holeRange ? { ...bundle, game: { ...rest, holeRange } } : undefined;
}

/**
 * Bundelen som ligger på enheten, eller `undefined` om den aldri er hentet —
 * eller ble skrevet av en eldre versjon av appen enn v16.
 *
 * Versjons-sjekken er den viktige raden: en v1-oppføring har hverken
 * `scoreVisibility` eller foursomes-feltene, og ville levert `undefined` rett
 * inn i reveal-narrowingen på leaderboardet. Den leses derfor som «ingen
 * cache», og `refreshGameBundle` skriver den om ved første nettkontakt.
 */
export async function loadGameBundle(
  gameId: string,
): Promise<GameBundle | undefined> {
  const db = await getDb();
  const entry = await getCacheEntry(db, gameBundleCacheKey(gameId));
  if (!entry) return undefined;
  try {
    const parsed: unknown = JSON.parse(entry.payload);
    if (!isReadablePayload(parsed)) return undefined;
    return parsed.v === 16 ? fromV16(parsed.bundle) : parsed.bundle;
  } catch {
    // En ødelagt nyttelast (avbrutt skriving, eldre format) skal ikke krasje en
    // skjerm — den leses som «ingen cache», og neste refetch skriver den om.
    return undefined;
  }
}

/**
 * Hent på nytt og legg i cachen.
 *
 * Rekkefølgen er poenget: kastet fra `fetchGameBundle` slipper ut FØR vi rører
 * `cache_entries`. En feilet refetch (offline, RLS, serverfeil) lar dermed den
 * forrige bundelen stå urørt — spilleren mister ikke banen sin fordi nettet falt.
 */
export async function refreshGameBundle(
  gameId: string,
  { signal }: { signal?: AbortSignal } = {},
): Promise<GameBundle> {
  const bundle = await fetchGameBundle(gameId, { signal });
  // #1954 Del B: en henting som ble avbrutt (tidstaket), skriver ikke til
  // cachen. Ellers kunne en sen suksess legge tilbake et spill som
  // `forgetGameBundle` nettopp glemte.
  if (signal?.aborted) throw new Error(`Hentingen av spillet ${gameId} ble avbrutt`);
  const payload: CachedBundlePayload = { v: BUNDLE_PAYLOAD_VERSION, bundle };
  // I transaksjonskøen, ikke på den delte forbindelsen: skjermene henter
  // bundelen mens slag-seeden skriver i en transaksjon, og to skrivere
  // samtidig gir «database is locked» på enheten (#1954 A4).
  await withTxn((txn) =>
    putCacheEntry(txn, {
      key: gameBundleCacheKey(gameId),
      payload: JSON.stringify(payload),
      fetchedAt: bundle.fetchedAt,
    }),
  );
  return bundle;
}

/**
 * Glem den lagrede bundelen for et spill som ikke finnes for spilleren lenger
 * (#1954 Del B), så ingen skjerm tegner et spill som er borte fra cachen.
 */
export async function forgetGameBundle(gameId: string): Promise<void> {
  await withTxn((txn) => deleteCacheEntry(txn, gameBundleCacheKey(gameId)));
}
