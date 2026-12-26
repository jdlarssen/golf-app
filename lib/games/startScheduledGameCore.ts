import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/lib/database.types';
import {
  rawCourseHandicap,
  playingHandicapFromRaw,
  roundHalfUp,
} from '@/lib/scoring/courseHandicap';
import { expectOne } from '@/lib/supabase/affectedRows';
import { allSettledInBatches } from '@/lib/async/allSettledInBatches';
import { isMiniCupNeedsFourSeats } from './miniCupGuard';
import type { GameStatus } from './status';
import {
  getRatingForGender,
  playerTee,
  type TeeBoxRatings,
  type TeeGender,
} from './teeRating';
import { hasProfileTeeGenders, ratedTeeGender } from './teeChoice';
import {
  planGreensomeStartOverride,
  type GreensomeStartPlayer,
} from './greensomeOverridePlan';
import { assignRotationSlots, rotationSlotRange } from './assignRotationSlots';
import { seatFourPlayers } from './fourSeats';
import type { StartCountMode } from './startPlayerCount';
import { effectiveHcpAllowancePct, effectiveHcpMaxStrokes } from './hcpAllowance';
import {
  startBlockReason,
  type StartBlock,
  type StartBlockInput,
} from './startBlockReason';
import type { StartBlockReason } from './startBlockReasons';
import { isNotStartedCupMatch } from '@/lib/cup/cupWithdrawalOutcome';
import { inBundle, playersOutsideMatches, roundBeforeStart } from './roundBundle';
import { isCupRound } from './signupClosed';

/**
 * Import-pure core of the scheduled→active start (#1855). Every write and the
 * optimistic-lock flip live here; the guards live in `startBlockReason.ts`
 * (#2204), which runs before anything is written. The file deliberately imports
 * nothing that only exists on a Next.js server. #1855 made it shared code so the
 * React Native app could run the exact same orchestration against its own
 * RLS-scoped Supabase client instead of forking a second, drifting copy of the
 * rules (the #1832 precedent: `lib/wolf/` moved out, web imports the same file).
 * Since #2215 the app calls `POST /api/games/[id]/start` instead, which runs
 * this core through `startScheduledGame` with the service role. Only app builds
 * from before #2215 still run a bundled copy with their RLS client, and the RLS
 * hardening below (#1871) stays for them.
 *
 * The one thing that does NOT fit in here is the notification fan-out: `notify`
 * opens with `import 'server-only'` and writes via the service-role client. So
 * the auto-reject step (#1055) does its DB write here and RETURNS the affected
 * applicants; the caller owns the varsling. `lib/games/startScheduledGame.ts` is
 * that caller on the server — a thin wrapper that fires `registration_expired`
 * per returned applicant and hands back the narrow result its callsites
 * already consume.
 */

/**
 * One signup request that the start auto-rejected (#1055). Returned instead of
 * notified, so a caller without server-side notification access (an app build
 * from before #2215) still gets a correct start, and a caller that has it can
 * fan out.
 */
export type ExpiredSignup = { requestId: string; userId: string };

/**
 * The refusal shape, shared by the core and the web wrapper so the reason-union
 * has exactly one home.
 */
export type StartScheduledGameFailure = {
  ok: false;
  // The guard reasons live in `startBlockReasons.ts` (#2204), with the
  // silent ones (`decided_by_withdrawal`, `cup_finished`) explained there.
  // The rest are the read's own: the game is gone, not scheduled, or a DB
  // read or write failed.
  reason: StartBlockReason | 'not_found' | 'not_scheduled' | 'db_players' | 'db_game';
  /** #2207: the unfinished profiles as ids — never e-post. */
  pendingUserIds?: string[];
  // #969 / #2071: set only for reason 'rotation_player_count' so the caller
  // can build a format-aware message. The names say «rotation» for history —
  // they now cover every fixed-count format («Wolf trenger 3–5 spillere — N påmeldt»).
  rotationMode?: StartCountMode;
  rotationActiveCount?: number;
};

export type StartScheduledGameCoreResult =
  // `started` = denne calleren vant status-flippen (scheduled → active).
  // Konkurrerende callere (cron-sweep, E1-fallback, admin-knapp) får
  // ok:true/started:false når en annen var først — varsel-fan-out skal
  // kun skje hos vinneren, ellers dobles game_started-varslene (#502).
  //
  // `gameName` + `expiredSignups` er råstoff for den fan-outen: navnet går inn
  // i varsel-payloaden, og lista er søkerne steg 5 nettopp avslo (tom når
  // ingenting ble avslått, og alltid tom når `started` er false).
  | {
      ok: true;
      started: boolean;
      gameName: string;
      expiredSignups: ExpiredSignup[];
      /** #3174: the start took it off the round it read. The caller read the link before. */
      leftRound?: boolean;
    }
  | StartScheduledGameFailure;

/** The game row the start reads. */
type StartGameRow = {
  id: string;
  name: string;
  status: GameStatus;
  hcp_allowance_pct: number;
  /** #2660: cap on the strokes after the percentage; null = no cap (league flights set it). */
  hcp_max_strokes: number | null;
  tee_box_id: string | null;
  course_id: string | null;
  game_mode: string;
  /** #3174: the group's scorecard in a built cup round, and no match. */
  is_round_card: boolean;
  /** #3174: the round a match reads its strokes from. */
  source_game_id: string | null;
  // #1814: cup-kamper avgjøres av konvoluttregelen når noen har trukket
  // seg; begge feltene er input til den (`tournament_id` avgrenser regelen
  // til cup, `scheduled_tee_off_at` er 30-minutters-fristen).
  tournament_id: string | null;
  league_round_id: string | null;
  scheduled_tee_off_at: string | null;
  // #1628: greensomens lag-slag-felter leses også herfra (rå JSON, lest
  // defensivt av `planGreensomeStartOverride`), og hele objektet skrives
  // tilbake ved en re-derivering — derfor en åpen form, ikke bare team_size.
  mode_config: ({ team_size?: number } & Record<string, unknown>) | null;
  tee_boxes: TeeBoxRatings | null;
  // #2214: the cup's status. null when the game is not in a cup, or when
  // the caller's client cannot read the cup. Every caller can read it: the
  // cron sweep, E1, the app's start route and the web's «Start runden nå»
  // (after its requireAdminOrCreator gate, #2202) pass the service-role
  // client, the derived-games sync follows its host (which cannot start
  // here), and a league flight is never in a cup. An app build from before
  // #2215 bundles its own copy of this core without the check.
  tournament: { status: string } | null;
};

/** One roster row the start reads. */
type StartRosterRow = {
  user_id: string;
  tee_gender: TeeGender;
  team_number: number | null;
  flight_number: number | null;
  withdrawn_at: string | null;
  /** When the player signed up or said yes; null = added by the organiser, not confirmed. */
  accepted_at: string | null;
  users: { hcp_index: number | string } | null;
  /** #3105: the player's own tee; null = the game's. */
  tee_box_id: string | null;
  tee_box: TeeBoxRatings | null;
  /** #3174: the tee is the round's, and the start writes it on the row. */
  teeFromRound?: true;
  /** #3174: the course handicap the round froze, unrounded. `null` = counted from the index. */
  rawFromRound?: number | null;
  /** #3174: the stored category has no numbers on the tee, and the start writes this one. */
  teeGenderFromTee?: true;
};

/**
 * #3174: where the tee has no numbers for a category from the profile, the player
 * gets the one any other round would have given. Clamped here and not when the
 * row is made, so numbers added to the tee before the start count.
 */
function withRatedTeeGenders(game: StartGameRow, roster: StartRosterRow[]): StartRosterRow[] {
  if (!hasProfileTeeGenders({ tournamentId: game.tournament_id, leagueRoundId: game.league_round_id })) return roster;
  return roster.map((row) => {
    const tee_gender = ratedTeeGender(row.tee_gender, playerTee(row.tee_box, game.tee_boxes));
    return tee_gender === row.tee_gender ? row : { ...row, tee_gender, teeGenderFromTee: true };
  });
}

/** The tee and the category the start writes on the row. Empty when they stand. */
function teeToWrite(row: StartRosterRow): { tee_box_id?: string | null; tee_gender?: TeeGender } {
  if (row.teeFromRound) return { tee_box_id: row.tee_box_id, tee_gender: row.tee_gender };
  return row.teeGenderFromTee ? { tee_gender: row.tee_gender } : {};
}

/** What a match takes from the round it reads its strokes from. */
type RoundRow = {
  status: string;
  course_id: string | null;
  tee_box_id: string | null;
  tee_boxes: TeeBoxRatings | null;
  game_players: (Pick<StartRosterRow, 'user_id' | 'tee_gender' | 'tee_box_id' | 'tee_box'> & {
    raw_course_handicap: number | null;
  })[];
};

/**
 * The roster of a match with the tees from its round (#3174). The two are played
 * at once, and the organiser may have changed the tee on the round only. When
 * the round has started, the course handicap comes from it too: a match started
 * later counts the same strokes, also when a player's index has changed. On
 * another course, or for a player who is not on the round, the row stays.
 */
async function withRoundRows(
  supabase: SupabaseClient<Database>,
  game: StartGameRow,
  roster: StartRosterRow[],
): Promise<StartRosterRow[]> {
  if (!game.source_game_id) return roster;
  const { data: round, error } = await supabase
    .from('games')
    .select(
      'status, course_id, tee_box_id, tee_boxes(slope_mens, course_rating_mens, par_total_mens, slope_ladies, course_rating_ladies, par_total_ladies, slope_juniors, course_rating_juniors, par_total_juniors), game_players(user_id, tee_gender, tee_box_id, raw_course_handicap, tee_box:tee_boxes!game_players_tee_box_id_fkey(slope_mens, course_rating_mens, par_total_mens, slope_ladies, course_rating_ladies, par_total_ladies, slope_juniors, course_rating_juniors, par_total_juniors))',
    )
    .eq('id', game.source_game_id)
    .maybeSingle<RoundRow>();
  if (error) throw error;
  if (!round || round.course_id !== game.course_id) return roster;
  const started = !isNotStartedCupMatch(round.status);
  return roster.map((row) => {
    const onRound = round.game_players.find((player) => player.user_id === row.user_id);
    const teeId = onRound?.tee_box_id ?? round.tee_box_id;
    if (!onRound || !teeId) return row;
    // Same tee as the match's own: the row says so with null (#3105).
    const own = teeId !== game.tee_box_id;
    return {
      ...row,
      tee_gender: onRound.tee_gender,
      tee_box_id: own ? teeId : null,
      tee_box: own ? playerTee(onRound.tee_box, round.tee_boxes) : null,
      teeFromRound: true,
      rawFromRound: started ? onRound.raw_course_handicap : null,
    };
  });
}

export type ReadStartInputsResult =
  | {
      ok: true;
      status: 'scheduled';
      game: StartGameRow;
      roster: StartRosterRow[];
      input: StartBlockInput;
      /** #3174: the round it reads was decided by a withdrawal, so it starts on its own. */
      leavesRound: boolean;
    }
  // Already started (or finished) by someone else.
  | { ok: true; status: 'active' | 'finished'; gameName: string }
  | StartScheduledGameFailure;

/**
 * Everything the start's guards read, and nothing written (#2204): the game,
 * the roster and the unfinished profiles. `startScheduledGameCore` runs the
 * guards on it and then writes; `readStartBlock` only runs the guards.
 *
 * It never answers a guard reason itself, `no_players` included: an empty
 * roster goes on as `[]`, and `startBlockReason` decides, after
 * `cup_finished` and `tee_missing`.
 */
export async function readStartInputs(
  supabase: SupabaseClient<Database>,
  gameId: string,
): Promise<ReadStartInputsResult> {
  // The game's tee carries up to three independent rating-sets
  // (mens/ladies/juniors); each player picks one via tee_gender.
  const { data: game, error: gameError } = await supabase
    .from('games')
    .select(
      'id, name, status, hcp_allowance_pct, hcp_max_strokes, tee_box_id, course_id, game_mode, is_round_card, source_game_id, mode_config, tournament_id, league_round_id, scheduled_tee_off_at, tee_boxes(slope_mens, course_rating_mens, par_total_mens, slope_ladies, course_rating_ladies, par_total_ladies, slope_juniors, course_rating_juniors, par_total_juniors), tournament:tournaments(status)',
    )
    .eq('id', gameId)
    .maybeSingle<StartGameRow>();
  // Error ≠ absence (#1445): a transient query failure must report as a
  // transient DB reason, not 'not_found'. The distinction is load-bearing for
  // the cron sweep — 'db_game' is not a structural block reason, so the game is
  // retried next minute instead of firing an «auto-start blokkert»-varsel to the
  // organiser about a game that is perfectly fine. Only a genuine 0-row result
  // (maybeSingle: data null, error null) means the game is gone.
  if (gameError) {
    console.error('[startScheduledGame] game fetch failed', {
      gameId,
      error: gameError,
    });
    return { ok: false, reason: 'db_game' };
  }
  if (!game) return { ok: false, reason: 'not_found' };
  if (game.status !== 'scheduled') {
    // Already started (or finished) by someone else — desired end state
    // reached for the auto-start caller; admin button caller can still
    // surface the reason if it wants to.
    if (game.status === 'active' || game.status === 'finished') {
      return { ok: true, status: game.status, gameName: game.name };
    }
    return { ok: false, reason: 'not_scheduled' };
  }

  // All players + their hcp_index + tee_gender, and team_number,
  // flight_number + withdrawn_at for the side, team and flight guards.
  // #3105: and the player's own tee, when it is not the game's.
  const { data: rosterData, error: rosterError } = await supabase
    .from('game_players')
    .select(
      'user_id, tee_gender, team_number, flight_number, withdrawn_at, accepted_at, users!game_players_user_id_fkey(hcp_index), tee_box_id, tee_box:tee_boxes!game_players_tee_box_id_fkey(slope_mens, course_rating_mens, par_total_mens, slope_ladies, course_rating_ladies, par_total_ladies, slope_juniors, course_rating_juniors, par_total_juniors)',
    )
    .eq('game_id', gameId)
    .returns<StartRosterRow[]>();
  if (rosterError) return { ok: false, reason: 'db_players' };
  let roster = rosterData ?? [];
  try {
    roster = withRatedTeeGenders(game, await withRoundRows(supabase, game, roster));
  } catch (err) {
    console.error('[startScheduledGame] round read failed', { gameId, error: err });
    return { ok: false, reason: 'db_players' };
  }

  // #3174: a player on a cup round who is in none of its matches, and a match
  // whose round has not started.
  let playerOutsideMatches = false;
  let waitsForRound = false;
  let leavesRound = false;
  if (isCupRound(game)) {
    try {
      const active = roster.filter((r) => r.withdrawn_at == null);
      // An ordinary match has its sides on the page, and its own message about them.
      playerOutsideMatches =
        (await playersOutsideMatches(supabase, gameId, game, active)).size > 0 && (await inBundle(supabase, gameId, game));
      ({ waits: waitsForRound, leaves: leavesRound } = await roundBeforeStart(supabase, game.source_game_id));
    } catch (err) {
      console.error('[startScheduledGame] cup round read failed', { gameId, error: err });
      return { ok: false, reason: 'db_players' };
    }
  }

  // The unfinished profiles among the active players: the handicap is needed
  // from the freeze on. #2441: the start is the only gate. A game may be
  // published with a pending friend, and the round waits until the profile is
  // done. Only active rows count: a friend who withdrew before finishing the
  // profile does not play, and would otherwise hold the round forever. The
  // game pages mark who is waiting with the same RPC. #2207: a SECURITY
  // DEFINER RPC, one home for the rule. It sees the whole roster whatever RLS
  // lets the caller read (before 0263 an organiser who does not play saw none
  // of it: the #366 trap), and it answers with ids only.
  const activeIds = roster.filter((r) => r.withdrawn_at == null).map((r) => r.user_id);
  let pendingUserIds: string[] = [];
  if (activeIds.length > 0) {
    const { data: pendingRows, error: pendingError } = await supabase.rpc(
      'incomplete_profile_ids',
      { p_user_ids: activeIds },
    );
    // Best-effort by design (#1445): 'db_players' er riktig for begge ben her.
    // `!pendingRows` uten feil forekommer ikke i praksis (PostgREST gir [] ved
    // 0 treff), så et tomt svar ville uansett vært en DB-anomali.
    if (pendingError || !pendingRows) {
      if (pendingError) {
        console.error('[startScheduledGame] profile gate failed', {
          gameId,
          error: pendingError,
        });
      }
      return { ok: false, reason: 'db_players' };
    }
    pendingUserIds = pendingRows.map((p) => p.id);
  }

  return {
    ok: true,
    status: 'scheduled',
    game,
    roster,
    leavesRound,
    input: {
      gameMode: game.game_mode,
      modeConfig: game.mode_config,
      isRoundCard: game.is_round_card,
      teeBoxId: game.tee_box_id,
      tee: game.tee_boxes,
      tournamentId: game.tournament_id,
      tournamentStatus: game.tournament?.status ?? null,
      scheduledTeeOffAt: game.scheduled_tee_off_at,
      playerOutsideMatches,
      waitsForRound,
      roster: roster.map((r) => ({
        userId: r.user_id,
        teeGender: r.tee_gender,
        teamNumber: r.team_number,
        flightNumber: r.flight_number,
        withdrawnAt: r.withdrawn_at,
        // defensive — FK constraint should prevent a missing users row
        hasUser: r.users != null,
        tee: r.tee_box,
      })),
      pendingUserIds,
    },
  };
}

/**
 * Why the scheduled game would not start right now, without starting it
 * (#2204). Read-only: the game pages call it to explain a stuck round. A read
 * error, a missing game or a game that is no longer scheduled gives `null` —
 * a transient error must not look like a block.
 */
export async function readStartBlock(
  supabase: SupabaseClient<Database>,
  gameId: string,
): Promise<StartBlock | null> {
  const read = await readStartInputs(supabase, gameId);
  if (!read.ok || read.status !== 'scheduled') return null;
  return startBlockReason(read.input);
}

/**
 * The seats a format with four seats is missing at start: a minicup (#3199) and a
 * round with new teams along the way (#3209). The organiser's draw stands;
 * a player without a seat gets a free one, in the order they confirmed, and one
 * who withdrew gives theirs up, since a seat two rows claim belongs to nobody in
 * the engine. Only the rows that change, so a retry after a crash goes on where
 * it stopped.
 */
function fourSeatWrites(roster: readonly StartRosterRow[]) {
  const seated = [
    ...seatFourPlayers(
      roster.filter((r) => r.withdrawn_at == null).sort(byConfirmedOrder),
    ),
    ...roster
      .filter((r) => r.withdrawn_at != null)
      .map((r) => ({ ...r, team_number: null, flight_number: null })),
  ];
  const before = new Map(roster.map((r) => [r.user_id, r]));
  return seated
    .filter((r) => {
      const row = before.get(r.user_id);
      return row?.team_number !== r.team_number || row?.flight_number !== r.flight_number;
    })
    .map(({ user_id, team_number, flight_number }) => ({ user_id, team_number, flight_number }));
}

/**
 * The order the players confirmed in: `accepted_at`, the unconfirmed last, then
 * `user_id`. The same order the flights are suggested in (`FLIGHT_PLAYER_ORDER`).
 * It is not when they signed up: a player let in from a request has confirmed
 * only when they open the round (`confirmParticipation`).
 */
function byConfirmedOrder(a: StartRosterRow, b: StartRosterRow): number {
  const when = (r: StartRosterRow) => (r.accepted_at ? Date.parse(r.accepted_at) : Infinity);
  const [first, second] = [when(a), when(b)];
  if (first !== second) return first - second;
  return a.user_id < b.user_id ? -1 : 1;
}

/**
 * Idempotent, retry-safe start: freezes course_handicap per player, then
 * flips status to 'active' with an optimistic-lock guard. If status is
 * already 'active' or 'finished' (e.g. a concurrent admin clicked
 * "Start runden nå", or another auto-start guard fired first), the
 * `.eq('status', 'scheduled')` clause makes the UPDATE a no-op and we
 * return `{ ok: true }` because the desired end state was reached.
 *
 * Crash semantics: if we fail mid-loop, some players have `course_handicap`
 * set and some don't, but the game stays `scheduled`, so a retry
 * recomputes and overwrites everyone (idempotent).
 *
 * #1628: a cup greensome also gets its stored team-strokes suggestion
 * re-derived here, from the same freshly computed handicaps — see
 * `planGreensomeStartOverride`. Runs before the status flip so a retry after a
 * crash redoes it from identical inputs.
 *
 * Used by, all through `startScheduledGame`, which adds the notification
 * fan-out on top:
 * - D5: admin "Start runden nå" server action (interactive)
 * - the app's «Start runden nå»: `POST /api/games/[id]/start` (#2215)
 * - E1: server-side fallback on /games/[id] when tee-off has passed
 * - the cron sweep + the league/derived-games sync
 *
 * App builds from before #2215 still call this core directly, with their own
 * RLS-scoped client (#1855).
 *
 * The caller decides redirects / revalidation based on the structured result.
 */
export async function startScheduledGameCore(
  supabase: SupabaseClient<Database>,
  gameId: string,
): Promise<StartScheduledGameCoreResult> {
  // Starting is "begin now" — a planned tee-off that has since passed is irrelevant
  // once the game goes active. No guard against past scheduled_tee_off_at (#928 decision).
  // 1. Read the game, the roster and the unfinished profiles.
  const read = await readStartInputs(supabase, gameId);
  if (!read.ok) return read;
  if (read.status !== 'scheduled') {
    return { ok: true, started: false, gameName: read.gameName, expiredSignups: [] };
  }
  const { game, roster, leavesRound } = read;

  // 2. Every guard, in one place (#2204): the pages that explain a stuck round
  //    ask the same function. Nothing is written before it passes.
  const block = startBlockReason(read.input);
  if (block) return { ok: false, ...block };

  const activeIds = roster
    .filter((r) => r.withdrawn_at == null)
    .map((r) => r.user_id);
  const rotationRange = rotationSlotRange(game.game_mode);

  // #969: all guards passed — draw the Wolf/Round Robin rotation slot now,
  // over the final active roster. Reassign all active players a fresh
  // contiguous 1..n (idempotent on retry after a mid-loop crash).
  //
  // ⚠️ #1855: the caller set is no longer "service-role or admin". This file
  // became shared code so the native app could run it, and the app called it as
  // a plain authenticated CREATOR (builds from before #2215 still do). That is exactly what surfaced the missing
  // own-row escape in `guard_game_players_self_update` (migration 0168): the
  // organiser's own slot write raised 42501 while everyone else's went through.
  //
  // #1871: a trigger raise surfaces as an error and was always caught. What was
  // NOT caught was a POLICY filtering the row away: 0 rows, `error === null`,
  // and the round started with unfrozen course handicaps or without rotation
  // slots — silently. All three writes from here down (the slots, the
  // course_handicap freeze, the greensome mode_config override) therefore chain
  // `.select()` and go through `expectOne`, so a filtered row becomes the typed
  // refusal this function already returns instead of a quiet no-op. That is a
  // behaviour change on web too, and the intended one: a path that used to
  // no-op now answers `db_players` / `db_game`.
  const slots = rotationRange
    ? assignRotationSlots(activeIds)
    : game.game_mode === 'mini_cup' || game.game_mode === 'mixed_round'
      ? fourSeatWrites(roster)
      : [];
  for (const slot of slots) {
    try {
      expectOne(
        await supabase
          .from('game_players')
          .update({
            team_number: slot.team_number,
            flight_number: slot.flight_number,
          })
          .eq('game_id', gameId)
          .eq('user_id', slot.user_id)
          .select('user_id'),
        'startScheduledGameCore/rotationSlot',
      );
    } catch (err) {
      console.error('[startScheduledGame] rotation slot write failed', {
        gameId,
        userId: slot.user_id,
        err,
      });
      return { ok: false, reason: 'db_players' };
    }
  }

  // 3. Compute course_handicap per player using their gender-specific
  //    rating-set on the tee they play from: their own (#3105), else the
  //    game's. Supabase returns numerics as strings in some configs, hence
  //    the Number() coercion on hcp_index.
  const frozenPlayers: GreensomeStartPlayer[] = [];
  const freezes: {
    userId: string;
    allowed: number;
    fullCourseHandicap: number;
    raw: number;
    tee: ReturnType<typeof teeToWrite>;
  }[] = [];
  for (const row of roster) {
    if (!row.users) continue; // defensive — FK constraint should prevent this
    // Defensive: `startBlockReason` already refused a missing tee or rating.
    const tee = playerTee(row.tee_box, game.tee_boxes);
    const rating = tee && getRatingForGender(tee, row.tee_gender);
    if (!rating) return { ok: false, reason: 'tee_missing_rating' };
    const raw =
      row.rawFromRound ??
      rawCourseHandicap({
        hcpIndex: Number(row.users.hcp_index),
        slope: rating.slope,
        courseRating: rating.courseRating,
        par: rating.par,
      });
    // The full course handicap (100 %), before any allowance or cap. #2939
    // (F3): 0.5 rounds up also when the float lands just under.
    const fullCourseHandicap = roundHalfUp(raw);
    frozenPlayers.push({
      teamNumber: row.team_number,
      withdrawnAt: row.withdrawn_at,
      // The greensome plan wants the course handicap before any allowance.
      rawCourseHandicap: fullCourseHandicap,
    });
    // #2210: formats with their own percentage in mode_config freeze the full
    // course handicap, also when the row was stored with a stale value.
    // #2660: a league flight's cap on the strokes comes after the percentage.
    // #2924: the percentage is taken of the unrounded value (WHS 6.2a).
    const allowed = playingHandicapFromRaw(
      raw,
      effectiveHcpAllowancePct(game.game_mode, game.hcp_allowance_pct),
      effectiveHcpMaxStrokes(game.game_mode, game.hcp_max_strokes ?? null),
    );
    freezes.push({
      userId: row.user_id,
      allowed,
      fullCourseHandicap,
      raw,
      tee: teeToWrite(row),
    });
  }

  // In groups, not one by one: a club round has up to 150 players, and the
  // organiser waits for this. Every write has settled before the flip below, and
  // one that failed leaves the round scheduled. A retry writes the same numbers.
  const frozen = await allSettledInBatches(
    freezes,
    async ({ userId, allowed, fullCourseHandicap, raw, tee }) =>
      expectOne(
        await supabase
          .from('game_players')
          // F1 (WHS 3.1b): the score differential's net double bogey uses
          // the full course handicap, so it is frozen next to the playing one.
          // #2997 (F16/F25): the formats with their own percentage take it of
          // the unrounded value, frozen here too (full = round(raw)).
          .update({
            course_handicap: allowed,
            full_course_handicap: fullCourseHandicap,
            raw_course_handicap: raw,
            ...tee,
          })
          .eq('game_id', gameId)
          .eq('user_id', userId)
          .select('user_id'),
        'startScheduledGameCore/freezeCourseHandicap',
      ),
  );
  let freezeFailed = false;
  frozen.forEach((result, i) => {
    if (result.status === 'fulfilled') return;
    freezeFailed = true;
    console.error('[startScheduledGame] course_handicap freeze failed', {
      gameId,
      userId: freezes[i]?.userId,
      err: result.reason,
    });
  });
  if (freezeFailed) return { ok: false, reason: 'db_players' };

  // 3b. #1628: greensomens lagrede lag-slag ble foreslått da cupen ble
  //     generert — typisk dagen før. Er forslaget fortsatt urørt, skal det
  //     følge et handicap som er rettet i mellomtiden, og `raw`-tallene over
  //     er nøyaktig samme basis genereringen brukte. Hånd-redigerte tall og
  //     kamper generert før #1628 (uten auto-spor) står urørt.
  //     Kjører FØR status-flippen, så en retry etter en krasj re-deriverer
  //     fra de samme inputene (idempotent).
  const overridePlan = planGreensomeStartOverride({
    gameMode: game.game_mode,
    modeConfig: game.mode_config,
    players: frozenPlayers,
  });
  if (overridePlan) {
    const base =
      game.mode_config && typeof game.mode_config === 'object'
        ? (game.mode_config as Record<string, Json>)
        : {};
    // Merge, aldri erstatt: kind/team_size/allowance_pct må overleve.
    const nextConfig: Json = {
      ...base,
      team_strokes_override: overridePlan.teamStrokesOverride,
      team_strokes_override_auto: overridePlan.teamStrokesOverrideAuto,
    };
    try {
      expectOne(
        await supabase
          .from('games')
          .update({ mode_config: nextConfig })
          .eq('id', gameId)
          .select('id'),
        'startScheduledGameCore/greensomeOverride',
      );
    } catch (err) {
      console.error('[startScheduledGame] greensome override write failed', {
        gameId,
        err,
      });
      return { ok: false, reason: 'db_game' };
    }
  }

  // 4. Flip status to 'active' with optimistic-lock guard. If another
  //    caller beat us to the flip, the `.eq('status', 'scheduled')` clause
  //    makes this a no-op — that's fine, the end state is what we want.
  //    `.select('id')` reveals who won: the winner gets the updated row
  //    back, no-op losers get an empty array (drives `started`).
  //    #3174: a match whose round never starts leaves it in the same write, and
  //    gets its own scorecard. `left_round_id` tells the undo of the withdrawal
  //    that the round can not be played any more.
  const { data: flipped, error: flipError } = await supabase
    .from('games')
    .update({
      status: 'active',
      started_at: new Date().toISOString(),
      ...(leavesRound && {
        source_game_id: null,
        mode_config: { ...(game.mode_config as Record<string, Json>), left_round_id: game.source_game_id },
      }),
    })
    .eq('id', gameId)
    .eq('status', 'scheduled')
    .select('id');
  if (flipError) {
    console.error('[startScheduledGame] status flip failed', { gameId, error: flipError });
    // #3199: someone left or changed seat after the roster was read above. Say
    // what is wrong with it now; when nothing is, a new try starts the round.
    if (isMiniCupNeedsFourSeats(flipError)) {
      const now = await readStartBlock(supabase, gameId);
      if (now) return { ok: false, ...now };
    }
    return { ok: false, reason: 'db_game' };
  }

  const started = (flipped?.length ?? 0) > 0;

  // 5. #1055: only the flip winner owns this — auto-reject any signup requests
  // still 'pending' for this game. Manual approval never caught up before
  // tee-off, so the roster is final now: leaving them pending would freeze
  // them invisibly (no game_locked redirect explains why, per the admin
  // signups actions). Reuses the existing 'rejected' status (the enum has no
  // dedicated "expired" value and the applicant-facing distinction lives in
  // the notification kind, not the DB status) so every other reader of
  // game_registration_requests.status keeps working unchanged.
  const expiredSignups = started
    ? await autoRejectPendingSignups(
        supabase,
        gameId,
        new Set(roster.map((r) => r.user_id)),
      )
    : [];

  return { ok: true, started, gameName: game.name, expiredSignups, leftRound: leavesRound };
}

/**
 * Best-effort: turn down every still-`pending` game_registration_requests row
 * for `gameId` (#1055) — plus, since #2061, every teammate who said yes to a
 * team whose captain expires here: their row is `approved` but they wait off
 * the roster for the team, so the team's expiry is theirs too. A teammate
 * already on the roster (`rosterUserIds`) is left alone. Returns the rows that
 * changed, without the players on the roster, so the caller can fire one
 * `registration_expired` notification each: someone in the round is not told
 * that they did not get in. Their waiting request still closes, because nobody
 * can answer it once the round runs. Called once, only by the caller that won the scheduled→active flip
 * (mirrors the `game_started` fan-out contract).
 *
 * #3192: there is no read first. Each write picks its rows itself, in this
 * game, by status and by the captains the first write turned down, so an answer given a moment
 * ago counts: a team the organiser approved stands, and a teammate who said yes
 * goes with an expired captain. `decided_by_user_id` is null, because nobody
 * decided: a teammate's own yes must not read as their own no
 * (`wasTurnedDown`).
 *
 * It never throws, and it runs only here: the round has already started, and
 * rolling the start back over these requests would be worse. Nothing runs it
 * again. If the first write is refused, no request changes, and the result is
 * empty. If the second is refused, the teammates of an expired captain stay
 * open without a notice, and those already turned down are still returned. If
 * an answer is lost on the way, the requests may be closed without a notice.
 * Every failure is logged.
 *
 * RLS: the writes are legal for the organiser too, not just service-role — the
 * `game_reg_requests admin update` policy (0092) allows
 * `is_game_creator_or_admin(game_id)` — so an app build from before #2215 can
 * run this same step with its user-scoped client (#1855).
 */
async function autoRejectPendingSignups(
  supabase: SupabaseClient<Database>,
  gameId: string,
  rosterUserIds: Set<string>,
): Promise<ExpiredSignup[]> {
  try {
    const expiry = {
      status: 'rejected' as const,
      decided_at: new Date().toISOString(),
      decided_by_user_id: null,
    };
    // 0 rows is a legal answer, so no `expectAffected`: nobody waited, or the
    // organiser decided the last one just now. `.select()` names the rows that
    // changed, and only those are notified (#1867).
    const { data: expired, error } = await supabase
      .from('game_registration_requests')
      .update(expiry)
      .eq('game_id', gameId)
      .eq('status', 'pending')
      .select('id, user_id, is_team_captain');
    if (error) {
      console.error('[startScheduledGame] pending signup requests not updated', { gameId, error });
      return [];
    }
    const changed: { id: string; user_id: string }[] = [...(expired ?? [])];

    const captainIds = (expired ?? []).filter((r) => r.is_team_captain).map((r) => r.id);
    if (captainIds.length > 0) {
      let mates = supabase
        .from('game_registration_requests')
        .update(expiry)
        .eq('game_id', gameId)
        .in('team_request_id', captainIds)
        // `pending` too: a teammate added after the first write.
        .in('status', ['pending', 'approved']);
      if (rosterUserIds.size > 0) {
        mates = mates.not('user_id', 'in', `(${[...rosterUserIds].join(',')})`);
      }
      const { data: expiredMates, error: matesError } = await mates.select('id, user_id');
      if (matesError) {
        console.error('[startScheduledGame] teammates of an expired team not updated', {
          gameId,
          error: matesError,
        });
      }
      changed.push(...(expiredMates ?? []));
    }

    return changed
      .filter((r) => !rosterUserIds.has(r.user_id))
      .map((r) => ({ requestId: r.id, userId: r.user_id }));
  } catch (err) {
    console.error('[startScheduledGame] autoRejectPendingSignups failed', {
      gameId,
      err,
    });
    return [];
  }
}
