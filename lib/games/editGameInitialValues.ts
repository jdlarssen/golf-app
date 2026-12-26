import 'server-only';
import type { InitialValues } from '@/app/[locale]/admin/games/new/GameForm';
import { buildSetupStepInitialValues } from '@/lib/games/setupStepInitialValues';
import {
  ALL_CATEGORY_IDS,
  type SideCategoryId,
} from '@/lib/scoring/sideTournamentConfig';
import type { GameMode, GameModeConfig } from '@/lib/scoring/modes/types';
import { safeParsePrizes } from '@/lib/games/prizes';
import { parseTeamNames } from '@/lib/games/teamNames';
import { readMinTeeShots } from '@/lib/games/teeShots';
import { isClubTournament } from './registration';
import { isKnockoutBall } from './miniCup';
import { canRepeatWeekly } from './weeklyRepeat';
import { isStandaloneRound } from './flightTeeTimes';
import { storedRoundHoles, type HoleRule } from './holeChoice';
import type { StartType } from './startType';
import { OSLO_ZONE, formatDateTimeLocalInZone, resolveTimeZone } from '@/lib/format/zoneTime';

/**
 * Shared by both edit flows: admin's `/admin/games/[id]/edit` (Sekretariatet)
 * and the creator's `/games/[id]/rediger` (#428, AppShell). The pre-fill logic —
 * narrowing side-tournament categories, restoring per-mode `mode_config`, and
 * locking the mode selector for non-draft games — is intricate enough that
 * duplicating it per flow would invite drift. Pure data-mapping; no DB access.
 */

/**
 * The columns both edit pages select (both add the club/cup/league links:
 * `group_id`, `tournament_id`, `league_round_id`). GameForm posts
 * every field back from state, and state starts from this row, so a column
 * the save writes but the page did not read is reset on every save — that is
 * how `rediger` turned «Slipp venner direkte inn» off (#2258).
 * `editGameInitialValues.test.ts` checks it against the update's columns.
 */
export const EDIT_FORM_COLUMNS =
  'id, name, status, course_id, courses(name), tee_box_id, scheduled_tee_off_at, start_type, hcp_allowance_pct, require_peer_approval, score_visibility, side_tournament_enabled, side_ld_count, side_ctp_count, side_ld_holes, side_ctp_holes, side_disabled_categories, game_mode, mode_config, registration_mode, registration_type, let_friends_skip_gate, entry_fee_kr, payment_link, prizes, repeat_weekly, evening_reminder, tee_interval_minutes, registration_cap, signup_deadline, waitlist_enabled, timezone, team_names, hole_from, hole_to';

/**
 * What both edit pages select: the form's columns plus the club, cup and league
 * links. `buildEditFormInitialValues` reads the club and cup links, and the
 * wizard's resume rule (`lib/wizard/loadDraftResume.ts`, #2269) reads all
 * three: a missing `league_round_id` would open a league-linked draft in the
 * wizard. One home for both routes.
 */
export const EDIT_GAME_SELECT = `${EDIT_FORM_COLUMNS}, group_id, tournament_id, league_round_id, source_game_id, is_round_card`;

export type EditGameRow = {
  id: string;
  name: string;
  // #624 — banenavn for re-lokalisering av auto-genererte spillnavn ved visning.
  // Ikke brukt av buildEditInitialValues; kun for sidetittelen i edit-flatene.
  courses: { name: string } | null;
  status: 'draft' | 'scheduled' | 'active' | 'finished';
  /** #3174: a cup group's scorecard, which both edit pages refuse. */
  is_round_card?: boolean;
  // Nullable since migration 0011 — drafts may not have a course or tee
  // assigned yet.
  course_id: string | null;
  tee_box_id: string | null;
  scheduled_tee_off_at: string | null;
  // #3099: the round's zone. Optional: a row read before 0264 has none, and
  // that round is Norwegian.
  timezone?: string | null;
  // #2258 — optional: the edit pages select it; the revansje prefill does
  // not, so a rematch starts from the first tee unless the organiser ticks it.
  start_type?: StartType;
  hcp_allowance_pct: number;
  require_peer_approval: boolean;
  score_visibility: 'live' | 'reveal';
  side_tournament_enabled: boolean;
  side_ld_count: number;
  side_ctp_count: number;
  // #2283 — the hole per slot (`int[]`, an element may be null). Optional: the
  // edit pages select them, and the rematch row carries them over from the
  // cached game read; a row without them (a test literal) reads as no holes.
  side_ld_holes?: (number | null)[] | null;
  side_ctp_holes?: (number | null)[] | null;
  // v1.2.0 — `text[]` på DB-siden. Vi narrow til SideCategoryId[] etter load.
  side_disabled_categories: string[];
  // Epic #41 — modus + JSONB-config. Mode-lock-guarden i edit-actions
  // krever at form-en sender disse uendret tilbake for publiserte spill.
  game_mode: GameMode;
  // mode_config JSONB — leses for Texas-spesifikke felt (team_size,
  // team_handicap_pct) som ikke har dedikerte kolonner.
  mode_config: GameModeConfig;
  // #199 — self-påmeldings-akser. Pre-fylles inn i form-en så edit-flyten
  // ikke nullstiller admin's valg.
  registration_mode: 'invite_only' | 'manual_approval' | 'open';
  registration_type: 'solo' | 'team' | 'both';
  // #369 — venn-skip-gate for manual_approval.
  let_friends_skip_gate: boolean;
  // #1049 — startkontingent + betalingsmåte (egne kolonner, ikke mode_config).
  // Valgfrie: edit-flytene selekterer dem (pre-fyller), men revansje-flyten
  // (buildRevansjeInitialValues) utelater dem bevisst — en rematch skal ikke
  // dra med seg penge-oppsettet automatisk, arrangøren bestemmer på nytt.
  entry_fee_kr?: number;
  payment_link?: string | null;
  // #2482 — «Plasser og frist». Valgfrie av samme grunn: revansjen starter
  // uten tak og frist, med ventelista på, som et nytt spill.
  registration_cap?: number | null;
  signup_deadline?: string | null;
  waitlist_enabled?: boolean;
  // #1051 — premiebord (jsonb). Valgfri på row-typen; edit-flytene selekterer
  // den (pre-fyller), revansje-flyten utelater den (samme prinsipp som
  // entry_fee — en rematch skal ikke dra premiebordet med automatisk).
  prizes?: unknown;
  // #2460 — «Gjenta hver uke». Optional: the edit pages select it; the rematch
  // row may carry it, and buildRevansjeInitialValues drops it.
  repeat_weekly?: boolean;
  // #2450 — «Minn gjengen på runden». Optional like repeat_weekly: the edit
  // pages select it, and the rematch row carries it from the source round.
  evening_reminder?: boolean;
  // #2451 — minutes between the flights. Optional like repeat_weekly: the
  // rematch row does not carry it, and a new round starts on the default.
  tee_interval_minutes?: number | null;
  // #2479 — the teams' names (jsonb). Optional like tee_interval_minutes: the
  // edit pages select it, the rematch row does not.
  team_names?: unknown;
  // #1385 — koblings-kolonnene. Begge redigeringsrutene selekterer
  // `group_id` og `tournament_id` (admin-edit-ruta også `league_round_id`,
  // for veiviser-intent og fail-closed på cup/liga, se
  // `lib/wizard/draftResumePlan.ts`). Revansje-flyten gjør det ikke, så de er
  // fortsatt VALGFRIE.
  //
  // `buildEditInitialValues` emitterer dem bevisst IKKE. Outputen deles med
  // revansje-prefillen, og en `group_id` emittert der ville stille latt en
  // revansje arve klubb-scopet fra spillet den ble startet fra. Bare
  // `buildEditFormInitialValues` gir `group_id` videre, og bare for
  // redigeringsskjemaene (#2433). #2463 leser dem bare for å avgjøre om et
  // utkast åpnes med «Nå» (`teeOffNowDraft`).
  group_id?: string | null;
  tournament_id?: string | null;
  league_round_id?: string | null;
  // #3198 — the holes the round counts. Optional: a row without them (a test
  // literal) is all 18.
  hole_from?: number;
  hole_to?: number;
  // #2451: a derived game has no start times of its own (`isStandaloneRound`).
  source_game_id?: string | null;
};

export type EditGamePlayerRow = {
  user_id: string;
  // Nullable siden 0030 — solo-modus (stableford) bruker null på begge.
  team_number: number | null;
  flight_number: number | null;
  tee_gender: 'mens' | 'ladies' | 'juniors';
  /** #3105: the player's own tee; null = the round's. Optional for older callers. */
  tee_box_id?: string | null;
  /** #2322: read by «Rediger spill» to count active players without a flight. */
  withdrawn_at?: string | null;
};

/**
 * The stored scramble team handicap (% of the sum) as the form's string, or
 * undefined when the row has no finite number (old data, an older write path).
 * Undefined lets the form seed the default for the team size, which the
 * organiser sees before saving, instead of «undefined» turning into NaN and a
 * blocked save (#2566).
 */
function storedTeamHandicapPct(value: unknown): string | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : undefined;
}

/**
 * #3002 (F23): the stored scramble rule as the form's choice. `null` = the
 * game has no key (created before #3002): the field shows «Egen prosent» and
 * posts no rule, so a save never adds the key. Undefined for other formats.
 */
function storedTeamHandicapRule(config: GameModeConfig): 'ngf' | 'pct' | null | undefined {
  if (
    config.kind !== 'texas_scramble' &&
    config.kind !== 'ambrose' &&
    config.kind !== 'florida_scramble'
  ) {
    return undefined;
  }
  if (config.team_handicap_rule === 'ngf_weighted') return 'ngf';
  if (config.team_handicap_rule === 'sum_pct') return 'pct';
  return null;
}

/**
 * `datetime-local` inputs want 'YYYY-MM-DDTHH:mm' in browser-local time, but
 * the DB stores `timestamptz` (UTC instant). We pre-format the value as the
 * wall clock in `zone` (the round's zone for the tee-off, #3099; Oslo for the
 * signup deadline) so the input shows the same time the organiser originally
 * picked — regardless of where the browser thinks it is right now.
 */
export function formatForDateTimeLocal(iso: string | null, zone: string = OSLO_ZONE): string {
  if (!iso) return '';
  return formatDateTimeLocalInZone(iso, zone);
}

/** `true` for a draft without a tee-off that could have chosen «Nå» (#2463), else left out. */
function teeOffNowDraft(game: EditGameRow): true | undefined {
  const could =
    game.status === 'draft' &&
    game.scheduled_tee_off_at == null &&
    !game.group_id &&
    !game.tournament_id &&
    !game.league_round_id;
  return could ? true : undefined;
}

/**
 * #2460: «Gjenta hver uke» as stored, so a draft and «Rediger spill» open with
 * it as it was. A cup match or league round can never repeat; the form cannot
 * see those links, so it is told here (`repeat_weekly_linked`).
 */
function repeatWeeklyValues(
  game: EditGameRow,
): Pick<InitialValues, 'repeat_weekly' | 'repeat_weekly_linked'> {
  return {
    repeat_weekly: game.repeat_weekly ?? false,
    repeat_weekly_linked: !canRepeatWeekly({
      tournamentId: game.tournament_id,
      leagueRoundId: game.league_round_id,
      sourceGameId: null,
      groupId: null,
      teeOffNow: false,
      isKnockoutBall: isKnockoutBall(game.mode_config),
      // The links only: a draft can change its format in the form.
      gameMode: null,
    }),
  };
}

/**
 * #2451: the minutes between the flights as stored, and whether the round may
 * have start times at all. A row without the column (the rematch) leaves the
 * value out, so the new round starts on the default; null stays null, so a
 * round from before #2451 opens with no interval chosen.
 */
function teeIntervalValues(
  game: EditGameRow,
): Pick<InitialValues, 'tee_interval_minutes' | 'tee_interval_linked'> {
  return {
    tee_interval_minutes: game.tee_interval_minutes,
    tee_interval_linked:
      !isStandaloneRound({
        tournamentId: game.tournament_id,
        leagueRoundId: game.league_round_id,
        sourceGameId: game.source_game_id,
      }) || undefined,
  };
}

/**
 * #3198: the holes as stored, and whether the organiser may change them here.
 * The save judges the same row by the same rule (`updateGameInternal`).
 */
function holeRuleOf(game: EditGameRow): HoleRule | undefined {
  if (game.hole_from === undefined || game.hole_to === undefined) return undefined;
  return storedRoundHoles({ hole_from: game.hole_from, hole_to: game.hole_to }, game.game_mode, {
    tournamentId: game.tournament_id,
    leagueRoundId: game.league_round_id,
    sourceGameId: game.source_game_id,
  });
}

/**
 * #2450: «Minn gjengen på runden» as stored, and whether the round may have it
 * at all. A row without the column leaves the value out, so the form starts on
 * (the default). A cup match, league round or derived game never gets the
 * reminder; the form cannot see those links, so it is told here.
 */
function eveningReminderValues(
  game: EditGameRow,
): Pick<InitialValues, 'evening_reminder' | 'evening_reminder_linked'> {
  return {
    ...(game.evening_reminder !== undefined ? { evening_reminder: game.evening_reminder } : {}),
    evening_reminder_linked:
      !isStandaloneRound({
        tournamentId: game.tournament_id,
        leagueRoundId: game.league_round_id,
        sourceGameId: game.source_game_id,
      }) || undefined,
  };
}

export function buildEditInitialValues(
  game: EditGameRow,
  playerRows: EditGamePlayerRow[],
): InitialValues {
  // Narrow `text[]` fra DB til SideCategoryId[]. CHECK-constraint i migrasjon
  // 0026 garanterer at alle verdier er gyldige; defensiv filter her fanger en
  // hypotetisk drift hvis nye kategorier landerer i koden uten å være lagt til
  // i DB-constraintet.
  const validIds = new Set<string>(ALL_CATEGORY_IDS);
  const zone = resolveTimeZone(game.timezone);
  const loadedDisabledCategories: SideCategoryId[] = (
    game.side_disabled_categories ?? []
  ).filter((id): id is SideCategoryId => validIds.has(id));

  const playerGenders: Record<string, 'M' | 'D' | 'J'> = {};
  const playerTeeBoxes: Record<string, string> = {};
  for (const p of playerRows) {
    playerGenders[p.user_id] =
      p.tee_gender === 'ladies' ? 'D' : p.tee_gender === 'juniors' ? 'J' : 'M';
    if (p.tee_box_id) playerTeeBoxes[p.user_id] = p.tee_box_id;
  }

  return {
    name: game.name,
    // course_id / tee_box_id may be null on a draft. The form treats undefined
    // as "not chosen yet", so coerce with ??.
    course_id: game.course_id ?? undefined,
    tee_box_id: game.tee_box_id ?? undefined,
    scheduled_tee_off_at: formatForDateTimeLocal(game.scheduled_tee_off_at, zone),
    // #3099: the edit keeps the round's zone; the wizard reads the clock in it.
    timezone: zone,
    // #2463: a draft saved with «Nå» has no tee-off, so it opens with «Nå»
    // chosen again. Not for a club, cup or league game: those never offer it
    // (the wizard checks the intent too). A rematch row is never a draft.
    tee_off_now: teeOffNowDraft(game),
    ...repeatWeeklyValues(game),
    ...eveningReminderValues(game),
    ...teeIntervalValues(game),
    hole_rule: holeRuleOf(game),
    ...(game.team_names !== undefined ? { team_names: parseTeamNames(game.team_names) } : {}),
    hcp_allowance_pct: String(game.hcp_allowance_pct),
    require_peer_approval: game.require_peer_approval,
    score_visibility: game.score_visibility,
    // Edit flows redirect away from active/finished games, so lock_score_visibility
    // is always false here. Threaded through anyway so the form's lock-state UI
    // stays a function of props, not of where the form happens to be rendered.
    lock_score_visibility: false,
    side_tournament_enabled: game.side_tournament_enabled,
    side_ld_count: game.side_ld_count,
    side_ctp_count: game.side_ctp_count,
    side_ld_holes: game.side_ld_holes,
    side_ctp_holes: game.side_ctp_holes,
    // v1.2.0 — pre-populer kategori-velgeren med det som ligger lagret. For
    // spill opprettet før migrasjon 0026 vil dette være et tomt array (DB
    // default), som tilsvarer Full pakke; vi respekterer det heller enn å
    // overstyre til Klassisk, fordi det er en bevisst lagret state.
    side_disabled_categories: loadedDisabledCategories,
    // Same shape as lock_score_visibility — the status guard means active/finished
    // games never reach this branch. Future-proofed for a hypothetical read-only
    // view of locked games.
    lock_side_tournament: false,
    player_genders: playerGenders,
    // #3105: the players with their own tee; everyone else plays the round's.
    player_tee_boxes: playerTeeBoxes,
    players: playerRows.map((p) => ({
      user_id: p.user_id,
      team_number: p.team_number,
      flight_number: p.flight_number,
    })),
    // Epic #41 — pre-fyller modus + lås for ikke-draft spill. Backend
    // mode-lock-guard avviser bytte etter publisering, så UI-en speiler
    // dette ved å vise modus-tile-ene som disabled. Lagstørrelse-en
    // utledes av GameForm fra modus; for Texas leser vi den fra mode_config
    // siden den er valgbar (2 eller 4).
    game_mode: game.game_mode,
    lock_game_mode: game.status !== 'draft',
    // Texas-spesifikke felt: leses fra mode_config (JSONB). Andre modi har
    // ingen ekstra konfig å pre-fylle utover game_mode + (avledet) team_size.
    team_size:
      game.mode_config.kind === 'texas_scramble'
        ? game.mode_config.team_size
        : game.mode_config.kind === 'ambrose'
          ? game.mode_config.team_size
          : game.mode_config.kind === 'florida_scramble'
            ? game.mode_config.team_size
            : game.mode_config.kind === 'stableford' ||
                game.mode_config.kind === 'modified_stableford'
              ? game.mode_config.team_size
              : game.mode_config.kind === 'shamble'
                ? game.mode_config.team_size
                : undefined,
    // Setup-step formats (Wolf/Nassau/Skins/Nines/Shamble): pre-fill stored
    // mode_config fields so useGameFormState restores the admin's choices.
    // buildSetupStepInitialValues returns {} for all other mode kinds.
    ...buildSetupStepInitialValues(game.mode_config),
    // #2580 «Hvem sitt utslag»: one home for all four formats. A scheduled
    // game shows it locked; the hidden field posts it back on save.
    min_tee_shots: readMinTeeShots(game.game_mode, game.mode_config),
    texas_team_handicap_pct:
      game.mode_config.kind === 'texas_scramble'
        ? storedTeamHandicapPct(game.mode_config.team_handicap_pct)
        : undefined,
    ambrose_team_handicap_pct:
      game.mode_config.kind === 'ambrose'
        ? storedTeamHandicapPct(game.mode_config.team_handicap_pct)
        : undefined,
    florida_team_handicap_pct:
      game.mode_config.kind === 'florida_scramble'
        ? storedTeamHandicapPct(game.mode_config.team_handicap_pct)
        : undefined,
    team_handicap_rule: storedTeamHandicapRule(game.mode_config),
    // Round Robin (#337) and the matchplay formats (#2444): the allowance
    // lives in mode_config.allowance_pct. Without pre-fill, an edit save
    // silently resets it to the form's default.
    round_robin_allowance_pct:
      game.mode_config.kind === 'round_robin'
        ? game.mode_config.allowance_pct
        : undefined,
    fourball_allowance_pct:
      game.mode_config.kind === 'fourball_matchplay' ? game.mode_config.allowance_pct : undefined,
    foursomes_allowance_pct:
      game.mode_config.kind === 'foursomes_matchplay' ? game.mode_config.allowance_pct : undefined,
    greensome_allowance_pct:
      game.mode_config.kind === 'greensome_matchplay' ? game.mode_config.allowance_pct : undefined,
    chapman_allowance_pct:
      game.mode_config.kind === 'chapman_matchplay' ? game.mode_config.allowance_pct : undefined,
    gruesome_allowance_pct:
      game.mode_config.kind === 'gruesome_matchplay' ? game.mode_config.allowance_pct : undefined,
    registration_mode: game.registration_mode,
    registration_type: game.registration_type,
    // #2258: pre-fills «Shotgun-start» so a save keeps it.
    start_type: game.start_type,
    // #369: pre-fyller venn-skip-gate-checkbox i edit-flyten.
    let_friends_skip_gate: game.let_friends_skip_gate,
    // #1049: pre-fyller startkontingent + betalingsmåte. 0/utelatt → undefined
    // så feltet vises tomt (av) i stedet for «0» (og revansje ikke drar det med).
    entry_fee_kr: (game.entry_fee_kr ?? 0) > 0 ? game.entry_fee_kr : undefined,
    payment_link: game.payment_link ?? undefined,
    ...(game.tournament_id ? { cup_linked: true } : {}),
    // #2482: pre-fyller «Plasser og frist». Fristen som Oslo-`datetime-local`.
    // Utelatt (revansjen) → som et nytt spill.
    ...(game.waitlist_enabled !== undefined
      ? {
          registration_cap: game.registration_cap ?? null,
          signup_deadline: formatForDateTimeLocal(game.signup_deadline ?? null),
          waitlist_enabled: game.waitlist_enabled,
        }
      : {}),
    // #1051: pre-fyller premiebordet. safeParsePrizes → [] når ingen/ugyldig,
    // så draften starter tom. Revansje utelater game.prizes → tom draft.
    prizes: safeParsePrizes(game.prizes),
  };
}

/**
 * The edit forms' initial values (#2433): `buildEditInitialValues` plus
 * `group_id` for a club tournament, so «Rediger spill» knows the members sign
 * up themselves and saves a club tournament with an empty roster. Only the two
 * edit pages call this, never the rematch prefill (a rematch must not inherit
 * the club).
 *
 * `group_id` is added only when both hold:
 * - `isClubTournament`: a cup match in a club cup also has `group_id`, but it
 *   is a cup match with a fixed roster, not a club tournament.
 * - `registration_mode === 'invite_only'`: with `group_id` the #643 lock in
 *   `useGameFormState` forces `invite_only`, and GameForm posts that. An older
 *   club game on «Åpen»/«Godkjenning» would have its mode changed, and with
 *   «Lag» it could no longer be saved (roster required, mode choice hidden,
 *   format locked). Without `group_id` it is edited and saved exactly as before.
 */
export function buildEditFormInitialValues(
  game: EditGameRow,
  playerRows: EditGamePlayerRow[],
): InitialValues {
  const values = {
    ...buildEditInitialValues(game, playerRows),
    ...(isKnockoutBall(game.mode_config) ? { knockout_ball: true } : {}),
  };
  if (
    isClubTournament({ groupId: game.group_id, tournamentId: game.tournament_id }) &&
    game.registration_mode === 'invite_only'
  ) {
    // isClubTournament guarantees a non-empty id.
    return { ...values, group_id: game.group_id ?? undefined };
  }
  return values;
}

/** What the edit form was drawn from, for `StoredRound`: the round, and each player by id. */
export function storedRound(game: EditGameRow, playerRows: EditGamePlayerRow[]) {
  return {
    game: JSON.stringify(buildEditFormInitialValues(game, [])),
    players: Object.fromEntries(
      playerRows.map((p) => [p.user_id, `${p.team_number} ${p.flight_number} ${p.tee_gender} ${p.tee_box_id}`]),
    ),
  };
}
