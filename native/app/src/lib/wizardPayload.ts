// native/app/src/lib/wizardPayload.ts
// Native N6a (#1854): veiviserens tilstand → webbens form-felter.
//
// Dette er MONTERINGEN, ikke reglene. Alt som avgjør noe — spillerantall per
// modus, lagbalanse, `mode_config`-fasongen, feilkodene — bor i den delte
// `buildGameInsertPayload` (`lib/games/gamePayload.ts`). Fila her gjør én ting:
// oversetter et `GameDraft` til nøyaktig de feltnavnene webbens `<form>` sender,
// og lar den delte byggeren dømme.
//
// Derfor er paritetstesten (`wizardPayload.test.ts`) verdt mer enn koden: den
// kjører shim + delt bygger for alle modiene appen lager og krever webbens
// payload-fasong tilbake. Driver feltnavnene, blir den rød.
import {
  buildGameInsertPayload,
  type ParsedPayload,
} from '../../../../lib/games/gamePayload';
import { PRIZE_SLOTS, prizeFieldName, type PrizeDraft } from '../../../../lib/games/prizes';
import {
  gameModeSupportsTeams,
  isClubTournament,
  organiserStartsOnRoster,
  type RegistrationMode,
} from '../../../../lib/games/registration';
import {
  DEFAULT_SHAMBLE_SETUP,
  defaultHcpAllowancePct,
  defaultPatsomeFourballAllowancePct,
  defaultTeamHandicapPct,
  defaultTeamHandicapRule,
  defaultTeamSizeForMode,
  offersNgfWeighting,
} from '../../../../lib/games/formatSetupDefaults';
import { publishedFlight } from '../../../../lib/wizard/teamsScreenRules';
import {
  DEFAULT_TEE_INTERVAL_MINUTES,
  isStandaloneRound,
  type TeeInterval,
} from '../../../../lib/games/flightTeeTimes';
import { isFourSeat, type FourSeatPairing } from '../../../../lib/games/fourSeats';
import type { MiniCupTieRule } from '../../../../lib/games/miniCup';
import { canRepeatWeekly } from '../../../../lib/games/weeklyRepeatRule';
import {
  DEFAULT_HOLE_CHOICE,
  HOLE_CHOICE_FIELD,
  newRoundHoles,
  type HoleChoice,
} from '../../../../lib/games/holeChoice';
import { buildMixedRoundConfig } from '../../../../lib/games/mixedRound';
import { draftForTemplate, isDraftReady, type MixedRoundDraft } from '../../../../lib/games/mixedRoundDraft';
import type { StartType } from '../../../../lib/games/startType';
import { isStablefordFamily } from '../../../../lib/scoring/modes/types';
import {
  APP_MODE_LABELS,
  usesTeamAssignment,
  type AppGameMode,
} from './appFormats';
import type { AppRegistrationType } from './registrationCopy';
import { WizardFormData, asSharedFormData } from './wizardFormData';

/**
 * Tee-kjønnet en spiller spiller fra, i webbens UI-alfabet.
 * `M` = herre, `D` = dame, `J` = junior. Oversettes til DB-enumen
 * (`mens`/`ladies`/`juniors`) i `data/createGame.ts`, akkurat som webbens
 * `uiGenderToDb`.
 */
export type TeeGenderUi = 'M' | 'D' | 'J';

export interface DraftPlayer {
  userId: string;
  /** Hvilken tee spilleren spiller fra. Default `'M'` når veiviseren ikke spør. */
  teeGender: TeeGenderUi;
  /**
   * #3105: spillerens egen tee når den er en annen enn rundens
   * (`game_players.tee_box_id`). Utelatt eller `null` = rundens tee.
   */
  teeBoxId?: string | null;
  /**
   * Lag (best ball) eller side (matchplay/greensome), 1-basert.
   *
   * `null` for alle solo-formater OG for wolf — wolf-slottene trekkes ved
   * START (#969), ikke her. I en lag-modus blir en spiller med `null` DROPPET
   * fra payloaden (se {@link orderedSlots}), akkurat som på web.
   */
  teamNumber: number | null;
  /**
   * #3097 PR 5: flighten i best ball og Florida, som nettet (`publishedFlight`).
   * Utelatt eller `null` = lagets standard (to par per flight). De andre
   * lagformatene har flight = lag og leser den ikke.
   */
  flightNumber?: number | null;
  /**
   * #3097: en gjest laget med «+ Gjest». Raden skrives av ruta, ikke av
   * innlegget under RLS (`publishGame`). Utelatt = en spiller med konto.
   */
  isGuest?: boolean;
}

/**
 * Modus-spesifikke oppsett-felter.
 *
 * Flat og valgfri med vilje, ikke en union per modus: veiviseren beholder
 * tilstand når arrangøren bytter format fram og tilbake, og webbens `<form>`
 * bærer nøyaktig samme flate sett. Feltene som ikke gjelder valgt modus,
 * ignoreres av den delte validatoren — det er den som vet hvilke som teller.
 */
export interface ModeSetup {
  /** stableford / modified_stableford: 1 = solo, 2 = par (4BBB). Default 1. */
  stablefordTeamSize?: 1 | 2;
  /** greensome_matchplay: HCP-andel 0–100. Default 100 (WHS, som web). */
  greensomeAllowancePct?: number;
  /** wolf: teller brutto eller netto. Default `'net'`. */
  wolfScoring?: 'gross' | 'net';
  /** skins: teller brutto eller netto. Default `'net'`. */
  skinsScoring?: 'gross' | 'net';
  /** nassau (#2755): teller brutto eller netto. Default `'net'`, som på nettet. */
  nassauScoring?: 'gross' | 'net';
  /** wolf / skins / bingo_bango_bongo: kroner per enhet i oppgjøret. */
  krPerUnit?: number;
  /** patsome (#2753): poeng fra netto eller brutto. Default `'net'`, som på nettet. */
  patsomeScoring?: 'gross' | 'net';
  /**
   * #2753 D3b: lagstørrelsen i scramble-familien og shamble. Utelatt =
   * formatets standard (`defaultTeamSizeForMode`, delt med nettet).
   */
  teamSize?: 2 | 3 | 4;
  /**
   * Texas, Ambrose og Florida: lag-handicap i prosent av SUMMEN, slik den delte
   * byggeren lagrer det. Utelatt = formatets standard for lagstørrelsen
   * (`defaultTeamHandicapPct`). 0 er brutto.
   */
  teamHandicapSumPct?: number;
  /**
   * #3002 (F23): hvordan lag-handicapet regnes. `'ngf'` = forbundets vekting
   * per spiller, `'pct'` = arrangørens prosent (og brutto). Utelatt = `'pct'`
   * når `teamHandicapSumPct` er satt, ellers formatets start
   * (`defaultTeamHandicapRule`): Texas og Florida `'ngf'`, Ambrose `'pct'`.
   */
  teamHandicapRule?: 'ngf' | 'pct';
  /**
   * #3002 (F24): patsomes andel på hull 1–6, 0–100. Utelatt = 85
   * (`defaultPatsomeFourballAllowancePct`).
   */
  patsomeFourballAllowancePct?: number;
  /** shamble: varianten, antall som teller (champagne) og tellemåten. */
  shambleVariant?: 'shamble' | 'champagne';
  shambleCount?: 1 | 2 | 3;
  shambleScoring?: 'gross' | 'net';
  /** Minicup (#3199): hvem som møtes i semifinalene, og regelen når en match ender likt. */
  miniCupPairing?: FourSeatPairing;
  miniCupTie?: MiniCupTieRule;
  /** mixed_round (#3209): oppsettet av runden. Utelatt = «9 + 9» uten spill (`mixedRoundDraftOf`). */
  mixedRound?: MixedRoundDraft;
}

/**
 * Fire spillere i én gruppe, fra hull 1 (#3199, #3209). Shotgun finnes ikke her:
 * hullene hører til hver sin del av runden. Skjermen skjuler valget.
 */
export function isFixedGroupOfFour(mode: AppGameMode): boolean {
  return mode === 'mini_cup' || mode === 'mixed_round';
}

/** Skjult stilling finnes ikke i minicupen (#3199): finalene bygger på semifinalene. */
export function alwaysShowsStandings(mode: AppGameMode): boolean {
  return mode === 'mini_cup';
}

/**
 * #3209: i Byttelag har hver spiller sin plass i oppsettet før runden publiseres, så
 * åpen påmelding, e-postadresser i lista og «Gjenta hver uke» finnes ikke.
 */
export const hasSeatsInSetup = (mode: AppGameMode | null): boolean => mode === 'mixed_round';

/** Utkastet uten valgene formatet ikke har, så et valg fra et annet format ikke følger med. */
export function withoutUnusedChoices(draft: GameDraft): GameDraft {
  const mode = draft.gameMode;
  return {
    ...draft,
    ...(isFixedGroupOfFour(mode) ? { startType: 'first_tee' } : null),
    ...(alwaysShowsStandings(mode) ? { scoreVisibility: 'live' } : null),
    ...(hasSeatsInSetup(mode) ? { repeatWeekly: false } : null),
  };
}

const EMPTY_MIXED_ROUND = draftForTemplate('nine_nine');

/** #3209: oppsettet av Byttelag slik det står nå. */
export const mixedRoundDraftOf = (setup: ModeSetup | undefined): MixedRoundDraft =>
  setup?.mixedRound ?? EMPTY_MIXED_ROUND;

/** #3209: fire spillere på hver sin plass, og et spill på alle 18 hull. */
export const mixedRoundReady = (draft: GameDraft): boolean =>
  isDraftReady(mixedRoundDraftOf(draft.setup)) &&
  draft.players.length === 4 &&
  new Set(draft.players.map((p) => p.teamNumber).filter(isFourSeat)).size === 4;

/** Feltprefikset den delte byggeren leser for scramble-familien. */
const SCRAMBLE_PREFIX = {
  texas_scramble: 'texas',
  ambrose: 'ambrose',
  florida_scramble: 'florida',
} as const;

export type ScrambleFamilyMode = keyof typeof SCRAMBLE_PREFIX;

export function isScrambleFamily(mode: AppGameMode): mode is ScrambleFamilyMode {
  return mode in SCRAMBLE_PREFIX;
}

/**
 * Lagstørrelsen som gjelder: arrangørens valg, ellers formatets standard. Bare
 * meningsfull for scramble-familien og shamble.
 */
export function effectiveTeamSize(mode: AppGameMode, setup: ModeSetup | undefined): 2 | 3 | 4 {
  return setup?.teamSize ?? (defaultTeamSizeForMode(mode) as 2 | 3 | 4);
}

/**
 * Alt veiviseren har samlet inn. Lever i minnet til publisering — et avbrutt
 * utkast forkastes (draft-lagring er web-eid, jf. kontrakten).
 */
export interface GameDraft {
  name: string;
  gameMode: AppGameMode;
  courseId: string | null;
  teeBoxId: string | null;
  /**
   * Tee-off som ABSOLUTT tidspunkt (ISO 8601, UTC). Bruk {@link teeOffInstant}
   * på datoen fra pickeren. `null` er ikke publiserbart.
   */
  teeOffAt: string | null;
  /**
   * #3099: telefonens tidssone (`deviceTimeZone()`), lagret på runden som
   * `games.timezone`. Utelatt = tomt felt, og den delte regelen gir Oslo.
   */
  timezone?: string;
  /**
   * #3097 PR 4: «Nå» på «Hvor og når?». Tiden settes når runden publiseres
   * (nettets `resolveTeeOffForSave`), så `teeOffAt` leses ikke da. Utelatt = av.
   */
  teeOffNow?: boolean;
  /** #3097 PR 4: «Shotgun-start» (#2258). Utelatt = fra første tee. */
  startType?: StartType;
  /**
   * #3198: «Hull». Utelatt = alle 18. Den delte byggeren leser valget bare for
   * matchplay, så et annet format alltid får 18 (`holeRangeForSave`).
   */
  holeChoice?: HoleChoice;
  /**
   * #3097 PR 5: «Tid mellom flightene» (#2451), 8, 10 eller 12. Utelatt = 10, som
   * nettets veiviser starter på. Den delte byggeren lagrer `null` for et format som
   * alltid går ut samlet (`hasStartGroups`).
   */
  teeIntervalMinutes?: TeeInterval;
  /** HCP-andel 0–100. Default 100. */
  hcpAllowancePct?: number;
  /** Krever makker-godkjenning av leverte kort. Default false. */
  requirePeerApproval?: boolean;
  /** `'live'` = netto synlig fra hull 1, `'reveal'` = skjult til slutt. Default `'live'`. */
  scoreVisibility?: 'live' | 'reveal';
  /** Sideturnering av/på. Default false. */
  sideTournamentEnabled?: boolean;
  /** Antall longest-drive-HULL, 0–2 (slots, ikke medaljeplasser). */
  sideLdCount?: 0 | 1 | 2;
  /** Antall closest-to-pin-HULL, 0–2. */
  sideCtpCount?: 0 | 1 | 2;
  /**
   * #2283: hullet for hver plass, `null` = ikke valgt. Bare plassene opp til
   * antallet sendes, som `side_ld_hole_N`/`side_ctp_hole_N` i nettets skjema.
   */
  sideLdHoles?: readonly (number | null)[];
  sideCtpHoles?: readonly (number | null)[];
  players: DraftPlayer[];
  /**
   * #2479: what the organiser typed on each team card, raw. Sent as
   * `team_name_<N>` for the teams with players; the shared builder checks and
   * trims them into `team_names`. Omitted = no names.
   */
  teamNames?: Record<number, string>;
  setup?: ModeSetup;
  /** #2749: startkontingent i hele kroner per spiller. 0 eller tom = ingen. */
  entryFeeKr?: number;
  /** #2749: Vipps-nummer eller betalingslenke, fritekst. Lagres bare med en kontingent. */
  paymentLink?: string;
  /** #2749: premiebordet, rå tekst per slott som webbens veiviser. Logo finnes ikke i appen. */
  prizes?: PrizeDraft;
  /**
   * #2753: klubben en «Klubb-turnering» hører til, ellers `null`. Med klubb kan
   * runden publiseres uten spillere: medlemmene melder seg på selv
   * (`rosterOptionalAtPublish`). Databasen sjekker medlemskapet
   * (`guard_games_competition_links`).
   */
  groupId?: string | null;
  /**
   * #2840 del 4: hvordan spillerne kommer, og hva man melder på. Utelatt =
   * `invite_only` og `solo`, som før. Lagres slik {@link resolveRegistration}
   * avgjør: en klubbturnering og et format uten lag kan ikke få noe annet.
   */
  registrationMode?: RegistrationMode;
  registrationType?: AppRegistrationType;
  /** «Slipp venner direkte inn». Gjelder bare med `manual_approval`. */
  letFriendsSkipGate?: boolean;
  /**
   * #2460: «Gjenta hver uke». Utelatt (et utkast fra før feltet) = av. Lagres
   * bare der `canRepeatWeekly` sier ja; den delte byggeren sjekker det igjen.
   */
  repeatWeekly?: boolean;
  /**
   * #2450: «Minn gjengen på runden». Utelatt = på, det samme som kolonnens
   * standard og nettets skjulte felt.
   */
  eveningReminder?: boolean;
  /**
   * #3097: adressene fra «E-post» på spillersteget. Invitasjonen går ut når
   * runden er publisert. Bare de formatet har plass til står her
   * (`inviteEmailRoom`), som på nettet.
   */
  inviteEmails?: readonly string[];
  /**
   * #3097 PR 2: «Plasser og frist» på «Klar?», bare ved påmelding (`open` og
   * `manual_approval`). `null` = ingen grense / ingen frist. Fristen er et
   * absolutt tidspunkt fra pickeren, som `teeOffAt`, og går forbi den delte
   * byggeren: den leser fristen som Oslo-veggklokke (`parseOsloDateTimeLocal`),
   * og den veien gir feil time under Hermes (`teeOffInstant`).
   */
  registrationCap?: number | null;
  signupDeadlineAt?: string | null;
  waitlistEnabled?: boolean;
}

/** Påmeldingen slik runden lagres. */
export interface ResolvedRegistration {
  mode: RegistrationMode;
  type: AppRegistrationType;
  letFriendsSkipGate: boolean;
}

/**
 * Påmeldingen som gjelder, ut fra arrangørens valg (#2840 del 4).
 *
 * - En klubbturnering er låst til `invite_only` og `solo` (#643, #2753): medlemskapet
 *   er invitasjonen.
 * - Et format uten lag (`gameModeSupportsTeams`) får alltid `solo`. Den delte byggeren
 *   ville ellers svart `team_registration_unsupported_mode`.
 * - «Slipp venner direkte inn» gjelder bare «De ber om plass, jeg godkjenner», som i
 *   byggeren.
 * - #3097 PR 4: med «Nå» starter runden før noen kan melde seg på, så den er låst til
 *   `invite_only`, som nettets `useGameFormState` (eierens svar 31.10). Typen står.
 *
 * Veiviseren og payloaden leser begge denne, så skjermen aldri viser et valg som ikke
 * blir lagret.
 */
export function resolveRegistration({
  clubScoped,
  gameMode,
  mode = 'invite_only',
  type = 'solo',
  letFriendsSkipGate = false,
  teeOffNow = false,
}: {
  clubScoped: boolean;
  gameMode: AppGameMode | null;
  mode?: RegistrationMode;
  type?: AppRegistrationType;
  letFriendsSkipGate?: boolean;
  teeOffNow?: boolean;
}): ResolvedRegistration {
  if (clubScoped || hasSeatsInSetup(gameMode)) return { mode: 'invite_only', type: 'solo', letFriendsSkipGate: false };
  if (teeOffNow) mode = 'invite_only';
  return {
    mode,
    type: gameMode !== null && gameModeSupportsTeams(gameMode) ? type : 'solo',
    letFriendsSkipGate: mode === 'manual_approval' && letFriendsSkipGate,
  };
}

/**
 * Med lagpåmelding via lenken står ingen på lista fra start (#2840, eierens valg og
 * tegningen). Lagene melder seg på selv: arrangøren fra runden etter publisering, de andre
 * fra lenken. En som sto på lista uten lag, ville fått `already_registered` både på eget
 * lag og på en kapteins (#2072). Regelen bor i `organiserStartsOnRoster`; her er bare
 * filteret, og det gjelder også spillere valgt før påmeldingen ble byttet.
 */
export function rosterForRegistration<T extends { userId: string }>(
  players: readonly T[],
  registration: Pick<ResolvedRegistration, 'mode' | 'type'>,
): T[] {
  return organiserStartsOnRoster(registration.mode, registration.type) ? [...players] : [];
}

/** Påmeldingen for et utkast: {@link resolveRegistration} med utkastets klubb og format. */
export function draftRegistration(draft: GameDraft): ResolvedRegistration {
  return resolveRegistration({
    clubScoped: isClubTournament({ groupId: draft.groupId, tournamentId: null }),
    gameMode: draft.gameMode,
    mode: draft.registrationMode,
    type: draft.registrationType,
    letFriendsSkipGate: draft.letFriendsSkipGate,
    teeOffNow: draft.teeOffNow === true,
  });
}

/** En ferdig utfylt spiller-slot, slik `player_${i}_*` bærer den. */
interface PlayerSlot {
  userId: string;
  team: number | null;
  flight: number | null;
}

/**
 * #2283: hullene for én kategori etter at plass `position` (1-basert) har fått
 * `hole`. Regelen bor i `lib/games/sideSlotHoles.ts`, den samme nettets
 * oppsett bruker: har den andre plassen hullet, mister den det.
 */
export { withSlotHole } from '../../../../lib/games/sideSlotHoles';

/**
 * Trenger denne modusen at hver spiller får et lag/side FØR publisering?
 *
 * Eksportert fordi veiviser-skjermen må stille nøyaktig samme spørsmål: den
 * som svarer «nei» her, dropper spillere uten lag i {@link orderedSlots}. Sto
 * regelen to steder, ville en skjerm uten lag-UI stille publisert en runde med
 * færre spillere enn arrangøren valgte.
 *
 * `usesTeamAssignment` dekker de tre lag-sluggene. Par-stableford (4BBB) har
 * ingen egen slug — den er `stableford`/`modified_stableford` med
 * `stablefordTeamSize: 2` — og er derfor det ekstra leddet.
 */
export function draftNeedsTeamAssignment(draft: GameDraft): boolean {
  return (
    usesTeamAssignment(draft.gameMode) || isParStableford(draft.gameMode, draft.setup)
  );
}

/**
 * Er dette par-stableford (4BBB)?
 *
 * ⚠️ Modusen MÅ være med i spørsmålet. `stablefordTeamSize` er et felt på et
 * delt `setup`-objekt, og veiviseren lar arrangøren bytte format etter at
 * oppsett-steget er besøkt. Uten mode-leddet ble et «Par»-valg gjort på
 * stableford hengende ved når hen så gikk tilbake og valgte wolf: wolf fikk et
 * lag-grid den ikke skal ha, og siden {@link orderedSlots} DROPPER spillere
 * uten lag-tildeling i en lag-modus, ble payloaden tom — publisering døde med
 * «Formatet trenger flere spillere» mens tre spillere sto valgt. Feltet finnes
 * bare i stableford-familiens eget oppsett-UI, så arrangøren kunne ikke engang
 * angre valget. Funnet av evaluatoren i #1854.
 *
 * Familie-medlemskapet leses fra den DELTE `isStablefordFamily`, ikke en lokal
 * liste — samme kilde som webben ruter på.
 */
export function isParStableford(
  mode: AppGameMode,
  setup: ModeSetup | undefined,
): boolean {
  return isStablefordFamily(mode) && setup?.stablefordTeamSize === 2;
}

/**
 * Spillerne i den rekkefølgen `player_0…player_n` skal bære dem.
 *
 * Lag-modi: sortert på lag stigende (stabilt innen laget). Spillere UTEN
 * lag-tildeling står ikke i slottene: `draftToFormData` sender dem som
 * `unassigned_player_id`, som nettet (#2210, #3097 PR 5). Den delte byggeren holder dem
 * på lista med tomt lag når lista er valgfri, og svarer `bad_team` når den er
 * påkrevd; steg 4 stopper før det (`stepFourPlayers`).
 *
 * Solo-modi og wolf: alle spillere, lag og flight `null`. Byttelag (#3209) sender
 * plassen 1–4 som lag: uten den ville byggeren gitt plassene i listerekkefølge.
 */
function orderedSlots(draft: GameDraft): PlayerSlot[] {
  if (!draftNeedsTeamAssignment(draft)) {
    return draft.players.map((p) => ({
      userId: p.userId,
      team: draft.gameMode === 'mixed_round' ? p.teamNumber : null,
      flight: null,
    }));
  }

  return draft.players
    .filter((p) => p.teamNumber !== null)
    .map((p, index) => ({ player: p, index }))
    // Stabil sortering: `Array.prototype.sort` er stabil i moderne JS-motorer,
    // men indeksen står som eksplisitt tiebreak så rekkefølgen er lest ut av
    // koden og ikke ut av en motor-garanti.
    .sort((a, b) => a.player.teamNumber! - b.player.teamNumber! || a.index - b.index)
    .map(({ player }) => {
      const team = player.teamNumber!;
      return {
        userId: player.userId,
        team,
        // Nettets regel (`publishedFlight`, #3097): best ball og Florida tar
        // flighten fra lagskjermen, ellers lagets standard (to par per flight);
        // de andre lagformatene sender flight = lag. Flight kan ikke utelates:
        // DB-CHECK-en `game_players_team_flight_consistency` krever begge.
        flight: publishedFlight(
          {
            isParStableford: isParStableford(draft.gameMode, draft.setup),
            isTexas: draft.gameMode === 'texas_scramble',
            isAmbrose: draft.gameMode === 'ambrose',
            isShamble: draft.gameMode === 'shamble',
            isPatsome: draft.gameMode === 'patsome',
            isTeamMatchplay: draft.gameMode === 'greensome_matchplay',
          },
          team,
          player.flightNumber,
        ),
      };
    });
}

/**
 * #3097 PR 5: radene slik payloaden bærer dem (`orderedSlots`), med databasens
 * navn. Lagskjermen leser starttidene fra disse, som nettet leser dem fra
 * `orderedPayload`, så skjermen viser det spillerne får.
 */
export function draftRosterRows(
  draft: GameDraft,
): { user_id: string; team_number: number | null; flight_number: number | null }[] {
  return orderedSlots(draft).map((slot) => ({
    user_id: slot.userId,
    team_number: slot.team,
    flight_number: slot.flight,
  }));
}

/**
 * Tidspunktet fra datetimepickeren som absolutt ISO-tid.
 *
 * ⚠️ Her lå en ekte feil (funnet på simulator 2026-08-31, første publisering
 * fra appen): tee-off ble lagret én time feil. Veien var pickerens `Date` →
 * veggklokke-streng → delt `parseOsloDateTimeLocal`. Den helperen velger
 * sommer- eller vintertid ved å STRENG-SAMMENLIGNE `Intl`-utdata mot `'GMT+2'`
 * (`lib/games/gamePayload.ts`). Den sammenligningen slår til i Node og i
 * nettlesere, men ikke under Hermes — så en dato i august fikk vintertidens
 * `+01:00`, og 23:00 ble lagret som 22:00Z i stedet for 21:00Z.
 *
 * Webben MÅ gå veien om veggklokke: `<input type="datetime-local">` har ingen
 * tidssone, så Oslo er den eneste fornuftige tolkningen. Appen har derimot
 * pickerens `Date` — et faktisk øyeblikk — og trenger ikke gjette. Vi bruker
 * det direkte. Da stemmer det arrangøren ser i pickeren med det som lagres, og
 * med det {@link formatTeeOff} viser etterpå: alle tre er enhetens lokaltid.
 *
 * #3099: runden husker nå sonen telefonen sto i (`GameDraft.timezone`,
 * `games.timezone`), og nettet leser veggklokka i rundens sone. Begge viser
 * derfor samme klokkeslett, med «lokal tid» utenfor Norge. Hermes-sjekken i
 * #3099 viste at `Intl` med `timeZone` virker; bare `timeZoneName`-strengene
 * («GMT+2») svikter, og dem bruker ingen av hjelperne lenger.
 */
export function teeOffInstant(date: Date): string {
  return date.toISOString();
}

/** Navnet et navnløst utkast får, så `name_required` aldri møter arrangøren. */
export function defaultGameName(mode: AppGameMode): string {
  return APP_MODE_LABELS[mode];
}

/**
 * #2479: the teams that have players. Only their names are sent and checked:
 * a name left on an emptied card neither blocks the screen nor gets saved.
 */
export function teamsWithPlayers(players: readonly DraftPlayer[]): Set<number> {
  return new Set(players.flatMap((p) => (p.teamNumber === null ? [] : [p.teamNumber])));
}

/**
 * Veiviserens tilstand som form-felter, med webbens navn.
 *
 * Kontingenten, betalingslenka og premie-slottene (#2749) har webbens navn, og
 * de delte parserne avgjør resten: lenka lagres bare med en kontingent, et tomt
 * premie-felt lagres ikke, og slott formatet ikke har, beskjæres
 * (`parsePrizesFromFormData` i `data/createGame.ts`). Logo-feltet er alltid tomt:
 * appen laster ikke opp logoer. Feltene appen IKKE setter (`group_id`,
 * `tournament_id`) faller til webbens defaults: ingen klubb-/cup-kobling.
 */
export function draftToFormData(input: GameDraft): WizardFormData {
  const draft = withoutUnusedChoices(input);
  const form = new WizardFormData();
  const setup = draft.setup ?? {};

  form.set('name', draft.name.trim() || defaultGameName(draft.gameMode));
  form.set('game_mode', draft.gameMode);
  form.set('course_id', draft.courseId ?? '');
  form.set('tee_box_id', draft.teeBoxId ?? '');
  // #2942: an empty field is the format's default (85 for best ball and
  // stableford in pairs, otherwise 100), the shared home the web reads.
  form.set(
    'hcp_allowance_pct',
    draft.hcpAllowancePct ?? defaultHcpAllowancePct(draft.gameMode, setup.stablefordTeamSize ?? 1),
  );
  // Checkbox-semantikk: webben tester mot strengen 'on', ikke mot 'true'.
  if (draft.requirePeerApproval) form.set('require_peer_approval', 'on');
  form.set('score_visibility', draft.scoreVisibility ?? 'live');
  // #3097 PR 4: med «Nå» står feltet tomt, som nettets skjulte felt; tiden settes
  // ved publisering (`publishGame`).
  form.set('scheduled_tee_off_at', draft.teeOffNow ? '' : (draft.teeOffAt ?? ''));
  form.set('tee_off_now', draft.teeOffNow ? '1' : '');
  // #3099: sonen klokka står i, som nettets skjulte `timezone`.
  form.set('timezone', draft.timezone ?? '');
  // #2258: «Shotgun-start», som nettets skjulte `start_type`.
  form.set('start_type', draft.startType ?? 'first_tee');
  // #3198: «Hull», som nettets skjulte felt.
  form.set(HOLE_CHOICE_FIELD, draft.holeChoice ?? DEFAULT_HOLE_CHOICE);
  // #3097 PR 5: «Tid mellom flightene», som nettets skjulte felt. Nettet starter
  // en ny runde på 10 og sender valget for hver frittstående runde
  // (`teeIntervalForSave`); byggeren gir `null` der formatet går ut samlet.
  form.set('tee_interval_minutes', draft.teeIntervalMinutes ?? DEFAULT_TEE_INTERVAL_MINUTES);

  // #2840 del 4: arrangørens valg, som nettets veiviser sender dem. Med påmelding
  // er lista valgfri ved publisering: den delte byggeren kjører da formatets
  // validator som 'draft' (`rosterOptionalAtPublish`), og spillerantallet sjekkes
  // ved start. Uten valg står `invite_only` og `solo`, og antallet gjelder som før.
  // Bryteren sendes som nettets skjulte felt: '1' når den er på.
  const registration = draftRegistration(draft);
  form.set('registration_mode', registration.mode);
  form.set('registration_type', registration.type);
  form.set('let_friends_skip_gate', registration.letFriendsSkipGate ? '1' : '');
  // #3097 PR 2: taket og ventelista valideres av byggeren. Fristen står utenfor
  // (`signupDeadlineAt`), så byggeren lagrer ingen frist.
  form.set('registration_cap', draft.registrationCap ?? '');
  // Ventelista er på til arrangøren slår den av, som nettets `useGameFormState`.
  form.set('waitlist_enabled', draft.waitlistEnabled === false ? '' : '1');
  // #2460: «Gjenta hver uke», som nettets skjulte felt: '1' når den er på.
  form.set('repeat_weekly', draft.repeatWeekly ? '1' : '');
  // #2450: «Minn gjengen på runden», som nettets skjulte felt: '1' på, tomt av.
  form.set('evening_reminder', draft.eveningReminder === false ? '' : '1');

  const sideEnabled = draft.sideTournamentEnabled === true;
  form.set('side_tournament_enabled', sideEnabled ? 'true' : 'false');
  form.set('side_ld_count', sideEnabled ? (draft.sideLdCount ?? 0) : 0);
  form.set('side_ctp_count', sideEnabled ? (draft.sideCtpCount ?? 0) : 0);
  // #2283: hullet for hver plass. Et tomt felt er en plass uten hull.
  if (sideEnabled) {
    for (let pos = 1; pos <= (draft.sideLdCount ?? 0); pos += 1) {
      form.set(`side_ld_hole_${pos}`, draft.sideLdHoles?.[pos - 1] ?? '');
    }
    for (let pos = 1; pos <= (draft.sideCtpCount ?? 0); pos += 1) {
      form.set(`side_ctp_hole_${pos}`, draft.sideCtpHoles?.[pos - 1] ?? '');
    }
  }

  // Modus-oppsett. Feltene skrives kun når de er satt, så en modus som ikke
  // bruker dem ser en tom form akkurat som på web.
  form.set('stableford_team_size', setup.stablefordTeamSize ?? null);
  // Greensome MÅ ha en andel ved publisering — tomt felt gir `bad_allowance`
  // fra den delte validatoren. 100 er webbens egen draft-default (WHS).
  form.set(
    'greensome_allowance_pct',
    draft.gameMode === 'greensome_matchplay'
      ? (setup.greensomeAllowancePct ?? 100)
      : (setup.greensomeAllowancePct ?? null),
  );
  form.set('wolf_scoring', setup.wolfScoring ?? null);
  form.set('skins_scoring', setup.skinsScoring ?? null);
  form.set('nassau_scoring', setup.nassauScoring ?? null);
  form.set('kr_per_unit', setup.krPerUnit ?? null);
  form.set('patsome_scoring', setup.patsomeScoring ?? null);
  // #3002 (F24): et nytt patsome-spill sender alltid andelen på hull 1–6.
  if (draft.gameMode === 'patsome') {
    form.set(
      'patsome_fourball_allowance_pct',
      setup.patsomeFourballAllowancePct ?? defaultPatsomeFourballAllowancePct(),
    );
  }
  // #2753 D3b: scramble-familien og shamble, med nettets standarder der
  // arrangøren ikke har valgt. Lag-handicapet MÅ være satt for scramble: tomt
  // felt gir `bad_allowance` fra den delte byggeren.
  if (isScrambleFamily(draft.gameMode)) {
    const prefix = SCRAMBLE_PREFIX[draft.gameMode];
    const size = effectiveTeamSize(draft.gameMode, setup);
    form.set(`${prefix}_team_size`, size);
    form.set(
      `${prefix}_team_handicap_pct`,
      setup.teamHandicapSumPct ?? defaultTeamHandicapPct(draft.gameMode, size),
    );
    // #3002 (F23): regelen sendes alltid for et nytt spill, så validatoren
    // skriver den (`team_handicap_rule`). En valgt prosent (også brutto, 0)
    // finnes bare under «Egen prosent», så den betyr `pct` når regelen mangler.
    const rule =
      setup.teamHandicapRule ??
      (setup.teamHandicapSumPct !== undefined ? 'pct' : defaultTeamHandicapRule(draft.gameMode));
    // Ambrose never sends the weighting: its «Standard» is the formula, and
    // the validator refuses `ngf` there (`offersNgfWeighting`).
    form.set(
      `${prefix}_team_handicap_rule`,
      rule === 'ngf' && !offersNgfWeighting(draft.gameMode) ? 'pct' : rule,
    );
  }
  if (draft.gameMode === 'shamble') {
    form.set('shamble_team_size', effectiveTeamSize('shamble', setup));
    form.set('shamble_variant', setup.shambleVariant ?? DEFAULT_SHAMBLE_SETUP.variant);
    form.set('shamble_count', setup.shambleCount ?? DEFAULT_SHAMBLE_SETUP.count);
    form.set('shamble_scoring', setup.shambleScoring ?? DEFAULT_SHAMBLE_SETUP.scoring);
  }

  // #3199: utelatt gir standarden i den delte byggeren. Plassene sendes ikke:
  // byggeren gir 1–4 i listas rekkefølge.
  if (draft.gameMode === 'mini_cup') {
    form.set('mini_cup_pairing', setup.miniCupPairing ?? null);
    form.set('mini_cup_tie', setup.miniCupTie ?? null);
  }

  // #3209: hele oppsettet som JSON, og bare når det er ferdig.
  const mixed = mixedRoundDraftOf(setup);
  if (draft.gameMode === 'mixed_round' && isDraftReady(mixed)) {
    form.set('mixed_round_setup', JSON.stringify(buildMixedRoundConfig(mixed)));
  }

  form.set('entry_fee_kr', draft.entryFeeKr ?? 0);
  form.set('payment_link', draft.paymentLink ?? '');
  for (const slot of PRIZE_SLOTS) {
    const prize = draft.prizes?.[slot.key];
    form.set(prizeFieldName(slot.key, 'desc'), prize?.description ?? '');
    form.set(prizeFieldName(slot.key, 'sponsor'), prize?.sponsor ?? '');
    form.set(prizeFieldName(slot.key, 'logo'), '');
  }

  const slots = orderedSlots(draft);
  slots.forEach((slot, i) => {
    form.set(`player_${i}_id`, slot.userId);
    // Tom streng for null, som webbens hidden inputs (GameForm.tsx:598-608).
    form.set(`player_${i}_team`, slot.team ?? '');
    form.set(`player_${i}_flight`, slot.flight ?? '');
  });
  // #3097 PR 5 (#2210): de valgte uten lag eller side, som nettets skjulte
  // `unassigned_player_id`. Den delte byggeren holder dem på lista med tomt lag når
  // lista er valgfri, og svarer `bad_team` når den er påkrevd.
  const slotted = new Set(slots.map((slot) => slot.userId));
  for (const player of draft.players) {
    if (!slotted.has(player.userId)) form.append('unassigned_player_id', player.userId);
  }

  // #2479: the team cards' names, as the web's `team_name_<N>` fields, for the
  // teams with players (`teamsWithPlayers`).
  const named = teamsWithPlayers(draft.players);
  for (const [team, name] of Object.entries(draft.teamNames ?? {})) {
    if (named.has(Number(team)) && name.trim() !== '') form.set(`team_name_${team}`, name);
  }

  // Tee-kjønn nøkles på BRUKER-ID, ikke på slot-indeks. To ulike konvensjoner i
  // samme form er lett å bomme på; webbens `actions.ts:295` leser
  // `player_${p.user_id}_gender` mens slottene over er indeksbaserte.
  //
  // Appen leser IKKE dette feltet selv (#2007): `data/createGame.ts` henter
  // tee-settet rett fra `draft.players`, som bærer det typet. Feltet settes
  // likevel, for web-form-pariteten er hele oppgaven til denne fila — webbens
  // `actions.ts` leser nøyaktig denne nøkkelen fra en ekte `<form>`, og
  // `wizardPayload.test.ts` låser det.
  for (const player of draft.players) {
    form.set(`player_${player.userId}_gender`, player.teeGender);
    // #3105: spillerens egen tee, nøklet på bruker-id som kjønnet. Webbens
    // `formPlayerTeeBox` leser feltet: tomt = rundens tee. Appen skriver selv fra
    // utkastet (`data/createGame.ts`), så feltet er form-pariteten her også.
    form.set(`player_${player.userId}_tee_box`, player.teeBoxId ?? '');
  }

  return form;
}

/**
 * Utkastet gjennom den delte byggeren.
 *
 * Returnerer BÅDE form-dataen og payloaden fordi publiseringen trenger begge:
 * payloaden bærer spillerne og `mode_config`, mens tee-off, sideturnering og
 * premier leses videre fra form-dataen av de andre delte parserne. Tee-kjønn
 * hører ikke lenger til den lista (#2007) — det leses fra utkastet.
 *
 * `nineHoles` (#3198): banen har ni hull, lest fra databasen ved lagringen. Der er
 * «Siste ni» alle 18, som på nettet.
 */
export function buildDraftPayload(draft: GameDraft, nineHoles = false): {
  form: WizardFormData;
  payload: ParsedPayload;
} {
  const form = draftToFormData(draft);
  return {
    form,
    payload: buildGameInsertPayload(asSharedFormData(form), 'publish', {
      clubScoped: isClubTournament({ groupId: draft.groupId, tournamentId: null }),
      // #2460: appen lager aldri cup eller liga; klubben og «Nå» (#3097 PR 4) avgjør.
      repeatAllowed: canRepeatWeekly({
        tournamentId: null,
        leagueRoundId: null,
        sourceGameId: null,
        groupId: draft.groupId,
        teeOffNow: draft.teeOffNow === true,
        isKnockoutBall: false,
        gameMode: draft.gameMode,
      }),
      // #3097 PR 5: appen lager bare frittstående runder (ingen cup, liga eller
      // avledet spill), som nettets `isStandaloneRound` i `actions.ts`.
      teeIntervalAllowed: isStandaloneRound({ tournamentId: null }),
      // #3198: av samme grunn velger arrangøren alltid hullene selv.
      holeRule: newRoundHoles({ tournamentId: null }),
      nineHoles,
    }),
  };
}
