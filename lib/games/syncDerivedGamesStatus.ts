import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { allSettledInBatches } from '@/lib/async/allSettledInBatches';
import { isNotStartedCupMatch } from '@/lib/cup/cupWithdrawalOutcome';
import { expectAffected } from '@/lib/supabase/affectedRows';
import { isSilentBlockReason } from '@/lib/notifications/autoStartBlocked';
import { expireGameCache } from './expireGameCache';
import { startScheduledGame } from './startScheduledGame';
import { persistResultSummaries } from './persistResultSummaries';
import { persistScoreDifferentials } from './persistScoreDifferentials';
import type { GameStatus } from './status';
import type { GameMode, GameModeConfig } from '@/lib/scoring/modes/types';

/**
 * How many derived games are started or summed up at once. A group in a built
 * cup round can have 27 of them (#3174); one at a time took the whole request.
 */
const DERIVED_BATCH = 9;

export type DerivedStatusPatch = {
  status: GameStatus;
  started_at?: string | null;
  ended_at?: string | null;
  round_report?: string | null;
  /**
   * #1856: only ever passed as `null`, by `reopenGame`. Clearing the finish
   * tail's at-most-once claim is what lets a re-finish run the tail again; a
   * derived game that keeps its marker through a reopen is permanently stuck
   * without result summaries, differentials, varsler and mail. It is never set
   * here — the server claims it inside `runFinishPipeline`.
   */
  finish_pipeline_at?: null;
  /**
   * #2298: only ever passed as `null`, by `reopenGame`. A game reopened and
   * finished again starts without a prize-giving on the big screen.
   */
  ceremony_step?: null;
};

/**
 * Every game whose `source_game_id` points at `hostGameId` (#1441 D3).
 * A derived game never has children of its own — nothing ever points at a
 * derived game as ITS source — so calling this with a derived game's own
 * id always returns `[]`, without any extra "is this a host" check.
 */
async function findDerivedGameIds(
  supabase: SupabaseClient<Database>,
  hostGameId: string,
): Promise<string[]> {
  const { data, error } = await supabase
    .from('games')
    .select('id')
    .eq('source_game_id', hostGameId)
    .returns<{ id: string }[]>();
  if (error) {
    throw new Error(`findDerivedGameIds: ${error.message}`);
  }
  return (data ?? []).map((row) => row.id);
}

/**
 * The matches the round started without (#3174): still planned while it is being
 * played. `gameId` is the round or one of its matches. A match made after the
 * round started is left out: the organiser may still be working on it, and
 * starts it when it is ready.
 */
async function findLeftBehindIds(supabase: SupabaseClient<Database>, gameId: string): Promise<string[]> {
  const read = async (id: string) => {
    const { data, error } = await supabase
      .from('games')
      .select('id, status, started_at, source_game_id')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(`findLeftBehindIds: ${error.message}`);
    return data;
  };
  const game = await read(gameId);
  const round = game?.source_game_id ? await read(game.source_game_id) : game;
  if (round?.status !== 'active' || !round.started_at) return [];

  const { data, error } = await supabase
    .from('games')
    .select('id')
    .eq('source_game_id', round.id)
    .eq('status', 'scheduled')
    .lt('created_at', round.started_at);
  if (error) throw new Error(`findLeftBehindIds: ${error.message}`);
  return (data ?? []).map((row) => row.id);
}

type DerivedGameRow = {
  id: string;
  status: GameStatus;
  game_mode: GameMode;
  mode_config: GameModeConfig;
  course_id: string;
  hole_from: number;
  hole_to: number;
  source_game_id: string | null;
  scheduled_tee_off_at: string | null;
  game_players: { user_id: string; team_number: number | null; withdrawn_at: string | null }[];
};

/**
 * The derived games that follow the host when it finishes and reopens: all but
 * the matches that never started (#3174). One a withdrawal decided gets its cup
 * points from «not started» and `withdrawn_at` (#1814) and would lose them, and
 * one the start left behind has no course handicaps to count with. A match
 * already finished alone does follow.
 */
async function findPlayedDerivedGames(
  supabase: SupabaseClient<Database>,
  hostGameId: string,
): Promise<DerivedGameRow[]> {
  const { data, error } = await supabase
    .from('games')
    .select(
      'id, status, game_mode, mode_config, course_id, hole_from, hole_to, source_game_id, scheduled_tee_off_at, game_players(user_id, team_number, withdrawn_at)',
    )
    .eq('source_game_id', hostGameId)
    .returns<DerivedGameRow[]>();
  if (error) {
    throw new Error(`findPlayedDerivedGames: ${error.message}`);
  }
  return (data ?? []).filter((game) => !isNotStartedCupMatch(game.status));
}

/**
 * Fans a host game's reopen out to its derived games (#1441 D3): a raw
 * batch UPDATE that gives every derived game (`findPlayedDerivedGames`)
 * the identical status/timestamp patch as the host, in the
 * same operation. Used by `reopenGame` (→ 'active', clearing `ended_at` +
 * `round_report`) — reopening needs no per-player computation, unlike
 * finishing (see `finishDerivedGames` below, used by `endGame` /
 * `endGameWithSideWinners` instead of this for the finish transition).
 *
 * Deliberately NOT used for the scheduled→active transition either — see
 * `startDerivedGames` below for why that one needs the real
 * `startScheduledGame` per derived game instead of a raw patch.
 *
 * 0 derived games is the common case (most games aren't cup hosts) and a
 * valid no-op — this returns `{ count: 0 }` without issuing an UPDATE.
 * When derived games DO exist, `expectAffected` asserts the UPDATE
 * actually touched every row the lookup found — a silent 0-row UPDATE on
 * a non-empty set is the #667/#704 bug pattern, not a no-op.
 *
 * Best-effort by design (mirrors `persistResultSummaries` /
 * `notifyAchievementUnlocks`): every failure is caught and logged here so
 * a fan-out problem can never roll back or block the host's own status
 * change, which has already committed by the time this runs.
 * `failed` tells the caller, who says so to the one who reopened (#3174).
 */
export async function syncDerivedGamesStatus(
  supabase: SupabaseClient<Database>,
  hostGameId: string,
  patch: DerivedStatusPatch,
): Promise<{ count: number; failed?: true }> {
  try {
    const derived = await findPlayedDerivedGames(supabase, hostGameId);
    if (derived.length === 0) return { count: 0 };

    const updated = expectAffected(
      await supabase
        .from('games')
        .update(patch)
        .in('id', derived.map((g) => g.id))
        .select('id'),
      'syncDerivedGamesStatus',
    );
    // #2068: each derived game has its own cache tag; the host's expiry
    // does not reach it.
    for (const row of updated) expireGameCache(row.id);
    return { count: updated.length };
  } catch (err) {
    console.error('[syncDerivedGamesStatus] fan-out failed', {
      hostGameId,
      patch,
      err,
    });
    return { count: 0, failed: true };
  }
}

/**
 * Finishes every derived game belonging to `hostGameId` (#1441 D3): the
 * same raw status/`ended_at` patch as `syncDerivedGamesStatus`, PLUS —
 * unlike reopen, which needs nothing further — a `persistResultSummaries`
 * + `persistScoreDifferentials` pass per derived game, so a finished
 * derived singles match shows a real result (not a null/🏆-fallback) in
 * whatever list reads `game_players.result_summary`. Both persist helpers
 * already redirect scores via `source_game_id ?? id` and scope holes via
 * `hole_segment` (see `buildModeResultForGame`), so feeding them the
 * derived game's own row is all that's needed — no reshaping.
 * `persistScoreDifferentials` naturally no-ops on a 9-hole segment (WHS
 * needs a full 18 scored holes) — verified, not special-cased here.
 *
 * #1449 note: derived singles no longer render as their own card on Home /
 * /spill-arkiv (those lists now filter `source_game_id IS NULL`). The
 * `result_summary` persistence here is KEPT anyway — it stays reversible and
 * feeds future per-match surfaces (e.g. the cup-page kamp-scorekort, #1456);
 * it is not dead just because the home/archive cards stopped reading it.
 *
 * Used by `endGame`/`endGameWithSideWinners` in place of
 * `syncDerivedGamesStatus` for the finish transition specifically.
 *
 * Best-effort, same contract as `syncDerivedGamesStatus`: every failure is
 * caught and logged, never blocking or undoing the host's own finish.
 */
export async function finishDerivedGames(
  supabase: SupabaseClient<Database>,
  hostGameId: string,
  endedAt: string,
): Promise<{ count: number }> {
  try {
    const derived = await findPlayedDerivedGames(supabase, hostGameId);
    if (derived.length === 0) return { count: 0 };

    const updated = expectAffected(
      await supabase
        .from('games')
        .update({ status: 'finished', ended_at: endedAt })
        .in('id', derived.map((g) => g.id))
        .select('id'),
      'finishDerivedGames',
    );
    await allSettledInBatches(
      derived,
      async (g) => {
        await persistResultSummaries({ ...g, is_round_card: false });
        await persistScoreDifferentials(g.id);
      },
      DERIVED_BATCH,
    );
    // #2068: after the summaries, so the first read sees them too.
    for (const row of updated) expireGameCache(row.id);

    return { count: updated.length };
  } catch (err) {
    console.error('[finishDerivedGames] fan-out failed', { hostGameId, err });
    return { count: 0 };
  }
}

/**
 * Starts every derived game belonging to `hostGameId` (#1441 D3) — used
 * when the HOST flips scheduled → active.
 *
 * Unlike `syncDerivedGamesStatus`'s raw patch (correct for finish/reopen,
 * which need no per-player computation), starting a game freezes each
 * player's `course_handicap` (`startScheduledGame`'s step 3) — a raw
 * status patch would leave that permanently null for derived games. This is
 * the one lifecycle event where the fan-out has to run the real per-game
 * start flow rather than a shared raw patch.
 *
 * Since F3d (#1441 owner-QA), a cup with a start time gives EVERY generated
 * match a `scheduled_tee_off_at` — both passes, hosts and derived alike (see
 * `resolveScheduledTeeOffAt` and its call site in the cup match generator).
 * The cron sweep and the E1 page-visit fallback therefore also try a derived
 * game on its own, but the start answers `waits_for_round` until the round has
 * started (#3174). The exception is a round decided by a withdrawal: it never
 * starts, so its matches do not wait for it. The flip is idempotent and
 * optimistic-locked.
 *
 * Derived games started here deliberately fan out NO `game_started` varsel
 * (#1450): the host owns the cup-start notification, and a derived match's
 * roster is always a subset of its host's. The rule's home is
 * `notifyPlayersGameStarted`, which returns early on a set `sourceGameId`.
 *
 * Best-effort: a derived game that fails to start (e.g. an incomplete
 * roster) is logged and skipped — it never blocks or undoes the host's
 * own start, which has already committed by the time this runs. One the
 * database could not start gets another try (`startEach`).
 */
export async function startDerivedGames(
  supabase: SupabaseClient<Database>,
  hostGameId: string,
): Promise<MatchesStarted> {
  return startEach(supabase, hostGameId, () => findDerivedGameIds(supabase, hostGameId));
}

/**
 * Starts the matches a running round started without (`findLeftBehindIds`): when
 * one of them, or the round itself, is started by hand, and when somebody who
 * runs the cup opens it. The matches announce nothing, and the flip is
 * optimistic-locked, so two at once give one start. Best-effort, as above.
 */
export async function startRestOfRound(
  supabase: SupabaseClient<Database>,
  gameId: string,
): Promise<MatchesStarted> {
  return startEach(supabase, gameId, () => findLeftBehindIds(supabase, gameId));
}

type MatchesStarted = {
  startedCount: number;
  failedIds: string[];
  /**
   * How many the organiser should be told about (#3174). Left out when there are
   * none, and when the list could not be read. A match that is never to start (`isSilentBlockReason`) is not counted.
   */
  notStarted?: number;
};

/** The waits before the second and the third try. */
const RETRY_WAITS_MS = [1_000, 3_000];
/** No new try begins later than this after the first: the organiser waits for the answer. */
const RETRY_WINDOW_MS = 15_000;

/** The database did not answer, so the next try can go well. Any other reason stands. */
const isDatabaseFailure = (reason: string) => reason === 'db_game' || reason === 'db_players';

/**
 * Starts the matches `findIds` gives. What the database could not do, the list
 * or a match, is tried again (#3174): without that, one slow answer left a match
 * planned in a round that was being played. The start is safe to repeat.
 */
async function startEach(
  supabase: SupabaseClient<Database>,
  hostGameId: string,
  findIds: () => Promise<string[]>,
): Promise<MatchesStarted> {
  const startedAt = Date.now();
  let startedCount = 0;
  const failedIds: string[] = [];
  let silent = 0;
  // `null`: the list is not read yet.
  let left: string[] | null = null;

  for (let attempt = 0; ; attempt += 1) {
    const again: string[] = [];
    try {
      left ??= await findIds();
    } catch (err) {
      console.error('[startDerivedGames] lookup failed', { hostGameId, attempt, err });
    }
    await allSettledInBatches(
      left ?? [],
      async (id) => {
        const details = { hostGameId, derivedGameId: id, attempt };
        try {
          const result = await startScheduledGame(supabase, id);
          if (result.ok) {
            startedCount += 1;
            // #2068: same as the host's start paths. Callers must not run this
            // during render (the game-home fallback calls it inside `after()`).
            // After a failed try `started` is false when only the answer was lost.
            if (result.started || attempt > 0) expireGameCache(id);
            return;
          }
          (isDatabaseFailure(result.reason) ? again : failedIds).push(id);
          // #1971: a derived game decided by a withdrawal is an expected state,
          // not a failure. Same tiering as the cron sweep.
          if (isSilentBlockReason(result.reason)) {
            silent += 1;
            console.log('[startDerivedGames] derived game not started', { ...details, reason: result.reason });
          } else {
            console.error('[startDerivedGames] derived game could not start', { ...details, reason: result.reason });
          }
        } catch (err) {
          again.push(id);
          console.error('[startDerivedGames] derived game start threw', { ...details, err });
        }
      },
      DERIVED_BATCH,
    );

    const wait = RETRY_WAITS_MS[attempt];
    const done = left !== null && again.length === 0;
    if (done || wait === undefined || Date.now() - startedAt + wait > RETRY_WINDOW_MS) {
      const failed = [...failedIds, ...again];
      const notStarted = failed.length - silent;
      return { startedCount, failedIds: failed, ...(notStarted > 0 && { notStarted }) };
    }
    if (left) left = again;
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}
