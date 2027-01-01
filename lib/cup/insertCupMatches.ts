import 'server-only';
import { randomUUID } from 'node:crypto';
import type { CupBatchMatch } from './matchPlan';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { getAdminClient } from '@/lib/supabase/admin';
import { cupMatchAllowance, sameAllowance, type CupAllowancePcts } from './cupMatchAllowance';
import type { CupInsertMatch, RoundCardInsert, RoundMatchInsert } from './roundPlan';
import { chunks } from '@/lib/stats/chunks';
import { resolveScheduledTeeOffAt } from './splitDayLineup';
import { ratedTeeGender } from '@/lib/games/teeChoice';
import { cupTeeGender } from './cupTeeGender';
import { getRatingForGender, type TeeBoxRatings } from '@/lib/games/teeRating';
import { calculateCourseHandicap } from '@/lib/scoring/courseHandicap';
import { greensomeTeamHandicap } from '@/lib/scoring/modes/greensomeMatchplay';
import type { GameModeConfig } from '@/lib/scoring/modes/types';
import type { CupBundleFormat } from './cupPairing';
import { FULL_ROUND, rangeForSegment, segmentForRange, type HoleRange } from '@/lib/scoring/holeSegment';
import { stampNewMatchConfig } from '@/lib/games/modeConfigEdit';

/**
 * Innsettings-kjernen for cup-matcher — delt av generer-veiviseren (#219/#1441)
 * og kaptein-uttakets avdekking (#1884).
 *
 * Flyttet hit fra `app/[locale]/admin/cup/[id]/generer/actions.ts` da avdekkingen
 * fikk bruk for nøyaktig samme skriving: en avdekket økt ER en batch matcher,
 * bare med kapteinenes paring i stedet for generatorens. Å duplisere de ~150
 * linjene ville gitt to hjem for hvordan en cup-match ser ut i databasen —
 * mode_config, allowance, tee-kjønn, rollback — og AGENTS.md-felle 4 sier at en
 * regel har ett hjem.
 *
 * Fila er `server-only`, ikke `'use server'`: generer-actions-fila er en
 * action-modul og kan derfor ikke eksportere rene helpere selv. Alt her er
 * uendret oppførsel fra før flyttingen; gating, tak-vakter, plan-lesing og
 * redirect ble værende hos kallerne, som eier sine egne regler.
 */

/** Det veiviseren viser per spiller: kjønn og nivå (→ tee-sett) + rå HCP-indeks. */
export type CupProfile = { gender: string | null; level?: string | null; hcpIndex: number };

/**
 * Én match i batch-inputen: enten en av de tre eldre presetenes
 * `PlannedMatch` (aldri `sourceId`/bunt-segment) eller splittet-cup-dagens
 * `PlannedBundleMatch` (#1441, D4). `teamStrokesOverride` (D10) er IKKE en
 * del av `cupPairing.ts`s rene planleggingstyper — `generateSplitDayPlan` vet
 * ingenting om arrangørens manuelt tastede lag-slag, det er et felt kalleren
 * legger på FØR den sender planen hit.
 */
export type { CupBatchMatch };

export type CupBatchError = { error: string };

const MATCH_LABEL_MAX = 80;
const GAME_NAME_MAX = 120;

/**
 * True for en bunt-match (#1441, D12): segment ≠ 'full', eller en
 * `sourceId` (avledet). Slike matcher settes med `score_visibility='reveal'`
 * — ordinære matcher (alle tre eldre presetene) beholder DB-default 'live'
 * ved å utelate feltet fra inserten.
 */
function isBundleMatch(match: CupBatchMatch): boolean {
  return (
    (match.segment !== undefined && match.segment !== 'full') ||
    Boolean(match.sourceId)
  );
}

/** Plukker tee-ratingsettene ut av en `tee_boxes`-rad. */
export function teeRatingsFrom(row: Record<string, unknown>): TeeBoxRatings {
  const num = (key: string): number | null => {
    const value = row[key];
    return typeof value === 'number' ? value : null;
  };
  return {
    slope_mens: num('slope_mens'),
    course_rating_mens: num('course_rating_mens'),
    par_total_mens: num('par_total_mens'),
    slope_ladies: num('slope_ladies'),
    course_rating_ladies: num('course_rating_ladies'),
    par_total_ladies: num('par_total_ladies'),
    slope_juniors: num('slope_juniors'),
    course_rating_juniors: num('course_rating_juniors'),
    par_total_juniors: num('par_total_juniors'),
  };
}

/**
 * Spillehandicapet på planens tee for én spiller — server-sidens kopi av
 * veiviserens `computeSpillehandicap` (GenerateMatchesWizard.tsx). Samme
 * fallback som der: mangler teen ratingsett for spillerens kjønn, brukes den
 * rå HCP-indeksen. Samme koersjon som `GenerateMatches.tsx` gjør på
 * `hcp_index` (`Number(... ?? 0)`), så tallene her og i UI-en er identiske.
 */
function playingHandicapOf(
  profile: CupProfile | undefined,
  tee: TeeBoxRatings,
): number {
  const hcpIndex = profile?.hcpIndex ?? 0;
  const rating = getRatingForGender(tee, cupTeeGender(profile, tee));
  if (!rating) return hcpIndex;
  return calculateCourseHandicap({
    hcpIndex,
    slope: rating.slope,
    courseRating: rating.courseRating,
    par: rating.par,
  });
}

/**
 * #1628: forslaget veiviseren pre-fylte greensomens lag-slag-felt med,
 * regnet ut PÅ NYTT server-side. Serveren er fasit ved submit (#1472-
 * prinsippet) — og et forslag klienten kunne ha diktet opp duger ikke som
 * fasit for «har arrangøren rørt feltet?» ved runde-start.
 *
 * Speiler `greensomeDefaultOrFallback` i veiviseren: 60/40-formelen på begge
 * spilleres spillehandicap, og 0 for et par som ikke har nøyaktig to spillere
 * (kan ikke skje med gyldig bunt-output, men skal ikke krasje batchen).
 */
function greensomeAutoTeamStrokes(
  side: string[],
  profiles: Map<string, CupProfile>,
  tee: TeeBoxRatings,
): number {
  if (side.length !== 2) return 0;
  return greensomeTeamHandicap(
    playingHandicapOf(profiles.get(side[0]), tee),
    playingHandicapOf(profiles.get(side[1]), tee),
  );
}

/**
 * Bygger mode_config i samme form som de manuelt opprettede cup-matchene lagrer
 * (verifisert mot prod): singles = `{kind, team_size:1}` (pluss
 * `match_strokes: 'difference'` fra revisjonen 20.11), 2v2-format =
 * `{kind, team_size:2, teams_count:2, allowance_pct}` (four-ball pluss
 * `match_strokes: 'difference'` fra #2997). Alle matchspillformatene får
 * `par_strokes: 'difference'` (#2941). best_ball (#1441, D4)
 * og greensomes `team_strokes_override` (#1441, D10) er splittet-cup-dagens
 * tilskudd.
 *
 * Hvorvidt `allowance_pct` skal med avgjøres IKKE her, men av
 * `cupMatchAllowance` (#1539/#1551) — den er det ene stedet som bestemmer om
 * allowancen bor på `games`-raden eller i mode_config, slik at de to feltene
 * ikke kan settes uavhengig og trekke allowancen to ganger.
 */
export function cupMatchModeConfig(
  format: CupBundleFormat,
  allowances: CupAllowancePcts,
  teamStrokesOverride?: { team1: number; team2: number },
  teamStrokesOverrideAuto?: { team1: number; team2: number },
): GameModeConfig {
  if (format === 'singles_matchplay') {
    // Audit 2026-11-20: a new cup singles match gives the higher handicap the
    // difference, like every new singles match (`stampNewMatchConfig`).
    return stampNewMatchConfig({
      kind: 'singles_matchplay',
      team_size: 1,
    } as GameModeConfig);
  }
  const { modeConfigAllowancePct } = cupMatchAllowance(format, allowances);
  if (format === 'best_ball') {
    // #1539/#1551: best_ball bærer allowancen på `games.hcp_allowance_pct`
    // (anvendt ved frysing), ikke her — motoren
    // (`lib/scoring/modes/bestBall.ts`) leser det frosne banehandicapet rått,
    // og `computeCupBestBallAward` gjør nå det samme. Feltet ble tidligere
    // lagret her OG anvendt av cup-poenget, mens kampens egen tavle brukte den
    // frosne verdien — de to flatene viste da ulikt antall slag.
    return {
      kind: 'best_ball',
      team_size: 2,
      teams_count: 2,
    } as GameModeConfig;
  }
  // #2997: a new cup four-ball match gives the lowest 0 and the others the
  // share of the difference (`stampNewMatchConfig`). #2941: every match play
  // format gets the par rule from it too; best ball returned above.
  return stampNewMatchConfig({
    kind: format,
    team_size: 2,
    teams_count: 2,
    allowance_pct: modeConfigAllowancePct,
    // #1441 (D10): kun greensome forstår feltet (arrangørens manuelle
    // lag-slag) — andre lag-format ignorerer det bevisst, se
    // `cupMatchModeConfig`s JSDoc og `greensomeMatchplay.ts`.
    // #1628: forslaget vi selv regnet ut lagres ved siden av overstyringen,
    // slik at runde-starten kan avgjøre om arrangøren har rørt feltet.
    ...(format === 'greensome_matchplay' && teamStrokesOverride
      ? {
          team_strokes_override: teamStrokesOverride,
          ...(teamStrokesOverrideAuto
            ? { team_strokes_override_auto: teamStrokesOverrideAuto }
            : {}),
        }
      : {}),
  } as GameModeConfig);
}

/** Alt kjernen trenger å vite som IKKE står i selve match-lista. */
export type InsertCupMatchesContext = {
  /**
   * Klienten skrivingen skal gå gjennom. Veiviseren sender request-klienten
   * (RLS-policyene 0071 dekker oppretterens egne rader); avdekkingen sender
   * admin-klienten, siden kapteinen som utløser den ikke er cupens skaper.
   */
  client: SupabaseClient<Database>;
  tournamentId: string;
  cupName: string;
  groupId: string | null;
  courseId: string;
  teeBoxId: string;
  teeRatings: TeeBoxRatings;
  allowances: CupAllowancePcts;
  scheduledTeeOffAt: string | undefined;
  /** `games.created_by` — cupens arrangør, ikke nødvendigvis den som klikket. */
  createdBy: string;
  /**
   * The id each game gets, from its plan-local id. A built round (#3174) gives
   * ids the same request would give again, so two of them at once cannot both
   * be written. Left out: a random id.
   */
  gameIdOf?: (planId: string) => string;
};

/** The columns of a `games` row that differ between the kinds of cup game. */
type CupGameColumns = Pick<
  Database['public']['Tables']['games']['Insert'],
  | 'game_mode'
  | 'mode_config'
  | 'hcp_allowance_pct'
  | 'score_visibility'
  | 'is_round_card'
  | 'cup_win_points'
  | 'cup_tie_points'
>;

/**
 * A built round (#3174): the group's scorecard, or a match that reads it.
 *
 * The scorecard is ordinary stroke play on the full handicap. It decides
 * nothing, so no share is taken from it; each match takes its own. `team_ball`
 * says on which holes the team shares a ball (`cardModeOf`). Neither kind
 * sets `score_visibility`: a new round shows its standing while it is played
 * (DB default 'live'), unlike the split day's bundle.
 */
export function roundGameColumns(match: RoundCardInsert | RoundMatchInsert): CupGameColumns {
  if (match.kind === 'roundCard') {
    return {
      game_mode: 'solo_strokeplay',
      mode_config: {
        kind: 'solo_strokeplay',
        team_size: 1,
        ...(match.teamBall.length > 0 ? { team_ball: match.teamBall.map((stretch) => ({ ...stretch })) } : {}),
      },
      hcp_allowance_pct: 100,
      is_round_card: true,
    };
  }
  const allowances = sameAllowance(match.allowancePct);
  return {
    game_mode: match.format,
    mode_config: cupMatchModeConfig(match.format, allowances),
    hcp_allowance_pct: cupMatchAllowance(match.format, allowances).hcpAllowancePct,
    cup_win_points: match.winPoints,
    cup_tie_points: match.tiePoints,
  };
}

function rangeOf(match: CupInsertMatch): HoleRange {
  if (match.kind === 'roundCard') return FULL_ROUND;
  if (match.kind === 'roundMatch') return match.holes;
  return rangeForSegment(match.segment ?? 'full');
}

function sourceIdOf(match: CupInsertMatch): string | undefined {
  return match.kind === 'roundCard' ? undefined : match.sourceId;
}

type GameInsert = Database['public']['Tables']['games']['Insert'];
type GamePlayerInsert = Database['public']['Tables']['game_players']['Insert'];

/**
 * Rows per insert (#3174). One row at a time took 16.6 s for 81 matches, and a
 * cup can have 300. One statement for all of them would hold its locks for the
 * whole write and put every row in one request body.
 */
const GAMES_PER_INSERT = 100;
const PLAYERS_PER_INSERT = 400;

/** Another request has written a game with the same id (`gameIdOf`). */
function isTakenGameId(error: { code?: string; message?: string } | null): boolean {
  return error?.code === '23505' && (error.message ?? '').includes('games_pkey');
}

/**
 * Deletes games a batch wrote, and says if it did. game_players goes with them
 * by FK (`on delete cascade`, 0001), and a host takes its derived games (0151).
 *
 * #2064: the delete is checked, not trusted (AGENTS.md trap 2). At least one
 * row, not exactly N: a host's CASCADE already took its derived games, so the
 * count is lower than the ids we send. `false` means half-built games are left
 * behind, and "try again" would add a second batch next to them.
 */
export async function deleteCupGames(
  client: SupabaseClient<Database>,
  tournamentId: string,
  gameIds: readonly string[],
): Promise<boolean> {
  // The hosts come first in the list, so the first request takes them and, by
  // CASCADE, every match under them. The later ones may then find nothing.
  let deletedCount = 0;
  for (const ids of chunks(gameIds)) {
    const { data: deleted, error } = await client
      .from('games')
      .delete()
      .in('id', ids)
      .select('id');
    deletedCount += deleted?.length ?? 0;
    if (error || deletedCount === 0) {
      console.error('[cup] deleteCupGames failed', { tournamentId, gameIds, error });
      return false;
    }
  }
  return true;
}

export type InsertCupMatchesResult = { gameIds: string[] } | CupBatchError;

/**
 * #1441 (D3): en `sourceId` som ikke peker på en HOST-match i den samme planen
 * er en manipulert payload.
 *
 * Egen eksport fordi rekkefølgen er en del av kontrakten: veiviseren avviser
 * dette FØR den leser cupen, planen og teen, slik at en tuklet payload aldri
 * kommer forbi det første steget. `insertCupMatches` kaller den om igjen for
 * egen del — sjekken er ren og gratis, og kjernen skal ikke stole på at hver
 * framtidig kaller har husket den.
 */
export function hasValidSourceMatches(matches: readonly CupInsertMatch[]): boolean {
  const hostPlanIds = new Set(
    matches.filter((m) => !sourceIdOf(m)).map((m) => m.id),
  );
  return matches
    .map(sourceIdOf)
    .every((sourceId) => !sourceId || hostPlanIds.has(sourceId));
}

/**
 * Setter inn en batch cup-matcher (games + game_players), med to-pass for
 * splittet-cup-dagens avledede matcher og full rollback ved feil.
 *
 * Speiler den manuelle per-match-stien (`createGameInternal` med `intent=cup`):
 * hver match blir en `games`-rad med status `'scheduled'`, `tournament_id`-FK og
 * `tournament_match_label`, pluss `game_players` med `team_number` 1/2 og
 * `accepted_at` satt. `course_handicap` settes IKKE her — det fryses når runden
 * faktisk startes, akkurat som for enkelt-opprettede cup-matcher. Kolonner med
 * DB-default (require_peer_approval, registration_*, side_*) utelates bevisst og
 * arves fra schema-default — `score_visibility` likeså for ORDINÆRE matcher.
 *
 * To-pass insert (#1441, D3/D4): en bunt-match uten `sourceId` (greensome/
 * best-ball-host) MÅ eksistere i DB før en avledet singles-match kan peke på
 * den via `source_game_id`. De tre eldre presetene — og kaptein-uttaket, som
 * alltid lager hele matcher — har ingen avledede matcher og går uendret gjennom
 * kun host-passet. A built round (#3174) uses the same two passes: the groups'
 * scorecards first, then the matches that read them.
 */
export async function insertCupMatches(
  ctx: InsertCupMatchesContext,
  matches: CupInsertMatch[],
): Promise<InsertCupMatchesResult> {
  const {
    client,
    tournamentId,
    cupName,
    groupId,
    courseId,
    teeBoxId,
    teeRatings,
    allowances,
    scheduledTeeOffAt,
    createdBy,
  } = ctx;

  // #1441 (D3): to-pass — host-matcher (uten `sourceId`) må finnes i DB før
  // avledede matcher kan peke på dem via `source_game_id`. En `sourceId` som
  // ikke matcher en `id` blant HOST-matchene i DENNE planen er en manipulert
  // payload → avvis før noe insertes (ingen batch å rulle tilbake).
  if (!hasValidSourceMatches(matches)) {
    return { error: 'invalid_source_match' };
  }
  const hostMatches = matches.filter((m) => !sourceIdOf(m));
  const derivedMatches = matches.filter((m) => sourceIdOf(m));

  // Resolve tee_gender + HCP-indeks per player from their profile in one
  // round-trip. Admin-client (#1628): `hcp_index` er input til greensomens
  // auto-forslag, og en klubb-admin ser ikke fremmede `users`-rader under RLS
  // — samme grep og begrunnelse som deltakerlista i `GenerateMatches.tsx`.
  const userIds = Array.from(
    new Set(matches.flatMap((m) => [...m.side1, ...m.side2])),
  );
  const { data: roster, error: rosterError } = await getAdminClient()
    .from('users')
    .select('id, gender, level, hcp_index')
    .in('id', userIds);
  // #1718: en feilet lesing ga tidligere et tomt kart, og HELE batchen ble
  // generert med 'mens'-tee og hcpIndex 0 — stille feil slag for alle. Stopp
  // før første insert; ingenting er skrevet, så det er ingenting å kompensere.
  // (En DELVIS rad-mengde er derimot ikke en feil — se `?? null`/`?? 0` under.)
  if (rosterError) {
    console.error('[cup] insertCupMatches profile read failed', {
      tournamentId,
      error: rosterError,
    });
    return { error: 'profile_read_failed' };
  }
  const profileById = new Map<string, CupProfile>(
    (roster ?? []).map((u) => [
      u.id as string,
      {
        gender: (u.gender as string | null) ?? null,
        level: u.level ?? null,
        // Supabase leverer numerics som string i noen oppsett — samme
        // koersjon som veiviserens `Number(u?.hcp_index ?? 0)`.
        hcpIndex: Number((u as { hcp_index?: number | string }).hcp_index ?? 0),
      },
    ]),
  );

  // Flere kall, og hvert er for seg: feiler ett, står radene fra de forrige igjen.
  // Samle de innsatte game-id-ene og rull hele batchen tilbake ved feil, ellers
  // blir en halvbygd cup liggende som eier ikke kan rydde (#675; samme symptom
  // som #641).
  //
  // Only ids the database has confirmed are collected. An insert that failed
  // because the ids were taken (`gameIdOf`) must never delete the games that
  // have them.
  const insertedGameIds: string[] = [];
  const rollbackBatch = async (original: CupBatchError): Promise<CupBatchError> =>
    insertedGameIds.length === 0 || (await deleteCupGames(client, tournamentId, insertedGameIds))
      ? original
      : { error: 'rollback_failed' };

  /** The columns of a match from the wizard or the captains' picks. */
  function wizardGameColumns(match: CupBatchMatch): CupGameColumns {
    // #1628: bare greensome-matcher med en overstyring får et auto-spor —
    // uten overstyring er det ingenting å avgjøre «urørt» for.
    const teamStrokesOverrideAuto =
      match.format === 'greensome_matchplay' && match.teamStrokesOverride
        ? {
            team1: greensomeAutoTeamStrokes(match.side1, profileById, teeRatings),
            team2: greensomeAutoTeamStrokes(match.side2, profileById, teeRatings),
          }
        : undefined;
    return {
      game_mode: match.format,
      mode_config: cupMatchModeConfig(
        match.format,
        allowances,
        match.teamStrokesOverride,
        teamStrokesOverrideAuto,
      ),
      // #1539/#1551: settes ALLTID eksplisitt, aldri arvet fra DB-defaulten
      // (100). For best_ball og singel er dette hjemmet til allowancen — den
      // anvendes når `startScheduledGame` fryser `game_players.course_handicap`,
      // og alle flater leser den frosne verdien rått etterpå. For de øvrige
      // formatene er 100 en aktiv beslutning: de anvender sin egen
      // `mode_config.allowance_pct` ved beregning, oppå et rått frosset tall.
      hcp_allowance_pct: cupMatchAllowance(match.format, allowances).hcpAllowancePct,
      // #1441 (D12): kun bunt-matcher gates blinde — ordinære matcher
      // utelater feltet og arver DB-default 'live' (dagens oppførsel).
      ...(isBundleMatch(match) ? { score_visibility: 'reveal' } : {}),
    };
  }

  const gameIdByPlanId = new Map(
    matches.map((m) => [m.id, ctx.gameIdOf?.(m.id) ?? randomUUID()]),
  );
  // One insert is one transaction, so `now()` would give every row in it the
  // same `created_at`, and the cup lists its matches by that column.
  const createdFrom = Date.now();
  const orderByPlanId = new Map([...hostMatches, ...derivedMatches].map((m, i) => [m.id, i]));

  function gameRow(match: CupInsertMatch): GameInsert {
    const range = rangeOf(match);
    const sourceId = sourceIdOf(match);
    return {
      id: gameIdByPlanId.get(match.id),
      created_at: new Date(createdFrom + (orderByPlanId.get(match.id) ?? 0)).toISOString(),
      name: `${cupName} – ${match.label}`.slice(0, GAME_NAME_MAX),
      course_id: courseId,
      tee_box_id: teeBoxId,
      status: 'scheduled',
      ...(match.kind ? roundGameColumns(match) : wizardGameColumns(match)),
      created_by: createdBy,
      tournament_id: tournamentId,
      tournament_match_label: match.label.slice(0, MATCH_LABEL_MAX),
      // Klubb-cup: bind match-spillet til klubben (data-konsistens). Null for
      // frittstående. Kolonnen er nullable (0075).
      group_id: groupId,
      // #1441 (D1): hull-i-scope for matchen — 'full' for alle tre eldre
      // presetene (og for splittet-cup-dagens greensome-host, som spiller
      // front9 men vet det via `match.segment` selv), front9/back9 for
      // bunt-matchene `generateSplitDayPlan` satte segment på.
      hole_segment: segmentForRange(range),
      hole_from: range.from,
      hole_to: range.to,
      // #1441 (D3): kun avledede matcher peker på en host.
      ...(sourceId ? { source_game_id: gameIdByPlanId.get(sourceId) } : {}),
      // #1441 (owner-QA, F3d): NULL når cup-start-feltet stod tomt (dagens
      // oppførsel — organisatoren starter manuelt). Satt på BÅDE host- og
      // avledede matcher (begge pass) slik at auto-start-maskineriet (E1-
      // fallback + cron-sweeten) faktisk fyrer for splittet-cup-dagens
      // bunt — se `resolveScheduledTeeOffAt`s docstring for forskyvningen.
      scheduled_tee_off_at: resolveScheduledTeeOffAt(scheduledTeeOffAt, match.flightIndex),
    };
  }

  const acceptedAt = new Date().toISOString();
  function playerRows(match: CupInsertMatch): GamePlayerInsert[] {
    return [
      ...match.side1.map((uid) => ({ uid, team: 1 })),
      ...match.side2.map((uid) => ({ uid, team: 2 })),
    ].map(({ uid, team }) => ({
      game_id: gameIdByPlanId.get(match.id) as string,
      user_id: uid,
      team_number: team,
      // En match = én spillegruppe. Uten flight_number bryter team_number 1/2
      // CHECK-constraint game_players_team_flight_consistency (team satt ⇒ flight
      // satt). game_players har INGEN status-kolonne — den lå her før og fikk
      // hele inserten avvist (#641), så cup-generering opprettet 0 spillere.
      flight_number: 1,
      // The row gets a category the tee has numbers for, as in any other round.
      tee_gender: ratedTeeGender(cupTeeGender(profileById.get(uid), teeRatings), teeRatings),
      // Admin har bevisst satt opp matchene med valgte spillere → umiddelbart
      // aktive, ingen «Ikke bekreftet»-gate (eier-beslutning, jf. #641).
      accepted_at: acceptedAt,
    }));
  }

  // Hosts first, then the matches that point at them: `source_game_id` needs a
  // row to point at, and the players need their game.
  for (const pass of [hostMatches, derivedMatches]) {
    for (const batch of chunks(pass, GAMES_PER_INSERT)) {
      const { data: games, error: gameErr } = await client
        .from('games')
        .insert(batch.map(gameRow))
        .select('id');
      if (gameErr || (games ?? []).length !== batch.length) {
        // The outcome only carries the string, so the caller cannot log the cause.
        console.error('[cup] insertCupMatches game insert failed', {
          tournamentId,
          error: gameErr,
        });
        insertedGameIds.push(...(games ?? []).map((g) => g.id));
        return rollbackBatch({ error: isTakenGameId(gameErr) ? 'already_written' : 'insert_failed' });
      }
      insertedGameIds.push(...(games ?? []).map((g) => g.id));
    }
    for (const rows of chunks(pass.flatMap(playerRows), PLAYERS_PER_INSERT)) {
      const { error: gpErr } = await client.from('game_players').insert(rows);
      if (gpErr) {
        console.error('[cup] insertCupMatches game_players insert failed', {
          tournamentId,
          error: gpErr,
        });
        return rollbackBatch({ error: 'insert_failed' });
      }
    }
  }

  return { gameIds: insertedGameIds };
}
