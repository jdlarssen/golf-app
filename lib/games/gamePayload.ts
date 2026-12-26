// Shared helpers for parsing and validating the admin "create game" / "edit
// game" form payload. Used by both the new-game and edit-game server actions.
//
// Arkitektur (epic #41):
//   buildGameInsertPayload delegerer per modus. Felles base-parsing skjer
//   først (navn, course, tee, allowance, visibility), så slår
//   modeValidators[mode] inn med modus-spesifikk player-validering og
//   bygger mode_config-objektet som persisterer til games.mode_config.
//
// Bakoverkompatibilitet: form-feltet `game_mode` defaultes til
// 'best_ball' hvis det mangler — UI-velgeren introduseres først i
// fase 4. Eksisterende admin-flyt produserer derfor samme payload som før.

import { parseStartType, type StartType } from './startType';
import { HOLE_CHOICE_FIELD, holeRangeForSave, type HoleRule } from './holeChoice';
import {
  OSLO_ZONE,
  formatDateTimeLocalInZone,
  parseDateTimeLocalInZone,
  resolveTimeZone,
} from '@/lib/format/zoneTime';
import { organizerCapBounds } from '@/lib/wizard/fitsPlayerCount';
import { FULL_ROUND, type HoleRange } from '@/lib/scoring/holeSegment';
import type { GameMode, GameModeConfig } from '@/lib/scoring/modes/types';
import { hcpAllowanceInPlay } from './hcpAllowance';
import { isSignupClosed } from './signupClosed';
import { defaultMatchAllowancePct, defaultTeamHandicapPct, offersNgfWeighting } from './formatSetupDefaults';
import {
  MAX_TEAM_FORMAT_PLAYERS,
  MAX_TEAM_NUMBER,
  allowedTeamSizes,
  teamRosterBalance,
} from './teamFormatLimits';
import { isValidTeamHandicapSumPct } from './teamHandicapUnit';
import { MIN_TEE_SHOTS_FIELD, minTeeShotsFeasible, type MinTeeShots } from './teeShots';
import { hasStartGroups, isTeeInterval } from './flightTeeTimes';
import {
  buildTeamNamesPayload,
  normaliseTeamNameInput,
  validateTeamCardName,
  type TeamNames,
} from './teamNames';
import { FOUR_SEAT_PAIRINGS, isFourSeat, seatFourPlayers } from './fourSeats';
import { MINI_CUP_DEFAULT_TIE, MINI_CUP_TIE_RULES, buildMiniCupConfig } from './miniCup';
import { readMixedRoundConfig } from './mixedRound';
import { START_COUNT_RANGES, type StartCountMode } from './startPlayerCount';
import {
  gameModeSupportsTeams,
  isRegistrationMode,
  isRegistrationType,
  rosterOptionalAtPublish,
  type RegistrationMode,
  type RegistrationType,
} from './registration';
import {
  PRIZE_SLOTS,
  PRIZE_DESCRIPTION_MAX,
  PRIZE_SPONSOR_MAX,
  PRIZE_LOGO_PATH_MAX,
  prizeFieldName,
  prunePrizes,
  type GamePrize,
  type PrizeGameShape,
} from './prizes';

/**
 * Grace margin for the "no past tee-off" guard (#902). A tee-off up to this far
 * before "now" is still allowed — it absorbs the legit "create the game as the
 * round starts" flow plus form-submit latency and small client/server clock skew.
 */
export const TEE_OFF_PAST_GRACE_MS = 5 * 60 * 1000;

/**
 * True when the tee-off instant is more than {@link TEE_OFF_PAST_GRACE_MS} before
 * `nowMs` (#902). Instant-vs-instant comparison, so it is timezone-correct: the
 * Oslo wall-clock has already been resolved to a UTC ISO by
 * {@link parseOsloDateTimeLocal}. A malformed/empty ISO returns `false` —
 * required-ness and parse errors are handled upstream in the action.
 *
 * The server is the authoritative guard (the client `min` on the datetime-local
 * field is only a UX nudge and is not enforced across browsers).
 */
export function isTeeOffInPast(
  teeOffIso: string,
  nowMs: number = Date.now(),
): boolean {
  const t = new Date(teeOffIso).getTime();
  if (Number.isNaN(t)) return false;
  return t < nowMs - TEE_OFF_PAST_GRACE_MS;
}

/** What the save does with the form: keep a draft, publish it, or save a scheduled game. */
export type TeeOffSaveMode = 'draft' | 'publish' | 'update_scheduled';

export type TeeOffForSave =
  | { ok: true; iso: string | null }
  | { ok: false; error: 'tee_off_required' | 'tee_off_in_past' };

/**
 * The tee-off a save writes to `scheduled_tee_off_at`: the one home of the
 * rule for both server actions (create and edit, AGENTS.md trap #4).
 *
 * `raw` is the form's wall clock («YYYY-MM-DDTHH:mm») in `zone`, the round's
 * time zone (#3099: the device's zone for a new round, the stored one on an
 * edit), `now` whether the organiser chose «Nå» on step 3 (#2463, the hidden
 * `tee_off_now` field).
 *
 * - «Nå»: publishing sets the tee-off to `nowMs`, the moment the server
 *   publishes, so no time spent on the later steps can put it in the past. A
 *   draft keeps no tee-off, and a scheduled game is refused: the wizard only
 *   offers «Nå» before the game is published.
 * - A chosen time: required to publish or save a scheduled game, optional in
 *   a draft (empty or malformed → `null`). Publishing and saving a scheduled
 *   game refuse a time more than the grace before now (#902); a draft is not
 *   live and is checked again when it is published.
 */
export function resolveTeeOffForSave({
  raw,
  now,
  mode,
  zone,
  nowMs = Date.now(),
}: {
  raw: string;
  now: boolean;
  mode: TeeOffSaveMode;
  zone: string;
  nowMs?: number;
}): TeeOffForSave {
  if (now) {
    if (mode === 'publish') return { ok: true, iso: new Date(nowMs).toISOString() };
    if (mode === 'draft') return { ok: true, iso: null };
    return { ok: false, error: 'tee_off_required' };
  }
  const trimmed = raw.trim();
  let iso: string | null = null;
  if (trimmed) {
    try {
      iso = parseDateTimeLocalInZone(trimmed, zone);
    } catch {
      // A malformed value (DevTools, a browser with an unexpected format) is
      // «no tee-off»: an error when one is required, nothing in a draft.
      iso = null;
    }
  }
  if (mode === 'draft') return { ok: true, iso };
  if (iso === null) return { ok: false, error: 'tee_off_required' };
  if (isTeeOffInPast(iso, nowMs)) return { ok: false, error: 'tee_off_in_past' };
  return { ok: true, iso };
}

/**
 * The zone a new round is stored with (#3099): the device zone the wizard
 * posts in the hidden `timezone` field. Missing (no JavaScript), empty or not
 * a zone `Intl` and Postgres agree on → Oslo, the column's default. An edit
 * never reads it: a round keeps the zone it was made with.
 */
export function teeOffZoneFromForm(formData: FormData): string {
  return resolveTimeZone(formData.get('timezone'));
}

/**
 * Parse a 'YYYY-MM-DDTHH:mm' string (as emitted by <input type="datetime-local">)
 * as wall-clock time in Europe/Oslo and return the corresponding UTC ISO string.
 * The Oslo case of `parseDateTimeLocalInZone` (#3099); a round's own zone
 * goes through that one. Throws RangeError on malformed input.
 */
export function parseOsloDateTimeLocal(s: string): string {
  return parseDateTimeLocalInZone(s, OSLO_ZONE);
}

/**
 * Inverse of `parseOsloDateTimeLocal`: format a UTC ISO timestamp as a
 * `YYYY-MM-DDTHH:mm` wall-clock string in Europe/Oslo, suitable as the
 * `defaultValue` of an `<input type="datetime-local">`. Round-trips with
 * `parseOsloDateTimeLocal` for any minute-aligned instant (parse∘format and
 * format∘parse are both the identity outside the ambiguous fall-back hour).
 *
 * Throws RangeError on an unparseable ISO string.
 */
export function formatOsloDateTimeLocal(iso: string): string {
  return formatDateTimeLocalInZone(iso, OSLO_ZONE);
}

export type GamePlayerInput = {
  user_id: string;
  /**
   * Nullable since 0030_game_modes: solo-modus (stableford) lar lag-tilordning
   * stå tom. Best-ball-modus krever 1..`MAX_TEAM_NUMBER` (20 par, #2148) og
   * håndheves av best-ball-validatoren før payloaden persisteres.
   */
  team_number: number | null;
  /**
   * Nullable av samme grunn som team_number. CHECK-constraint
   * `game_players_team_flight_consistency` garanterer at de er satt eller
   * null sammen, så validatorene må alltid sette/null begge sammen.
   */
  flight_number: number | null;
};

export type PayloadMode = 'draft' | 'publish';

export type GameValidationErrorCode =
  | 'name_required'
  | 'course_required'
  | 'tee_required'
  | 'bad_allowance'
  // #2580: «Hvem sitt utslag» — the minimum is not 3–6 or does not fit 18
  // holes for the team size (`minTeeShotsFeasible`). Draft too, like
  // bad_allowance.
  | 'bad_min_tee_shots'
  | 'duplicate_player'
  | 'bad_team'
  | 'bad_flight'
  | 'team_balance'
  // Mode-relaterte koder (innført med multi-mode-arkitektur, epic #41):
  // - mode_required: form mangler eller har ugyldig `game_mode`-verdi.
  // - unsupported_mode_size_combo: mode + team_size matcher ikke en aktiv
  //   kombinasjon (f.eks. par-stableford som ikke er implementert ennå).
  // - min_players_for_mode: publish krever flere spillere enn payloaden har
  //   for den valgte modusen (stableford: min 1, best-ball: minst én
  //   spiller; et lag med én spiller gir `team_balance`).
  // - mode_locked_after_publish: edit-flow forsøker å endre game_mode etter
  //   at spillet har forlatt 'draft'-state (scheduled/active/finished).
  | 'mode_required'
  | 'unsupported_mode_size_combo'
  | 'min_players_for_mode'
  | 'mode_locked_after_publish'
  // Matchplay-spesifikke koder (epic #45):
  // - too_many_players_for_mode: publish for singles_matchplay må ha EKSAKT
  //   2 spillere (én per side). Brukes for å skille "for mange" fra "for få"
  //   (min_players_for_mode) — gir tydeligere norsk feilmelding i admin-UI.
  | 'too_many_players_for_mode'
  // Self-påmeldings-koder (#199):
  // - bad_registration_mode: form sendte en verdi som ikke er en gyldig
  //   registration_mode-enum (invite_only / manual_approval / open).
  // - bad_registration_type: tilsvarende for registration_type (solo / team /
  //   both).
  // - team_registration_unsupported_mode: registration_type team/both valgt
  //   sammen med en game_mode som ikke har lag-konsept (stableford,
  //   singles_matchplay, solo_strokeplay). UI burde forhindre dette,
  //   men server-side gate beskytter mot DevTools-tampering.
  | 'bad_registration_mode'
  | 'bad_registration_type'
  | 'team_registration_unsupported_mode'
  // #2482: «Plasser og frist».
  // - bad_registration_cap: the organiser's cap outside `organizerCapBounds`.
  // - bad_signup_deadline: a deadline that is not a datetime.
  // - signup_deadline_after_tee_off: the deadline lies after the tee-off (U13).
  // - signup_deadline_passed: the deadline has gone out, so the signup would be
  //   closed from the start (#3199).
  // - registration_cap_below_held: «Rediger» set a cap below the seats already
  //   taken (U12); nobody is put off the list.
  | 'bad_registration_cap'
  | 'bad_signup_deadline'
  | 'signup_deadline_after_tee_off'
  | 'signup_deadline_passed'
  | 'registration_cap_below_held'
  // #2479: a team's name on a team card outside 3-40 characters.
  | 'team_name_too_short'
  | 'team_name_too_long'
  // #3199: a minicup sent with hidden standings. The players need to know who
  // plays the final when they stand on hole 10.
  | 'mini_cup_hidden_standings'
  | 'mini_cup_shotgun'
  // #3209: a round with new teams along the way. The setup is one this build does
  // not know, or the round was sent with a shotgun start: its parts go by hole
  // number, so it starts on hole 1.
  | 'mixed_round_setup_unreadable'
  | 'mixed_round_shotgun';

export type ParsedPayload = {
  name: string;
  course_id: string | null;
  tee_box_id: string | null;
  hcp_allowance_pct: number;
  require_peer_approval: boolean;
  /** 'live' = netto visible from hole 1. 'reveal' = netto hidden until status='finished'. */
  score_visibility: 'live' | 'reveal';
  /** #2258: first-tee or shotgun start («Shotgun-start» in the wizard). */
  start_type: StartType;
  /**
   * #3198: the holes the round counts («Hull» in the wizard). Written with
   * `holeColumns`, which gives all three columns.
   */
  hole_range: HoleRange;
  /** #1049: startkontingent i hele kr per spiller. 0 = ingen kontingent (feature av). */
  entry_fee_kr: number;
  /** #1049: Vipps-nr eller betalingslenke (fritekst). null når entry_fee_kr = 0 eller tomt. */
  payment_link: string | null;
  players: GamePlayerInput[];
  /**
   * Discriminator for spillmodus. Speilar `games.game_mode`-kolonnen
   * (innført i 0030_game_modes). Brukes av actions for å persisterte
   * raden riktig og av mode-router-en i lib/scoring/index.ts.
   */
  game_mode: GameMode;
  /**
   * Modus-spesifikk konfig som persisterer til `games.mode_config` (JSONB).
   * Diskrimineres på `kind` slik at konsumenter kan narrowe trygt på modusen.
   */
  mode_config: GameModeConfig;
  /**
   * Påmeldings-modus (#199). Defaulter til 'invite_only' for å speile dagens
   * flyt: admin inviterer eksplisitt, ingen selv-påmelding.
   */
  registration_mode: RegistrationMode;
  /**
   * Type påmelding (#199). Defaulter til 'solo' siden de fleste spillmodi
   * er individuelle; team/both krever at game_mode støtter lag.
   */
  registration_type: RegistrationType;
  /**
   * #369: «Slipp venner direkte inn». Kun persistert som true når
   * registration_mode = 'manual_approval'; force-false ellers.
   */
  let_friends_skip_gate: boolean;
  /**
   * #2460: «Gjenta hver uke». True only when the form posted `repeat_weekly=1`
   * AND the caller said the round may repeat (`opts.repeatAllowed`, from
   * `canRepeatWeekly`). Fail-closed: a caller that does not decide gets false.
   */
  repeat_weekly: boolean;
  /**
   * #2450: «Minn gjengen på runden». The form posts `evening_reminder=1` (on)
   * or an empty value (off). A form without the field gives true, the
   * column's default, so an older client never turns the reminder off.
   */
  evening_reminder: boolean;
  /**
   * #2451: minutes between two start groups (8, 10 or 12), or null when
   * everyone goes out at the tee-off. Set only when the caller says the round
   * may have start times (`opts.teeIntervalAllowed`: a standalone round, not a
   * cup match or league round) and the format can have more than one group
   * (`hasStartGroups`). The form posts it from step 4; an empty or unknown
   * value is null.
   */
  tee_interval_minutes: number | null;
  /**
   * #2482: the organiser's cap on self-registration, deadline (ISO) and
   * waiting list. null/null/false outside open and manual approval; no cap and
   * no list on matchplay (U11); the list only on open rounds with a cap.
   */
  registration_cap: number | null;
  signup_deadline: string | null;
  waitlist_enabled: boolean;
  /**
   * #2479: `games.team_names`, the named teams that have players on the
   * roster, as text keys (`buildTeamNamesPayload`). The form posts
   * `team_name_<N>`; an empty field is «Lag N» and is left out.
   */
  team_names: Record<string, string>;
  errorCode?: GameValidationErrorCode;
};

/** Felles base-felter parset fra FormData, før modus-spesifikk validering. */
type ParsedBase = Omit<
  ParsedPayload,
  | 'players'
  | 'hole_range'
  | 'game_mode'
  | 'mode_config'
  | 'registration_mode'
  | 'registration_type'
  | 'let_friends_skip_gate'
  | 'repeat_weekly'
  | 'evening_reminder'
  | 'tee_interval_minutes'
  | 'registration_cap'
  | 'signup_deadline'
  | 'waitlist_enabled'
  | 'team_names'
  | 'errorCode'
>;

/**
 * Resultat fra en modus-spesifikk validator. Suksess gir den ferdige
 * spillerlisten + mode_config; feil returnerer kun en feilkode.
 */
type ModeValidationResult =
  | { ok: true; players: GamePlayerInput[]; mode_config: GameModeConfig }
  | { ok: false; errorCode: GameValidationErrorCode };

/** Parser felles felter som er identiske mellom alle moduser. */
function parseBase(formData: FormData): ParsedBase {
  const name = String(formData.get('name') ?? '').trim();
  const rawCourse = String(formData.get('course_id') ?? '').trim();
  const rawTee = String(formData.get('tee_box_id') ?? '').trim();
  const rawAllowance = formData.get('hcp_allowance_pct');
  const parsedAllowance =
    rawAllowance === null || rawAllowance === ''
      ? 100
      : Number(rawAllowance);
  const hcp_allowance_pct = Number.isFinite(parsedAllowance)
    ? parsedAllowance
    : 100;
  const require_peer_approval =
    formData.get('require_peer_approval') === 'on';
  // Reveal-modus toggle. Invalid / missing values silently fall back to 'live'
  // (the safe default) so neither stale form state nor DevTools tampering can
  // produce a CHECK-constraint failure on the DB column.
  const rawVisibility = String(formData.get('score_visibility') ?? '').trim();
  const score_visibility: 'live' | 'reveal' =
    rawVisibility === 'reveal' ? 'reveal' : 'live';

  // #1049: startkontingent + betalingsmåte. payment_link tvinges til null når
  // det ikke er noen kontingent, så en stale lenke ikke lekker uten et beløp.
  const entry_fee_kr = parseEntryFeeKr(formData);
  const payment_link = parsePaymentLink(formData, entry_fee_kr);
  // #2258: anything but 'shotgun' is a first-tee start, so a stale or
  // tampered field never fails the CHECK.
  const start_type = parseStartType(formData.get('start_type'));

  return {
    name,
    course_id: rawCourse || null,
    tee_box_id: rawTee || null,
    hcp_allowance_pct,
    require_peer_approval,
    score_visibility,
    start_type,
    entry_fee_kr,
    payment_link,
  };
}

/** Øvre grense for deltakeravgiften i kroner; appens felt bruker den samme. */
export const MAX_ENTRY_FEE_KR = 100000;

/**
 * #1049: startkontingent i hele kr per spiller. Form-feltet `entry_fee_kr`.
 * Tomt/0/negativ/ugyldig → 0 (feature av). Klampes til ikke-negativt heltall
 * ≤ 100 000 (samme øvre grense som DB-CHECK, så tampering ikke bryter INSERT).
 */
function parseEntryFeeKr(formData: FormData): number {
  const raw = String(formData.get('entry_fee_kr') ?? '').trim();
  if (!raw) return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.floor(n), MAX_ENTRY_FEE_KR);
}

/**
 * #1049: Vipps-nummer eller betalingslenke (fritekst). Kun relevant når det
 * finnes en kontingent — returnerer null når `entryFeeKr <= 0` så en stale
 * lenke ikke persisteres uten et beløp. Trimmes og kappes til 200 tegn.
 * URL-vs-Vipps-nr-tolkningen skjer ved visning (PaymentInfo), ikke her.
 */
function parsePaymentLink(
  formData: FormData,
  entryFeeKr: number,
): string | null {
  if (entryFeeKr <= 0) return null;
  const raw = String(formData.get('payment_link') ?? '')
    .trim()
    .slice(0, 200);
  return raw || null;
}

/**
 * #1051: bygger premiebordet fra wizardens faste hidden inputs og beskjærer det
 * til gyldige slott for modusen + side-counts (`shape`). Tomt premie-felt =
 * slottet droppes; sponsor uten premie ignoreres; lengder klampes (så tampering
 * ikke kan bryte Zod/DB-CHECK). Pruning-regelen bor i prunePrizes (prizes.ts) —
 * ett hjem — så et format-bytte i edit aldri lar foreldreløse premier stå igjen.
 */
export function parsePrizesFromFormData(
  formData: FormData,
  shape: PrizeGameShape,
): GamePrize[] {
  const raw: GamePrize[] = [];
  for (const slot of PRIZE_SLOTS) {
    const description = String(
      formData.get(prizeFieldName(slot.key, 'desc')) ?? '',
    )
      .trim()
      .slice(0, PRIZE_DESCRIPTION_MAX);
    if (!description) continue; // tomt premie-felt = slottet lagres ikke
    const sponsor =
      String(formData.get(prizeFieldName(slot.key, 'sponsor')) ?? '')
        .trim()
        .slice(0, PRIZE_SPONSOR_MAX) || null;
    // #1052: en tuklet over-lang path droppes til null (ikke klampes — en
    // avkuttet path er en brukket bilde-URL); slottet selv overlever.
    const logoRaw = String(
      formData.get(prizeFieldName(slot.key, 'logo')) ?? '',
    ).trim();
    const sponsorLogoPath =
      logoRaw && logoRaw.length <= PRIZE_LOGO_PATH_MAX ? logoRaw : null;
    raw.push({
      category: slot.category,
      position: slot.position,
      description,
      sponsor,
      sponsorLogoPath,
    });
  }
  return prunePrizes(raw, shape);
}

/**
 * Leser `registration_mode` fra form-data. Defaulter til DB-default
 * 'invite_only' når feltet mangler (bevarer dagens flyt: ingen selv-
 * påmelding). Ugyldig verdi returnerer null så top-level kan flagge
 * `bad_registration_mode`.
 */
/** #2460: the switch counts only where the caller allows it (fail-closed). */
function parseRepeatWeekly(formData: FormData, allowed: boolean | undefined): boolean {
  return allowed === true && formData.get('repeat_weekly') === '1';
}

/**
 * #2450: the reminder switch. '1' is on, any other value off; no field at all
 * is on, the default the database gives a round from the app or an older form.
 * Whether the round gets the reminder at all (a standalone round with a
 * tee-off a day away) is the sweep's rule, so no `allowed` here.
 */
function parseEveningReminder(formData: FormData): boolean {
  const raw = formData.get('evening_reminder');
  return raw == null ? true : raw === '1';
}

/**
 * #2451: `tee_interval_minutes` from the form, or null. Fail-closed like
 * `parseRepeatWeekly`: a caller that does not allow start times, a format that
 * always goes out as one group, an empty field or a value that is not 8, 10 or
 * 12 all give null (everyone out together, as before).
 */
function parseTeeInterval(
  formData: FormData,
  gameMode: GameMode,
  allowed: boolean | undefined,
): number | null {
  if (allowed !== true || !hasStartGroups(gameMode)) return null;
  const raw = Number(String(formData.get('tee_interval_minutes') ?? '').trim());
  return isTeeInterval(raw) ? raw : null;
}

function parseRegistrationMode(formData: FormData): RegistrationMode | null {
  const raw = String(formData.get('registration_mode') ?? '').trim();
  if (raw === '') return 'invite_only';
  return isRegistrationMode(raw) ? raw : null;
}

/**
 * Leser `registration_type` fra form-data. Defaulter til 'solo' når
 * feltet mangler. Ugyldig verdi returnerer null så top-level kan flagge
 * `bad_registration_type`.
 */
function parseRegistrationType(formData: FormData): RegistrationType | null {
  const raw = String(formData.get('registration_type') ?? '').trim();
  if (raw === '') return 'solo';
  return isRegistrationType(raw) ? raw : null;
}

/**
 * Leser `game_mode` fra form-data. Defaulter til `best_ball` hvis
 * feltet mangler — bevarer bakoverkompatibilitet inntil ModeSelector
 * (fase 4) wires inn en eksplisitt verdi. Ukjente verdier returnerer
 * null så top-level kan svare med `mode_required`.
 */
function parseGameMode(formData: FormData): GameMode | null {
  const raw = String(formData.get('game_mode') ?? '').trim();
  if (raw === '') return 'best_ball';
  if (
    raw === 'best_ball' ||
    raw === 'stableford' ||
    raw === 'modified_stableford' ||
    raw === 'singles_matchplay' ||
    raw === 'solo_strokeplay' ||
    raw === 'texas_scramble' ||
    raw === 'ambrose' ||
    raw === 'florida_scramble' ||
    raw === 'fourball_matchplay' ||
    raw === 'foursomes_matchplay' ||
    raw === 'greensome_matchplay' ||
    raw === 'chapman_matchplay' ||
    raw === 'wolf' ||
    raw === 'nassau' ||
    raw === 'skins' ||
    raw === 'bingo_bango_bongo' ||
    raw === 'nines' ||
    raw === 'round_robin' ||
    raw === 'acey_deucey' ||
    raw === 'shamble' ||
    raw === 'patsome' ||
    raw === 'gruesome_matchplay' ||
    raw === 'mini_cup' ||
    raw === 'mixed_round'
  )
    return raw;
  return null;
}

/**
 * Leser en `<mode>_scoring`-toggle fra form-data. Defaulter til 'net' når feltet
 * mangler eller har en ugyldig verdi — speiler Tørny's HCP-default-ethos. Delt
 * helper for de score-baserte solo-formatene (wolf/nassau/skins/acey_deucey/
 * nines/shamble/patsome), som alle leser samme 'gross'|'net'-felt.
 */
function parseScoringToggle(
  formData: FormData,
  formKey: string,
): 'gross' | 'net' {
  const raw = String(formData.get(formKey) ?? '').trim();
  if (raw === 'gross') return 'gross';
  return 'net';
}

/**
 * #937: valgfri kr-verdi per enhet for pengeoppgjør i veddemålsformatene.
 * Form-feltet `kr_per_unit`. Returnerer udefinert når feltet er tomt, 0,
 * negativt eller ugyldig (feature av). Klampes til ikke-negativt heltall.
 */
function parseKrPerUnit(formData: FormData): number | undefined {
  const raw = String(formData.get('kr_per_unit') ?? '').trim();
  if (!raw) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.floor(n);
}

/**
 * Leser solo-format-spillere fra `player_${i}_id`-slots (0..slotCount-1) og
 * nullstiller team_number/flight_number — DB-CHECK
 * `game_players_team_flight_consistency` krever begge satt sammen eller begge
 * null. Delt helper for de null-team solo-validatorene hvis loop-kropp er
 * byte-identisk; slot-count varierer (8 vs 17) og er derfor en parameter.
 *
 * Returnerer `{ ok: true, players }` eller `{ ok: false, errorCode:
 * 'duplicate_player' }` ved første duplikat — call-site eier alle videre
 * publish-/cap-/team-sjekker.
 */
function parseSoloPlayers(
  formData: FormData,
  slotCount: number,
):
  | { ok: true; players: GamePlayerInput[] }
  | { ok: false; errorCode: 'duplicate_player' } {
  const players: GamePlayerInput[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < slotCount; i++) {
    const user_id = String(formData.get(`player_${i}_id`) ?? '').trim();
    if (!user_id) continue;
    if (seen.has(user_id)) {
      return { ok: false, errorCode: 'duplicate_player' };
    }
    seen.add(user_id);
    players.push({ user_id, team_number: null, flight_number: null });
  }
  return { ok: true, players };
}

/**
 * Leser spillerne til lag-formatene der flight = lag (Texas, Ambrose,
 * Florida, shamble og patsome) fra `player_${i}_id`/`player_${i}_team`-slots
 * 0..`MAX_TEAM_FORMAT_PLAYERS`. Løkka leser én plass over taket (#2009), så
 * call-site kan avvise spiller nummer 41 i stedet for å miste den stille.
 * flight_number = team_number oppfyller DB-CHECK
 * `game_players_team_flight_consistency` (begge satt sammen). Søsteren til
 * `parseSoloPlayers`; de fem løkkene var byte-identiske (#2673).
 *
 * Returnerer `{ ok: true, players }` eller første feil: `duplicate_player`,
 * eller `bad_team` når lagnummeret ikke er et positivt heltall (ingen øvre
 * grense — klubb-turneringer kan ha mange lag). Call-site eier publish-,
 * tak- og lagbalanse-sjekkene.
 */
export function parseTeamSlotPlayers(
  formData: FormData,
):
  | { ok: true; players: GamePlayerInput[] }
  | { ok: false; errorCode: 'duplicate_player' | 'bad_team' } {
  const players: GamePlayerInput[] = [];
  const seen = new Set<string>();
  for (let i = 0; i <= MAX_TEAM_FORMAT_PLAYERS; i++) {
    const user_id = String(formData.get(`player_${i}_id`) ?? '').trim();
    if (!user_id) continue;
    if (seen.has(user_id)) {
      return { ok: false, errorCode: 'duplicate_player' };
    }
    seen.add(user_id);
    const team_number = Number(formData.get(`player_${i}_team`));
    if (!Number.isInteger(team_number) || team_number < 1) {
      return { ok: false, errorCode: 'bad_team' };
    }
    players.push({ user_id, team_number, flight_number: team_number });
  }
  return { ok: true, players };
}

/**
 * Sjekker at hvert ikke-tomt lag har en lovlig størrelse (`allowed`), og at
 * minst ett lag er fullt (`teamSize`). Returnerer `'team_balance'` ellers.
 * Delt helper for lag-formatene som teller per team_number: best-ball,
 * par-stableford og patsome sender `{2}`; texas/ambrose/florida/shamble sender
 * `allowedTeamSizes(...)`, så et lag kan ha én spiller mindre (#2569: 4/4/3).
 * Regelen bor i `teamFormatLimits.ts`, som veiviseren og startvakta også
 * leser. Ekskluderer 2v2-matchplay-validatorene (foursomes-familien), som
 * bruker en distinkt side-1/side-2-sjekk.
 */
function validateTeamBalance(
  players: GamePlayerInput[],
  teamSize: number,
  allowed: ReadonlySet<number>,
): 'team_balance' | null {
  const teamCounts = new Map<number, number>();
  for (const p of players) {
    if (p.team_number === null) continue;
    teamCounts.set(p.team_number, (teamCounts.get(p.team_number) ?? 0) + 1);
  }
  if (teamCounts.size === 0) return null;
  const { allAllowed, hasFullTeam } = teamRosterBalance(
    teamCounts.values(),
    teamSize,
    allowed,
  );
  return allAllowed && hasFullTeam ? null : 'team_balance';
}

/**
 * Best-ball-netto-validator. Fleksibel lagstørrelse (#374):
 *  - publish krever ≥1 lag à 2 spillere, altså et partall fra 2 til
 *    `MAX_TEAM_FORMAT_PLAYERS` (40), hvert ikke-tomt lag har EKSAKT 2
 *    spillere — speiler validateStablefordTeam
 *  - draft sjekker ikke antallet (slot-løkka leser opptil
 *    `MAX_TEAM_FORMAT_PLAYERS` + 1 plasser), men team/flight rangen
 *    blir likevel validert per ikke-tom rad
 *  - duplikat-sjekk gjelder begge moduser
 *  - team_number og flight_number i 1..`MAX_TEAM_NUMBER` (20 par, #2148);
 *    tomme lag er lov ved publish
 *  - maks `MAX_TEAM_FORMAT_PLAYERS` spillere (too_many_players_for_mode)
 *
 * Mode_config-output: `{kind, team_size: 2, teams_count: <faktisk antall lag>}`.
 */
function validateBestBall(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  const players: GamePlayerInput[] = [];
  const seen = new Set<string>();
  for (let i = 0; i <= MAX_TEAM_FORMAT_PLAYERS; i++) {
    const user_id = String(formData.get(`player_${i}_id`) ?? '').trim();
    if (!user_id) continue; // hopp over tomme slots i begge moduser
    if (seen.has(user_id)) {
      return { ok: false, errorCode: 'duplicate_player' };
    }
    seen.add(user_id);
    const team_number = Number(formData.get(`player_${i}_team`));
    const flight_number = Number(formData.get(`player_${i}_flight`));
    if (
      !Number.isInteger(team_number) ||
      team_number < 1 ||
      team_number > MAX_TEAM_NUMBER
    ) {
      return { ok: false, errorCode: 'bad_team' };
    }
    if (
      !Number.isInteger(flight_number) ||
      flight_number < 1 ||
      flight_number > MAX_TEAM_NUMBER
    ) {
      return { ok: false, errorCode: 'bad_flight' };
    }
    players.push({ user_id, team_number, flight_number });
  }

  if (mode === 'publish') {
    if (players.length === 0) {
      return { ok: false, errorCode: 'min_players_for_mode' };
    }
    // Slot-løkken leser én plass over taket (#2009-mønsteret), så en spiller
    // for mye avvises i stedet for å trunkeres stille.
    if (players.length > MAX_TEAM_FORMAT_PLAYERS) {
      return { ok: false, errorCode: 'too_many_players_for_mode' };
    }
    // Hvert ikke-tomt lag må ha EKSAKT 2 spillere
    const balanceError = validateTeamBalance(players, 2, allowedTeamSizes('best_ball', 2));
    if (balanceError) {
      return { ok: false, errorCode: balanceError };
    }
  }

  const teams_count = new Set(players.map((p) => p.team_number)).size;
  return {
    ok: true,
    players,
    mode_config: { kind: 'best_ball', team_size: 2, teams_count },
  };
}

/**
 * Stableford-validator (solo + par/4BBB-varianter, epic #41 + #43).
 *
 * Switcher på form-feltet `stableford_team_size`:
 *  - 1 (eller mangler/ugyldig) → solo (eksisterende oppførsel)
 *  - 2 → par-stableford (4BBB) — krever team_number + flight_number per
 *    spiller og EKSAKT 2 spillere per lag ved publish
 *
 * Bakoverkompatibilitet: hvis `stableford_team_size` mangler eller har
 * en ukjent verdi defaulter vi til 1 (solo). Det bevarer den eksisterende
 * UI-flyten fra epic #41 inntil TeamSizeSelector wires inn par-valget
 * i Phase 2 av epic #43.
 *
 * Player-slot-loopen leser `MAX_TEAM_FORMAT_PLAYERS + 1` slots (#2148): 40
 * spillere, og spiller nummer 41 avvises ved publish.
 */
function validateStableford(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  const teamSize = parseStablefordTeamSize(formData);
  if (teamSize === 2) {
    return validateStablefordTeam(formData, mode, 'stableford');
  }
  return validateStablefordSolo(formData, mode, 'stableford');
}

/**
 * Modified stableford (#281). Identisk spiller-parsing og lag-regler som
 * standard Stableford — eneste forskjellen er `mode_config.kind` /
 * `points_table` (pro-tabellen velges i scoring-laget). Gjenbruker derfor
 * solo-/team-validatorene med `'modified_stableford'`-varianten og samme
 * `stableford_team_size`-form-felt.
 */
function validateModifiedStableford(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  const teamSize = parseStablefordTeamSize(formData);
  if (teamSize === 2) {
    return validateStablefordTeam(formData, mode, 'modified_stableford');
  }
  return validateStablefordSolo(formData, mode, 'modified_stableford');
}

/**
 * Leser `stableford_team_size` fra form-data. Defaulter til 1 (solo) hvis
 * feltet mangler eller har en ugyldig verdi. Bevarer bakoverkompatibilitet
 * med eksisterende solo-flyt fra epic #41.
 */
function parseStablefordTeamSize(formData: FormData): 1 | 2 {
  const raw = String(formData.get('stableford_team_size') ?? '').trim();
  if (raw === '2') return 2;
  return 1;
}

/**
 * Solo-stableford-validator (team_size=1). Spillere får team_number /
 * flight_number = null, uavhengig av om form-en har stale verdier fra
 * et tidligere best-ball-utkast. DB-CHECK i 0030 krever team/flight
 * konsistent null-or-not-null, så vi MÅ nullstille begge.
 *
 * Mode_config-output: `{kind, team_size: 1, points_table: 'standard'}`.
 */
function validateStablefordSolo(
  formData: FormData,
  mode: PayloadMode,
  variant: 'stableford' | 'modified_stableford' = 'stableford',
): ModeValidationResult {
  const playersResult = parseSoloPlayers(formData, MAX_TEAM_FORMAT_PLAYERS + 1);
  if (!playersResult.ok) {
    return playersResult;
  }
  const players = playersResult.players;

  if (mode === 'publish' && players.length < 1) {
    return { ok: false, errorCode: 'min_players_for_mode' };
  }
  // #2148: samme tak på 40 som lag-formatene. Løkken leser én plass over, så
  // spiller nummer 41 gir en feilkode i stedet for å forsvinne stille.
  if (mode === 'publish' && players.length > MAX_TEAM_FORMAT_PLAYERS) {
    return { ok: false, errorCode: 'too_many_players_for_mode' };
  }

  return {
    ok: true,
    players,
    mode_config:
      variant === 'modified_stableford'
        ? { kind: 'modified_stableford', team_size: 1, points_table: 'modified' }
        : { kind: 'stableford', team_size: 1, points_table: 'standard' },
  };
}

/**
 * Par-stableford-validator (team_size=2 / 4BBB).
 *
 * Regler:
 *  - hver spiller må ha team_number og flight_number satt (positive heltall)
 *  - flight_number = team_number for par-stableford (par-stableford bruker
 *    ikke flights uavhengig av lag — vi mapper dem 1:1 for å oppfylle
 *    DB-CHECK `game_players_team_flight_consistency` som krever begge satt
 *    eller null sammen)
 *  - publish krever EKSAKT 2 spillere per lag, minst 1 lag (ingen øvre
 *    grense — admin kan kjøre stort antall lag for klubb-turnering)
 *  - duplikat-sjekk uendret
 *  - draft tolererer partial state (ufullstendige lag, færre enn 2 per lag)
 *
 * Mode_config-output: `{kind, team_size: 2, points_table: 'standard'}`.
 *
 * Player-slot-loopen leser `MAX_TEAM_FORMAT_PLAYERS + 1` slots (#2148), samme
 * tak som solo.
 */
function validateStablefordTeam(
  formData: FormData,
  mode: PayloadMode,
  variant: 'stableford' | 'modified_stableford' = 'stableford',
): ModeValidationResult {
  const players: GamePlayerInput[] = [];
  const seen = new Set<string>();
  for (let i = 0; i <= MAX_TEAM_FORMAT_PLAYERS; i++) {
    const user_id = String(formData.get(`player_${i}_id`) ?? '').trim();
    if (!user_id) continue;
    if (seen.has(user_id)) {
      return { ok: false, errorCode: 'duplicate_player' };
    }
    seen.add(user_id);
    const team_number = Number(formData.get(`player_${i}_team`));
    const flight_number = Number(formData.get(`player_${i}_flight`));
    // Par-stableford krever positive heltall (ingen øvre grense i v1 —
    // klubb-turneringer kan ha mange lag). Negative tall, NaN og null
    // avvises som bad_team / bad_flight.
    if (!Number.isInteger(team_number) || team_number < 1) {
      return { ok: false, errorCode: 'bad_team' };
    }
    if (!Number.isInteger(flight_number) || flight_number < 1) {
      return { ok: false, errorCode: 'bad_flight' };
    }
    players.push({ user_id, team_number, flight_number });
  }

  if (mode === 'publish') {
    if (players.length === 0) {
      // Helt tom spillerliste → ingen lag i det hele tatt. Behandles som
      // "modus uten spillere" snarere enn "lag i ubalanse".
      return { ok: false, errorCode: 'min_players_for_mode' };
    }
    if (players.length > MAX_TEAM_FORMAT_PLAYERS) {
      return { ok: false, errorCode: 'too_many_players_for_mode' };
    }
    // Hvert lag må ha EKSAKT 2 spillere — det er kjernen i 4BBB.
    const balanceError = validateTeamBalance(players, 2, allowedTeamSizes('stableford', 2));
    if (balanceError) {
      return { ok: false, errorCode: balanceError };
    }
  }

  return {
    ok: true,
    players,
    mode_config:
      variant === 'modified_stableford'
        ? { kind: 'modified_stableford', team_size: 2, points_table: 'modified' }
        : { kind: 'stableford', team_size: 2, points_table: 'standard' },
  };
}

/**
 * Singles matchplay-validator (epic #45 — 1v1 net matchplay).
 *
 * Regler:
 *  - hver spiller MÅ ha team_number = 1 eller 2 (sideNumber for matchplay)
 *  - publish krever EKSAKT 2 spillere, én på side 1 og én på side 2
 *  - flight_number = team_number (samme pattern som par-stableford for å
 *    oppfylle DB-CHECK `game_players_team_flight_consistency` som krever
 *    begge satt eller null sammen)
 *  - duplikat-sjekk uendret
 *  - draft tolererer partial state (0..2 spillere, side-tilordning trenger
 *    ikke være balansert)
 *
 * Feilkoder ved publish:
 *  - 0 spillere → `min_players_for_mode`
 *  - 1 spiller → `min_players_for_mode`
 *  - >2 spillere → `too_many_players_for_mode`
 *  - 2 spillere men ikke én på hver side → `team_balance`
 *
 * Mode_config-output: `{kind, team_size: 1, teams_count: 2}`.
 */
function validateSinglesMatchplay(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  const players: GamePlayerInput[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < 8; i++) {
    const user_id = String(formData.get(`player_${i}_id`) ?? '').trim();
    if (!user_id) continue;
    if (seen.has(user_id)) {
      return { ok: false, errorCode: 'duplicate_player' };
    }
    seen.add(user_id);
    const team_number = Number(formData.get(`player_${i}_team`));
    // Matchplay-sider er strengt 1 eller 2. Andre verdier (NaN, 3+, negative)
    // avvises som bad_team — i draft blir feilen synlig først ved publish,
    // men inkonsistente rader bør ikke slippe gjennom uansett modus siden
    // DB-CHECK `game_players_team_flight_consistency` krever begge satt
    // eller null sammen.
    if (
      !Number.isInteger(team_number) ||
      team_number < 1 ||
      team_number > 2
    ) {
      return { ok: false, errorCode: 'bad_team' };
    }
    // Speiler par-stableford-mønsteret: flight_number = team_number for å
    // oppfylle CHECK-constrainten (begge satt sammen).
    const flight_number = team_number;
    players.push({ user_id, team_number, flight_number });
  }

  if (mode === 'publish') {
    if (players.length < 2) {
      return { ok: false, errorCode: 'min_players_for_mode' };
    }
    if (players.length > 2) {
      return { ok: false, errorCode: 'too_many_players_for_mode' };
    }
    // Nøyaktig 2 spillere — sjekk at de er fordelt 1+1 på sidene.
    const sideCounts = new Map<number, number>();
    for (const p of players) {
      if (p.team_number === null) continue;
      sideCounts.set(p.team_number, (sideCounts.get(p.team_number) ?? 0) + 1);
    }
    if (sideCounts.get(1) !== 1 || sideCounts.get(2) !== 1) {
      return { ok: false, errorCode: 'team_balance' };
    }
  }

  return {
    ok: true,
    players,
    mode_config: { kind: 'singles_matchplay', team_size: 1, teams_count: 2 },
  };
}

/**
 * Solo strokeplay-validator (epic #46 — klassisk slagspill).
 *
 * Speiler solo-stableford-mønsteret tett: hver spiller er sin egen «row»,
 * ingen lag-tilordning, ingen flight-tilordning. Forskjellen er kun mode_config
 * og selve scoring-modusen i `lib/scoring/`.
 *
 * Regler:
 *  - publish krever ≥1 spiller (samme som solo-stableford — én spiller er nok
 *    så lenge admin har valgt modusen eksplisitt)
 *  - draft tolererer 0 spillere
 *  - duplikat-sjekk uendret
 *  - team_number / flight_number nullstilles alltid, uavhengig av stale
 *    form-inputs (DB-CHECK `game_players_team_flight_consistency` krever
 *    begge satt eller null sammen for solo)
 *
 * Mode_config-output: `{kind, team_size: 1}`.
 *
 * Player-slot-loopen leser `MAX_TEAM_FORMAT_PLAYERS + 1` slots (#2148), samme
 * tak som solo-stableford.
 */
function validateSoloStrokeplay(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  const playersResult = parseSoloPlayers(formData, MAX_TEAM_FORMAT_PLAYERS + 1);
  if (!playersResult.ok) {
    return playersResult;
  }
  const players = playersResult.players;

  if (mode === 'publish' && players.length < 1) {
    return { ok: false, errorCode: 'min_players_for_mode' };
  }
  // #2148: samme tak på 40 som lag-formatene. Løkken leser én plass over, så
  // spiller nummer 41 gir en feilkode i stedet for å forsvinne stille.
  if (mode === 'publish' && players.length > MAX_TEAM_FORMAT_PLAYERS) {
    return { ok: false, errorCode: 'too_many_players_for_mode' };
  }

  return {
    ok: true,
    players,
    mode_config: { kind: 'solo_strokeplay', team_size: 1 },
  };
}

/**
 * #2580 «Hvem sitt utslag»: the minimum tee shots per player, read the same
 * way by the four formats that count tee shots (Texas, Ambrose, Florida,
 * shamble). An empty field means the setting is off. A value that is not an
 * option, or does not fit 18 holes for the team size, is refused in draft too
 * (the CHECK `games_min_tee_shots_valid` would refuse it at insert anyway).
 */
function parseMinTeeShots(
  formData: FormData,
  teamSize: number,
): { ok: true; value: MinTeeShots | null } | { ok: false } {
  const raw = String(formData.get(MIN_TEE_SHOTS_FIELD) ?? '').trim();
  if (raw === '') return { ok: true, value: null };
  const value = Number(raw);
  if (!minTeeShotsFeasible(value, teamSize)) return { ok: false };
  return { ok: true, value: value as MinTeeShots };
}

/** Off leaves the key out of `mode_config`, so every older game is unchanged. */
function withMinTeeShots(value: MinTeeShots | null): { [MIN_TEE_SHOTS_FIELD]?: MinTeeShots } {
  return value === null ? {} : { [MIN_TEE_SHOTS_FIELD]: value };
}

/** The team handicap keys a scramble validator writes (#3002). */
type ScrambleHandicapFields = {
  team_handicap_pct: number;
  team_handicap_rule?: 'ngf_weighted' | 'sum_pct';
};

const SCRAMBLE_FIELD_PREFIX = {
  texas_scramble: 'texas',
  ambrose: 'ambrose',
  florida_scramble: 'florida',
} as const;

/**
 * #3002 (F23): how the form says the team handicap is taken,
 * `<prefix>_team_handicap_rule`:
 *  - `ngf`: NGF's weighting per player (`team_handicap_rule: 'ngf_weighted'`),
 *    only where it is offered (`offersNgfWeighting`; not Ambrose, else null).
 *    The stored share is the format's start value for the team size
 *    (`defaultTeamHandicapPct`), so an app build from before #3002 shows a
 *    known number; the engine does not read it for this rule.
 *  - `pct`: the organiser's share (`'sum_pct'`), parsed by `parsePct`.
 *  - no field (an app build from before #3002): the share, and NO key, so the
 *    engine keeps the share of the sum.
 *  - anything else: null (bad_allowance).
 */
function parseScrambleHandicap(
  formData: FormData,
  mode: keyof typeof SCRAMBLE_FIELD_PREFIX,
  teamSize: 2 | 3 | 4,
  parsePct: (formData: FormData, teamSize: number) => number | null,
): ScrambleHandicapFields | null {
  const raw = String(formData.get(`${SCRAMBLE_FIELD_PREFIX[mode]}_team_handicap_rule`) ?? '').trim();
  if (raw === 'ngf') {
    // Ambrose's «Standard» is its formula; the weighting is not offered there.
    if (!offersNgfWeighting(mode)) return null;
    const startPct = defaultTeamHandicapPct(mode, teamSize);
    if (startPct === null) return null;
    return { team_handicap_pct: startPct, team_handicap_rule: 'ngf_weighted' };
  }
  if (raw !== '' && raw !== 'pct') return null;
  const pct = parsePct(formData, teamSize);
  if (pct === null) return null;
  return raw === 'pct'
    ? { team_handicap_pct: pct, team_handicap_rule: 'sum_pct' }
    : { team_handicap_pct: pct };
}

/**
 * Texas scramble-validator (issue #44).
 *
 * Lagene spiller én ball — én score per lag per hull lagres på lag-kapteinens
 * userId (scoring-laget velger kaptein lex-min). Validatoren håndhever lag-
 * struktur og lag-handicap-prosent ved publish.
 *
 * Form-felter:
 *  - `texas_team_size`: 2, 3 eller 4 (andre verdier → unsupported_mode_size_combo)
 *  - `texas_team_handicap_pct`: 0–100 % av lagets snitt, lagret som prosent
 *    av summen (`isValidTeamHandicapSumPct`, #2566), fraksjonell tillatt
 *    (NGF-default 25 for 2-mannslag, 15 for 3-mannslag, 10 for 4-mannslag —
 *    settes av veiviseren når lagstørrelse endres). Utenfor grensen →
 *    bad_allowance.
 *  - `player_${i}_team`: positivt heltall, ingen øvre grense (par-stableford-
 *    mønsteret — admin kan kjøre stort antall lag for klubb-turnering).
 *
 * Regler ved publish:
 *  - Minst 1 spiller (ellers min_players_for_mode).
 *  - Maks `MAX_TEAM_FORMAT_PLAYERS` spillere (too_many_players_for_mode).
 *  - Hvert lag må ha `team_size` eller én spiller mindre, og minst ett lag
 *    må være fullt (`allowedTeamSizes`, #2569; team_balance ved feil).
 *  - Hvert team_number må være ≥1 (bad_team).
 *  - flight_number = team_number per spiller — oppfyller DB-CHECK
 *    `game_players_team_flight_consistency` (begge satt sammen).
 *
 * Draft tolererer partial state (ufullstendige lag, færre enn team_size per
 * lag, 0 spillere). Ugyldig team_size eller team_handicap_pct avvises også
 * i draft siden de er konfig-felt som må være korrekte før noe annet gir
 * mening.
 *
 * Mode_config-output: `{kind, team_size, teams_count, team_handicap_pct, team_handicap_rule?}` (`parseScrambleHandicap`, #3002).
 */
function validateTexasScramble(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  const teamSize = parseTexasTeamSize(formData);
  if (teamSize === null) {
    return { ok: false, errorCode: 'unsupported_mode_size_combo' };
  }

  const handicap = parseScrambleHandicap(formData, 'texas_scramble', teamSize, parseTexasHandicapPct);
  if (handicap === null) {
    return { ok: false, errorCode: 'bad_allowance' };
  }

  const minTeeShots = parseMinTeeShots(formData, teamSize);
  if (!minTeeShots.ok) {
    return { ok: false, errorCode: 'bad_min_tee_shots' };
  }

  const playersResult = parseTeamSlotPlayers(formData);
  if (!playersResult.ok) {
    return playersResult;
  }
  const players = playersResult.players;

  if (mode === 'publish') {
    if (players.length === 0) {
      return { ok: false, errorCode: 'min_players_for_mode' };
    }
    // Slot-løkken leser én plass over taket (nassau-mønsteret, #460) slik at en
    // spiller for mye avvises eksplisitt i stedet for å trunkeres stille og
    // dukke opp som `team_balance` på det siste laget (#2009).
    if (players.length > MAX_TEAM_FORMAT_PLAYERS) {
      return { ok: false, errorCode: 'too_many_players_for_mode' };
    }
    const balanceError = validateTeamBalance(
      players,
      teamSize,
      allowedTeamSizes('texas_scramble', teamSize),
    );
    if (balanceError) {
      return { ok: false, errorCode: balanceError };
    }
  }

  const teams_count = new Set(players.map((p) => p.team_number)).size;

  return {
    ok: true,
    players,
    mode_config: {
      kind: 'texas_scramble',
      team_size: teamSize,
      teams_count,
      ...handicap,
      ...withMinTeeShots(minTeeShots.value),
    },
  };
}

/**
 * Leser `texas_team_size` fra form-data. Returnerer 2, 3, 4 eller null. Null =
 * ikke-eksisterende felt eller ugyldig verdi. 3-mannslag kom i #2009 —
 * default-prosenten er 15 (`defaultTexasHandicapPct`).
 */
function parseTexasTeamSize(formData: FormData): 2 | 3 | 4 | null {
  const raw = String(formData.get('texas_team_size') ?? '').trim();
  if (raw === '2') return 2;
  if (raw === '3') return 3;
  if (raw === '4') return 4;
  return null;
}

/**
 * Leser `texas_team_handicap_pct` fra form-data. Returnerer prosent av summen
 * når den ligger innenfor 0–100 % av lagets snitt (fraksjonell tillatt), ellers
 * null (utenfor grensen / ikke parseable). Grensen er `isValidTeamHandicapSumPct`
 * (#2566) — 50 for 2-mannslag, 33,33 for 3-mannslag, 25 for 4-mannslag.
 *
 * Desimaler ble tillatt i #2009: veiviseren tar imot prosent av lagets SNITT
 * og lagrer prosent av summen (`lib/games/teamHandicapUnit.ts`), så 80 % av
 * snittet på et 3-mannslag lagres som 26,67. Samme regel som Ambrose og
 * Florida hadde fra før; motoren runder uansett lag-handicapet til heltall.
 *
 * Tom string defaulter ikke — admin må eksplisitt sette prosenten via
 * GameForm når Texas-modus er valgt (default settes på lagstørrelse-endring).
 */
function parseTexasHandicapPct(
  formData: FormData,
  teamSize: number,
): number | null {
  const raw = formData.get('texas_team_handicap_pct');
  if (raw === null || raw === '') return null;
  const n = Number(raw);
  if (!isValidTeamHandicapSumPct(n, teamSize)) return null;
  return n;
}

/**
 * Ambrose-validator (issue #284). Mekanisk identisk med Texas scramble — lagene
 * spiller én ball, kapteinen (lex-min userId) eier scores-radene — men med egen
 * config-kind og standard Ambrose-default-handicap (`combinedCH ÷ 2×team_size`,
 * satt av wizarden via `ambroseDefaultPct`). `team_handicap_pct` er justerbar og
 * kan være fraksjonell (4-mannslag-default = 12,5 %), i motsetning til Texas'
 * heltall-felt.
 *
 * Form-felter:
 *  - `ambrose_team_size`: 2, 3 eller 4 (andre verdier → unsupported_mode_size_combo)
 *  - `ambrose_team_handicap_pct`: 0–100 % av lagets snitt, lagret som prosent
 *    av summen (`isValidTeamHandicapSumPct`, #2566), fraksjonell tillatt
 *    (utenfor grensen → bad_allowance)
 *  - `player_${i}_team`: positivt heltall, fri antall lag (klubb-turnering)
 *
 * Regler ved publish: minst 1 spiller, maks `MAX_TEAM_FORMAT_PLAYERS`
 * (too_many_players_for_mode), team_size eller én mindre per lag og minst ett
 * fullt lag (`allowedTeamSizes`, #2569; team_balance), team_number ≥ 1
 * (bad_team). flight_number = team_number oppfyller DB-CHECK
 * `game_players_team_flight_consistency`. Draft tolererer partial state.
 * Mode_config-output: `{kind: 'ambrose', team_size, teams_count, team_handicap_pct, team_handicap_rule?}`.
 */
function validateAmbrose(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  const teamSize = parseAmbroseTeamSize(formData);
  if (teamSize === null) {
    return { ok: false, errorCode: 'unsupported_mode_size_combo' };
  }

  const handicap = parseScrambleHandicap(formData, 'ambrose', teamSize, parseAmbroseHandicapPct);
  if (handicap === null) {
    return { ok: false, errorCode: 'bad_allowance' };
  }

  const minTeeShots = parseMinTeeShots(formData, teamSize);
  if (!minTeeShots.ok) {
    return { ok: false, errorCode: 'bad_min_tee_shots' };
  }

  const playersResult = parseTeamSlotPlayers(formData);
  if (!playersResult.ok) {
    return playersResult;
  }
  const players = playersResult.players;

  if (mode === 'publish') {
    if (players.length === 0) {
      return { ok: false, errorCode: 'min_players_for_mode' };
    }
    // Slot-løkken leser én plass over taket (nassau-mønsteret, #460) slik at en
    // spiller for mye avvises eksplisitt i stedet for å trunkeres stille og
    // dukke opp som `team_balance` på det siste laget (#2009).
    if (players.length > MAX_TEAM_FORMAT_PLAYERS) {
      return { ok: false, errorCode: 'too_many_players_for_mode' };
    }
    const balanceError = validateTeamBalance(
      players,
      teamSize,
      allowedTeamSizes('ambrose', teamSize),
    );
    if (balanceError) {
      return { ok: false, errorCode: balanceError };
    }
  }

  const teams_count = new Set(players.map((p) => p.team_number)).size;

  return {
    ok: true,
    players,
    mode_config: {
      kind: 'ambrose',
      team_size: teamSize,
      teams_count,
      ...handicap,
      ...withMinTeeShots(minTeeShots.value),
    },
  };
}

/**
 * Leser `ambrose_team_size` fra form-data. Returnerer 2, 3, 4 eller null —
 * speiler Texas. 3-mannslag kom i #2009; Ambrose-formelen
 * `100 / (2 × lagstørrelse)` dekker 3 uten ny default-verdi (16,7 %).
 */
function parseAmbroseTeamSize(formData: FormData): 2 | 3 | 4 | null {
  const raw = String(formData.get('ambrose_team_size') ?? '').trim();
  if (raw === '2') return 2;
  if (raw === '3') return 3;
  if (raw === '4') return 4;
  return null;
}

/**
 * Leser `ambrose_team_handicap_pct` fra form-data. Returnerer prosent av summen
 * når den ligger innenfor 0–100 % av lagets snitt (fraksjonell TILLATT), ellers
 * null (utenfor grensen / ikke parseable). Grensen er `isValidTeamHandicapSumPct`
 * (#2566). Standard Ambrose 4-mannslag-default er 12,5 %, derfor må
 * fraksjonelle verdier passere.
 *
 * Tom string defaulter ikke — wizarden setter prosenten eksplisitt på
 * lagstørrelse-endring (via `ambroseDefaultPct`).
 */
function parseAmbroseHandicapPct(
  formData: FormData,
  teamSize: number,
): number | null {
  const raw = formData.get('ambrose_team_handicap_pct');
  if (raw === null || raw === '') return null;
  const n = Number(raw);
  if (!isValidTeamHandicapSumPct(n, teamSize)) return null;
  return n;
}

/**
 * Florida Scramble-validator (issue #283). Mekanisk identisk med Ambrose-
 * validatoren — lagene spiller én ball, kapteinen (lex-min userId) eier
 * scores-radene — men med:
 *  - Lagstørrelser: 3 eller 4 (ikke 2; 2-mannslag → unsupported_mode_size_combo)
 *  - NGF-default-handicap: 15 % for 3-mann, 10 % for 4-mann (fasttabell, ikke
 *    formel som Ambrose). Settes av wizarden via `defaultFloridaHandicapPct`.
 *
 * Form-felter:
 *  - `florida_team_size`: 3 eller 4
 *  - `florida_team_handicap_pct`: 0–100 % av lagets snitt, lagret som prosent
 *    av summen (`isValidTeamHandicapSumPct`, #2566), fraksjonell tillatt
 *  - `player_${i}_team`: positivt heltall, fri antall lag
 *
 * Regler ved publish: minst 1 spiller, maks `MAX_TEAM_FORMAT_PLAYERS`
 * (too_many_players_for_mode), team_size per lag, à 4 også lag på 3, og minst
 * ett fullt lag (`allowedTeamSizes`, #2569; team_balance), team_number ≥ 1
 * (bad_team). flight_number = team_number oppfyller DB-CHECK.
 * Mode_config-output: `{kind: 'florida_scramble', team_size, teams_count, team_handicap_pct, team_handicap_rule?}`.
 */
function validateFloridaScramble(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  const teamSize = parseFloridaTeamSize(formData);
  if (teamSize === null) {
    return { ok: false, errorCode: 'unsupported_mode_size_combo' };
  }

  const handicap = parseScrambleHandicap(formData, 'florida_scramble', teamSize, parseFloridaHandicapPct);
  if (handicap === null) {
    return { ok: false, errorCode: 'bad_allowance' };
  }

  const minTeeShots = parseMinTeeShots(formData, teamSize);
  if (!minTeeShots.ok) {
    return { ok: false, errorCode: 'bad_min_tee_shots' };
  }

  const playersResult = parseTeamSlotPlayers(formData);
  if (!playersResult.ok) {
    return playersResult;
  }
  const players = playersResult.players;

  if (mode === 'publish') {
    if (players.length === 0) {
      return { ok: false, errorCode: 'min_players_for_mode' };
    }
    // Slot-løkken leser én plass over taket (nassau-mønsteret, #460) slik at en
    // spiller for mye avvises eksplisitt i stedet for å trunkeres stille og
    // dukke opp som `team_balance` på det siste laget (#2009).
    if (players.length > MAX_TEAM_FORMAT_PLAYERS) {
      return { ok: false, errorCode: 'too_many_players_for_mode' };
    }
    const balanceError = validateTeamBalance(
      players,
      teamSize,
      allowedTeamSizes('florida_scramble', teamSize),
    );
    if (balanceError) {
      return { ok: false, errorCode: balanceError };
    }
  }

  const teams_count = new Set(players.map((p) => p.team_number)).size;

  return {
    ok: true,
    players,
    mode_config: {
      kind: 'florida_scramble',
      team_size: teamSize,
      teams_count,
      ...handicap,
      ...withMinTeeShots(minTeeShots.value),
    },
  };
}

/**
 * Leser `florida_team_size` fra form-data. Returnerer 3 eller 4, eller null.
 * 2-mannslag støttes ikke (→ unsupported_mode_size_combo).
 */
function parseFloridaTeamSize(formData: FormData): 3 | 4 | null {
  const raw = String(formData.get('florida_team_size') ?? '').trim();
  if (raw === '3') return 3;
  if (raw === '4') return 4;
  return null;
}

/**
 * Leser `florida_team_handicap_pct` fra form-data. Returnerer prosent av summen
 * når den ligger innenfor 0–100 % av lagets snitt (fraksjonell tillatt), ellers
 * null. Grensen er `isValidTeamHandicapSumPct` (#2566). Wizarden setter
 * prosenten via `defaultFloridaHandicapPct` (15 % for 3-mann, 10 % for 4-mann).
 */
function parseFloridaHandicapPct(
  formData: FormData,
  teamSize: number,
): number | null {
  const raw = formData.get('florida_team_handicap_pct');
  if (raw === null || raw === '') return null;
  const n = Number(raw);
  if (!isValidTeamHandicapSumPct(n, teamSize)) return null;
  return n;
}

/**
 * Felles allowance-parser for 2v2 matchplay-formatene (fourball/foursomes/
 * greensome/chapman/gruesome — #813-dedup). Leser `fieldName` fra form-data og
 * returnerer et heltall 0..100, eller null hvis ugyldig.
 *
 * Tom string defaulter til `draftDefault` i draft (defensiv partial-state) men
 * returnerer null ved publish (krever eksplisitt verdi fra wizarden). Range
 * 0..100 håndheves uansett — NaN/negativ/>100/desimal returnerer null →
 * `bad_allowance`.
 *
 * ⚠️ `draftDefault` er IKKE delt mellom formatene: foursomes/gruesome = 50,
 * fourball/greensome/chapman = 100. Hver call-site sender sin egen verdi.
 */
function parseMatchplayAllowancePct(
  formData: FormData,
  fieldName: string,
  draftDefault: number,
  mode: PayloadMode,
): number | null {
  const raw = formData.get(fieldName);
  if (raw === null || raw === '') {
    return mode === 'draft' ? draftDefault : null;
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 100) return null;
  return n;
}

/**
 * Felles spiller-parser + publish-balansesjekk for 2v2 matchplay-formatene
 * (fourball/foursomes/greensome/chapman/gruesome — #813-dedup). Identisk på
 * tvers av formatene: les opptil 8 slots, dedup, team strengt 1 eller 2
 * (flight = team for DB-CHECK `game_players_team_flight_consistency`), og ved
 * publish EKSAKT 4 spillere fordelt 2-2 på sidene.
 *
 * Returnerer `{ ok: true, players }` eller en feilkode (`duplicate_player`,
 * `bad_team`, `min_players_for_mode`, `too_many_players_for_mode`,
 * `team_balance`). Call-site legger på sin egen `mode_config.kind` +
 * allowance_pct.
 */
function validate2v2MatchplayPlayers(
  formData: FormData,
  mode: PayloadMode,
):
  | { ok: true; players: GamePlayerInput[] }
  | {
      ok: false;
      errorCode:
        | 'duplicate_player'
        | 'bad_team'
        | 'min_players_for_mode'
        | 'too_many_players_for_mode'
        | 'team_balance';
    } {
  const players: GamePlayerInput[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < 8; i++) {
    const user_id = String(formData.get(`player_${i}_id`) ?? '').trim();
    if (!user_id) continue;
    if (seen.has(user_id)) {
      return { ok: false, errorCode: 'duplicate_player' };
    }
    seen.add(user_id);
    const team_number = Number(formData.get(`player_${i}_team`));
    // 2v2-sider er strengt 1 eller 2 (speiler singles_matchplay-mønsteret).
    if (!Number.isInteger(team_number) || team_number < 1 || team_number > 2) {
      return { ok: false, errorCode: 'bad_team' };
    }
    // flight_number = team_number for å oppfylle DB-CHECK
    // game_players_team_flight_consistency (begge satt sammen).
    const flight_number = team_number;
    players.push({ user_id, team_number, flight_number });
  }

  if (mode === 'publish') {
    if (players.length < 4) {
      return { ok: false, errorCode: 'min_players_for_mode' };
    }
    if (players.length > 4) {
      return { ok: false, errorCode: 'too_many_players_for_mode' };
    }
    // Nøyaktig 4 spillere — sjekk 2-2-fordeling på sidene.
    const sideCounts = new Map<number, number>();
    for (const p of players) {
      if (p.team_number === null) continue;
      sideCounts.set(p.team_number, (sideCounts.get(p.team_number) ?? 0) + 1);
    }
    if (sideCounts.get(1) !== 2 || sideCounts.get(2) !== 2) {
      return { ok: false, errorCode: 'team_balance' };
    }
  }

  return { ok: true, players };
}

/**
 * Four-ball matchplay-validator (issue #217, fase 2 av #47 — 2v2 best-ball-matchplay).
 *
 * Regler:
 *  - hver spiller MÅ ha team_number = 1 eller 2 (sideNumber for matchplay)
 *  - publish krever EKSAKT 4 spillere fordelt 2 på side 1 og 2 på side 2
 *  - flight_number = team_number (samme pattern som singles_matchplay og
 *    par-stableford for å oppfylle DB-CHECK `game_players_team_flight_consistency`
 *    som krever begge satt eller null sammen)
 *  - duplikat-sjekk uendret
 *  - draft tolererer partial state (0..4 spillere, side-tilordning trenger
 *    ikke være balansert)
 *
 * Feilkoder ved publish:
 *  - 0..3 spillere → `min_players_for_mode`
 *  - 5+ spillere → `too_many_players_for_mode`
 *  - 4 spillere men ikke 2-2-fordeling → `team_balance`
 *
 * Allowance: leses fra form-feltet `fourball_allowance_pct` (0..100). Tom/
 * ugyldig verdi defaulter til 100 i draft for å tolerere partial state; ved
 * publish håndhever validatoren range (0..100). Wizard pre-fyller verdien fra
 * `tournaments.fourball_allowance_pct` for cup-matches.
 *
 * Mode_config-output: `{kind, team_size: 2, teams_count: 2, allowance_pct}`.
 */
function validateFourballMatchplay(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  // Tom allowance i draft defaulter til NGF-standarden 90 (#2997); publish
  // krever eksplisitt verdi (wizarden pre-fyller fra
  // `tournaments.fourball_allowance_pct`).
  const allowancePct = parseMatchplayAllowancePct(
    formData,
    'fourball_allowance_pct',
    defaultMatchAllowancePct('fourball_matchplay'),
    mode,
  );
  if (allowancePct === null) {
    return { ok: false, errorCode: 'bad_allowance' };
  }

  const parsed = validate2v2MatchplayPlayers(formData, mode);
  if (!parsed.ok) return parsed;

  return {
    ok: true,
    players: parsed.players,
    mode_config: {
      kind: 'fourball_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: allowancePct,
    },
  };
}

/**
 * Foursomes matchplay-validator (issue #218 — 2v2 alternate-shot).
 *
 * Speiler `validateFourballMatchplay` strukturelt — begge er 2v2 matchplay
 * der hver spiller mappes til side 1 eller 2. Forskjellen er scoring-laget
 * (foursomes spiller én ball per lag via kaptein-pattern; fourball har
 * egen ball per spiller). Validatoren ser samme spiller-form ut.
 *
 * Regler:
 *  - hver spiller MÅ ha team_number = 1 eller 2
 *  - publish krever EKSAKT 4 spillere fordelt 2 på side 1 og 2 på side 2
 *  - flight_number = team_number (DB-CHECK `game_players_team_flight_consistency`)
 *  - duplikat-sjekk uendret
 *  - draft tolererer partial state
 *
 * Allowance: leses fra form-feltet `foursomes_allowance_pct` (0..100).
 * Default 50 (WHS-standard) settes av wizarden ved pre-fill fra
 * `tournaments.foursomes_allowance_pct`; scoring-laget bruker
 * diff-basert formel (round(|combined_diff| × pct/100) → strokes til
 * high side via SI).
 *
 * Mode_config-output: `{kind, team_size: 2, teams_count: 2, allowance_pct}`.
 */
function validateFoursomesMatchplay(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  // ⚠️ Foursomes draft-default = 50 (WHS-standard), IKKE 100 som fourball/
  // greensome/chapman. Wizarden pre-fyller fra `tournaments.foursomes_allowance_pct`.
  const allowancePct = parseMatchplayAllowancePct(
    formData,
    'foursomes_allowance_pct',
    defaultMatchAllowancePct('foursomes_matchplay'),
    mode,
  );
  if (allowancePct === null) {
    return { ok: false, errorCode: 'bad_allowance' };
  }

  const parsed = validate2v2MatchplayPlayers(formData, mode);
  if (!parsed.ok) return parsed;

  return {
    ok: true,
    players: parsed.players,
    mode_config: {
      kind: 'foursomes_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: allowancePct,
    },
  };
}

/**
 * Greensome matchplay-validator (issue #289 — 2v2 velg-beste-tee + alternate).
 *
 * Speiler `validateFoursomesMatchplay` 1:1 — eneste reelle forskjell er at
 * allowance leses fra `greensome_allowance_pct` (WHS-default 100) og
 * mode_config.kind = 'greensome_matchplay'. Lag-handicap-formelen (0,6/0,4)
 * håndheves i scoring-modulen, ikke validatoren.
 *
 * Regler:
 *  - EKSAKT 4 spillere fordelt 2-2 på side 1 og 2 ved publish
 *  - team_number strengt 1 eller 2, flight_number = team_number
 *  - draft tolererer partial state
 *
 * Feilkoder ved publish:
 *  - ≤3 spillere → `min_players_for_mode`
 *  - ≥5 spillere → `too_many_players_for_mode`
 *  - 4 spillere men ikke 2-2 → `team_balance`
 *  - ugyldig allowance → `bad_allowance`
 *
 * Mode_config-output: `{kind: 'greensome_matchplay', team_size: 2, teams_count: 2, allowance_pct}`.
 */
function validateGreensomeMatchplay(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  // Greensome draft-default = 100 (WHS-standard, samme som fourball/chapman).
  const allowancePct = parseMatchplayAllowancePct(
    formData,
    'greensome_allowance_pct',
    defaultMatchAllowancePct('greensome_matchplay'),
    mode,
  );
  if (allowancePct === null) {
    return { ok: false, errorCode: 'bad_allowance' };
  }

  const parsed = validate2v2MatchplayPlayers(formData, mode);
  if (!parsed.ok) return parsed;

  return {
    ok: true,
    players: parsed.players,
    mode_config: {
      kind: 'greensome_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: allowancePct,
    },
  };
}

/**
 * Chapman-matchplay-validator (issue #290). Mekanisk identisk med greensome/
 * foursomes (2v2 alternate shot, eksakt 2+2 ved publish, flight = team), eneste
 * forskjell er allowance-feltet (`chapman_allowance_pct`, default 100) og
 * config-`kind`. Lag-handicap (60/40, samme som greensome) håndheves i
 * scoring-modulen, ikke validatoren.
 *
 * Mode_config-output: `{kind: 'chapman_matchplay', team_size: 2, teams_count: 2,
 * allowance_pct}`.
 */
function validateChapmanMatchplay(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  // Chapman draft-default = 100 (WHS — full diff etter 60/40-reduksjonen).
  const allowancePct = parseMatchplayAllowancePct(
    formData,
    'chapman_allowance_pct',
    defaultMatchAllowancePct('chapman_matchplay'),
    mode,
  );
  if (allowancePct === null) {
    return { ok: false, errorCode: 'bad_allowance' };
  }

  const parsed = validate2v2MatchplayPlayers(formData, mode);
  if (!parsed.ok) return parsed;

  return {
    ok: true,
    players: parsed.players,
    mode_config: {
      kind: 'chapman_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: allowancePct,
    },
  };
}

/**
 * Gruesome matchplay-validator (issue #291 — 2v2 motstander-velger-tee + alternate).
 *
 * Speiler `validateChapmanMatchplay` 1:1 — eneste reelle forskjell er at
 * allowance leses fra `gruesome_allowance_pct` (WHS-default 50, identisk med
 * foursomes) og mode_config.kind = 'gruesome_matchplay'. Lag-handicap-formelen
 * (sum, som foursomes) håndheves i scoring-modulen, ikke validatoren.
 *
 * Regler:
 *  - EKSAKT 4 spillere fordelt 2-2 på side 1 og 2 ved publish
 *  - team_number strengt 1 eller 2, flight_number = team_number
 *  - draft tolererer partial state
 *
 * Feilkoder ved publish:
 *  - ≤3 spillere → `min_players_for_mode`
 *  - ≥5 spillere → `too_many_players_for_mode`
 *  - 4 spillere men ikke 2-2 → `team_balance`
 *  - ugyldig allowance → `bad_allowance`
 *
 * Mode_config-output: `{kind: 'gruesome_matchplay', team_size: 2, teams_count: 2, allowance_pct}`.
 */
function validateGruesomeMatchplay(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  // ⚠️ Gruesome draft-default = 50 (WHS foursomes-standard, sum-handicap),
  // IKKE 100 som chapman/greensome.
  const allowancePct = parseMatchplayAllowancePct(
    formData,
    'gruesome_allowance_pct',
    defaultMatchAllowancePct('gruesome_matchplay'),
    mode,
  );
  if (allowancePct === null) {
    return { ok: false, errorCode: 'bad_allowance' };
  }

  const parsed = validate2v2MatchplayPlayers(formData, mode);
  if (!parsed.ok) return parsed;

  return {
    ok: true,
    players: parsed.players,
    mode_config: {
      kind: 'gruesome_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: allowancePct,
    },
  };
}

/**
 * How many player slots the fixed-count formats read (#2222). This is the
 * form's ceiling, not the format's rule: a save with an optional roster (open
 * signup, manual approval, or a club tournament, #2433 —
 * `rosterOptionalAtPublish`) runs the validators as 'draft' and skips the
 * count check, so a smaller ceiling would drop the players above it without a
 * word. The same ceiling as `solo_strokeplay` and solo stableford. Publishing
 * still refuses anything over the format's max, and the start guard does it
 * for everyone.
 */
const FIXED_COUNT_SLOTS = MAX_TEAM_FORMAT_PLAYERS + 1;

/**
 * Publish-time count check for the fixed-count formats (#2222). The limits
 * have one home, `START_COUNT_RANGES`, which the wizard, the signup cap and
 * the start guard read too.
 */
function startCountError(
  mode: StartCountMode,
  n: number,
): 'min_players_for_mode' | 'too_many_players_for_mode' | null {
  const { min, max } = START_COUNT_RANGES[mode];
  if (n < min) return 'min_players_for_mode';
  if (n > max) return 'too_many_players_for_mode';
  return null;
}

/**
 * Wolf-validator (issue #274; #465 — rotating partner-format).
 *
 * Regler (#969 — rotasjon tildeles ved start, ikke ved publish):
 *  - spillertallet i `START_COUNT_RANGES.wolf` ved publish når lista er
 *    påkrevd (n = antall spillere)
 *  - team_number/flight_number = null på alle rader (rotation-slotten trekkes
 *    ved spillstart av assignRotationSlots; begge null tilfredsstiller DB-CHECK
 *    game_players_team_flight_consistency)
 *  - draft, og publish med valgfri liste (selv-påmelding, klubb-turnering,
 *    #2433), sjekker ikke antallet; startvakta gjør det
 *
 * Feilkoder ved publish (bare når lista er påkrevd — valgfri liste kjører som
 * draft, se `rosterOptionalAtPublish`):
 *  - under grensen → `min_players_for_mode`
 *  - over grensen → `too_many_players_for_mode`
 *
 * Scoring-toggle: form-feltet `wolf_scoring` ('gross' | 'net'). Default 'net'
 * når feltet mangler (matcher Tørny-default + design-doc).
 *
 * Mode_config-output: `{kind, team_size: 1, teams_count: n, wolf_scoring}`.
 */
function validateWolf(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  const wolfScoring = parseScoringToggle(formData, 'wolf_scoring');
  const krPerUnit = parseKrPerUnit(formData);

  // #969: rotation-slot (team_number) is no longer assigned at publish — it is
  // drawn at game start over the final active roster (see assignRotationSlots /
  // startScheduledGame). Every row is emitted with team_number/flight_number
  // null (both null satisfies the game_players_team_flight_consistency CHECK),
  // so a Wolf whose players sign up themselves (open signup, club tournament)
  // can be published before enough have joined.
  const playersResult = parseSoloPlayers(formData, FIXED_COUNT_SLOTS);
  if (!playersResult.ok) {
    return playersResult;
  }
  const players = playersResult.players;

  if (mode === 'publish') {
    // Required roster only: a publish with an optional roster (open signup,
    // club tournament — rosterOptionalAtPublish) runs through here with
    // effectiveMode 'draft' (set in buildGameInsertPayload) and skips the
    // count gate — the roster fills by signup, and the range is enforced at
    // start. The start-time guard is the real enforcement for everyone.
    const countError = startCountError('wolf', players.length);
    if (countError) return { ok: false, errorCode: countError };
  }

  return {
    ok: true,
    players,
    mode_config: {
      kind: 'wolf',
      team_size: 1,
      teams_count: players.length,
      wolf_scoring: wolfScoring,
      ...(krPerUnit !== undefined && { kr_per_unit: krPerUnit }),
    },
  };
}

/**
 * Nassau-validator (issue #276 — front 9 + back 9 + total 18).
 *
 * Regler:
 *  - spillertallet i `START_COUNT_RANGES.nassau` ved publish (#460)
 *  - Solo-format: team_number/flight_number nullstilles (samme som
 *    solo_strokeplay) — DB-CHECK game_players_team_flight_consistency
 *    krever begge satt sammen eller begge null
 *  - draft tolererer partial state (antallet sjekkes ikke)
 *
 * Feilkoder ved publish:
 *  - under grensen → `min_players_for_mode`
 *  - over grensen → `too_many_players_for_mode`
 *
 * Scoring-toggle: form-feltet `nassau_scoring` ('gross' | 'net'). Default 'net'
 * når feltet mangler (matcher Tørny-default + Wolf-mønstret).
 *
 * Mode_config-output: `{kind, team_size: 1, nassau_scoring}`.
 */
function validateNassau(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  const nassauScoring = parseScoringToggle(formData, 'nassau_scoring');
  const krPerUnit = parseKrPerUnit(formData);

  const playersResult = parseSoloPlayers(formData, FIXED_COUNT_SLOTS);
  if (!playersResult.ok) {
    return playersResult;
  }
  const players = playersResult.players;

  if (mode === 'publish') {
    const countError = startCountError('nassau', players.length);
    if (countError) return { ok: false, errorCode: countError };
  }

  return {
    ok: true,
    players,
    mode_config: {
      kind: 'nassau',
      team_size: 1,
      nassau_scoring: nassauScoring,
      ...(krPerUnit !== undefined && { kr_per_unit: krPerUnit }),
    },
  };
}

/**
 * Skins-validator (issue #275 — skins med carryover).
 *
 * Speiler `validateNassau`: solo-format, spillertallet i
 * `START_COUNT_RANGES.skins` ved publish (#460), ingen duplikater,
 * team_number/flight_number nullstilles. Carryover er ren funksjon
 * av scores, så ingen ekstra felt å validere.
 *
 * Scoring-toggle: form-feltet `skins_scoring` ('gross' | 'net'). Default 'net'
 * når feltet mangler (matcher Tørny-default + Wolf/Nassau-mønstret).
 * `games.hcp_allowance_pct` brukes IKKE — enten full HCP eller ingen.
 *
 * Mode_config-output: `{kind, team_size: 1, skins_scoring}`.
 */
function validateSkins(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  const skinsScoring = parseScoringToggle(formData, 'skins_scoring');
  const krPerUnit = parseKrPerUnit(formData);

  const playersResult = parseSoloPlayers(formData, FIXED_COUNT_SLOTS);
  if (!playersResult.ok) {
    return playersResult;
  }
  const players = playersResult.players;

  if (mode === 'publish') {
    const countError = startCountError('skins', players.length);
    if (countError) return { ok: false, errorCode: countError };
  }

  return {
    ok: true,
    players,
    mode_config: {
      kind: 'skins',
      team_size: 1,
      skins_scoring: skinsScoring,
      ...(krPerUnit !== undefined && { kr_per_unit: krPerUnit }),
    },
  };
}

/**
 * Acey Deucey-validator (issue #279 — 4-spiller per-hull point-game).
 *
 * Speiler `validateSkins`/`validateNassau` for scoring-toggle.
 *
 * Regler:
 *  - Solo-format: team_number/flight_number nullstilles alltid (ingen lag).
 *  - publish: spillertallet i `START_COUNT_RANGES.acey_deucey` — under →
 *    `min_players_for_mode`, over → `too_many_players_for_mode`.
 *  - draft tolererer partial state (antallet sjekkes ikke).
 *  - duplikat-sjekk uendret.
 *
 * Scoring-toggle: form-feltet `acey_deucey_scoring` ('gross' | 'net').
 * Default 'net' når feltet mangler (Tørny HCP-default-ethos; hindrer at
 * høy-handikapperen alltid er deuce).
 *
 * Mode_config-output: `{kind, team_size: 1, acey_deucey_scoring}`.
 */
function validateAceyDeucey(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  const aceyDeuceyScoring = parseScoringToggle(formData, 'acey_deucey_scoring');
  const krPerUnit = parseKrPerUnit(formData);

  const playersResult = parseSoloPlayers(formData, FIXED_COUNT_SLOTS);
  if (!playersResult.ok) {
    return playersResult;
  }
  const players = playersResult.players;

  if (mode === 'publish') {
    const countError = startCountError('acey_deucey', players.length);
    if (countError) return { ok: false, errorCode: countError };
  }

  return {
    ok: true,
    players,
    mode_config: {
      kind: 'acey_deucey',
      team_size: 1,
      acey_deucey_scoring: aceyDeuceyScoring,
      ...(krPerUnit !== undefined && { kr_per_unit: krPerUnit }),
    },
  };
}

/**
 * Bingo Bango Bongo-validator (issue #277).
 *
 * Speiler `validateNassau`/`validateSkins`: individuelt format, spillertallet i
 * `START_COUNT_RANGES.bingo_bango_bongo` (#460) ved publish, ingen duplikater,
 * team_number/flight_number nullstilles. BBB bruker ikke gross/net-toggle (poeng
 * er rene prestasjons-poeng fra bingo/bango/bongo — ikke utledet fra slag).
 * mode_config er {kind, team_size: 1}.
 */
function validateBingoBangoBongo(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  const krPerUnit = parseKrPerUnit(formData);
  const playersResult = parseSoloPlayers(formData, FIXED_COUNT_SLOTS);
  if (!playersResult.ok) {
    return playersResult;
  }
  const players = playersResult.players;

  if (mode === 'publish') {
    const countError = startCountError('bingo_bango_bongo', players.length);
    if (countError) return { ok: false, errorCode: countError };
  }

  return {
    ok: true,
    players,
    mode_config: {
      kind: 'bingo_bango_bongo',
      team_size: 1,
      ...(krPerUnit !== undefined && { kr_per_unit: krPerUnit }),
    },
  };
}

function parseNinesVariant(formData: FormData): 'nines' | 'split_sixes' {
  const raw = String(formData.get('nines_variant') ?? '').trim();
  if (raw === 'split_sixes') return 'split_sixes';
  return 'nines';
}

/**
 * Nines / Split Sixes-validator (issue #278).
 *
 * Individuelt format med spillertallet i `START_COUNT_RANGES.nines` ved
 * publish. Strokeplay-utledet (ingen egen input-tabell). To config-dimensjoner:
 * nines_variant (nines=9pts 5-3-1, split_sixes=6pts 4-2-0) og nines_scoring
 * (gross|net, default net).
 *
 * Mode_config-output: `{kind, team_size: 1, nines_variant, nines_scoring}`.
 */
function validateNines(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  const ninesVariant = parseNinesVariant(formData);
  const ninesScoring = parseScoringToggle(formData, 'nines_scoring');
  const krPerUnit = parseKrPerUnit(formData);

  const playersResult = parseSoloPlayers(formData, FIXED_COUNT_SLOTS);
  if (!playersResult.ok) {
    return playersResult;
  }
  const players = playersResult.players;

  if (mode === 'publish') {
    const countError = startCountError('nines', players.length);
    if (countError) return { ok: false, errorCode: countError };
  }

  return {
    ok: true,
    players,
    mode_config: {
      kind: 'nines',
      team_size: 1,
      nines_variant: ninesVariant,
      nines_scoring: ninesScoring,
      ...(krPerUnit !== undefined && { kr_per_unit: krPerUnit }),
    },
  };
}

/**
 * Round Robin-validator (issue #280 — 4-spiller roterende-partner 4BBB-matchplay).
 *
 * Strukturell hybrid av et rotation-slot-format og `validateFourballMatchplay`
 * (allowance). Round Robin krever spillertallet i `START_COUNT_RANGES.round_robin`
 * (nøyaktig én spiller per rotasjons-slot, matematisk tvunget) ved publish.
 * Speiler Fourball for allowance: form-feltet `round_robin_allowance_pct`
 * (0..100), default 90 i draft (#2997).
 *
 * Regler (#969 — rotasjon tildeles ved start, ikke ved publish):
 *  - publish med påkrevd liste: under grensen → `min_players_for_mode`, over →
 *    `too_many_players_for_mode`
 *  - team_number/flight_number = null på alle rader (slotten trekkes ved
 *    spillstart av assignRotationSlots; begge null tilfredsstiller DB-CHECK)
 *  - draft, og publish med valgfri liste (selv-påmelding, klubb-turnering,
 *    #2433), sjekker ikke antallet; startvakta gjør det
 *
 * Mode_config-output: `{kind, team_size: 1, teams_count: <grensen>, allowance_pct}`.
 */
function validateRoundRobin(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  const allowancePct = parseRoundRobinAllowancePct(formData, mode);
  if (allowancePct === null) {
    return { ok: false, errorCode: 'bad_allowance' };
  }

  // #969: the rotation slot (team_number) is drawn at game start, not at
  // publish — see validateWolf. Rows are emitted with team_number/flight_number
  // null so a Round Robin whose players sign up themselves (open signup, club
  // tournament) can be published before all have joined.
  const playersResult = parseSoloPlayers(formData, FIXED_COUNT_SLOTS);
  if (!playersResult.ok) {
    return playersResult;
  }
  const players = playersResult.players;

  if (mode === 'publish') {
    // Required roster only: a publish with an optional roster (open signup,
    // club tournament — rosterOptionalAtPublish) arrives with effectiveMode
    // 'draft' and skips this gate. The count is enforced at start for everyone.
    const countError = startCountError('round_robin', players.length);
    if (countError) return { ok: false, errorCode: countError };
  }

  return {
    ok: true,
    players,
    mode_config: {
      kind: 'round_robin',
      team_size: 1,
      teams_count: START_COUNT_RANGES.round_robin.max,
      allowance_pct: allowancePct,
    },
  };
}

/**
 * Leser `round_robin_allowance_pct` fra form-data. Returnerer 0..100 (heltall)
 * eller null hvis ugyldig.
 *
 * Tom string i draft defaulter til 90 (NGF four-ball matchspill, #2997) så
 * partial form-state ikke kaster; publish krever eksplisitt gyldig verdi
 * (wizarden pre-fyller samme tall). Range 0..100 håndheves uansett.
 * Speiler `parseMatchplayAllowancePct`-mønsteret.
 */
function parseRoundRobinAllowancePct(
  formData: FormData,
  mode: PayloadMode,
): number | null {
  const raw = formData.get('round_robin_allowance_pct');
  if (raw === null || raw === '') {
    // Draft: defensiv default (`defaultMatchAllowancePct`). Publish: krev
    // eksplisitt verdi via wizard (som alltid pre-fyller samme tall).
    return mode === 'draft' ? defaultMatchAllowancePct('round_robin') : null;
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 100) return null;
  return n;
}

function parseShambleVariant(formData: FormData): 'shamble' | 'champagne' {
  const raw = String(formData.get('shamble_variant') ?? '').trim();
  if (raw === 'champagne') return 'champagne';
  return 'shamble';
}

/**
 * Leser `shamble_team_size` fra form-data. Returnerer 3, 4 eller null
 * (manglende felt / ugyldig verdi). Shamble spilles i lag à 3 eller 4.
 */
function parseShambleTeamSize(formData: FormData): 3 | 4 | null {
  const raw = String(formData.get('shamble_team_size') ?? '').trim();
  if (raw === '3') return 3;
  if (raw === '4') return 4;
  return null;
}

/**
 * Leser hvor mange laveste scorer som teller per hull. Shamble-preset låser
 * til 2 (count-felt ignoreres). Champagne leser `shamble_count` (1/2/3),
 * defaulter til 2 ved manglende/ugyldig verdi.
 */
function parseShambleCount(
  formData: FormData,
  variant: 'shamble' | 'champagne',
): 1 | 2 | 3 {
  if (variant === 'shamble') return 2;
  const raw = String(formData.get('shamble_count') ?? '').trim();
  if (raw === '1') return 1;
  if (raw === '3') return 3;
  return 2;
}

/**
 * Shamble / Champagne Scramble-validator (issue #285).
 *
 * Lag-format à 3 eller 4. Delt drive, så egen ball — hver spiller eier sin
 * egen score-rad (som best ball, INGEN captain-rad). Lag-struktur speiler
 * texas_scramble (team_number + balanse-sjekk ved publish), men uten
 * captain/handicap-%. Tre config-dimensjoner: variant (shamble/champagne),
 * count (1/2/3, laveste som teller per hull) og scoring (gross/net).
 *
 * Publish-grensene er familiens felles: maks `MAX_TEAM_FORMAT_PLAYERS` spillere
 * (too_many_players_for_mode) fordelt på lag à `team_size`, à 4 også lag på 3
 * (`allowedTeamSizes` med `shamble_count`, #2569; team_balance).
 *
 * Mode_config-output:
 *   `{kind, team_size, teams_count, shamble_variant, shamble_count, shamble_scoring}`.
 */
function validateShamble(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  const teamSize = parseShambleTeamSize(formData);
  if (teamSize === null) {
    return { ok: false, errorCode: 'unsupported_mode_size_combo' };
  }

  const minTeeShots = parseMinTeeShots(formData, teamSize);
  if (!minTeeShots.ok) {
    return { ok: false, errorCode: 'bad_min_tee_shots' };
  }

  const variant = parseShambleVariant(formData);
  const scoring = parseScoringToggle(formData, 'shamble_scoring');
  const count = parseShambleCount(formData, variant);

  const playersResult = parseTeamSlotPlayers(formData);
  if (!playersResult.ok) {
    return playersResult;
  }
  const players = playersResult.players;

  if (mode === 'publish') {
    if (players.length === 0) {
      return { ok: false, errorCode: 'min_players_for_mode' };
    }
    // Slot-løkken leser én plass over taket (nassau-mønsteret, #460) slik at en
    // spiller for mye avvises eksplisitt i stedet for å trunkeres stille og
    // dukke opp som `team_balance` på det siste laget (#2009).
    if (players.length > MAX_TEAM_FORMAT_PLAYERS) {
      return { ok: false, errorCode: 'too_many_players_for_mode' };
    }
    const balanceError = validateTeamBalance(
      players,
      teamSize,
      allowedTeamSizes('shamble', teamSize, count),
    );
    if (balanceError) {
      return { ok: false, errorCode: balanceError };
    }
  }

  const teams_count = new Set(players.map((p) => p.team_number)).size;

  return {
    ok: true,
    players,
    mode_config: {
      kind: 'shamble',
      team_size: teamSize,
      teams_count,
      shamble_variant: variant,
      shamble_count: count,
      shamble_scoring: scoring,
      ...withMinTeeShots(minTeeShots.value),
    },
  };
}

/**
 * Patsome-validator (issue #286 — 6 hull 4BBB → 6 greensome → 6 foursomes).
 *
 * Lag à 2, felt av 2+ lag (ingen fast øvre grense — klubb-format). Speiler
 * `validateTexasScramble` strukturelt for lag-grupperingslogikken, men
 * håndhever `team_size` EKSAKT 2 (ikke konfigurerbar).
 *
 * Regler:
 *  - Totalt < 4 spillere (= < 2 lag à 2) → `min_players_for_mode`.
 *  - Hvert lag-nummer-gruppe må ha EKSAKT 2 spillere → `team_balance`.
 *  - Duplikat-sjekk uendret → `duplicate_player`.
 *  - `team_number` ≥ 1 (positivt heltall) → `bad_team`.
 *  - `flight_number = team_number` for å oppfylle DB-CHECK
 *    `game_players_team_flight_consistency` (begge satt eller null sammen).
 *  - Draft tolererer partial state (ufullstendige lag, < 4 spillere totalt).
 *
 * Scoring-toggle: form-feltet `patsome_scoring` ('gross' | 'net'). Default
 * 'net'. Speiler Wolf/Nassau/Skins/Nines-mønstret.
 *
 * Andel på hull 1–6 (#3002, F24): form-feltet `patsome_fourball_allowance_pct`,
 * heltall 0–100 (ellers bad_allowance). Mangler feltet, får configen ingen nøkkel.
 *
 * Mode_config-output: `{kind: 'patsome', team_size: 2, teams_count, patsome_scoring, fourball_allowance_pct?}`.
 */
/**
 * #3002 (F24): `patsome_fourball_allowance_pct`, the share of each player's
 * course handicap on holes 1–6, a whole 0–100. No field (an app build from
 * before #3002) gives no key, so the engine keeps the full course handicap.
 */
function parsePatsomeFourballAllowancePct(
  formData: FormData,
): { ok: true; value?: number } | { ok: false } {
  const raw = String(formData.get('patsome_fourball_allowance_pct') ?? '').trim();
  if (raw === '') return { ok: true };
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 100) return { ok: false };
  return { ok: true, value: n };
}

function validatePatsome(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  const patsomeScoring = parseScoringToggle(formData, 'patsome_scoring');
  const fourballAllowance = parsePatsomeFourballAllowancePct(formData);
  if (!fourballAllowance.ok) {
    return { ok: false, errorCode: 'bad_allowance' };
  }

  const playersResult = parseTeamSlotPlayers(formData);
  if (!playersResult.ok) {
    return playersResult;
  }
  const players = playersResult.players;

  if (mode === 'publish') {
    if (players.length < 4) {
      return { ok: false, errorCode: 'min_players_for_mode' };
    }
    if (players.length > MAX_TEAM_FORMAT_PLAYERS) {
      return { ok: false, errorCode: 'too_many_players_for_mode' };
    }
    // Hvert lag må ha EKSAKT 2 spillere — Patsome er 2-spiller-format.
    const balanceError = validateTeamBalance(players, 2, allowedTeamSizes('patsome', 2));
    if (balanceError) {
      return { ok: false, errorCode: balanceError };
    }
  }

  const teams_count = new Set(players.map((p) => p.team_number)).size;

  return {
    ok: true,
    players,
    mode_config: {
      kind: 'patsome',
      team_size: 2,
      teams_count,
      patsome_scoring: patsomeScoring,
      ...(fourballAllowance.value !== undefined && {
        fourball_allowance_pct: fourballAllowance.value,
      }),
    },
  };
}

/**
 * Minicup (#3199): four players in two semifinals and two finals on one card.
 *
 * The setup lives in `lib/games/miniCup.ts`; the form only sends the choices:
 *  - `mini_cup_pairing`: who meets in the semifinals (`FOUR_SEAT_PAIRINGS`)
 *  - `mini_cup_tie`: what decides a match that ends all square
 *  - `player_${i}_team`: the seat, 1–4
 * A choice that is not sent gets the default; one we do not know is refused.
 * Seats that are not sent are filled in the order of the list, which at create
 * is the organiser's. An edit leaves them free (`sentSeats`).
 *
 * Unlike Wolf and Round Robin the seats are the organiser's, so they are saved
 * here and not drawn at start. A publish with an optional roster runs as
 * 'draft', and the start seats whoever joined later.
 */
function validateMiniCup(
  formData: FormData,
  mode: PayloadMode,
): ModeValidationResult {
  const pairing = parseChoice(formData, 'mini_cup_pairing', FOUR_SEAT_PAIRINGS, FOUR_SEAT_PAIRINGS[0]);
  const tie = parseChoice(formData, 'mini_cup_tie', MINI_CUP_TIE_RULES, MINI_CUP_DEFAULT_TIE);
  if (pairing === null || tie === null) {
    return { ok: false, errorCode: 'unsupported_mode_size_combo' };
  }
  if (String(formData.get('score_visibility') ?? '').trim() === 'reveal') {
    return { ok: false, errorCode: 'mini_cup_hidden_standings' };
  }
  // The semifinals are holes 1–9, and they decide who meets on hole 10.
  if (parseStartType(formData.get('start_type')) === 'shotgun') {
    return { ok: false, errorCode: 'mini_cup_shotgun' };
  }

  const seated = parseSeatedPlayers(formData, 'mini_cup', mode);
  return seated.ok ? { ...seated, mode_config: buildMiniCupConfig({ pairing, tie }) } : seated;
}

/**
 * A round with new teams along the way (#3209): four players, and the setup is
 * `lib/games/mixedRound.ts`'s. The form sends it whole, as JSON in
 * `mixed_round_setup`, so nothing is filled in here: a setup this build cannot
 * read is refused. The seats are the organiser's, as in a minicup. Hidden
 * standings are fine, since nobody needs to know who leads to play on.
 */
function validateMixedRound(formData: FormData, mode: PayloadMode): ModeValidationResult {
  const setup = parseMixedRoundSetup(formData);
  if (setup === null) return { ok: false, errorCode: 'mixed_round_setup_unreadable' };
  if (parseStartType(formData.get('start_type')) === 'shotgun') {
    return { ok: false, errorCode: 'mixed_round_shotgun' };
  }
  const seated = parseSeatedPlayers(formData, 'mixed_round', mode);
  return seated.ok ? { ...seated, mode_config: setup } : seated;
}

function parseMixedRoundSetup(formData: FormData) {
  try {
    return readMixedRoundConfig(JSON.parse(String(formData.get('mixed_round_setup') ?? '')));
  } catch {
    return null;
  }
}

/** The players in a format with four seats: the sent seats stand, the rest are filled in. */
function parseSeatedPlayers(
  formData: FormData,
  gameMode: 'mini_cup' | 'mixed_round',
  mode: PayloadMode,
): { ok: true; players: GamePlayerInput[] } | { ok: false; errorCode: GameValidationErrorCode } {
  const playersResult = parseSoloPlayers(formData, FIXED_COUNT_SLOTS);
  if (!playersResult.ok) return playersResult;

  const seatByUser = sentSeats(formData);
  const seats = [...seatByUser.values()];
  if (!seats.every(isFourSeat) || new Set(seats).size !== seats.length) {
    return { ok: false, errorCode: 'bad_team' };
  }

  if (mode === 'publish') {
    const countError = startCountError(gameMode, playersResult.players.length);
    if (countError) return { ok: false, errorCode: countError };
  }

  return {
    ok: true,
    players: seatFourPlayers(
      playersResult.players.map((p) => ({ ...p, team_number: seatByUser.get(p.user_id) ?? null })),
    ),
  };
}

/**
 * The seats the form sends, by player: the organiser's own draw. An edit saves
 * these only and leaves the free seats to the start, which gives them out in one
 * order (`fourSeatWrites`).
 */
export function sentSeats(formData: FormData): Map<string, number> {
  const seats = new Map<string, number>();
  for (let i = 0; i < FIXED_COUNT_SLOTS; i++) {
    const userId = String(formData.get(`player_${i}_id`) ?? '').trim();
    const seat = String(formData.get(`player_${i}_team`) ?? '').trim();
    if (userId && seat !== '') seats.set(userId, Number(seat));
  }
  return seats;
}

/** A choice from a closed list: the default when it is not sent, `null` when it is unknown. */
function parseChoice<T extends string>(
  formData: FormData,
  formKey: string,
  choices: readonly T[],
  fallback: T,
): T | null {
  const raw = String(formData.get(formKey) ?? '').trim();
  if (raw === '') return fallback;
  return choices.find((choice) => choice === raw) ?? null;
}

const modeValidators: Record<
  GameMode,
  (formData: FormData, mode: PayloadMode) => ModeValidationResult
> = {
  best_ball: validateBestBall,
  stableford: validateStableford,
  modified_stableford: validateModifiedStableford,
  singles_matchplay: validateSinglesMatchplay,
  solo_strokeplay: validateSoloStrokeplay,
  texas_scramble: validateTexasScramble,
  ambrose: validateAmbrose,
  florida_scramble: validateFloridaScramble,
  fourball_matchplay: validateFourballMatchplay,
  foursomes_matchplay: validateFoursomesMatchplay,
  greensome_matchplay: validateGreensomeMatchplay,
  chapman_matchplay: validateChapmanMatchplay,
  gruesome_matchplay: validateGruesomeMatchplay,
  wolf: validateWolf,
  nassau: validateNassau,
  skins: validateSkins,
  bingo_bango_bongo: validateBingoBangoBongo,
  nines: validateNines,
  round_robin: validateRoundRobin,
  acey_deucey: validateAceyDeucey,
  shamble: validateShamble,
  patsome: validatePatsome,
  mini_cup: validateMiniCup,
  mixed_round: validateMixedRound,
};

/**
 * The mode the format validator runs in (#2433): 'draft' for a publish whose
 * roster is optional (rosterOptionalAtPublish), else the caller's mode.
 */
function validatorMode(
  mode: PayloadMode,
  registration: Parameters<typeof rosterOptionalAtPublish>[0],
): PayloadMode {
  return mode === 'publish' && rosterOptionalAtPublish(registration) ? 'draft' : mode;
}

/**
 * Parse a "create/edit game" admin form payload.
 *
 * Mode determines how strictly the payload is validated:
 * - 'publish' enforces the full ruleset (course, tee-box, valid mode-specific
 *   player count, allowance in [0, 100]). Used when the game is being
 *   created/edited as a ready-to-play 'scheduled' row.
 * - 'draft' tolerates partial data: empty course/tee-box become `null`, the
 *   player list may have any size (including zero), and no mode-specific
 *   completeness check runs. Duplicate players are still rejected.
 *
 * Modus-spesifikke regler delegeres til `modeValidators[game_mode]`:
 *  - best_ball: partall 2–40 spillere, lag à 2, opptil 20 par (publish)
 *  - stableford: ≥1 solo spiller, team/flight null (publish)
 *
 * `opts.repeatAllowed` (#2460): the caller's verdict from `canRepeatWeekly`
 * (lib/games/weeklyRepeat.ts, the rule's one home) that this round may repeat.
 * Without it `repeat_weekly` is always false, whatever the form posted.
 *
 * `opts.teeIntervalAllowed` (#2451): the round is standalone (no cup match, no
 * league round), so it may have start times per flight. Without it
 * `tee_interval_minutes` is always null.
 *
 * `opts.holeRule` (#3198): who decides the holes (`newRoundHoles`,
 * `storedRoundHoles`), judged from the round's links and never from the form.
 * Without it the round is all 18, whatever the form posted. `opts.nineHoles` is
 * the course's `nine_holes` from the database: «Siste ni» there is all 18.
 *
 * `opts.clubScoped` (#2433): the caller's verdict that the game is a club
 * tournament (`isClubTournament`), from DB-checked data, never raw form input.
 * With individual signup the roster is then optional at publish, like open
 * signup (`rosterOptionalAtPublish`). Without it everything is as before, and
 * the stored `registration_mode` never changes: a club tournament stays
 * `invite_only`.
 *
 * `opts.rosterLocked` (#3174): matches read this round, so the save can not
 * change its players, and they are not judged.
 *
 * Returns the parsed payload with `errorCode` set on the first failure;
 * callers should redirect with that code as a query param.
 */
export function buildGameInsertPayload(
  formData: FormData,
  mode: PayloadMode,
  opts: {
    clubScoped?: boolean;
    repeatAllowed?: boolean;
    teeIntervalAllowed?: boolean;
    holeRule?: HoleRule;
    nineHoles?: boolean;
    rosterLocked?: boolean;
  } = {},
): ParsedPayload {
  const base = parseBase(formData);

  // Sentinel-payload som returneres ved feil. game_mode/mode_config settes
  // til best-ball-default så typen blir komplett selv ved tidlig retur;
  // errorCode-feltet skal være kallernes eneste signal.
  const errorPayload = (
    errorCode: GameValidationErrorCode,
  ): ParsedPayload => ({
    ...base,
    hole_range: FULL_ROUND,
    players: [],
    game_mode: 'best_ball',
    mode_config: { kind: 'best_ball', team_size: 2, teams_count: 4 },
    registration_mode: 'invite_only',
    registration_type: 'solo',
    let_friends_skip_gate: false,
    repeat_weekly: false,
    evening_reminder: true,
    tee_interval_minutes: null,
    registration_cap: null,
    signup_deadline: null,
    waitlist_enabled: false,
    team_names: {},
    errorCode,
  });

  if (!base.name) return errorPayload('name_required');

  if (mode === 'publish') {
    if (!base.course_id) return errorPayload('course_required');
    if (!base.tee_box_id) return errorPayload('tee_required');
  }

  const gameMode = parseGameMode(formData);
  if (gameMode === null) return errorPayload('mode_required');

  // #2210: the 0–100 check applies only to formats that use the general
  // percentage. For the others the field is hidden, and a stale value must
  // never block a publish — it is replaced by 100 below. #2570: gross shamble
  // is one of the others (its field is hidden under «Brutto»).
  // Only shamble reads its scoring toggle; hcpAllowanceInPlay ignores it for
  // the other formats.
  const allowanceInPlay = hcpAllowanceInPlay(
    gameMode,
    parseScoringToggle(formData, 'shamble_scoring'),
  );
  if (
    mode === 'publish' &&
    allowanceInPlay &&
    (!Number.isInteger(base.hcp_allowance_pct) ||
      base.hcp_allowance_pct < 0 ||
      base.hcp_allowance_pct > 100)
  ) {
    return errorPayload('bad_allowance');
  }

  // Self-påmelding (#199): registration_mode + registration_type. Defaultes
  // i parser-en til ('invite_only', 'solo') når feltene mangler så dagens
  // payload-skjema er bakoverkompatibelt. Cross-field-validering håndhever
  // at team/both kun er gyldig med en game_mode som har lag-konsept —
  // server-side gate beskytter mot DevTools-tampering når UI ellers
  // disabler radio-knappene.
  const registrationMode = parseRegistrationMode(formData);
  if (registrationMode === null) return errorPayload('bad_registration_mode');

  const registrationType = parseRegistrationType(formData);
  if (registrationType === null) return errorPayload('bad_registration_type');

  if (
    (registrationType === 'team' || registrationType === 'both') &&
    !gameModeSupportsTeams(gameMode)
  ) {
    return errorPayload('team_registration_unsupported_mode');
  }

  // For self-påmeldings-modi (open / manual_approval), og for en klubb-
  // turnering med individuell påmelding (#2433, medlemmene melder seg på
  // selv), er spiller-listen valgfri ved publish — spillerne kan komme
  // etterpå. Regelen bor i rosterOptionalAtPublish. Vi sender derfor 'draft'
  // inn til mode-validatoren slik at completeness-sjekkene (partall
  // spillere på best-ball, balansert lag-fordeling osv.) hoppes over.
  // Duplikat-sjekk og bad-team/bad-flight håndheves fortsatt siden de
  // gjelder enhver innsendt rad.
  const effectiveMode = opts.rosterLocked
    ? 'draft'
    : validatorMode(mode, { registrationMode, registrationType, clubScoped: opts.clubScoped === true });
  const modeResult = modeValidators[gameMode](formData, effectiveMode);
  if (!modeResult.ok) {
    return errorPayload(modeResult.errorCode);
  }

  // #2210: selected players without a team (or matchplay side) arrive as
  // `unassigned_player_id`. They stay on the roster with null team/flight —
  // before this they were dropped silently, and a save of an open team game
  // deleted everyone who had signed up without a team. The mode validators
  // stay untouched, so `mode_config.teams_count` never counts these rows. The
  // start guard (`unassigned_teams` / `incomplete_sides`) holds the start
  // until the organiser has placed them (#1669).
  const slottedIds = new Set(modeResult.players.map((p) => p.user_id));
  const unassignedIds = new Set<string>();
  for (const raw of formData.getAll('unassigned_player_id')) {
    const id = String(raw).trim();
    if (!id) continue;
    if (slottedIds.has(id)) return errorPayload('duplicate_player');
    unassignedIds.add(id);
  }
  // Backstop: a publish with a required roster needs every player on a team.
  // The client already blocks it (`playersValidForMode`). An optional roster
  // (open signup, club tournament) runs as 'draft' and keeps them unassigned.
  if (effectiveMode === 'publish' && unassignedIds.size > 0) {
    return errorPayload('bad_team');
  }
  const players: GamePlayerInput[] = [
    ...modeResult.players,
    ...[...unassignedIds].map((user_id) => ({
      user_id,
      team_number: null,
      flight_number: null,
    })),
  ];

  // #369: «Slipp venner direkte inn». Kun gyldig for manual_approval —
  // force-false for alle andre modi så stale form-verdi ikke lekker.
  const letFriendsSkipGate =
    registrationMode === 'manual_approval' &&
    formData.get('let_friends_skip_gate') === '1';

  const signup = parseSignupSettings(formData, {
    registrationMode,
    registrationType,
    gameMode,
    modeConfig: modeResult.mode_config as { team_size?: number },
  });
  if ('errorCode' in signup) return errorPayload(signup.errorCode);

  // #2479: only a format with teams of two or more names them. Singles
  // matchplay's sides, solo formats and Wolf/Round Robin's rotation slots
  // (team_number without team_size) never carry a name, also when the form
  // still posts one from a team format the organiser switched away from.
  const namedTeamFormat =
    ((modeResult.mode_config as { team_size?: number }).team_size ?? 0) >= 2;
  const teamNames = parseTeamNamesFromForm(
    formData,
    namedTeamFormat ? players.flatMap((p) => (p.team_number == null ? [] : [p.team_number])) : [],
  );
  if ('errorCode' in teamNames) return errorPayload(teamNames.errorCode);

  return {
    ...base,
    // #2210: formats with their own percentage in mode_config store 100, the
    // same as the cup generator does. #2570: so does gross shamble, so an old
    // number never stays on a gross round.
    hcp_allowance_pct: allowanceInPlay ? base.hcp_allowance_pct : 100,
    hole_range: opts.holeRule
      ? holeRangeForSave(formData.get(HOLE_CHOICE_FIELD), gameMode, opts.holeRule, opts.nineHoles)
      : FULL_ROUND,
    players,
    game_mode: gameMode,
    mode_config: modeResult.mode_config,
    registration_mode: registrationMode,
    registration_type: registrationType,
    let_friends_skip_gate: letFriendsSkipGate,
    repeat_weekly: parseRepeatWeekly(formData, opts.repeatAllowed),
    evening_reminder: parseEveningReminder(formData),
    tee_interval_minutes: parseTeeInterval(formData, gameMode, opts.teeIntervalAllowed),
    ...signup,
    team_names: buildTeamNamesPayload(teamNames.names, Object.keys(teamNames.names).map(Number)),
  };
}

/**
 * #2479: the `team_name_<N>` fields of the teams that have players, checked by
 * the signup's rule (`validateTeamCardName`). An empty field is no name, and a
 * name on a team without players is not read. Only `get` is used: the app
 * feeds this builder a shim with `get`/`getAll` (`asSharedFormData`).
 */
function parseTeamNamesFromForm(
  formData: FormData,
  teamsWithPlayers: readonly number[],
): { names: TeamNames } | { errorCode: GameValidationErrorCode } {
  const names: TeamNames = {};
  for (const team of new Set(teamsWithPlayers)) {
    const raw = formData.get(`team_name_${team}`);
    if (typeof raw !== 'string') continue;
    const error = validateTeamCardName(raw);
    if (error) {
      return {
        errorCode: error.code === 'teamNameTooShort' ? 'team_name_too_short' : 'team_name_too_long',
      };
    }
    const name = normaliseTeamNameInput(raw);
    if (name !== null) names[team] = name;
  }
  return { names };
}

/**
 * #2482: «Plasser og frist» from the form (`registration_cap`,
 * `signup_deadline` as an Oslo `datetime-local`, `waitlist_enabled` = '1').
 * Only open signup and manual approval take them; any other mode stores
 * none, so a stale field never leaks. Matchplay fills per side and gets no
 * cap and no list (U11). The list switch is open signup's only, kept as the
 * form posts it even without a cap: a cap added later in «Rediger» finds it
 * as it was, on by default (#2482 F3). Without a cap nothing is full, so the
 * list has nothing to hold back.
 * The deadline against the tee-off is the caller's check
 * (`signupDeadlineAfterTeeOff`): only the action knows the tee-off it saves.
 */
export function parseSignupSettings(
  formData: FormData,
  ctx: {
    registrationMode: RegistrationMode;
    registrationType: RegistrationType;
    gameMode: GameMode;
    modeConfig: { team_size?: number } | null;
  },
):
  | { registration_cap: number | null; signup_deadline: string | null; waitlist_enabled: boolean }
  | { errorCode: GameValidationErrorCode } {
  if (ctx.registrationMode !== 'open' && ctx.registrationMode !== 'manual_approval') {
    return { registration_cap: null, signup_deadline: null, waitlist_enabled: false };
  }

  let signup_deadline: string | null = null;
  const rawDeadline = String(formData.get('signup_deadline') ?? '').trim();
  if (rawDeadline !== '') {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(rawDeadline)) {
      return { errorCode: 'bad_signup_deadline' };
    }
    try {
      signup_deadline = parseOsloDateTimeLocal(rawDeadline); // Oslo med vilje, #3099
    } catch {
      return { errorCode: 'bad_signup_deadline' };
    }
  }

  const bounds = organizerCapBounds(ctx.gameMode, ctx.modeConfig);
  let registration_cap: number | null = null;
  const rawCap = String(formData.get('registration_cap') ?? '').trim();
  if (bounds && rawCap !== '') {
    const cap = Number(rawCap);
    if (!Number.isInteger(cap) || cap < bounds.min || cap > bounds.max) {
      return { errorCode: 'bad_registration_cap' };
    }
    registration_cap = cap;
  }

  // `bounds` is null on matchplay, which fills per side: no list there (U11).
  // Teams have none either (U10): their signup is the team form.
  const waitlist_enabled =
    ctx.registrationMode === 'open' &&
    ctx.registrationType !== 'team' &&
    bounds !== null &&
    formData.get('waitlist_enabled') === '1';

  return { registration_cap, signup_deadline, waitlist_enabled };
}

/**
 * #2482 (U13): a deadline after the tee-off is refused. Checked by the
 * actions, which know the tee-off they save; not a DB CHECK, since «Rediger»
 * can move both in one save.
 */
export function signupDeadlineAfterTeeOff(
  signupDeadline: string | null,
  scheduledTeeOffAt: string | null,
): boolean {
  if (signupDeadline == null || scheduledTeeOffAt == null) return false;
  return new Date(signupDeadline).getTime() > new Date(scheduledTeeOffAt).getTime();
}

/**
 * #3199: the organiser can not publish a round with a deadline that has gone
 * out, or move one there. The caller leaves one that stands as it was alone, so
 * a round whose signup closed on time can still be edited. «Gjenta hver uke»
 * makes the next round without a deadline that has passed. When the signup
 * closes is `signupClosure`'s rule.
 */
export function signupDeadlinePassed(signupDeadline: string | null, now: Date = new Date()): boolean {
  return isSignupClosed({ signup_deadline: signupDeadline }, now);
}
