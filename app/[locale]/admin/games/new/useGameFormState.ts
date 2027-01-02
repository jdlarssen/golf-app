'use client';

import type { MissingForPublishCode } from '@/lib/wizard/readyChecklistRules';
import { teamsAssignmentParts } from '@/lib/wizard/teamsScreenRules';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useTranslations } from 'next-intl';
import { isStablefordFamily, type GameMode } from '@/lib/scoring/modes/types';
import { settlementUnitKeyFor } from '@/lib/scoring/settlement';
import { hcpAllowanceInPlay } from '@/lib/games/hcpAllowance';
import { guestOnlyGroups, guestOnlyRoster } from '@/lib/games/guestOnlyRoster';
import {
  hasSideTournament,
  longestDriveForHoles,
  longestDriveWhenOn,
  longestDriveWithPrizes,
  sideTournamentNeedsContest,
  sideTournamentRange,
  type LongestDrive,
} from '@/lib/games/sideCategories';
import { normalizeSlotHoles, slotHolesWithin, withSlotHole } from '@/lib/games/sideSlotHoles';
import { clampMinTeeShots, type MinTeeShots } from '@/lib/games/teeShots';
import { ambroseDefaultPct, defaultFloridaHandicapPct } from '@/lib/scoring';
import type { TeamSize } from './TeamSizeSelector';
import { capInBounds } from '@/lib/wizard/seatsAndDeadlineRules';
import type { CourseOption, InitialValues, PlayerOption } from './GameForm';
import { listedTeeId } from './listedTee';
import { playerGenderDefault } from '@/lib/games/playerGenderDefault';
import { clampGenderToTee } from '@/lib/games/clampGenderToTee';
import {
  ALL_TEE_GENDERS,
  resolveTeeGender,
  type TeeGenderAvailability,
} from '@/lib/games/teeChoice';
import {
  gameModeSupportsTeams,
  isClubTournament,
  organiserStartsOnRoster,
  rosterOptionalAtPublish,
  type RegistrationMode,
  type RegistrationType,
} from '@/lib/games/registration';
import { isMatchplayMode } from '@/lib/games/matchplaySides';
import {
  MAX_TEAM_NUMBER,
  allowedTeamSizes,
  defaultFlightForTeam,
  fitAssignmentsToGrid,
  splitIntoTeams,
  startTeamSize,
  teamGridShape,
  teamNumberRange,
} from '@/lib/games/teamFormatLimits';
import { balancedTeams, teamHcpValues, type BalancePlayer } from '@/lib/games/balancedTeams';
import { balanceTeamSizes, publishedFlight, randomDrawSizes } from '@/lib/wizard/teamsScreenRules';
import { playerTarget } from '@/lib/wizard/playerTarget';
import { isTeeOffInPast, signupDeadlinePassed } from '@/lib/games/gamePayload';
import { OSLO_ZONE, browserTimeZone } from '@/lib/format/zoneTime';
import { teeOffIso as zonedTeeOffIso } from '@/lib/wizard/readyChecklistRules';
import {
  DEFAULT_TEE_INTERVAL_MINUTES,
  startGroupsOf,
  startTimesAllowed as startTimesAllowedFor,
  isStandaloneRound,
} from '@/lib/games/flightTeeTimes';
import { canRepeatWeekly } from '@/lib/games/weeklyRepeat';
import { fitsStartCount } from '@/lib/games/startPlayerCount';
import {
  prizeDraftFromList,
  type PrizeDraft,
  type PrizeSlotKey,
} from '@/lib/games/prizes';

// #373: standard antall spillere for Kompis-runden. Brukes både som initial
// state her og som fallback i PlayerCountPicker (GameWizard). Regelen bor i
// `lib/wizard/playerCount.ts` (#3097), så appens teller starter likt.
import { PLAYER_COUNT_DEFAULT } from '@/lib/wizard/playerCount';
export { PLAYER_COUNT_DEFAULT };

// Lagnumre går fra 1 til `MAX_TEAM_NUMBER` (20 par, #2148). Antall lag følger
// av lagstørrelsen og spillertaket i `lib/games/teamFormatLimits.ts`.
export function isTeamNumber(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && n <= MAX_TEAM_NUMBER;
}

/**
 * Tomt lag-kart med én nøkkel per mulig lagnummer, så `playersByTeam[t]` aldri
 * er `undefined` for et gyldig lag.
 */
export function emptyPlayersByTeam(): Record<number, string[]> {
  const result: Record<number, string[]> = {};
  for (const t of teamNumberRange(MAX_TEAM_NUMBER)) result[t] = [];
  return result;
}

/**
 * Løser spillerne rutenettet ikke lenger kan vise etter et bytte av format,
 * lagstørrelse eller valgte spillere (#2079). Formater uten lag-rutenett
 * (lagstørrelse 1) røres ikke.
 */
function fitTeamsToGrid(
  teamByPlayer: Record<string, number>,
  selectedPlayerIds: readonly string[],
  mode: GameMode,
  teamSize: number,
): Record<string, number> {
  if (teamSize < 2) return teamByPlayer;
  const highestAssignedTeam = Math.max(
    0,
    ...selectedPlayerIds.map((pid) => teamByPlayer[pid] ?? 0),
  );
  return fitAssignmentsToGrid(
    teamByPlayer,
    selectedPlayerIds,
    teamGridShape(mode, teamSize, selectedPlayerIds.length, highestAssignedTeam),
  );
}

/** Startgruppene uten spillerne som hadde lag i `before`, men ikke i `after`. */
function withoutReleasedFlights(
  flightByPlayer: Record<string, number>,
  before: Record<string, number>,
  after: Record<string, number>,
): Record<string, number> {
  const next = { ...flightByPlayer };
  for (const pid of Object.keys(before)) {
    if (after[pid] === undefined) delete next[pid];
  }
  return next;
}

/** Lagnumrene i kartet, stigende. */
function teamNumbersOf(playersByTeam: Record<number, string[]>): number[] {
  return Object.keys(playersByTeam)
    .map(Number)
    .sort((a, b) => a - b);
}

// ─── validateTeamSizeFormat ───────────────────────────────────────────────────
// Moved to `lib/wizard/stepFourPlayers.ts` (#3097) so the app's step 4 reads the
// same rule. Re-exported for the callers and tests here.
export {
  validateTeamSizeFormat,
  type ValidateTeamSizeFormatArgs,
  type ValidateTeamSizeFormatResult,
} from '@/lib/wizard/stepFourPlayers';
import { stepFourPlayers, validateTeamSizeFormat } from '@/lib/wizard/stepFourPlayers';


// Derive team/flight maps from the optional initialValues.players array so the
// edit page (D4) can pre-fill these without re-implementing the math. Rows
// med ute-av-rekkevidde-team_number eller null (solo-modus) hopper over
// state-tilordning — spilleren blir lagt til selectedPlayerIds, men lag-grid
// står tom for den raden. Holder prop-grensen forgivende uten å smugle bad
// data inn i internal state.
export function deriveAssignmentsFromInitial(initial: InitialValues | undefined) {
  if (!initial?.players) {
    return {
      selectedPlayerIds: [] as string[],
      teamByPlayer: {} as Record<string, number>,
      flightByPlayer: {} as Record<string, number>,
    };
  }
  const selectedPlayerIds: string[] = [];
  const teamByPlayer: Record<string, number> = {};
  const flightByPlayer: Record<string, number> = {};
  for (const row of initial.players) {
    selectedPlayerIds.push(row.user_id);
    if (row.team_number !== null && isTeamNumber(row.team_number)) {
      teamByPlayer[row.user_id] = row.team_number;
    }
    if (row.flight_number !== null) {
      flightByPlayer[row.user_id] = row.flight_number;
    }
  }
  return { selectedPlayerIds, teamByPlayer, flightByPlayer };
}

// #2753: the defaults moved to `lib/games/formatSetupDefaults.ts` so the app's
// wizard reads the same values (trap 4). Re-exported for the existing callers.
import {
  DEFAULT_SHAMBLE_SETUP,
  defaultHcpAllowancePct,
  defaultMatchAllowancePct,
  defaultPatsomeFourballAllowancePct,
  defaultTeamHandicapRule,
  defaultTeamSizeForMode,
  defaultTexasHandicapPct,
} from '@/lib/games/formatSetupDefaults';
export { defaultTeamSizeForMode, defaultTexasHandicapPct };

// Re-derive gender-toggle defaults fra spillerens profil. Brukes ved mount og
// ved bane-bytte i `setCourseId`, slik at admin ikke mister D/J-merkene når
// banen endres etter at wizard har derived defaults én gang.
export function deriveDefaultGenders(
  players: PlayerOption[],
): Record<string, 'M' | 'D' | 'J'> {
  const out: Record<string, 'M' | 'D' | 'J'> = {};
  for (const p of players) {
    out[p.id] = playerGenderDefault(p.gender, p.level);
  }
  return out;
}

/** #2437: the categories a wizard tee rates. No tee = no restriction yet. */
function teeGenderAvailabilityOf(
  tee: CourseOption['tee_boxes'][number] | null | undefined,
): TeeGenderAvailability {
  if (!tee) return ALL_TEE_GENDERS;
  return { M: tee.has_mens, D: tee.has_ladies, J: tee.has_juniors };
}

// Fisher–Yates shuffle backed by crypto.getRandomValues for fair, unbiased
// team draws. Math.random would technically work but is not guaranteed
// cryptographically random; using the WebCrypto API removes any doubt.
export function cryptoShuffle<T>(input: T[]): T[] {
  const arr = input.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    // 32-bit unsigned random; modulo bias is negligible for our small i
    // (<=15: four teams of four).
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const j = buf[0] % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

import type { Intent } from '@/lib/wizard/intent';
import { isValidClubChoice, startClubId } from '@/lib/wizard/clubChoice';
import type { StartType } from '@/lib/games/startType';
import {
  DEFAULT_HOLE_CHOICE,
  fitHoleChoice,
  holeChoiceLabelKey,
  holeRangeUnder,
  modeHasHoleChoice,
  newRoundHoles,
  type HoleChoice,
  type HoleRule,
} from '@/lib/games/holeChoice';
import { isFullRound } from '@/lib/scoring/holeSegment';
import { fitsPlayerCount as fitsPlayerCountFn, organizerCapBounds } from '@/lib/wizard/fitsPlayerCount';
import { isPlausibleInviteEmail, normalizeInviteEmail } from '@/lib/games/inviteEmail';

type UseGameFormStateInput = {
  initialValues?: InitialValues;
  /**
   * #1999: overstyrer navne-seeden av `nameTouched`. Et gjenopprettet
   * localStorage-utkast bærer sitt eget flagg — et forslag-navn som aldri
   * ble rørt skal fortsatt kunne oppdateres av forslaget etter en reload,
   * og et håndskrevet navn skal fortsatt være fredet. Utelatt = seed fra
   * `initialValues.name`.
   */
  initialNameTouched?: boolean;
  players: PlayerOption[];
  courses: CourseOption[];
  // F2 foundation (#272): wizard step 1 setter intent via URL eller bruker-
  // klikk. Tom = wizard viser intent-pickeren først. Cup-link fra
  // /admin/cup/[id] forhåndsvelger 'cup'. Ikke konsumert i denne chunken —
  // bare plumbet gjennom så senere chunks kan render IntentSelector.
  initialIntent?: Intent;
  // #442: forhåndsvalgt klubb-id (fra ?klubb= search-param eller
  // initialValues.group_id). Tom streng = ingen klubb valgt.
  defaultGroupId?: string;
  // #2439: id-ene til de gyldige klubbene (medlem, ikke utløpt). En klubb-
  // turnering krever en av dem, og med bare én er den valgt fra start.
  // GameForm sender den ikke; der er intent alltid undefined.
  clubIds?: readonly string[];
  // #1066: innlogget brukers id (samme prop som GameWizard sender videre til
  // selectablePlayers/#464). Brukes KUN til å forhåndsvelge arrangøren som
  // spiller når kompis-intent velges (setIntent-handleren under) — en
  // kompis-runde spilles nesten alltid av arrangøren selv, i motsetning til
  // klubb-intent der arrangøren er sekretariatet. Tom/undefined = ingen
  // seeding (GameForm sender ikke denne propen — edit-only bruk der intent
  // uansett aldri settes via IntentSelector).
  currentUserId?: string;
  // #1380: seed for #373-telleren når veiviseren gjenopprettes fra et lagret
  // utkast. `undefined` = ingen gjenoppretting (telleren starter på
  // PLAYER_COUNT_DEFAULT); `null` = utkastet var uten antall.
  // De to må kunne skilles fra hverandre, derfor null i stedet for bare et
  // valgfritt tall.
  initialExpectedPlayerCount?: number | null;
  // #2321: the wizard's «Inviter på e-post» addresses, restored from a
  // localStorage draft. Left out = an empty list.
  initialInviteEmails?: string[];
  // #2570: false when the form only saves a round that is already scheduled
  // (GameForm's edit-scheduled). The guest stop is a publish rule, so it
  // never greys out «Lagre endringer» there. Left out = the form publishes.
  publishes?: boolean;
  /** #3174: matches read this round, so its players are not changed or judged here. */
  playersLocked?: boolean;
};

/** #2439: stabil standard for `clubIds`. */
const NO_CLUBS: readonly string[] = [];

/**
 * #1065: locale-uavhengig kategori-kode for hvert element i
 * `missingForPublish`. Display-strengene er oversatt per locale (via
 * `wizard.form.missing`), så konsumenter som må KLASSIFISERE et mangel-punkt
 * (GameWizard sitt steg-4-hint-filter, ReadyStep sin «Gå til spillere»-lenke)
 * leser den parallelle `missingForPublishCodes`-listen i stedet for å matche
 * på oversatt tekst — tekst-matching brakk i engelsk locale.
 *
 * - 'club' → hører til steg 2 (klubbvalget over formatlista, #2439)
 * - 'course' / 'tee_box' / 'tee_off' → hører til steg 3 (Bane)
 * - 'players' → spiller-/lag-relatert, hører til steg 4 (Spillere)
 * - 'allowance' → konfig-verdi, hører til steg 5 (allowance-feltene i
 *   ReadyStep sin disclosure)
 */
// #3097: the union lives in the rules file, which the native app imports
// without pulling this hook (and the web graph) into its type-check.
export type { MissingForPublishCode };

/**
 * State + handlers + memoiserte derived values for `GameForm` og den kommende
 * `GameWizard`. Hooken er den enkleste måten å holde scoring-/validerings-
 * reglene samkjørte på tvers av de to presentasjons-strategiene (stacked
 * form vs. flerstegs-wizard). Endringer i validitets-logikk hører hjemme her,
 * ikke i de individuelle seksjonene.
 */
/**
 * Mangel-meldingene for lag-formatene finnes i tre varianter (lag à 2/3/4).
 * Én mapping i stedet for en `teamSize === 2 ? … : …`-kjede per format, slik at
 * en ny lagstørrelse ikke lander på feil tekst — 3-mannslag i Texas/Ambrose
 * (#2009) traff nettopp den fellen i Texas-grenen. Der et lag kan ha én
 * spiller mindre (#2569, `allowedTeamSizes`), nevner «går ikke opp»-linja
 * begge størrelsene: «lag på 4 og 3».
 */


/**
 * Does a player match the picker's search? Case-insensitive substring on name,
 * nickname and e-mail; an empty query matches everyone. #2321: one rule for
 * the step 4 card grid and GameForm's list (it was inline in `filteredPlayers`).
 */
export function playerMatchesSearch(p: PlayerOption, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  return [p.name ?? '', p.nickname ?? '', p.email ?? ''].some((h) =>
    h.toLowerCase().includes(q),
  );
}

export function useGameFormState({
  initialValues,
  initialNameTouched,
  players,
  courses,
  initialIntent,
  defaultGroupId,
  clubIds = NO_CLUBS,
  currentUserId,
  initialExpectedPlayerCount,
  initialInviteEmails,
  publishes = true,
  playersLocked = false,
}: UseGameFormStateInput) {
  const tMissing = useTranslations('wizard.form.missing');

  // F2 foundation (#272): intent-state for wizard step 1. Initialiseres fra
  // URL via page.tsx → wizard → her. Settbar via setIntent når bruker
  // klikker intent-kort i IntentSelector. Ikke validert mot game_mode ennå
  // — sjekken kommer når FormatGrid/CupSetup lander.
  const [intent, setIntentRaw] = useState<Intent | undefined>(initialIntent);
  // `name` is controlled now (was uncontrolled) so initialValues can pre-fill
  // it on the edit page (D4). Default to '' when not provided.
  const [name, setNameRaw] = useState<string>(initialValues?.name ?? '');
  // #1999: «navnet er skrevet av et menneske» bor her, sammen med verdien.
  // Før lå flagget i GameWizard og ble bare satt av ÉTT kallsted (ReadyStep),
  // så ethvert nytt navnefelt måtte huske regelen på egen hånd — AGENTS.md
  // felle 4 (én regel, to hjem). Nå er `setName` menneske-inngangen og setter
  // flagget selv; `applySuggestedName` under er maskin-inngangen.
  // Seed: et pre-fylt navn (edit-flyt, revansje) teller som rørt, så
  // auto-navnet i veiviseren ikke overskriver det. Utkast-gjenopptak sender
  // sitt eget flagg via `initialNameTouched`.
  const [nameTouched, setNameTouched] = useState<boolean>(
    initialNameTouched ?? (initialValues?.name ?? '').trim() !== '',
  );

  /**
   * Menneske-inngangen til spillnavnet. Alle navnefelt i alle flater kaller
   * denne, og alle markerer dermed navnet som rørt uten å vite at regelen
   * finnes. Speiler setter-wrapper-mønsteret til `setCourseId`/`setIntent`.
   */
  const setName = useCallback((next: string) => {
    setNameRaw(next);
    setNameTouched(true);
  }, []);

  // #2328: a format seeded without a team size (the ?format= deep link from
  // /spillformater) starts on the size that fits the count, as a format picked
  // on step 2 does (handleModeChange, #2435): Texas with 4 is two pairs, not
  // one team of four. Revansje, drafts and the edit routes always send
  // `team_size`, so it stands for them. The handicap percents below start from
  // the same size.
  const initialMode: GameMode = initialValues?.game_mode ?? 'best_ball';
  const initialTeamSize: TeamSize =
    initialValues?.team_size ??
    (initialValues?.game_mode
      ? // `as TeamSize`: the default or one of selectableTeamSizes (1–4, #2453).
        (startTeamSize(
          initialMode,
          playerTarget({
            gameMode: initialMode,
            intent: initialIntent,
            expectedPlayerCount:
              initialExpectedPlayerCount === undefined
                ? PLAYER_COUNT_DEFAULT
                : (initialExpectedPlayerCount ?? undefined),
          }),
          defaultTeamSizeForMode(initialMode),
        ) as TeamSize)
      : defaultTeamSizeForMode(initialMode));

  /**
   * Maskin-inngangen: auto-navn-forslaget fra bane + tee-off. Setter verdien
   * UTEN å markere navnet som rørt, så forslaget fortsetter å følge bane og
   * tee-off helt til et menneske skriver noe selv.
   */
  const applySuggestedName = useCallback((next: string) => {
    setNameRaw(next);
  }, []);
  const [courseId, setCourseIdRaw] = useState<string>(
    initialValues?.course_id ?? '',
  );
  // #2448: a stored tee the course no longer lists (archived since the game
  // was made) counts as no tee, so the save waits until one is picked again.
  // The dropdown did the same: no option matched, React showed the
  // placeholder and `required` held the save. The tee buttons and the hidden
  // `tee_box_id` field have no such fallback (`listedTeeId`).
  const [teeBoxId, setTeeBoxIdRaw] = useState<string>(() =>
    listedTeeId(courses, initialValues?.course_id, initialValues?.tee_box_id),
  );
  // #1009: gjester lagt til i denne økta (skygge-brukere fra
  // createGuestForWizard). De finnes ikke i den pre-fetchede `players`-lista;
  // `allPlayers` under er den sammenslåtte lista ALT internt oppslag bruker.
  // Seedes fra initialValues.extra_players så full-form-byttet (GameWizard →
  // GameForm) ikke mister dem.
  const [extraPlayers, setExtraPlayers] = useState<PlayerOption[]>(
    () => initialValues?.extra_players ?? [],
  );
  // A guest from before (#3174) can stand in both: they are in `players` when they
  // have played with the organiser.
  const allPlayers = useMemo(() => {
    if (extraPlayers.length === 0) return players;
    const known = new Set(players.map((p) => p.id));
    return [...players, ...extraPlayers.filter((p) => !known.has(p.id))];
  }, [players, extraPlayers]);
  // #3097 C: the clamp gives a junior the set for their gender on a tee
  // without a junior rating, so it needs the player's gender.
  const genderOf = (pid: string) => allPlayers.find((p) => p.id === pid)?.gender ?? null;
  const [playerGenders, setPlayerGenders] = useState<Record<string, 'M' | 'D' | 'J'>>(
    () =>
      initialValues?.player_genders ??
      deriveDefaultGenders(
        initialValues?.extra_players
          ? [...players, ...initialValues.extra_players]
          : players,
      ),
  );
  // #3105: a player's own tee, only where it differs from the round's.
  // pid → tee id; a missing key = the round's tee (`teeBoxId`).
  const [playerTeeBoxes, setPlayerTeeBoxes] = useState<Record<string, string>>(
    () => initialValues?.player_tee_boxes ?? {},
  );
  // Required for "Lagre og publiser"; drives the button's disabled state via
  // `canPublish` below. Drafts may omit it. Empty string === "not set".
  const [scheduledTeeOffAt, setScheduledTeeOffAt] = useState<string>(
    initialValues?.scheduled_tee_off_at ?? '',
  );
  // #2463: «Nå» on step 3, the organiser's raw choice. Only Kompis and Solo
  // offer it (`allowTeeOffNow` below, which also makes the effective
  // `teeOffNow`); the server sets the tee-off when it publishes.
  const [teeOffNowChoice, setTeeOffNowChoice] = useState<boolean>(
    initialValues?.tee_off_now ?? false,
  );
  // #2258: «Shotgun-start» by the tee-off. Persisted as games.start_type.
  const [startType, setStartType] = useState<StartType>(
    initialValues?.start_type ?? 'first_tee',
  );
  // #3198: «Hull». Persisted as games.hole_from/hole_to/hole_segment.
  const [holeChoiceState, setHoleChoice] = useState<HoleChoice>(
    initialValues?.hole_rule?.kind === 'choice' ? initialValues.hole_rule.choice : DEFAULT_HOLE_CHOICE,
  );
  // Hydration-safe mount flag (#928). `canPublish` is SSR-rendered into `disabled`
  // on buttons; calling Date.now() during render would cause a hydration mismatch on
  // the edit page. useSyncExternalStore returns the server snapshot (false) during
  // SSR and the client snapshot (true) after hydration — no useState+useEffect needed
  // (avoids react-hooks/set-state-in-effect lint rule).
  const hasMounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  // #3099: the clock the tee-off field is in. A stored round keeps the zone
  // it was made with; a new one (a rematch too) takes the device's. The
  // server cannot know the device, so the first render says Oslo and the
  // client snapshot switches after hydration, as `hasMounted` does.
  const deviceZone = useSyncExternalStore(
    () => () => {},
    browserTimeZone,
    () => OSLO_ZONE,
  );
  const teeOffZone = initialValues?.timezone ?? deviceZone;
  // Whose clock the line under the field names: the device's, or the stored round's.
  const teeOffZoneSource: 'device' | 'round' = initialValues?.timezone ? 'round' : 'device';
  // Substring-filter for the spiller-listen. Empty string = vis alle.
  // Klargjør for klubbskala (100+ spillere) der den flate listen blir
  // upraktisk å scrolle gjennom.
  const [playerSearch, setPlayerSearch] = useState<string>('');
  // #2321: addresses to invite by e-mail once the game is published. They are
  // not players until they say yes, so they never count towards the roster or
  // the publish gate; FormDataInputs sends the ones the format has room for.
  const [inviteEmails, setInviteEmails] = useState<string[]>(() => initialInviteEmails ?? []);
  // initialValues is read once at mount — D4's edit page passes a stable
  // snapshot from the DB. If the parent ever needs to push live updates,
  // reset via key prop instead.
  const initialAssignments = deriveAssignmentsFromInitial(initialValues);
  // #2328: a wizard that mounts on kompis with no roster seeded (the ?format=
  // deep link, ?intent=kompis) seeds the organiser, the same rule as setIntent
  // (#1066). A restored draft or revansje always sends `players`, so they are
  // left alone, and `players: []` counts as a choice.
  const seedOrganiser =
    initialIntent === 'kompis' && initialValues?.players === undefined && !!currentUserId;
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>(
    seedOrganiser ? [currentUserId] : initialAssignments.selectedPlayerIds,
  );
  // Team assignment is keyed by player id so it survives changes to the player
  // selection order. A missing entry means "not assigned to any team yet".
  const [teamByPlayer, setTeamByPlayer] = useState<Record<string, number>>(
    initialAssignments.teamByPlayer,
  );
  const [flightByPlayer, setFlightByPlayer] = useState<Record<string, number>>(
    initialAssignments.flightByPlayer,
  );
  // HCP-allowance for non-fourball/non-texas modes (best_ball, stableford,
  // singles_matchplay, solo_strokeplay). 0 = brutto (gross-only), 1..100 = netto
  // med den prosenten. Default per format (#2942): 85 for best ball og
  // stableford i par, ellers 100 (fullt course handicap). #266 — eies av
  // AllowanceField i Section 3 (Format), submittes via sentral hidden input.
  const [hcpAllowance, setHcpAllowance] = useState<number>(
    initialValues?.hcp_allowance_pct !== undefined &&
      initialValues.hcp_allowance_pct !== ''
      ? Number(initialValues.hcp_allowance_pct)
      : defaultHcpAllowancePct(initialMode, initialTeamSize),
  );
  // Texas scramble: lag-handicap-prosent (prosent av summen, som lagret).
  // Initialiseres fra initialValues hvis edit-flyt, ellers default per
  // teamSize. 0 = brutto (laveste lag-gross per hull), ellers netto med den
  // prosenten, opptil 100 % av lagets snitt (startverdi 25 for 2-mann, 10
  // for 4-mann; NGFs egen regel er vektingen, #3002). Eies av TeamHandicapField i både veiviseren og GameForm
  // (#2566), som viser snittet; `key={teamSize}` sørger for remount når
  // team-size endres så toggle-state re-initialiseres til ny default.
  const [texasHandicapPct, setTexasHandicapPct] = useState<number>(
    initialValues?.texas_team_handicap_pct !== undefined &&
      initialValues.texas_team_handicap_pct !== ''
      ? Number(initialValues.texas_team_handicap_pct)
      : defaultTexasHandicapPct(initialTeamSize),
  );
  // Ambrose (#284): lag-handicap-prosent. Standard Ambrose-formel:
  // combinedCH ÷ (2 × lagstørrelse) → 25 % for 2-mannslag, 12,5 % for
  // 4-mannslag. Kan være fraksjonell (12,5) — validator aksepterer desimaler.
  // `key={teamSize}` på TeamHandicapField sørger for remount når lagstørrelse
  // endres og re-seeder default. Edit-flyt: pre-fylles fra initialValues.
  const [ambroseHandicapPct, setAmbroseHandicapPct] = useState<number>(
    initialValues?.ambrose_team_handicap_pct !== undefined &&
      initialValues.ambrose_team_handicap_pct !== ''
      ? Number(initialValues.ambrose_team_handicap_pct)
      : ambroseDefaultPct(initialTeamSize),
  );
  // Florida Scramble (#283): lag-handicap-prosent, med fast startverdi:
  // 15 % for 3-mannslag, 10 % for 4-mannslag. Heltall (i motsetning til
  // Ambrose' fraksjonelle 12,5 %), men validator aksepterer desimaler om
  // admin justerer. Edit-flyt: pre-fylles fra initialValues.
  const [floridaHandicapPct, setFloridaHandicapPct] = useState<number>(
    initialValues?.florida_team_handicap_pct !== undefined &&
      initialValues.florida_team_handicap_pct !== ''
      ? Number(initialValues.florida_team_handicap_pct)
      : defaultFloridaHandicapPct(initialTeamSize),
  );
  // #3002 (F23): how the scramble team handicap is taken, shared by the three
  // formats. A new game starts on the format's rule (Texas and Florida NGF's
  // weighting, Ambrose its formula); a stored game shows its own, and one
  // without the key (created before #3002) reads as null, so the form posts
  // no rule and a save never adds the key. A team size change keeps it.
  const [teamHandicapRule, setTeamHandicapRule] = useState<'ngf' | 'pct' | null>(
    initialValues?.team_handicap_rule !== undefined
      ? initialValues.team_handicap_rule
      : defaultTeamHandicapRule(initialMode),
  );
  // Fourball matchplay (#217): allowance-prosent (0 = brutto, 1..100 = netto).
  // Pre-fylles fra cup-radens fourball_allowance_pct via initialValues; ellers
  // NGF-standarden 90 (#2997, `defaultMatchAllowancePct`). Validator-en
  // (`validateFourballMatchplay`) leser dette ved publish og avviser verdier
  // utenfor 0..100.
  const [fourballAllowancePct, setFourballAllowancePct] = useState<number>(
    initialValues?.fourball_allowance_pct ?? defaultMatchAllowancePct('fourball_matchplay'),
  );
  // Round Robin (#280): allowance-prosent (0 = brutto, 1..100 = netto).
  // Speiler fourball-mønsteret: 90 % som four-ball matchspill (#2997).
  // Validator-en (`validateRoundRobin`) leser dette ved publish og avviser
  // verdier utenfor 0..100.
  const [roundRobinAllowancePct, setRoundRobinAllowancePct] = useState<number>(
    initialValues?.round_robin_allowance_pct ?? defaultMatchAllowancePct('round_robin'),
  );
  // Foursomes matchplay (#218): allowance-prosent (0 = brutto, 1..100 = netto).
  // Pre-fylles fra cup-radens foursomes_allowance_pct via initialValues; ellers
  // default 50 (WHS-standard for foursomes — diff-basert formel). Validator-en
  // (`validateFoursomesMatchplay`) leser dette ved publish og avviser verdier
  // utenfor 0..100.
  const [foursomesAllowancePct, setFoursomesAllowancePct] = useState<number>(
    initialValues?.foursomes_allowance_pct ?? defaultMatchAllowancePct('foursomes_matchplay'),
  );
  // Greensome matchplay (#289): allowance-prosent (0 = brutto, 1..100 = netto).
  // Pre-fylles fra cup-radens greensome_allowance_pct via initialValues; ellers
  // default 100 (WHS-standard for greensome — full differanse mellom lagenes
  // 60/40-blandede enkelt-tall). Validator-en (`validateGreensomeMatchplay`)
  // leser dette ved publish og avviser verdier utenfor 0..100.
  const [greensomeAllowancePct, setGreensomeAllowancePct] = useState<number>(
    initialValues?.greensome_allowance_pct ?? defaultMatchAllowancePct('greensome_matchplay'),
  );
  // Chapman matchplay (#290): allowance-prosent (0 = brutto, 1..100 = netto).
  // Samme 60/40-handicap som greensome; default 100 (full diff). Pre-fylles fra
  // cup-radens chapman_allowance_pct via initialValues. Validatoren
  // (`validateChapmanMatchplay`) leser dette ved publish.
  const [chapmanAllowancePct, setChapmanAllowancePct] = useState<number>(
    initialValues?.chapman_allowance_pct ?? defaultMatchAllowancePct('chapman_matchplay'),
  );
  // Gruesome matchplay (#291): allowance-prosent (0 = brutto, 1..100 = netto).
  // Bruker sum-handicap som foursomes; default 50 (WHS foursomes-standard).
  // Pre-fylles fra cup-radens gruesome_allowance_pct via initialValues.
  // Validatoren (`validateGruesomeMatchplay`) leser dette ved publish.
  const [gruesomeAllowancePct, setGruesomeAllowancePct] = useState<number>(
    initialValues?.gruesome_allowance_pct ?? defaultMatchAllowancePct('gruesome_matchplay'),
  );
  // Wolf (#274): brutto vs netto-toggle. Default 'net' speiler Tørny's
  // ethos. Validatoren (`validateWolf`) leser feltet og faller defensivt
  // tilbake til 'net' ved ugyldig/manglende verdi.
  const [wolfScoring, setWolfScoring] = useState<'gross' | 'net'>(
    initialValues?.wolf_scoring === 'gross' ? 'gross' : 'net',
  );
  // #937: valgfri kr-verdi per enhet for pengeoppgjør (veddemålsformater).
  // Holdes som streng for input-feltet; tomt = av. Validatoren (parseKrPerUnit)
  // tolererer tomt/0/ugyldig som «av».
  const [krPerUnit, setKrPerUnit] = useState<string>(
    initialValues?.kr_per_unit != null ? String(initialValues.kr_per_unit) : '',
  );
  // #1049: startkontingent (kr) + betalingsmåte (Vipps-nr eller lenke). Holdes
  // som strenger for input-feltene; tomt beløp = ingen kontingent (feature av).
  // Validatorene (parseEntryFeeKr/parsePaymentLink) tolererer tomt/0 som «av».
  const [entryFeeKr, setEntryFeeKr] = useState<string>(
    initialValues?.entry_fee_kr != null && initialValues.entry_fee_kr > 0
      ? String(initialValues.entry_fee_kr)
      : '',
  );
  const [paymentLink, setPaymentLink] = useState<string>(
    initialValues?.payment_link ?? '',
  );
  // #2482: «Plasser og frist». The cap is a number or none; the deadline an
  // Oslo `datetime-local` ('' = none); the waiting list on for a new game
  // (the stored value in «Rediger»: old games have it off). gamePayload
  // stores none of them outside open signup and manual approval.
  const [registrationCap, setRegistrationCap] = useState<number | null>(
    initialValues?.registration_cap ?? null,
  );
  const [signupDeadline, setSignupDeadline] = useState<string>(
    initialValues?.signup_deadline ?? '',
  );
  const [waitlistEnabled, setWaitlistEnabled] = useState<boolean>(
    initialValues?.waitlist_enabled ?? true,
  );
  // #1051: premiebord-utkast — fritekst per fast slott (tomt premie-felt = av).
  // Pre-fylles fra initialValues.prizes i edit-flyt; serialiseres til faste
  // hidden inputs (GameWizard) og beskjæres/valideres ved lagring (gamePayload).
  const [prizeDraft, setPrizeDraft] = useState<PrizeDraft>(() =>
    prizeDraftFromList(initialValues?.prizes),
  );
  // Nassau (#276): brutto vs netto-toggle. Default 'net' speiler Tørny's
  // ethos. Validatoren (`validateNassau`) leser feltet og faller defensivt
  // tilbake til 'net' ved ugyldig/manglende verdi.
  const [nassauScoring, setNassauScoring] = useState<'gross' | 'net'>(
    initialValues?.nassau_scoring === 'gross' ? 'gross' : 'net',
  );
  // Skins (#275): brutto vs netto-toggle. Default 'net' speiler Tørny's
  // ethos. Validatoren (`validateSkins`) leser feltet og faller defensivt
  // tilbake til 'net' ved ugyldig/manglende verdi.
  const [skinsScoring, setSkinsScoring] = useState<'gross' | 'net'>(
    initialValues?.skins_scoring === 'gross' ? 'gross' : 'net',
  );
  // Nines / Split Sixes (#278): variant-toggle (nines vs split_sixes) og
  // scoring-toggle (net vs gross). Default 'nines' + 'net' speiler Tørny's
  // ethos. Validatoren (`validateNines`) leser begge feltene og faller
  // defensivt tilbake til 'nines'/'net' ved ugyldige verdier.
  const [ninesVariant, setNinesVariant] = useState<'nines' | 'split_sixes'>(
    initialValues?.nines_variant === 'split_sixes' ? 'split_sixes' : 'nines',
  );
  const [ninesScoring, setNinesScoring] = useState<'gross' | 'net'>(
    initialValues?.nines_scoring === 'gross' ? 'gross' : 'net',
  );
  // Acey Deucey (#279): brutto vs netto-toggle. Default 'net' — sikrer at
  // en høy-handikapper ikke alltid blir «deuce». Validatoren
  // (`validateAceyDeucey`) leser feltet og faller defensivt tilbake til 'net'.
  const [aceyDeuceyScoring, setAceyDeuceyScoring] = useState<'gross' | 'net'>(
    initialValues?.acey_deucey_scoring === 'gross' ? 'gross' : 'net',
  );
  // Shamble / Champagne Scramble (#285): variant-toggle, count-velger og
  // scoring-toggle. Default 'shamble' + count 2 + 'net' speiler Tørny's
  // ethos. Validatoren (`validateShamble`) leser alle feltene og faller
  // defensivt tilbake til 'shamble'/'net'/2 ved ugyldige verdier. Shamble-
  // preset låser count til 2 server-side; Champagne lar arrangør velge 1/2/3.
  const [shambleVariant, setShambleVariant] = useState<'shamble' | 'champagne'>(
    initialValues?.shamble_variant === 'champagne' ? 'champagne' : DEFAULT_SHAMBLE_SETUP.variant,
  );
  const [shambleCount, setShambleCount] = useState<1 | 2 | 3>(() => {
    const raw = initialValues?.shamble_count;
    if (raw === 1 || raw === 2 || raw === 3) return raw;
    return DEFAULT_SHAMBLE_SETUP.count;
  });
  const [shambleScoring, setShambleScoring] = useState<'gross' | 'net'>(
    initialValues?.shamble_scoring === 'gross' ? 'gross' : DEFAULT_SHAMBLE_SETUP.scoring,
  );
  // The count that will be stored: the Shamble preset is always 2 (#285).
  // A champagne team needs at least this many players (#2569).
  const effectiveShambleCount = shambleVariant === 'champagne' ? shambleCount : 2;
  // #2580 «Hvem sitt utslag»: null = off. Texas, Ambrose, Florida and shamble
  // post it (TeeShotSection + the hidden field); lib/games/teeShots.ts owns
  // which minimums fit a team size, so a size change only asks it to clamp.
  const [minTeeShots, setMinTeeShots] = useState<MinTeeShots | null>(
    initialValues?.min_tee_shots ?? null,
  );
  // Patsome (#286): lag à 2, 2+ lag. Scoring-toggle (net vs gross). Default
  // 'net' speiler Tørny's ethos. Validatoren (`validatePatsome`) leser
  // feltet og faller defensivt tilbake til 'net' ved ugyldig/manglende verdi.
  const [patsomeScoring, setPatsomeScoring] = useState<'gross' | 'net'>(
    initialValues?.patsome_scoring === 'gross' ? 'gross' : 'net',
  );
  // #3002 (F24): patsome's share on holes 1–6. A new game starts on 85 (NGF
  // vedlegg C, four-ball stableford); a stored game without the key reads as
  // null: the field shows the full handicap and the form posts no share.
  const [patsomeFourballAllowancePct, setPatsomeFourballAllowancePct] = useState<number | null>(
    initialValues?.patsome_fourball_allowance_pct !== undefined
      ? initialValues.patsome_fourball_allowance_pct
      : defaultPatsomeFourballAllowancePct(),
  );
  const [requirePeerApproval, setRequirePeerApproval] = useState(
    initialValues?.require_peer_approval ?? false,
  );
  // #2460: «Gjenta hver uke», the organiser's raw choice. Whether the round
  // may repeat at all is `repeatWeeklyAllowed` below.
  const [repeatWeeklyChoice, setRepeatWeekly] = useState(
    initialValues?.repeat_weekly ?? false,
  );
  // #2450: «Minn gjengen på runden», on from the start. Where it is shown is
  // `eveningReminderAllowed` below; the hidden field always posts the choice.
  const [eveningReminder, setEveningReminder] = useState(
    initialValues?.evening_reminder ?? true,
  );
  // #2451: «Tid mellom flightene». A new round starts on 10 minutes; «Rediger
  // spill» opens with what is stored, null for a round from before #2451 (no
  // choice made, everyone out together). Whether the round has start times at
  // all is `startTimesAllowed` below.
  const [teeIntervalMinutes, setTeeIntervalMinutes] = useState<number | null>(
    initialValues?.tee_interval_minutes === undefined
      ? DEFAULT_TEE_INTERVAL_MINUTES
      : initialValues.tee_interval_minutes,
  );
  // #2479: the teams' names, team number → what the organiser typed. A team
  // without a key is «Lag N». «Rediger spill» opens with what is stored. Not in
  // a cup match: its sides are the cup's teams (`teamNamesAllowed`).
  const [teamNames, setTeamNames] = useState<Record<number, string>>(
    initialValues?.team_names ?? {},
  );
  const setTeamName = useCallback((team: number, name: string) => {
    setTeamNames((cur) => ({ ...cur, [team]: name }));
  }, []);
  const teamNamesAllowed = !initialValues?.tournament_id;
  const isCupMatch = Boolean(initialValues?.tournament_id || initialValues?.cup_linked);
  const initialScoreVisibility: 'live' | 'reveal' =
    initialValues?.score_visibility === 'reveal' ? 'reveal' : 'live';
  const lockScoreVisibility = initialValues?.lock_score_visibility ?? false;
  // #1400: synlighets-valget var uncontrolled (defaultChecked). React-doms
  // `requestFormReset` nullstiller uncontrolled felt ved hver form-action-
  // dispatch, så «Skjul til slutt» hoppet tilbake til «Live» hver gang
  // publiseringen feilet. Som controlled state overlever valget forsøket —
  // samme grep som #1011 gjorde for sideturnering-feltene. `initialScoreVisibility`
  // blir liggende: BasicsSection (GameForm) rendrer fortsatt sine egne radioer
  // fra den.
  const [scoreVisibility, setScoreVisibility] = useState<'live' | 'reveal'>(
    initialScoreVisibility,
  );

  const initialSideEnabled = initialValues?.side_tournament_enabled ?? false;
  const initialLdCount = ([0, 1, 2] as const).includes(
    (initialValues?.side_ld_count ?? 0) as 0 | 1 | 2,
  )
    ? (initialValues?.side_ld_count ?? 0)
    : 0;
  const initialCtpCount = ([0, 1, 2] as const).includes(
    (initialValues?.side_ctp_count ?? 0) as 0 | 1 | 2,
  )
    ? (initialValues?.side_ctp_count ?? 0)
    : 0;
  const lockSideTournament = initialValues?.lock_side_tournament ?? false;

  const [sideEnabled, setSideEnabled] = useState<boolean>(initialSideEnabled);
  // #1011: LD-/CTP-count var uncontrolled (defaultChecked) i
  // AdvancedSettingsSection, som kun rendres mens ReadyStep sin
  // advanced-disclosure er åpen. FormDataInputs (montert på alle steg) kan
  // derfor ikke speile dem uten controlled state her — uten det forsvant
  // sideturnering-config stille når disclosure var lukket ved publish.
  const [longestDrive, setLongestDrive] = useState<LongestDrive>({
    sideLdCount: initialLdCount as 0 | 1 | 2,
    sideLdRaised: initialValues?.side_ld_raised === true,
  });
  const { sideLdCount, sideLdRaised } = longestDrive;
  // The organiser's own number: the form does not take it back (#3198).
  const setSideLdCount = useCallback(
    (count: 0 | 1 | 2) => setLongestDrive({ sideLdCount: count, sideLdRaised: false }),
    [],
  );
  const setPrizeField = useCallback(
    (
      key: PrizeSlotKey,
      field: 'description' | 'sponsor' | 'sponsorLogoPath',
      value: string,
    ) => {
      setPrizeDraft((prev) => ({
        ...prev,
        [key]: { ...prev[key], [field]: value },
      }));
      if (field === 'description') {
        setLongestDrive((prev) => longestDriveWithPrizes(prev, { [key]: { description: value } }));
      }
    },
    [],
  );
  const [sideCtpCount, setSideCtpCount] = useState<0 | 1 | 2>(
    initialCtpCount as 0 | 1 | 2,
  );
  // #2283: hullet per plass, samme controlled-mønster som antallene. Plasser
  // utover antallet beholder hullet i state (heves antallet igjen, er det der),
  // men serialiseringen sender bare plasser ≤ antallet. Samme hull på to plasser
  // i én kategori nekter den delte parseren, så settene flytter hullet.
  const [sideLdHoles, setSideLdHoles] = useState<(number | null)[]>(() =>
    normalizeSlotHoles(initialValues?.side_ld_holes),
  );
  const [sideCtpHoles, setSideCtpHoles] = useState<(number | null)[]>(() =>
    normalizeSlotHoles(initialValues?.side_ctp_holes),
  );
  const setSideLdHole = useCallback(
    (position: number, hole: number | null) => {
      setSideLdHoles((prev) => withSlotHole(prev, position, hole));
      // A hole for it makes the contest the organiser's own.
      setLongestDrive((prev) => ({ ...prev, sideLdRaised: false }));
    },
    [],
  );
  const setSideCtpHole = useCallback(
    (position: number, hole: number | null) =>
      setSideCtpHoles((prev) => withSlotHole(prev, position, hole)),
    [],
  );

  // Modus + lagstørrelse — wired av epic #41 fase 4. Default-modus er
  // `'best_ball'` for å speile pre-multi-mode-flyten; auto-fix av
  // lagstørrelse skjer i `handleModeChange` slik at ulovlige kombinasjoner
  // ikke kan oppstå.
  const [gameMode, setGameMode] = useState<GameMode>(initialMode);
  const [teamSize, setTeamSize] = useState<TeamSize>(initialTeamSize);
  // Lås når et publisert spill redigeres — backend mode-lock-guard har
  // siste ord, men UI-en speiler det for å unngå utilsiktet validation-error.
  const lockGameMode = initialValues?.lock_game_mode ?? false;
  // F2 (#272): wizard step 2 må vite om bruker faktisk har plukket et
  // format eller om `gameMode` bare er default-en. Initialisert true når
  // edit-flyten eller cup-link-flyten passerer eksplisitt game_mode inn,
  // og when admin klikker et format-kort i FormatGrid.
  const [formatChosen, setFormatChosen] = useState<boolean>(
    initialValues?.game_mode !== undefined || lockGameMode,
  );

  // #373: Kompis-intent — antall spillere valgt FØR format. Defaulter til 4
  // (PLAYER_COUNT_DEFAULT) så grid-et er filtrert fra start. Undefined = uten
  // antall: hele katalogen som rader, uten anbefaling (#2260 fjernet «Vis alle»;
  // et gammelt utkast eller Rediger spill kan fortsatt starte der).
  // Når count endres slik at gjeldende format ikke lenger passer, nullstilles
  // gameMode til default og formatChosen til false slik at brukeren velger på nytt.
  // #1380: et gjenopprettet utkast seeder telleren (null = uten antall).
  const [expectedPlayerCount, setExpectedPlayerCountRaw] = useState<
    number | undefined
  >(
    initialExpectedPlayerCount === undefined
      ? PLAYER_COUNT_DEFAULT
      : (initialExpectedPlayerCount ?? undefined),
  );

  // Self-påmelding (#199). Defaultes til 'invite_only' + 'solo' — dagens
  // flyt bevart 100% når admin ikke aktivt velger noe annet. Edit-flyten
  // pre-fyller fra initialValues hvis spillet allerede er konfigurert.
  // Rå admin-valg (det brukeren faktisk klikket i påmeldings-radioene). Den
  // effektive modusen deriveres lenger ned fra dette pluss klubb-scope.
  const [registrationModeChoice, setRegistrationModeRaw] = useState<RegistrationMode>(
    initialValues?.registration_mode ?? 'invite_only',
  );
  // #1792: 'both' er ikke lenger valgbart i UI-et. Et eksisterende both-spill
  // (edit-flyt / restaurert wizard-draft) behandles som lag — coercion her gjør
  // at «Lag»-radioen står valgt i stedet for at ingen radio matcher state.
  const [registrationType, setRegistrationTypeRaw] = useState<RegistrationType>(
    initialValues?.registration_type === 'both'
      ? 'team'
      : (initialValues?.registration_type ?? 'solo'),
  );
  // #369: «Slipp venner direkte inn» — kun relevant for manual_approval.
  // Persisteres som games.let_friends_skip_gate. Settes til false automatisk
  // av server-action (gamePayload.ts) for andre modi, så stale verdi her
  // aldri lekker til DB.
  const [letFriendsSkipGate, setLetFriendsSkipGate] = useState<boolean>(
    initialValues?.let_friends_skip_gate ?? false,
  );
  // #442: klubb-tilknytning. Prioritert rekkefølge: initialValues
  // (edit-pre-fyll), deretter defaultGroupId (fra ?klubb=-param). #2439: uten
  // noen av dem starter en klubb-turnering med den ene gyldige klubben når du
  // bare har én, ellers ''.
  const [groupId, setGroupId] = useState<string>(() =>
    startClubId({
      intent: initialIntent,
      seeded: initialValues?.group_id ?? defaultGroupId ?? '',
      clubIds,
    }),
  );

  // Klubb-tilknytning gir bare mening for klubb-intent. Når brukeren bytter til
  // en annen arrangement-type (kompis/solo/cup), nullstiller vi group_id så et
  // stale valg fra et tidligere klubb-besøk ikke scoper spillet i skjul. ClubPicker
  // vises kun for klubb-intent (GameWizard), og dette holder staten samkjørt.
  //
  // #1066: forhåndsvelg arrangøren som spiller når kompis-intent velges — en
  // kompis-runde spilles nesten alltid av arrangøren selv, så step 4 (Spillere)
  // starter i dag tom og krever at admin finner og krysser av seg selv. Klubb
  // er bevisst IKKE inkludert: der er arrangøren sekretariatet og deltar ikke
  // alltid selv. Cup/solo rører vi ikke — cup har egen spiller-flyt via
  // matchplay-sider, og solo er alltid nøyaktig arrangøren allerede.
  //
  // Regel: seed KUN når `selectedPlayerIds` er tom idet kompis velges. Dette
  // dekker prefill-gjennomgangen defensivt (revansje/cup-initialValues har
  // allerede en ikke-tom seleksjon ved mount og skal aldri overskrives), og gir
  // «ett tapp for å fjerne» for arrangøren som ikke skal spille selv — uten at
  // et bevisst fravalg blir husket på tvers av intent-bytter. Bytter admin
  // kompis → cup → kompis etter å ha fjernet seg selv, seedes de på nytt siden
  // seleksjonen igjen er tom — en akseptert konsekvens av den enkle regelen,
  // valgt fremfor å tracke et eksplisitt "ikke seed meg"-flagg for et edge-case
  // som er sjeldent nok til at re-seeding ikke er plagsomt.
  // #2439: klubb-intent beholder en klubb som alt er valgt, og velger ellers
  // den ene gyldige klubben (startClubId).
  // #2435: kompis-antallet kan gjøre lagstørrelsen ugyldig (klubb, Texas à 4,
  // så kompis med 4), så lagstørrelsen følger med. Vanlig funksjon, ikke
  // useCallback: den leser state via matchTeamSizeToCount, og bare
  // handleIntentSelect i GameWizard kaller den.
  function setIntent(next: Intent | undefined) {
    // #2433: a tap on the tile that is already chosen changes nothing. A
    // resumed club draft can sit on kompis (draftResumePlan's catalog guard),
    // and clearing its club here would now be saved by the edit action.
    if (next === intent) return;
    setIntentRaw(next);
    // #2463: an arrangement without «Nå» drops it, and the tee-off goes back
    // to the one the form opened with (#2438's Saturday 09:00, or none).
    if (teeOffNowChoice && !teeOffNowAllowed(next)) {
      setTeeOffNowChoice(false);
      setScheduledTeeOffAt(initialValues?.scheduled_tee_off_at ?? '');
    }
    if (next !== 'klubb') setGroupId('');
    else setGroupId((prev) => startClubId({ intent: 'klubb', seeded: prev, clubIds }));
    // #2840: not with team registration — the organiser signs up their team
    // through the link like everyone else.
    if (
      next === 'kompis' &&
      currentUserId &&
      organiserStartsOnRoster(registrationModeChoice, registrationType)
    ) {
      setSelectedPlayerIds((prev) =>
        prev.length === 0 ? [currentUserId] : prev,
      );
    }
    matchTeamSizeToCount(next, expectedPlayerCount);
  }

  // #2439: en klubb-turnering krever en gyldig klubb. Regelen bor i
  // lib/wizard/clubChoice; GameWizard leser denne verdien, aldri sin egen kopi.
  const clubChoiceValid = isValidClubChoice({ intent, groupId, clubIds });

  // #643: en klubb-turnering er medlemskaps-styrt — medlemmer ser og melder seg
  // på via discovery uansett registration_mode (by-design, jf. getDiscoverableGames
  // #442). Påmeldings-modus-valget skjules derfor i veiviseren for klubb-spill, og
  // spillet låses til 'invite_only' (medlemmer slipper inn via medlemskapet, ikke-
  // medlemmer ikke). Vi tvinger verdien så payloaden er korrekt selv om mode-felt-
  // gruppa ikke rendres — dekker både ferskt klubb-valg, ?klubb=-deep-link og et
  // utkast som gjenopptas i veiviseren. GameForm («Rediger spill») får `group_id`
  // bare når lagret modus alt er 'invite_only' (#2433, buildEditFormInitialValues),
  // så låsen endrer aldri en lagret modus der.
  const isClubScoped = groupId !== '';
  // #2463: «Nå» is for the group on the first tee: Kompis and Solo, never a
  // club tournament or a cup match (owner's answer 31.10). «Rediger spill»
  // has no intent, so GameForm never offers it.
  function teeOffNowAllowed(forIntent: Intent | undefined): boolean {
    return (forIntent === 'kompis' || forIntent === 'solo') && !initialValues?.tournament_id;
  }
  const allowTeeOffNow = teeOffNowAllowed(intent) && !isClubScoped;
  const teeOffNow = teeOffNowChoice && allowTeeOffNow;
  // #2460: Kompis and Solo only (no intent = «Rediger spill»), never a club
  // tournament, a cup match, a league round or «Nå» (`canRepeatWeekly`). The
  // effective value is what the hidden field posts.
  const repeatWeeklyAllowed =
    (intent === undefined || intent === 'kompis' || intent === 'solo') &&
    !initialValues?.repeat_weekly_linked &&
    canRepeatWeekly({
      tournamentId: initialValues?.tournament_id,
      leagueRoundId: null,
      sourceGameId: null,
      groupId,
      teeOffNow,
      // A ball in a knockout is only met here in an edit: `repeat_weekly_linked`.
      isKnockoutBall: false,
    });
  const repeatWeekly = repeatWeeklyChoice && repeatWeeklyAllowed;
  // #2450: a standalone round (`isStandaloneRound`) with a time: «Nå» has no
  // evening before. An edit tells the form the links it cannot see
  // (`evening_reminder_linked`); the sweep checks them again.
  const eveningReminderAllowed =
    !initialValues?.evening_reminder_linked &&
    isStandaloneRound({ tournamentId: initialValues?.tournament_id }) &&
    !teeOffNow;
  /** «Nå» on: no time is kept, the server sets it. Off: the picks work as before. */
  function setTeeOffNow(next: boolean) {
    setTeeOffNowChoice(next);
    if (next) setScheduledTeeOffAt('');
  }
  // #715: deriver den effektive modusen i stedet for å synke state i en effekt.
  // React-regelen `set-state-in-effect` flagget den gamle effekten som en
  // cascading-render-risiko. Det rå admin-valget (`registrationModeChoice`)
  // bevares uendret, så et klubb-spill som senere løsrives gjenoppretter
  // valget. Alle lesere — serialisering (skjult `registration_mode`-input),
  // publish-gating (`playersStepOptional` under) og påmeldings-radioene i
  // RegistrationSection — leser denne effektive verdien via `registrationMode`.
  // #2463: with «Nå» the round starts at once, before anyone could sign up,
  // so step 4 hides «Hvordan får dere spillere?» and the organiser picks the
  // players (owner's answer 31.10): the same lock, the raw choice kept.
  const registrationMode: RegistrationMode =
    isClubScoped || teeOffNow ? 'invite_only' : registrationModeChoice;

  // #2840 (owner's choice): when the choice becomes team registration, the
  // organiser leaves the roster with their team and flight, so they can sign
  // up their own team through the link. Switching back does not re-add them.
  // The rule's home is organiserStartsOnRoster; the effective mode counts, so
  // a club tournament or «Nå» (locked to invite_only) keeps the organiser.
  function dropOrganiserIfTeamSignup(mode: RegistrationMode, type: RegistrationType) {
    const effective = isClubScoped || teeOffNow ? 'invite_only' : mode;
    if (
      currentUserId &&
      !organiserStartsOnRoster(effective, type) &&
      selectedPlayerIds.includes(currentUserId)
    ) {
      togglePlayer(currentUserId);
    }
  }
  function setRegistrationMode(next: RegistrationMode) {
    setRegistrationModeRaw(next);
    dropOrganiserIfTeamSignup(next, registrationType);
  }
  function setRegistrationType(next: RegistrationType) {
    setRegistrationTypeRaw(next);
    dropOrganiserIfTeamSignup(registrationModeChoice, next);
  }
  // #199 derived flags
  // - registrationModeSupportsTeams: speilet av gameModeSupportsTeams — UI-
  //   et bruker det til å disable 'team'/'both'-radioene når modus ikke
  //   støtter lag. Eksponert separat så seksjonen ikke trenger å vite om
  //   GameMode-detaljer.
  // - playersStepOptional: true når andre kan melde seg på selv — åpen
  //   påmelding, godkjenning, eller en klubb-turnering med individuell
  //   påmelding (#2433). Regelen bor i rosterOptionalAtPublish, som
  //   buildGameInsertPayload også leser, så klient og server er enige. Wizard-
  //   en bruker den til å slå av required-gating (admin kan publisere et tomt
  //   spill). Cup-id-en fra initialValues teller med, så en håndlaget
  //   `?tournament_id=…&klubb=…`-URL krever full liste her som på serveren.
  const registrationModeSupportsTeams = gameModeSupportsTeams(gameMode);
  const playersStepOptional = rosterOptionalAtPublish({
    registrationMode,
    registrationType,
    clubScoped: isClubTournament({ groupId, tournamentId: initialValues?.tournament_id }),
  });
  // Sideturnering tilbys for alle formater. #576 skjulte den for matchplay
  // (duell-kortet manglet en flate), men #585 ga matchplay-duellkortet en
  // kompakt LD/CTP-seksjon, så bryteren vises nå overalt. Flagget beholdes som
  // en eksplisitt support-grind seksjonene gater på.
  const sideTournamentSupported = true;

  // Bane-bytte: nullstill tee-boks (tee-id er bane-spesifikk) og re-derive
  // M/D/J-defaultene fra profilen. `playerGenders` er ikke tee-spesifikt —
  // re-derive holder D/J-merkene istedenfor å kollapse alle til 'M'.
  // #1059: har banen bare ÉN tee, er det ikke noe reelt valg — auto-velg den
  // via den EKSISTERENDE setTeeBoxId-wrapperen (ikke setTeeBoxIdRaw) slik at
  // kjønns-klemmen fortsatt kjører. Kalles ETTER setPlayerGenders nedenfor:
  // begge er functional/direkte state-oppdateringer i samme batch, og React
  // flusher dem i kall-rekkefølge — setTeeBoxId sin `setPlayerGenders(prev =>
  // ...)`-updater leser da de nettopp deriverte kategoriene, ikke de gamle.
  // Baner med flere tees nullstilles som før (ingen entydig auto-valg mulig).
  function setCourseId(next: string) {
    setCourseIdRaw(next);
    const newCourse = courses.find((c) => c.id === next);
    const onlyTee =
      newCourse?.tee_boxes.length === 1 ? newCourse.tee_boxes[0] : undefined;
    setPlayerGenders(deriveDefaultGenders(allPlayers));
    // #3105: a player's own tee belongs to the old course. setTeeBoxId gets
    // the empty map too: it would otherwise put back (and clamp to) the own
    // tees it read from this render.
    setPlayerTeeBoxes({});
    if (onlyTee) {
      setTeeBoxId(onlyTee.id, {});
    } else {
      setTeeBoxIdRaw(''); // ingen klem ved tee-nullstilling — ingen tee valgt ennå
    }
  }

  // Tee-bytte: sett ny tee OG klem alle spillere til en tilgjengelig kategori
  // på den nye tee-en. Speiler setCourseId-mønsteret for setter-wrappere.
  // Tee-en slås opp i HELE kurs-listen (ikke `availableTees`, som avhenger av at
  // `courseId` allerede er committet i en tidligere render). Tee-id-er er globalt
  // unike, så dette finner riktig tee uavhengig av om kurs og tee settes i samme
  // batch — og holder klemmen robust mot render-timing. Tom/ukjent id → ingen
  // klemming (ingen tee = ingen begrensning).
  //
  // #3105: a player with their own tee keeps it and is clamped to it; one whose
  // own tee is the new round tee is no longer an exception. `currentOwnTees`
  // is the map to start from: this render's, or `{}` from a course change.
  function setTeeBoxId(nextTeeId: string, currentOwnTees: Record<string, string> = playerTeeBoxes) {
    setTeeBoxIdRaw(nextTeeId);
    const allTees = courses.flatMap((c) => c.tee_boxes);
    const newTee = allTees.find((t) => t.id === nextTeeId);
    if (!newTee) return;
    const ownTees = Object.fromEntries(
      Object.entries(currentOwnTees).filter(([, teeId]) => teeId !== nextTeeId),
    );
    setPlayerTeeBoxes(ownTees);
    setPlayerGenders((prev) => {
      const clamped: Record<string, 'M' | 'D' | 'J'> = {};
      for (const [pid, g] of Object.entries(prev)) {
        const own = ownTees[pid] ? allTees.find((t) => t.id === ownTees[pid]) : undefined;
        clamped[pid] = clampGenderToTee(g, teeGenderAvailabilityOf(own ?? newTee), genderOf(pid));
      }
      return clamped;
    });
  }

  // #3105: give one player their own tee, or `null` for the round's. The
  // round's own tee is stored as «no exception». The player's category is
  // clamped to what the new tee rates, as a round tee change does.
  function setPlayerTeeBox(pid: string, nextTeeId: string | null) {
    const own = nextTeeId && nextTeeId !== teeBoxId ? nextTeeId : null;
    setPlayerTeeBoxes((prev) => {
      const next = { ...prev };
      if (own) next[pid] = own;
      else delete next[pid];
      return next;
    });
    const tee = courses
      .flatMap((c) => c.tee_boxes)
      .find((t) => t.id === (own ?? teeBoxId));
    if (!tee) return;
    setPlayerGenders((prev) =>
      prev[pid] === undefined
        ? prev
        : { ...prev, [pid]: clampGenderToTee(prev[pid], teeGenderAvailabilityOf(tee), genderOf(pid)) },
    );
  }

  // #373: setter for expectedPlayerCount. Når antallet endres slik at det
  // allerede valgte formatet ikke lenger passer, nullstilles valget
  // (formatChosen=false) så brukeren må velge et format som passer — ingen
  // mismatch kan nå publisering. gameMode settes tilbake til default; verdien
  // er uansett maskert av formatChosen=false i FormatGrid til et nytt valg.
  // #2435: passer formatet fortsatt, følger lagstørrelsen antallet (Texas à 4
  // med 8, + til 9 → lag à 3).
  function setExpectedPlayerCount(next: number | undefined) {
    setExpectedPlayerCountRaw(next);
    if (next !== undefined && formatChosen && !fitsPlayerCountFn(gameMode, next)) {
      setGameMode('best_ball');
      setFormatChosen(false);
      // #2942: the share follows the reset like a format switch, so the next
      // pick reads it against best ball's default, not the old format's.
      followAllowanceDefault(gameMode, teamSize, 'best_ball', teamSize);
    } else {
      matchTeamSizeToCount(intent, next);
    }
  }

  // #2435: holder et valgt format sin lagstørrelse i takt med kompis-antallet.
  // Valget som står, er `preferred`, så det blir stående så lenge det går opp.
  // Låst format (cup-lenke, publisert spill) og et format som ikke er valgt
  // ennå røres ikke.
  function matchTeamSizeToCount(nextIntent: Intent | undefined, nextCount: number | undefined) {
    if (lockGameMode || !formatChosen) return;
    const target = playerTarget({ gameMode, intent: nextIntent, expectedPlayerCount: nextCount });
    // `as TeamSize`: the result is `teamSize` itself or one of selectableTeamSizes (1–4, #2453).
    const size = startTeamSize(gameMode, target, teamSize) as TeamSize;
    if (size !== teamSize) handleTeamSizeChange(size);
  }

  function handleModeChange(next: GameMode) {
    setGameMode(next);
    setFormatChosen(true);
    // Start på standarden for formatet (defaultTeamSizeForMode). I en
    // kompis-runde står standarden når den går opp med antallet; ellers
    // velges størrelsen som går opp og ligger nærmest den (#2435,
    // startTeamSize). Uten antall (klubb, solo, GameForm) står standarden.
    // `as TeamSize`: the result is the default or one of selectableTeamSizes (1–4, #2453).
    const nextSize = startTeamSize(
      next,
      playerTarget({ gameMode: next, intent, expectedPlayerCount }),
      defaultTeamSizeForMode(next),
    ) as TeamSize;
    setTeamSize(nextSize);
    releasePlayersOutsideGrid(next, nextSize);
    // #2580: a format switch sets the size straight away, past
    // handleTeamSizeChange; Texas pair with 6 → shamble four keeps 4, not 6.
    setMinTeeShots((current) => clampMinTeeShots(current, nextSize));
    followAllowanceDefault(gameMode, teamSize, next, nextSize);
    // Texas scramble: startverdien for lag-handicap-prosenten
    // (25 % for 2-mannslag, 10 % for 4-mannslag). Admin kan deretter justere.
    if (next === 'texas_scramble') {
      setTexasHandicapPct(defaultTexasHandicapPct(nextSize));
    }
    // Ambrose (#284): default lag-handicap-prosent per standard Ambrose-formel
    // (25 % for 2-mannslag, 12,5 % for 4-mannslag). Admin kan deretter justere.
    if (next === 'ambrose') {
      setAmbroseHandicapPct(ambroseDefaultPct(nextSize));
    }
    // Florida Scramble (#283): default lag-handicap-prosent per fast startverdi
    // (15 % for 3-mannslag, 10 % for 4-mannslag). Admin kan deretter justere.
    if (next === 'florida_scramble') {
      setFloridaHandicapPct(defaultFloridaHandicapPct(nextSize));
    }
    // #3002: a format switch is a new game, so it starts on the new format's
    // rule and share.
    setTeamHandicapRule(defaultTeamHandicapRule(next));
    if (next === 'patsome') {
      setPatsomeFourballAllowancePct(defaultPatsomeFourballAllowancePct());
    }
    // #2570: 0 is «Brutto» in the general field. Shamble has its own Brutto
    // under «Tellemåte», so a 0 carried over would show under Netto and play
    // the round gross without saying so; it starts at 100 instead.
    if (next === 'shamble') {
      setHcpAllowance((current) => (current === 0 ? 100 : current));
    }
    // #199: hvis ny modus ikke har lag-konsept, force-reset registration_type
    // til 'solo' — ellers ville payload-validatoren feilet med
    // `team_registration_unsupported_mode` ved publish.
    if (!gameModeSupportsTeams(next)) {
      setRegistrationTypeRaw('solo');
    }
  }

  /**
   * Wrapper rundt setTeamSize som også oppdaterer Texas-default-handicap-
   * prosenten når lagstørrelsen endres mens modus er Texas. Dette gir admin
   * en sensible default på 25 → 10 (eller omvendt) når de bytter mellom
   * 2- og 4-mannslag uten å miste muligheten til å overstyre manuelt etterpå.
   */
  function handleTeamSizeChange(next: TeamSize) {
    setTeamSize(next);
    releasePlayersOutsideGrid(gameMode, next);
    // #2580: a four-player team with 5 or 6 chosen falls back to 4.
    setMinTeeShots((current) => clampMinTeeShots(current, next));
    followAllowanceDefault(gameMode, teamSize, gameMode, next);
    if (gameMode === 'texas_scramble') {
      setTexasHandicapPct(defaultTexasHandicapPct(next));
    }
    if (gameMode === 'ambrose') {
      setAmbroseHandicapPct(ambroseDefaultPct(next));
    }
    if (gameMode === 'florida_scramble') {
      setFloridaHandicapPct(defaultFloridaHandicapPct(next));
    }
  }

  // #2942: the general share follows the format's default (85 for best ball
  // and stableford in pairs, otherwise 100) until the organiser picks another
  // number. A share still on the old setup's default counts as untouched, the
  // rule the league form got in #2660; any other number, Brutto (0) included,
  // stands.
  function followAllowanceDefault(
    fromMode: GameMode,
    fromSize: TeamSize,
    toMode: GameMode,
    toSize: TeamSize,
  ) {
    const fromDefault = defaultHcpAllowancePct(fromMode, fromSize);
    const toDefault = defaultHcpAllowancePct(toMode, toSize);
    setHcpAllowance((current) => (current === fromDefault ? toDefault : current));
  }

  // #2079: et bytte som krymper rutenettet løser spillerne som ikke lenger får
  // en synlig plass. Resten av fordelingen står, og de løste dukker opp i
  // listene for tomme plasser.
  function releasePlayersOutsideGrid(mode: GameMode, size: number) {
    setTeamByPlayer((prev) => {
      const next = fitTeamsToGrid(prev, selectedPlayerIds, mode, size);
      if (next !== prev) setFlightByPlayer((fp) => withoutReleasedFlights(fp, prev, next));
      return next;
    });
  }

  // Lag-grid vises kun for moduser som faktisk har lag (teamSize ≥ 2).
  // Solo (1) hopper over hele lag/flight-stien — spillere er en flat liste
  // som persisteres med team_number = null.
  const requiresTeams = teamSize >= 2;

  // Modus-narrowing-flag som styrer ulike grener i form-validering.
  // - isSolo: spillere er en flat liste — gjelder både solo-stableford
  //   (team_size=1) og solo strokeplay (eneste variant, team_size=1).
  //   Begge har samme UI-shape: flat spiller-liste uten lag/flight-grid,
  //   per-spiller-tee-seksjon for HCP-allokering, validering = ≥1 spiller.
  // - isBestBall: par à 2 (best_ball, team_size=2). Partall 2–40 spillere,
  //   opptil 20 par (#374, #2148).
  // - isParStableford: 4BBB-stableford. Tillater opptil 20 lag à 2 spillere
  //   (partall 2–40 totalt). Lag uten spillere ignoreres ved publish.
  // - isMatchplay: singles_matchplay. Nøyaktig 2 spillere, én på hver side
  //   (team_number 1 og 2). Eget side-tilordnings-UI som erstatter både
  //   lag-grid og flight-seksjonen. TeamSizeSelector skjules siden valget
  //   er meningsløst (kun 1v1 er gyldig).
  const isSolo =
    teamSize === 1 &&
    (isStablefordFamily(gameMode) || gameMode === 'solo_strokeplay');
  const isBestBall = gameMode === 'best_ball' && teamSize === 2;
  const isParStableford = isStablefordFamily(gameMode) && teamSize === 2;
  const isMatchplay = gameMode === 'singles_matchplay';
  // - isTexas: texas_scramble. Lagene spiller én ball — én score per lag per
  //   hull lagres på lag-kapteinens userId (scoring-laget velger kaptein
  //   lex-min). team_size = 2 eller 4 (3-mannslag utsatt til v1.1). Lag-grid-en
  //   speiler par-stableford-mønsteret (fri lag-count, hvert lag må ha
  //   eksakt team_size spillere), men slot-antallet per lag justeres etter
  //   team_size. Lag-handicap = NGF-aggregat (default 25 % for 2-mannslag,
  //   10 % for 4-mannslag — admin kan justere).
  const isTexas = gameMode === 'texas_scramble';
  // - isAmbrose: ambrose (#284). Mekanisk identisk med Texas scramble —
  //   én ball per lag, kaptein eier scores-radene, lavest lag-netto vinner.
  //   Eneste forskjell mot Texas er lag-handicap-formelen (standard Ambrose:
  //   25 % for 2-mannslag, 12,5 % for 4-mannslag) og format-navnet.
  const isAmbrose = gameMode === 'ambrose';
  // - isFlorida: florida_scramble (#283). Mekanisk identisk med Texas scramble —
  //   én ball per lag, kaptein eier scores-radene, lavest lag-netto vinner.
  //   Forskjeller mot Texas: lagstørrelser 3 eller 4 (ikke 2), fast startverdi
  //   for lag-handicap-default (15 %/10 %), og step-aside-påminnelse på hull-flaten.
  const isFlorida = gameMode === 'florida_scramble';
  // - isWolf: 3-5-spiller rotating partner-format (#465). team_number 1..n
  //   brukes som rotation-slot (random permutasjon ved publish). team_size=1,
  //   ingen lag-grid. Eget WolfSetup-step i step 2 for scoring-toggle + shuffle.
  const isWolf = gameMode === 'wolf';
  // - isNassau: solo-format, 2-16 spillere (#460). Front 9 / back 9 / total 18 er
  //   tre separate konkurranser. Egen NassauSetup-step i step 2 for scoring-toggle.
  const isNassau = gameMode === 'nassau';
  // - isSkins: solo-format med carryover, 2-16 spillere (#460). Hvert hull er verdt
  //   1 skin; delte hull ruller skinnet videre. Egen SkinsSetup-step i step 2.
  const isSkins = gameMode === 'skins';
  // - isBingoBangoBongo: solo-format, 2-4 spillere, én flight (#277). Poeng for bingo
  //   (først på green), bango (nærmest når alle er på) og bongo (først i hull).
  //   Ingen gross/net-toggle, ingen lag — speiler Nassau/Skins-gatingen.
  const isBingoBangoBongo = gameMode === 'bingo_bango_bongo';
  // - isNines: individuelt format, nøyaktig 3 spillere. Nines (9 poeng per
  //   hull, 5–3–1) eller Split Sixes (6 poeng, 4–2–0). Eigen NinesSetup-step
  //   i step 2.
  const isNines = gameMode === 'nines';
  // - isRoundRobin: 4-spiller roterende partner-format (4BBB matchplay der
  //   partnere bytter hvert 6. hull). team_number 1-4 = rotation-slot A/B/C/D,
  //   trukket ved spillstart (#969), ikke i veiviseren. team_size=1, ingen lag-grid.
  const isRoundRobin = gameMode === 'round_robin';
  // - isAceyDeucey: solo-format, nøyaktig 4 spillere. Lavest tar +3, høyest
  //   gir −3. Egen AceyDeuceySetup-step i step 2 for scoring-toggle.
  const isAceyDeucey = gameMode === 'acey_deucey';
  // - isShamble: lag-format à 3 eller 4, Shamble / Champagne Scramble (#285).
  //   Delt drive, så spiller alle sin egen ball til hull. Lagets hull-score =
  //   sum av de N laveste individuelle scorene. Team_number/flight som Texas.
  const isShamble = gameMode === 'shamble';
  // - isPatsome: lag-format, lag à 2, 2+ lag. Tre segmenter (4BBB/greensome/
  //   foursomes). Scoring-toggle (net vs gross). Eget PatsomeSetup-step i
  //   step 2.
  const isPatsome = gameMode === 'patsome';
  // - isTeamMatchplay: lag-matchplay-familien (fourball/foursomes/greensome/
  //   chapman/gruesome). 2v2 — to sider à 2 spillere, eksakt 4 spillere totalt.
  //   Side = team_number (1/2), de to makkerne på en side deler team_number.
  //   Gjenbruker lag-slot-grid-maskineriet (assignPlayerToSlot/playersByTeam)
  //   rendret som to «Side 1/2»-kort à 2 slots — samme path som Texas. Singles
  //   matchplay (isMatchplay) er gjensidig utelukkende og urørt.
  const isTeamMatchplay =
    isMatchplayMode(gameMode) && gameMode !== 'singles_matchplay';

  // Drafts can be saved without a tee-off; publishing cannot. `canPublish`
  // below combines this with the rest of the validity gates.
  // #2463: «Nå» is a tee-off too, set when the server publishes.
  const hasTeeOff = scheduledTeeOffAt !== '' || teeOffNow;
  // #3174: a scheduled cup match stored without a tee-off can be saved as it is
  // (`updateGameInternal` agrees); a stored one can not be cleared.
  const teeOffMissing = !hasTeeOff && (publishes || !!initialValues?.scheduled_tee_off_at);
  // Client-side inline guard (#928): true only after hydration (hasMounted) so
  // SSR/client HTML agree on the `disabled` prop. False during SSR → no mismatch.
  // «Nå» can never be in the past (#2463).
  const teeOffInPastIso = zonedTeeOffIso(scheduledTeeOffAt, teeOffZone);
  const teeOffInPast =
    !teeOffNow && hasMounted && teeOffInPastIso !== null && isTeeOffInPast(teeOffInPastIso);

  // #3199: the save refuses a deadline that has gone out, unless a planned
  // round keeps the one it has (`signupDeadlinePassed`). Same guard as above.
  const signupDeadlineIso = zonedTeeOffIso(signupDeadline, OSLO_ZONE);
  const signupDeadlineBlocked =
    hasMounted &&
    (publishes || signupDeadline !== (initialValues?.signup_deadline ?? '')) &&
    signupDeadlinePassed(signupDeadlineIso);

  const selectedCourse = useMemo(
    () => courses.find((c) => c.id === courseId) ?? null,
    [courses, courseId],
  );

  // #3198: the choice follows the format and the course, whichever way they
  // changed (a tap, the player count, a restored draft, `?bane=`): a format
  // without the choice is all 18, and so is «Siste ni» on a nine-hole course.
  // Set while rendering, so no step and no save sees the old one; it is only
  // done when the value changes, so it settles in one extra pass.
  const nineHoles = selectedCourse?.nineHoles ?? false;
  // `gameMode` is only a placeholder until a format is chosen, so it does not count.
  const holeChoice = fitHoleChoice(holeChoiceState, { mode: formatChosen ? gameMode : null, nineHoles });
  if (holeChoice !== holeChoiceState) setHoleChoice(holeChoice);
  // A cup match made here is all 18, and a stored cup day keeps its stretch:
  // no choice is shown for either. The server judges the same (`holeRule`).
  const holeRuleSource =
    initialValues?.hole_rule ?? newRoundHoles({ tournamentId: initialValues?.tournament_id });
  const holeRule: HoleRule =
    holeRuleSource.kind === 'choice' ? { kind: 'choice', choice: holeChoice } : holeRuleSource;
  const holeRange = holeRangeUnder(holeRule, gameMode);
  const holeChoiceOffered = holeRule.kind === 'choice' && modeHasHoleChoice(gameMode);
  const holeChoiceShown = holeChoiceOffered && selectedCourse !== null;
  // «Første ni» for the summaries, null when the round is all 18.
  const holesLabelKey =
    holeChoiceShown && !isFullRound(holeRange) ? holeChoiceLabelKey(holeChoice, nineHoles) : null;
  // Whether the summaries may say the side tournament is on. Nine holes without a
  // hole contest have none, and are saved without one (`parseSideTournamentFromFormData`).
  // A cup match keeps the side tournament of a whole round.
  const sideRange = sideTournamentRange(holeRule, holeRange);
  const sideSetup = { enabled: sideEnabled, ldCount: sideLdCount, ctpCount: sideCtpCount };
  const sideTournamentCounts = hasSideTournament(sideSetup, sideRange);
  const sideNeedsContest = sideTournamentNeedsContest(sideSetup, sideRange);
  const switchSideTournament = (on: boolean) => {
    setSideEnabled(on);
    if (on) setLongestDrive(longestDriveWhenOn(longestDrive, sideCtpCount, sideRange));
  };
  const chooseHoles = (next: HoleChoice) => {
    setHoleChoice(next);
    // Only when the round becomes a nine: a 0 set on nine holes is the organiser's own.
    if (!sideEnabled || !isFullRound(holeRange)) return;
    const range = holeRangeUnder({ kind: 'choice', choice: next }, gameMode);
    setLongestDrive(longestDriveWhenOn(longestDrive, sideCtpCount, range));
  };
  // While no format is chosen the holes wait (`fitHoleChoice`), and so does this.
  const fittedDrive = formatChosen ? longestDriveForHoles(longestDrive, sideRange) : longestDrive;
  if (fittedDrive !== longestDrive) setLongestDrive(fittedDrive);
  // A side hole the round no longer plays goes back to «Velg hull senere».
  const ldHolesInRange = slotHolesWithin(sideLdHoles, sideRange);
  if (ldHolesInRange !== sideLdHoles) setSideLdHoles(ldHolesInRange);
  const ctpHolesInRange = slotHolesWithin(sideCtpHoles, sideRange);
  if (ctpHolesInRange !== sideCtpHoles) setSideCtpHoles(ctpHolesInRange);

  // #3174: a guest is added from the guest form, not from the player list. The ones in
  // the list were in the round when the form opened, or are added now.
  const [startedWith] = useState(() => new Set(selectedPlayerIds));
  const pickerPlayers = useMemo(() => {
    const added = new Set(extraPlayers.map((p) => p.id));
    return allPlayers.filter((p) => !p.isGuest || startedWith.has(p.id) || added.has(p.id));
  }, [allPlayers, extraPlayers, startedWith]);

  // Filtrert spiller-liste — case-insensitive substring-match på
  // navn/nickname/email. Vi ekskluderer ALLEREDE-valgte fra listen siden
  // de står som chips ovenfor. Tom query = alle ikke-valgte. `useMemo`
  // unngår onødvendige recomputes på re-render av andre felter (tee, hcp,
  // sideturnering osv.) — viktig når listen kan vokse til 100+.
  const filteredPlayers = useMemo(() => {
    const selectedSet = new Set(selectedPlayerIds);
    return pickerPlayers.filter(
      (p) => !selectedSet.has(p.id) && playerMatchesSearch(p, playerSearch),
    );
  }, [pickerPlayers, playerSearch, selectedPlayerIds]);

  const availableTees = selectedCourse?.tee_boxes ?? [];

  // Valgt tee-boks-objekt — null når ingen tee er valgt ennå. Avhenger av det
  // memoiserte `selectedCourse` (ikke `availableTees`, som er en fersk array
  // hver render → ville re-kjørt memoet hver gang).
  const selectedTeeBox = useMemo(
    () => selectedCourse?.tee_boxes.find((t) => t.id === teeBoxId) ?? null,
    [selectedCourse, teeBoxId],
  );

  // Hvilke kjønnskategorier den valgte tee-en faktisk rater. Alle-true
  // når ingen tee er valgt (ingen begrensning ennå). Brukes til å disable
  // utilgjengelige kategori-knapper i TeamsAssignmentSection og til den
  // defensive publish-guarden (AC1).
  const teeGenderAvailability = useMemo(
    () => teeGenderAvailabilityOf(selectedTeeBox),
    [selectedTeeBox],
  );
  // #2437: the latest availability, for `addGuestPlayer`. The guest form calls
  // it after `createGuestForWizard` resolves, with the callback from the render
  // that started the request; the tee may have changed since.
  const teeGenderAvailabilityRef = useRef(teeGenderAvailability);
  useEffect(() => {
    teeGenderAvailabilityRef.current = teeGenderAvailability;
  }, [teeGenderAvailability]);

  // #2209: the category a selected player is sent with. A stored value wins
  // (the profile default from mount, the saved value when editing, the
  // organiser's toggle, a guest's pick); a player with no entry — one added
  // while editing, or after a resumed draft — gets the profile, clamped to the
  // chosen tee. Both the hidden form field and the toggle read this, so what
  // is shown is what is sent.
  // #3105: the tee a selected player plays from: their own while the course
  // lists it, else the round's. Null before a tee is chosen.
  const playerTeeFor = useCallback(
    (pid: string): CourseOption['tee_boxes'][number] | null => {
      const ownId = playerTeeBoxes[pid];
      const own = ownId ? selectedCourse?.tee_boxes.find((t) => t.id === ownId) : undefined;
      return own ?? selectedTeeBox;
    },
    [playerTeeBoxes, selectedCourse, selectedTeeBox],
  );
  // The categories the player's own tee rates (the round's tee's when they have none).
  const teeGenderAvailabilityFor = useCallback(
    (pid: string): TeeGenderAvailability => teeGenderAvailabilityOf(playerTeeFor(pid)),
    [playerTeeFor],
  );

  const teeChoiceFor = useCallback(
    (pid: string): 'M' | 'D' | 'J' =>
      playerGenders[pid] ??
      resolveTeeGender(
        null,
        allPlayers.find((p) => p.id === pid),
        teeGenderAvailabilityFor(pid),
      ),
    [playerGenders, allPlayers, teeGenderAvailabilityFor],
  );

  // Map team -> [playerId, playerId | undefined] so each lag-card can display
  // its two slots even before they're filled.
  const playersByTeam = useMemo(() => {
    const result = emptyPlayersByTeam();
    for (const pid of selectedPlayerIds) {
      const t = teamByPlayer[pid];
      if (t && result[t]) result[t].push(pid);
    }
    return result;
  }, [selectedPlayerIds, teamByPlayer]);

  // Fleksibel best-ball-validitet (#374): speiler parStablefordTeamsBalanced /
  // parStablefordHasAtLeastOneTeam — deles mellom best ball og par-stableford
  // for å unngå duplisering av samme logikk.
  // #2569: par-formatene leser samme regel som scramble-familien og serveren
  // (`allowedTeamSizes(mode, 2)` = {2}, minst ett fullt lag), låst i
  // teamBalanceAgreement.test.ts. `pairCountSplits` er «går antallet opp i par».
  const teamNumbers = teamNumbersOf(playersByTeam);
  const pairTeams = validateTeamSizeFormat({
    mode: gameMode,
    playersByTeam,
    selectedPlayerIds,
    teamByPlayer,
    teamSize: 2,
    handicapPct: undefined,
    requireIntegerPct: false,
  });
  const flexTeamsBalanced = pairTeams.teamsBalanced;
  const flexTeamsHasAtLeastOneTeam = pairTeams.hasAtLeastOneTeam;
  const pairCountSplits =
    splitIntoTeams(selectedPlayerIds.length, 2, allowedTeamSizes(gameMode, 2)) !== null;

  const teamsComplete = pairTeams.playersValid && pairCountSplits;

  // Default flights: two pairs per flight (`defaultFlightForTeam`, #2148) —
  // lag 1–2 = flight 1, lag 3–4 = flight 2, lag 5–6 = flight 3. Recomputed any
  // time teams change so admin sees a sensible baseline; the admin can still
  // override per player.
  const teamDefaultFlight = defaultFlightForTeam;

  // Players-first-flow (epic #41, fase 4): spiller-toggle setter BARE
  // selectedPlayerIds. Lag-tilordning skjer eksplisitt enten via dagens
  // slot-dropdowns eller via «Trekk tilfeldig»-knappen — ingen auto-fill
  // ved checkbox-klikk. Det åpner for solo-modus (stableford) der lag
  // ikke eksisterer, og for fremtidige lagstørrelser (4-mann) der den
  // gamle 2-2-2-2-auto-fillen er feil.
  //
  // Øvre grense håndheves av velgeren (`PlayersSection`) og av per-mode-
  // validatoren i gamePayload.ts, ikke her.
  function togglePlayer(playerId: string) {
    setSelectedPlayerIds((prev) => {
      if (prev.includes(playerId)) {
        // Removing also clears their team/flight assignment så state ikke
        // henger igjen som «zombie»-data om admin senere re-velger spilleren.
        // Færre valgte kan krympe rutenettet, så resten tilpasses det (#2079).
        const remaining = prev.filter((id) => id !== playerId);
        // #3199: i en minicup er tallet plassen arrangøren trakk, ikke et lag.
        // Den settes ikke her, så en spiller som hukes av igjen, får den tilbake.
        if (gameMode === 'mini_cup') return remaining;
        setTeamByPlayer((tp) => {
          const without = { ...tp };
          delete without[playerId];
          const next = fitTeamsToGrid(without, remaining, gameMode, teamSize);
          setFlightByPlayer((fp) => {
            const flights = withoutReleasedFlights(fp, without, next);
            delete flights[playerId];
            return flights;
          });
          return next;
        });
        return remaining;
      }
      return [...prev, playerId];
    });
  }

  // #2321: the e-mail list. `addInviteEmail` normalises and ignores an
  // implausible or repeated address; the form's «Legg til» also stops at the
  // room the format has left (`inviteEmailRoom`).
  function addInviteEmail(raw: string) {
    const email = normalizeInviteEmail(raw);
    if (!isPlausibleInviteEmail(email)) return;
    setInviteEmails((prev) => (prev.includes(email) ? prev : [...prev, email]));
  }

  function removeInviteEmail(email: string) {
    setInviteEmails((prev) => prev.filter((e) => e !== email));
  }

  // #1009: gjest lagt til fra spillersteget — skygge-brukeren er allerede
  // opprettet server-side (createGuestForWizard), så her registreres bare
  // PlayerOption-en, tee-valget og auto-seleksjonen. Idempotent på id.
  // #2437: the guest form only offers categories the tee rates; the clamp here
  // is the backstop so nothing stores a category the tee lacks. It reads the
  // latest tee through the ref, inside the updater, so a tee changed while the
  // guest was being created still wins.
  function addGuestPlayer(player: PlayerOption, tee: 'M' | 'D' | 'J') {
    setExtraPlayers((prev) =>
      prev.some((p) => p.id === player.id) ? prev : [...prev, player],
    );
    setPlayerGenders((prev) => ({
      ...prev,
      [player.id]: clampGenderToTee(tee, teeGenderAvailabilityRef.current, player.gender),
    }));
    setSelectedPlayerIds((prev) =>
      prev.includes(player.id) ? prev : [...prev, player.id],
    );
  }

  // «Trekk tilfeldig» (#2012): best ball, par-stableford and the scramble
  // family. The draw deals teams of the chosen size, the scramble family also
  // one short where the format allows it (#2569: 11 à 4 → 4/4/3), and stays
  // under the player cap; `randomDrawTeamCount` owns that rule.
  // It reads the size at click time because `handleTeamSizeChange` keeps the
  // selection (and every team that still fits the grid, #2079): 9 players
  // picked at 4 per team can never be dealt (3/3/3 has no full team).
  const teamSizesAllowed = allowedTeamSizes(gameMode, teamSize, effectiveShambleCount);
  // #3097: the formats and the sizes live in `teamsScreenRules.ts`, where the
  // app's team screen reads them too, so «Jevne lag» deals the same teams.
  const dealFormat = {
    isMatchplay,
    requiresTeams,
    isBestBall,
    isParStableford,
    isPatsome,
    isTeamMatchplay,
    isTexas,
    isAmbrose,
    isFlorida,
    isShamble,
    teamSize,
  };
  const canDrawRandomTeams =
    randomDrawSizes(dealFormat, selectedPlayerIds.length, teamSizesAllowed) !== null;

  function drawRandomTeams() {
    if (!canDrawRandomTeams) return;
    const shuffled = cryptoShuffle(selectedPlayerIds);
    const split = splitIntoTeams(shuffled.length, teamSize, teamSizesAllowed) ?? [];
    const nextTeams: Record<string, number> = {};
    const nextFlights: Record<string, number> = {};
    let i = 0;
    split.forEach((size, index) => {
      const team = index + 1;
      for (let seat = 0; seat < size; seat++, i++) {
        nextTeams[shuffled[i]] = team;
        // Only best ball reads these flights; the other modes publish flight = team.
        nextFlights[shuffled[i]] = teamDefaultFlight(team);
      }
    });
    setTeamByPlayer(nextTeams);
    setFlightByPlayer(nextFlights);
  }

  function clearTeams() {
    setTeamByPlayer({});
    setFlightByPlayer({});
  }

  // «Jevne lag» (#2478): the same formats as the draw, plus patsome and team
  // matchplay, dealt by handicap index (`balancedTeams`). An invitee who has
  // not finished the profile carries the 54.0 default, not a real index, so
  // the deal places them last and the numbers leave them out.
  const balancePlayers = useMemo<BalancePlayer[]>(
    () =>
      selectedPlayerIds.map((pid) => {
        const p = allPlayers.find((x) => x.id === pid);
        return {
          id: pid,
          name: p?.name ?? p?.email ?? '',
          hcpIndex: p && !p.pending ? p.hcp_index : null,
        };
      }),
    [selectedPlayerIds, allPlayers],
  );
  // The team sizes the deal fills: the draw's split for the six draw formats,
  // pairs for patsome, and two sides of two for team matchplay. `null` while
  // the count does not split, so the button and the deal agree.
  const balanceSizes = balanceTeamSizes(dealFormat, selectedPlayerIds.length, teamSizesAllowed);
  const canDrawBalancedTeams =
    balanceSizes !== null && balancePlayers.some((p) => p.hcpIndex !== null);
  // At most 40 players: cheap enough to deal on every render.
  const balancedLayout =
    canDrawBalancedTeams && balanceSizes ? balancedTeams(balancePlayers, balanceSizes) : null;
  // The line under the buttons explains the deal only while the teams are what
  // it gave; a move or a swap turns it off, without any extra state.
  const isBalancedLayout =
    balancedLayout !== null &&
    selectedPlayerIds.every((pid) => teamByPlayer[pid] === balancedLayout.teamOf[pid]);
  // Sum or average per team and the spread, for whatever the layout is now.
  const teamHcp = useMemo(
    () => teamHcpValues(teamByPlayer, balancePlayers),
    [teamByPlayer, balancePlayers],
  );

  function drawBalancedTeams() {
    if (!balancedLayout) return;
    const nextFlights: Record<string, number> = {};
    for (const [pid, team] of Object.entries(balancedLayout.teamOf)) {
      // As in `drawRandomTeams`: only best ball reads these; the rest publish
      // flight = team.
      nextFlights[pid] = teamDefaultFlight(team);
    }
    setTeamByPlayer(balancedLayout.teamOf);
    setFlightByPlayer(nextFlights);
  }

  /**
   * Tilordner en spiller til et lag-slot. `slotIndex` er den positionelle
   * indexen i `playersByTeam[team]` — best-ball og par-stableford bruker
   * 0 eller 1 (2 plasser per lag), Texas scramble bruker 0..teamSize-1
   * (2 eller 4 plasser per lag).
   */
  function assignPlayerToSlot(
    team: number,
    slotIndex: number,
    playerId: string,
  ) {
    setTeamByPlayer((prev) => {
      const next: Record<string, number> = { ...prev };
      // Free up the current slot occupant (if any) on this team.
      const currentInSlot = playersByTeam[team][slotIndex];
      if (currentInSlot) {
        delete next[currentInSlot];
      }
      if (playerId) {
        // If the chosen player is already on another team, move them out first.
        const prevTeam = prev[playerId];
        if (prevTeam !== undefined && prevTeam !== team) {
          // Already handled because we set next[playerId] below — overwrite wins.
        }
        next[playerId] = team;
      }
      return next;
    });
    setFlightByPlayer((prev) => {
      // Whenever a slot changes, reset the flight for the new occupant to the
      // team default — admin can still tweak per player below.
      const next = { ...prev };
      if (playerId) {
        next[playerId] = teamDefaultFlight(team);
      }
      return next;
    });
  }

  /**
   * #2456: two players trade teams (a tap on a player, then on a player on
   * another team). One `setTeamByPlayer` update: two `assignPlayerToSlot` calls
   * in the same handler would read the same stale `playersByTeam`, and the
   * second would delete the player the first moved. The flights reset to the
   * new team's default, as `assignPlayerToSlot` does.
   */
  function swapPlayerTeams(a: string, b: string) {
    const teamA = teamByPlayer[a];
    const teamB = teamByPlayer[b];
    if (teamA === undefined || teamB === undefined) return;
    setTeamByPlayer((prev) => ({ ...prev, [a]: teamB, [b]: teamA }));
    setFlightByPlayer((prev) => ({
      ...prev,
      [a]: teamDefaultFlight(teamB),
      [b]: teamDefaultFlight(teamA),
    }));
  }

  function setFlightForPlayer(playerId: string, flight: number) {
    setFlightByPlayer((prev) => ({ ...prev, [playerId]: flight }));
  }

  /**
   * Matchplay: tilordne en spiller til side 1 eller 2 (lagrer i `teamByPlayer`
   * siden payloaden bruker team_number-feltet for side-tilordning). Hvis
   * spilleren allerede står på den ANDRE siden flyttes hen automatisk. Hvis
   * den nye siden allerede har en spiller, bytter de plass (idiomatic swap)
   * — gir en mer forgivende UX enn å nekte byttet.
   *
   * playerId === '' = «Tom plass»-valg fra dropdown; fjerner kun gjeldende
   * okkupant uten å sette en ny.
   */
  function assignPlayerToSide(side: 1 | 2, playerId: string) {
    setTeamByPlayer((prev) => {
      const next: Record<string, number> = { ...prev };
      // Frigjør den siden vi tilordner til (hvis okkupert).
      const currentOnThisSide = selectedPlayerIds.find(
        (pid) => prev[pid] === side,
      );
      if (playerId === '') {
        // «Tom plass» — kun fjern okkupanten.
        if (currentOnThisSide) delete next[currentOnThisSide];
        return next;
      }
      // Spilleren kommer kanskje fra den andre siden — sjekk om de skal byttes.
      const otherSide: 1 | 2 = side === 1 ? 2 : 1;
      const prevSideOfChosen = prev[playerId];
      if (prevSideOfChosen === otherSide && currentOnThisSide) {
        // Swap: spilleren på den andre siden flytter hit, og den vi
        // erstattet flytter dit. Bevarer at begge står på hver sin side
        // uten at admin må klikke seg gjennom et mellomsteg.
        next[currentOnThisSide] = otherSide;
        next[playerId] = side;
      } else {
        if (currentOnThisSide && currentOnThisSide !== playerId) {
          delete next[currentOnThisSide];
        }
        next[playerId] = side;
      }
      return next;
    });
    // Flight = team_number for matchplay (samme mønster som par-stableford).
    setFlightByPlayer((prev) => {
      const next = { ...prev };
      if (playerId !== '') {
        next[playerId] = side;
      }
      return next;
    });
  }

  // The serialized payload sent to the server action. Holder seg mode-aware:
  // - team-spillmodi (teamSize ≥ 2): inkluderer kun spillere som har en
  //   team-tilordning, ordnet stabilt etter lag for deterministisk
  //   `player_${i}_*`-skjema. Drafts round-tripper partial rosters; publish-
  //   knappen er separat gated av `canPublish`.
  //   - best-ball: flight kan endres per spiller (FLIGHT-seksjonen viser
  //     dropdown), falles tilbake til teamDefaultFlight ved manglende verdi
  //   - par-stableford: flight = team_number automatisk (par-stableford
  //     bruker ikke separate flighter; gamePayload-validatoren godtar både
  //     varianter, men vi setter flight = team eksplisitt for å matche
  //     mønstret i Phase 1-testene)
  // - matchplay (singles_matchplay): kun spillere som er tilordnet en side
  //   (team_number 1 eller 2), ordnet side-1-først så side-2 for
  //   deterministisk skjema. flight_number = team_number (samme mønster
  //   som par-stableford — matchplay-validatoren i `gamePayload.ts`
  //   krever begge satt sammen pga DB-CHECK `game_players_team_flight_consistency`).
  // - solo-modi (teamSize === 1, stableford ELLER solo_strokeplay):
  //   inkluderer ALLE selectedPlayerIds, ingen lag/flight-felter. Hidden-
  //   input-skjemaet bærer player_${i}_id alene — gamePayload.ts
  //   validatoren (`validateStableford` / `validateSoloStrokeplay`)
  //   leser opp til 40 spillere og ignorerer manglende team/flight-felt for
  //   begge solo-modusene.
  //
  // Wolf og Round Robin (#969): rotation-slots trekkes ved spillstart, ikke
  // ved publisering. Alle valgte spillere emitteres med team_number = null
  // og flight_number = null. Validator-en sjekker kun antall spillere når
  // lista er påkrevd ved publish (rosterOptionalAtPublish); start-guarden
  // trekker og skriver slots over den aktive rosteren.
  const orderedPayload = useMemo(() => {
    if (isWolf) {
      // Wolf (#969): emit slot-frie rader for alle valgte spillere.
      // Rotasjonen trekkes ved spillstart via assignRotationSlots.
      // Validator-en (`validateWolf`) håndhever 3-5-spillers-regelen
      // når lista er påkrevd ved publish; valgfri liste (selv-påmelding,
      // klubb-turnering) hopper over sjekken.
      return selectedPlayerIds.map((pid) => ({
        user_id: pid,
        team_number: null as number | null,
        flight_number: null as number | null,
      }));
    }
    if (isRoundRobin) {
      // Round Robin (#969): emit slot-frie rader for alle valgte spillere.
      // Lagene trekkes ved spillstart via assignRotationSlots.
      // Validator-en (`validateRoundRobin`) håndhever 4-spillers-regelen
      // når lista er påkrevd ved publish; valgfri liste (selv-påmelding,
      // klubb-turnering) hopper over sjekken.
      return selectedPlayerIds.map((pid) => ({
        user_id: pid,
        team_number: null as number | null,
        flight_number: null as number | null,
      }));
    }
    if (gameMode === 'mini_cup') {
      // #3199: plassene settes i appen. En redigering her sender dem tilbake som
      // de er. En spiller uten plass lagres uten, og starten deler ut de ledige.
      return selectedPlayerIds.map((pid) => ({
        user_id: pid,
        team_number: teamByPlayer[pid] ?? null,
        flight_number: null as number | null,
      }));
    }
    if (isMatchplay) {
      const rows: {
        user_id: string;
        team_number: number | null;
        flight_number: number | null;
      }[] = [];
      // Iterer side 1 først, så side 2 — gir deterministisk
      // player_0/player_1-rekkefølge uavhengig av selectedPlayerIds-order.
      // Spillere uten side-tilordning er ikke med her. De sendes som
      // `unassigned_player_id` (se `unassignedPlayerIds` under, #2210), og
      // publish-validering melder mangelen via missingForPublish.
      for (const side of [1, 2] as const) {
        for (const pid of selectedPlayerIds) {
          if (teamByPlayer[pid] === side) {
            rows.push({
              user_id: pid,
              team_number: side,
              flight_number: side,
            });
          }
        }
      }
      return rows;
    }
    if (!requiresTeams) {
      return selectedPlayerIds.map((pid) => ({
        user_id: pid,
        team_number: null as number | null,
        flight_number: null as number | null,
      }));
    }
    const rows: {
      user_id: string;
      team_number: number | null;
      flight_number: number | null;
    }[] = [];
    for (const team of teamNumbersOf(playersByTeam)) {
      for (const pid of playersByTeam[team]) {
        // #3097: one home with the app's payload (`publishedFlight`).
        const flight = publishedFlight(
          { isParStableford, isTexas, isAmbrose, isShamble, isPatsome, isTeamMatchplay },
          team,
          flightByPlayer[pid],
        );
        rows.push({
          user_id: pid,
          team_number: team,
          flight_number: flight,
        });
      }
    }
    return rows;
  }, [gameMode, isMatchplay, isWolf, isRoundRobin, requiresTeams, selectedPlayerIds, playersByTeam, teamByPlayer, flightByPlayer, isParStableford, isTexas, isAmbrose, isShamble, isPatsome, isTeamMatchplay]);

  // #2210: selected players the payload leaves out — no team in a team
  // format, no side in matchplay (in practice; wolf, round robin and the solo
  // formats emit everyone). The form sends them as `unassigned_player_id` so
  // the server keeps them on the roster with null team/flight. Before this, a
  // save of an open team game deleted everyone who had signed up without a
  // team yet.
  const unassignedPlayerIds = useMemo(() => {
    const inPayload = new Set(orderedPayload.map((row) => row.user_id));
    return selectedPlayerIds.filter((pid) => !inPayload.has(pid));
  }, [orderedPayload, selectedPlayerIds]);

  // #2451: start times per flight for a standalone round in a format that can
  // go out in more than one group, never a cup match or league round (the
  // server checks the stored links again). The groups are read from the rows
  // the form sends (`orderedPayload`), through the shared rule, so step 4 shows
  // what the players will see. Without a tee-off yet («Nå» or none) the groups
  // keep their offsets and have no clock time.
  const startTimesAllowed =
    !initialValues?.tee_interval_linked &&
    startTimesAllowedFor(gameMode, { tournamentId: initialValues?.tournament_id });
  const teeIntervalForSave = startTimesAllowed ? teeIntervalMinutes : null;
  const startGroups = useMemo(() => {
    if (!startTimesAllowed) return [];
    const teeOffIso = teeOffNow ? null : zonedTeeOffIso(scheduledTeeOffAt, teeOffZone);
    return startGroupsOf({
      game_mode: gameMode,
      team_size: teamSize,
      scheduled_tee_off_at: teeOffIso,
      tee_interval_minutes: teeIntervalMinutes,
      players: orderedPayload.map((row) => ({ ...row, withdrawn_at: null })),
    });
  }, [startTimesAllowed, teeOffNow, scheduledTeeOffAt, teeOffZone, gameMode, teamSize, teeIntervalMinutes, orderedPayload]);

  const flightsComplete =
    teamsComplete &&
    selectedPlayerIds.every(
      (pid) =>
        Number.isInteger(flightByPlayer[pid]) &&
        flightByPlayer[pid] >= 1 &&
        flightByPlayer[pid] <= MAX_TEAM_NUMBER,
    );

  const allowanceValid =
    Number.isInteger(hcpAllowance) && hcpAllowance >= 0 && hcpAllowance <= 100;

  // Par-stableford-validitet: minst 1 lag (2 spillere), partall antall
  // spillere, alle valgte spillere har team_number satt, og hvert ikke-tomt
  // lag har EKSAKT 2 spillere. Speiler `validateStablefordTeam` i
  // `lib/games/gamePayload.ts`. Flight-fordeling deles ikke ut separat —
  // flight settes automatisk til team_number (gjenbruker `teamDefaultFlight`
  // er overflødig her siden par-stableford uansett mapper flight = team
  // ved payload-bygging).
  // flexTeamsBalanced + flexTeamsHasAtLeastOneTeam (definert over) er identisk
  // logikk — deles mellom best-ball og par-stableford.
  const parStablefordPlayersValid =
    selectedPlayerIds.length >= 2 &&
    pairCountSplits &&
    selectedPlayerIds.every((pid) => teamByPlayer[pid] !== undefined) &&
    flexTeamsBalanced &&
    flexTeamsHasAtLeastOneTeam;

  // Texas-validitet: hvert ikke-tomt lag må ha teamSize spillere (2, 3 eller
  // 4), eller én mindre der formatet har den størrelsen (#2569: 4/4/3), alle
  // valgte spillere må ha team_number satt, og minst ett lag må være fullt.
  // Speiler `validateTexasScramble` i `lib/games/gamePayload.ts`.
  // Taket eies av `lib/games/teamFormatLimits.ts` (#2009, #2148): opptil 40
  // spillere — 20 par, 13 lag à 3 eller 10 lag à 4.
  // Prosenten kan være fraksjonell (#2009): feltet tar imot prosent av snittet
  // og lagrer prosent av summen, så 80 på et 3-mannslag blir 26,67 her. Taket
  // er 100 % av snittet (`isValidTeamHandicapSumPct`, #2566).
  const {
    handicapPctValid: texasHandicapPctValid,
    playersValid: texasPlayersValid,
  } = validateTeamSizeFormat({
    mode: 'texas_scramble',
    playersByTeam,
    selectedPlayerIds,
    teamByPlayer,
    teamSize,
    handicapPct: texasHandicapPct,
    requireIntegerPct: false,
  });

  // Ambrose-validitet (#284): speiler Texas-validitets-reglene — fraksjonell
  // prosent (12,5 % for 4-mannslag er default) innenfor 0–100 % av snittet,
  // samme grense som `validateAmbrose` i gamePayload.ts (#2566).
  const {
    handicapPctValid: ambroseHandicapPctValid,
    playersValid: ambrosePlayersValid,
  } = validateTeamSizeFormat({
    mode: 'ambrose',
    playersByTeam,
    selectedPlayerIds,
    teamByPlayer,
    teamSize,
    handicapPct: ambroseHandicapPct,
    requireIntegerPct: false,
  });

  // Shamble-validitet: hvert ikke-tomt lag må ha teamSize spillere (3 eller
  // 4), à 4 også lag på 3 (#2569; Champagne: minst «N beste» på hvert lag),
  // alle valgte spillere må ha team_number satt, og minst ett lag må være
  // fullt. Speiler `validateShamble` i `lib/games/gamePayload.ts`.
  // Ingen handicap-pct-sjekk (shamble bruker full course handicap per spiller).
  const {
    playersValid: shamblePlayersValid,
  } = validateTeamSizeFormat({
    mode: 'shamble',
    shambleCount: effectiveShambleCount,
    playersByTeam,
    selectedPlayerIds,
    teamByPlayer,
    teamSize,
    handicapPct: undefined,
    requireIntegerPct: false,
  });
  // #2569: går antallet opp i lag à teamSize, med lag på én mindre der
  // formatet har den størrelsen? Mangel-teksten og «Trekk tilfeldig» leser
  // samme regel (`allowedTeamSizes` + `splitIntoTeams`) som validatoren.
  const teamCountSplits =
    splitIntoTeams(selectedPlayerIds.length, teamSize, teamSizesAllowed) !== null;

  // Florida Scramble-validitet (#283): speiler Ambrose-validitets-reglene.
  // Fraksjonell prosent innenfor 0–100 % av snittet (#2566).
  const {
    handicapPctValid: floridaHandicapPctValid,
    playersValid: floridaPlayersValid,
  } = validateTeamSizeFormat({
    mode: 'florida_scramble',
    playersByTeam,
    selectedPlayerIds,
    teamByPlayer,
    teamSize,
    handicapPct: floridaHandicapPct,
    requireIntegerPct: false,
  });

  // Matchplay-validitet: nøyaktig 2 spillere, én på side 1 og én på side 2.
  // Speiler `validateSinglesMatchplay` i `lib/games/gamePayload.ts` —
  // for-mange-feilen meldes separat fra for-få i missingForPublish-stien
  // slik at admin får tydeligere copy.
  const matchplaySide1Count = selectedPlayerIds.filter(
    (pid) => teamByPlayer[pid] === 1,
  ).length;
  const matchplaySide2Count = selectedPlayerIds.filter(
    (pid) => teamByPlayer[pid] === 2,
  ).length;
  const matchplayPlayersValid =
    selectedPlayerIds.length === 2 &&
    matchplaySide1Count === 1 &&
    matchplaySide2Count === 1;

  // Formatene med fast spillertall (#2222): grensen har ett hjem,
  // `START_COUNT_RANGES`. Validiteten og mangel-teksten står i `stepFourPlayers`
  // (#3097); Nines eksporteres av hooken.
  const playerCount = selectedPlayerIds.length;
  const ninesPlayersValid = isNines && fitsStartCount('nines', playerCount);

  // Patsome-validitet: minst 4 spillere, partall antall, alle har lag-
  // tilordning, hvert ikke-tomt lag har eksakt 2 spillere. Speiler
  // `validatePatsome` i gamePayload.ts.
  const patsomeTeamsBalanced = flexTeamsBalanced;
  const patsomeHasAtLeastOneTeam = flexTeamsHasAtLeastOneTeam;
  const patsomePlayersValid =
    isPatsome &&
    selectedPlayerIds.length >= 4 &&
    pairCountSplits &&
    selectedPlayerIds.every((pid) => teamByPlayer[pid] !== undefined) &&
    patsomeTeamsBalanced &&
    patsomeHasAtLeastOneTeam;

  // Lag-matchplay-validitet: eksakt 4 spillere, alle tilordnet, fordelt 2+2
  // på side 1 og side 2 (team_number 1/2). Ingen andre lag kan ha spillere
  // (grid-en viser dem ikke, men vi sjekker eksplisitt mot zombie-state). Speiler
  // `validateFourball/Foursomes/...Matchplay` i gamePayload.ts (eksakt 4,
  // 2 per side). Allowance-pct dekkes av validatoren, ikke her.
  const teamMatchplayPlayersValid =
    isTeamMatchplay &&
    selectedPlayerIds.length === 4 &&
    selectedPlayerIds.every((pid) => teamByPlayer[pid] !== undefined) &&
    playersByTeam[1].length === 2 &&
    playersByTeam[2].length === 2 &&
    teamNumbers.every((t) => t <= 2 || playersByTeam[t].length === 0);

  // Modus-spesifikk publish-validitet. Reglene speiler
  // `lib/games/gamePayload.ts` slik at klient og server forteller samme
  // historie til admin når noe mangler:
  // - solo (stableford team_size=1 ELLER solo_strokeplay): minst 1
  //   spiller, ingen lag/flight
  // - best-ball-netto: partall 2–40 spillere, hvert ikke-tomt lag à 2 +
  //   flight-fordeling per spiller (#374, #2148)
  // - par-stableford (team_size=2): partall 2–40 spillere, hvert ikke-tomt lag
  //   à 2, ingen separat flight-validering (flight = team automatisk)
  // - matchplay (singles_matchplay): nøyaktig 2 spillere, én på hver side
  // #3097: the roster part lives in `lib/wizard/stepFourPlayers.ts`, where the
  // app's step 4 reads it too. The scramble family's percent is a config value
  // on top, as before.
  const stepFour = stepFourPlayers({
    gameMode,
    teamSize,
    shambleCount: effectiveShambleCount,
    selectedPlayerIds,
    teamByPlayer,
    flightByPlayer,
  });
  const playersValidForMode =
    stepFour.valid &&
    (isTexas
      ? texasHandicapPctValid
      : isAmbrose
        ? ambroseHandicapPctValid
        : isFlorida
          ? floridaHandicapPctValid
          : true);

  // Round Robin allowance-validitet: 0..100.
  const roundRobinAllowancePctValid =
    Number.isInteger(roundRobinAllowancePct) &&
    roundRobinAllowancePct >= 0 &&
    roundRobinAllowancePct <= 100;

  // Publishing requires every section to be valid AND a tee-off time. Drafts
  // skip these gates entirely (they only need a name).
  //
  // For scramble-familien (Texas, Ambrose, Florida) erstattes `allowanceValid`
  // av `teamHandicapPctValid` siden hcp_allowance_pct ikke gjelder der —
  // lag-handicap-prosenten lever i `mode_config.team_handicap_pct`. Den gater
  // for seg, utenfor `(playersStepOptional || playersValidForMode)`: taket er
  // en konfig-verdi, ikke en spillerliste-sjekk, og skal stoppe publisering
  // også når lista er valgfri (#2566).
  // Round Robin har sitt eget `roundRobinAllowancePctValid`-felt og bruker
  // ikke games.hcp_allowance_pct; hopper over generisk allowanceValid-sjekk.
  // Når selv-påmelding er på (open / manual_approval), og i en klubb-
  // turnering med individuell påmelding (#2433), blir spillerlisten valgfri
  // ved publish — `playersStepOptional` speiler effective-mode-flippen i
  // `buildGameInsertPayload` (begge leser rosterOptionalAtPublish). Admin kan
  // publisere et tomt spill og la spillerne melde seg på selv.
  // Defensiv publish-backstop (#721): spillere med kategori tee-en ikke rater
  // bør aldri nå publisering takket være klem-ved-tee-bytte, men om pre-
  // eksisterende data eller en edge-case omgår UI-klemmet, stopper vi her.
  const playersWithUnratedCategory = selectedPlayerIds.filter(
    (pid) => !teeGenderAvailabilityFor(pid)[teeChoiceFor(pid)],
  );

  // #2441: en valgt spiller uten fullført profil stopper ikke publiseringen.
  // Sperren ligger ved start (startScheduledGameCore), der handicapet trengs.
  // Tallet styrer bare steg 5-linja («1 venter på profil»). Gjester teller
  // ALDRI: createGuestForWizard setter profile_completed_at og returnerer
  // pending=false. En id som ikke finnes i allPlayers teller ikke.
  const pendingProfileCount = selectedPlayerIds.filter(
    (pid) => allPlayers.find((p) => p.id === pid)?.pending === true,
  ).length;

  // #2570: only guests chosen → nobody can log in and enter scores, so the
  // round stops (guestOnlyRoster); the publish actions read the same rule
  // from the stored guest flag.
  // Editing a scheduled round publishes nothing, so the rule does not apply.
  const guestIds = new Set(allPlayers.filter((p) => p.isGuest === true).map((p) => p.id));
  const guestOnly = publishes
    ? guestOnlyRoster({
        playerIds: selectedPlayerIds,
        guestIds,
        inviteEmailCount: inviteEmails.length,
      })
    : 'none';
  // #3174: a team with only guests is said on «Klar?», and stops nothing.
  const guestGroups = publishes ? guestOnlyGroups({ gameMode, players: orderedPayload, guestIds }) : null;

  const teamHandicapPctValid = isTexas
    ? texasHandicapPctValid
    : isAmbrose
      ? ambroseHandicapPctValid
      : isFlorida
        ? floridaHandicapPctValid
        : true;

  const canPublish =
    clubChoiceValid &&
    courseId !== '' &&
    teeBoxId !== '' &&
    (playersLocked || playersStepOptional || playersValidForMode) &&
    teamHandicapPctValid &&
    (isRoundRobin
      ? roundRobinAllowancePctValid
      : !hcpAllowanceInPlay(gameMode, shambleScoring) || allowanceValid) &&
    !teeOffMissing &&
    !teeOffInPast &&
    (playersLocked || playersWithUnratedCategory.length === 0) &&
    guestOnly !== 'block';

  // Human-readable list of what's still missing for a publish. Mode-aware:
  // best-ball-stien krever et partall spillere + lag-/flight-fordeling,
  // par-stableford-stien forventer partall-spillere balansert på lag à 2,
  // matchplay-stien krever nøyaktig 2 spillere fordelt 1+1 på sidene,
  // og solo-stien melder bare manglende spiller(e). Rekkefølgen speiler
  // form-seksjonene så meldingen scanner top-to-bottom.
  const missingForPublish: string[] = [];
  // #1065: parallell kode-liste — ALLTID samme lengde/rekkefølge som
  // missingForPublish (garantert av pushMissing-helperen; push aldri direkte).
  // Konsumenter klassifiserer mangel-punkter via kodene, aldri via oversatt
  // display-tekst (tekst-matching brakk i engelsk locale).
  const missingForPublishCodes: MissingForPublishCode[] = [];
  const pushMissing = (code: MissingForPublishCode, message: string) => {
    missingForPublish.push(message);
    missingForPublishCodes.push(code);
  };
  // #2439: klubben velges på steg 2, så den står før bane.
  if (!clubChoiceValid) pushMissing('club', tMissing('club'));
  if (courseId === '') pushMissing('course', tMissing('course'));
  if (teeBoxId === '') pushMissing('tee_box', tMissing('teeBox'));
  if (teeOffMissing) pushMissing('tee_off', tMissing('teeOffTime'));
  // A past tee-off is invalid, not "missing", so it does NOT go in missingForPublish
  // (would read "Mangler: tee-off-tid i fortiden"). canPublish already excludes it via
  // `!teeOffInPast`, and BasicsSection shows the inline error at the field (#928).
  // #721: backstop — kategori uten tee-rating bør aldri nå hit takket være
  // klem-ved-tee-bytte, men pre-eksisterende edit-data kan ha ugyldig tilstand.
  if (!playersLocked && playersWithUnratedCategory.length > 0)
    pushMissing('players', tMissing('categoryMissingRating'));
  // Når selv-påmelding er på, eller i en klubb-turnering med individuell
  // påmelding (#2433), er spillerlisten valgfri ved publish; vi
  // hopper over per-modus completeness-meldingene helt. Lag-handicap- og
  // hcp_allowance-sjekkene etter kjeden gjelder fortsatt fordi de er
  // konfig-verdier, ikke spiller-liste-valideringer (#2566).
  if (!playersLocked && !playersStepOptional) {
    // #3097: the format's player items come from `stepFourPlayers` (one home
    // with the app). Round Robin's own percent stays here.
    if (stepFour.missing) {
      const m = stepFour.missing;
      pushMissing('players', 'values' in m ? tMissing(m.key, m.values) : tMissing(m.key));
    }
    if (isRoundRobin && !roundRobinAllowancePctValid) {
      pushMissing('allowance', tMissing('rrHandicap'));
    }
  }
  // #2570: after the format's own player messages, so step 4's hint still
  // names those first.
  if (guestOnly === 'block') pushMissing('players', tMissing('accountPlayer'));
  // Lag-handicapet i scramble-familien kommer rett etter spillerne, uansett
  // `playersStepOptional` (#2566).
  if (!teamHandicapPctValid) pushMissing('allowance', tMissing('teamHandicapPct'));
  // hcp_allowance_pct gjelder bare formatene som bruker den generelle
  // prosenten (#2210, `usesGameHcpAllowance`). De andre har sin egen
  // scoring-konfig i mode_config, og feltet er skjult for dem — så admin ikke
  // får mismatch mellom UI-skjult-felt og publish-feilmelding. #2570: brutto
  // shamble skjuler feltet også (`hcpAllowanceInPlay`).
  if (hcpAllowanceInPlay(gameMode, shambleScoring) && !allowanceValid)
    pushMissing('allowance', tMissing('invalidAllowance'));

  // #2479: the team cards with name fields show (the same rule as the screen).
  const teamsPartShown = teamsAssignmentParts({
    isMatchplay, requiresTeams, isBestBall, isParStableford, isPatsome, isTeamMatchplay,
    isTexas, isAmbrose, isFlorida, isShamble, teamSize, selectedPlayerIds, teamsComplete,
  }).teams;

  return {
    // Raw state
    name,
    setName,
    // #1999: flagget og maskin-inngangen hører sammen med verdien.
    nameTouched,
    applySuggestedName,
    courseId,
    setCourseId,
    teeBoxId,
    setTeeBoxId,
    playerGenders,
    setPlayerGenders,
    // #3105
    playerTeeBoxes,
    setPlayerTeeBox,
    scheduledTeeOffAt,
    setScheduledTeeOffAt,
    // #3099
    teeOffZone,
    teeOffZoneSource,
    // #2463
    teeOffNow,
    setTeeOffNow,
    allowTeeOffNow,
    // #2479
    teamNames,
    setTeamName,
    teamNamesAllowed,
    isCupMatch,
    // The names are posted only while the team cards with fields show, so a
    // name from a team format never follows a switch to singles or solo.
    teamNamesInPlay: teamNamesAllowed && teamsPartShown,
    // #2451
    teeIntervalMinutes,
    setTeeIntervalMinutes,
    teeIntervalForSave,
    startGroups,
    startType,
    setStartType,
    // #3198
    holeChoice,
    setHoleChoice: chooseHoles,
    holeRule,
    holeRange,
    holeChoiceOffered,
    holeChoiceShown,
    holesLabelKey,
    nineHoles,
    playerSearch,
    setPlayerSearch,
    inviteEmails,
    addInviteEmail,
    removeInviteEmail,
    selectedPlayerIds,
    teamByPlayer,
    flightByPlayer,
    hcpAllowance,
    setHcpAllowance,
    texasHandicapPct,
    setTexasHandicapPct,
    ambroseHandicapPct,
    setAmbroseHandicapPct,
    floridaHandicapPct,
    setFloridaHandicapPct,
    teamHandicapRule,
    setTeamHandicapRule,
    fourballAllowancePct,
    setFourballAllowancePct,
    foursomesAllowancePct,
    setFoursomesAllowancePct,
    greensomeAllowancePct,
    setGreensomeAllowancePct,
    chapmanAllowancePct,
    setChapmanAllowancePct,
    gruesomeAllowancePct,
    setGruesomeAllowancePct,
    roundRobinAllowancePct,
    setRoundRobinAllowancePct,
    wolfScoring,
    setWolfScoring,
    // #937: pengeoppgjør for veddemålsformater.
    krPerUnit,
    setKrPerUnit,
    // #1049: startkontingent + betalingsmåte (gjelder alle formater).
    entryFeeKr,
    setEntryFeeKr,
    paymentLink,
    setPaymentLink,
    // #2482: «Plasser og frist».
    registrationCap,
    setRegistrationCap,
    signupDeadline,
    signupDeadlineBlocked,
    setSignupDeadline,
    waitlistEnabled,
    setWaitlistEnabled,
    // The cap the form posts: clamped to the format chosen now, none on
    // matchplay (U11), so a format picked after the cap never fails the save.
    registrationCapForSave: capInBounds(
      registrationCap,
      organizerCapBounds(gameMode, { team_size: teamSize }),
    ),
    // #1051: premiebord-utkast + per-slott-setter.
    prizeDraft,
    setPrizeField,
    // Hvilke formater som spiller om penger, og i hvilken enhet, har ett hjem
    // i lib/scoring/settlement.ts (#2221) — samme regel som resultattavla.
    isWagerFormat: settlementUnitKeyFor(gameMode) !== null,
    wagerUnitKey: settlementUnitKeyFor(gameMode) ?? 'poeng',
    nassauScoring,
    setNassauScoring,
    skinsScoring,
    setSkinsScoring,
    ninesVariant,
    setNinesVariant,
    // #3199: no control on the web, so the game's own values or nothing.
    miniCupPairing: initialValues?.mini_cup_pairing,
    miniCupTie: initialValues?.mini_cup_tie,
    ninesScoring,
    setNinesScoring,
    aceyDeuceyScoring,
    setAceyDeuceyScoring,
    shambleVariant,
    setShambleVariant,
    shambleCount,
    setShambleCount,
    shambleScoring,
    setShambleScoring,
    minTeeShots,
    setMinTeeShots,
    patsomeScoring,
    setPatsomeScoring,
    patsomeFourballAllowancePct,
    setPatsomeFourballAllowancePct,
    requirePeerApproval,
    setRequirePeerApproval,
    // #2460
    repeatWeekly,
    setRepeatWeekly,
    repeatWeeklyAllowed,
    // #2450
    eveningReminder,
    setEveningReminder,
    eveningReminderAllowed,
    sideEnabled,
    switchSideTournament,
    sideTournamentCounts,
    sideNeedsContest,
    sideRange,
    sideLdCount,
    sideLdRaised,
    setSideLdCount,
    sideCtpCount,
    setSideCtpCount,
    sideLdHoles,
    setSideLdHole,
    sideCtpHoles,
    setSideCtpHole,
    sideTournamentSupported,
    gameMode,
    teamSize,
    formatChosen,
    intent,
    setIntent,
    expectedPlayerCount,
    setExpectedPlayerCount,
    registrationMode,
    setRegistrationMode,
    registrationType,
    setRegistrationType,
    // #369: venn-skip-gate — kun relevant for manual_approval
    letFriendsSkipGate,
    setLetFriendsSkipGate,
    registrationModeSupportsTeams,
    playersStepOptional,
    // #442: klubb-tilknytning for create-flyten
    groupId,
    setGroupId,
    // #2439: false for en klubb-turnering uten gyldig klubb
    clubChoiceValid,
    // #643: true når et klubb-spill — veiviseren skjuler påmeldings-modus-valget
    isClubScoped,
    // #1400: synlighets-valget som controlled state — se kommentaren ved
    // useState-en over.
    scoreVisibility,
    setScoreVisibility,
    // Lock flags surfaced for components that render disabled controls
    // (score_visibility-radios, Side-Tournament-fieldset). The `initial*`
    // values have no external consumer since #1660 removed BasicsSection's
    // uncontrolled copy — kept on the return type for symmetry with the seeds.
    initialScoreVisibility,
    lockScoreVisibility,
    initialLdCount,
    initialCtpCount,
    lockSideTournament,
    lockGameMode,
    // Derived flags
    requiresTeams,
    isSolo,
    isBestBall,
    isParStableford,
    isMatchplay,
    isTexas,
    isAmbrose,
    isFlorida,
    isWolf,
    isNassau,
    isSkins,
    isBingoBangoBongo,
    isNines,
    isRoundRobin,
    isAceyDeucey,
    isShamble,
    isPatsome,
    isTeamMatchplay,
    hasTeeOff,
    teeOffInPast,
    // Memoiserte derivasjoner
    selectedCourse,
    // #1009: sammenslått spillerliste (pre-fetchede + økt-gjester). Seksjonene
    // skal bruke denne — ikke rå `players`-prop — til chips/lag-oppslag.
    allPlayers,
    pickerPlayers,
    extraPlayers,
    filteredPlayers,
    availableTees,
    // #3105: the round's tee, for the player tee chips.
    selectedTeeBox,
    teeGenderAvailability,
    teeChoiceFor,
    // #3105
    playerTeeFor,
    teeGenderAvailabilityFor,
    playersByTeam,
    teamsComplete,
    flightsComplete,
    orderedPayload,
    unassignedPlayerIds,
    // Validitets-flags
    allowanceValid,
    texasHandicapPctValid,
    ambroseHandicapPctValid,
    floridaHandicapPctValid,
    parStablefordPlayersValid,
    texasPlayersValid,
    ambrosePlayersValid,
    floridaPlayersValid,
    shamblePlayersValid,
    matchplayPlayersValid,
    ninesPlayersValid,
    patsomePlayersValid,
    teamMatchplayPlayersValid,
    playersValidForMode,
    canPublish,
    guestOnly,
    guestGroups,
    pendingProfileCount,
    missingForPublish,
    missingForPublishCodes,
    // Handlers
    togglePlayer,
    addGuestPlayer,
    handleModeChange,
    handleTeamSizeChange,
    canDrawRandomTeams,
    teamCountSplits,
    pairCountSplits,
    teamSizesAllowed,
    drawRandomTeams,
    canDrawBalancedTeams,
    drawBalancedTeams,
    isBalancedLayout,
    teamHcp,
    clearTeams,
    assignPlayerToSlot,
    assignPlayerToSide,
    swapPlayerTeams,
    setFlightForPlayer,
    // Default-flight per lag (to par per flight). Eksponeres
    // slik at FlightsSection (inne i TeamsAssignmentSection) kan vise samme
    // fallback som payload-bygging bruker.
    teamDefaultFlight,
  };
}

export type GameFormState = ReturnType<typeof useGameFormState>;
