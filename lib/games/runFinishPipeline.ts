import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { getAdminClient } from '@/lib/supabase/admin';
import { persistResultSummaries } from '@/lib/games/persistResultSummaries';
import { storeMiniCupResult } from '@/lib/games/storeMiniCupResult';
import { persistScoreDifferentials } from '@/lib/games/persistScoreDifferentials';
import { notifyAchievementUnlocks } from '@/lib/games/notifyAchievementUnlocks';
import { notifyFriendsOfAchievements } from '@/lib/games/notifyFriendsOfAchievements';
import { notifyEveryoneOfRareShots } from '@/lib/games/notifyEveryoneOfRareShots';
import { generateAndPersistRoundReport } from '@/lib/games/generateRoundReport';
import { reportStart } from '@/lib/games/roundReportExcerpt';
import { isGroupScorecard } from '@/lib/games/groupScorecard';
import { finishDerivedGames } from '@/lib/games/syncDerivedGamesStatus';
import { spawnWeeklyRepeat } from '@/lib/games/spawnWeeklyRepeat';
import { sendGameFinishedNotification } from '@/lib/mail/gameFinishedNotification';
import { buildGameFinishedRecipients } from '@/lib/mail/gameFinishedRecipients';
import { notifyPlayersGameFinished } from '@/lib/notifications/events';
import { logAdminEvent } from '@/lib/admin/auditLog';
import { firstName } from '@/lib/firstName';
import type { EndGameActor } from '@/lib/games/endGameCore';
import type { GameMode, GameModeConfig } from '@/lib/scoring/modes/types';

/**
 * The server-owned TAIL of a game finish (#1856, N6c) — everything that has to
 * happen after `games.status` flips to `'finished'`, lifted verbatim out of
 * `endGameCore` so it has ONE home and TWO entry points.
 *
 * WHY IT MOVED. The phone can flip a game to finished all by itself (creator
 * RLS, migration 0071), but it can never run this tail: `score_differential` is
 * trigger-locked to the service role (0117), four of the steps reach for
 * `getAdminClient()` themselves, and the rest need Resend, the Anthropic SDK and
 * the Next runtime. Mirroring any of that into the app was rejected in the
 * contract. So the app finishes the game and leaves `finish_pipeline_at` null;
 * the sweep cron finds it and calls in here. Web keeps calling it synchronously
 * from `endGameCore`, unchanged.
 *
 * TWO INVARIANTS THIS FILE EXISTS TO PROTECT — both are load-bearing, both are
 * easy to lose in a move, and both have tests:
 *
 *  1. THE CLIENT SPLIT IS NOT AN ACCIDENT. Only `finishDerivedGames` runs on
 *     the CALLER's client; the other four persistence steps take ids/objects
 *     and open their own admin client. The web finish passes the request-scoped
 *     creator client (0071 RLS), the cup finish passes the admin client because
 *     a klubb-styrer is not the games' creator (AGENTS.md trap #3 — the authz
 *     difference is deliberate, gated upstream by
 *     `requireAdminOrClubAdminOfCup`). Collapsing these into "one client" would
 *     silently widen or break one of the two paths.
 *     `buildGameFinishedRecipients` ALWAYS runs on the service role, whoever
 *     calls: the «Resultatet er klart» list must cover the whole roster no
 *     matter who finishes (#2213). A non-playing organiser's request client
 *     sees no co-player e-mails and, once the game is finished, no scores, so
 *     the mail went to nobody. That is safe because all three entries are gated
 *     before they get here: the web by `requireAdminOrCreator`, the cup by
 *     `requireAdminOrClubAdminOfCup`, the sweep by running as the service role.
 *
 *  2. `Promise.allSettled` AROUND THE MAIL BLAST LIVES HERE, NOT IN THE MAILER.
 *     `sendGameFinishedNotification` throws on failure. The best-effort promise
 *     is this call site's; move the call without it and finishing a round starts
 *     failing whenever Resend hiccups.
 *
 * CLAIM FIRST, WORK SECOND. The marker is won at the very top (`UPDATE … SET
 * finish_pipeline_at = now() WHERE status = 'finished' AND finish_pipeline_at
 * IS NULL … RETURNING id`, the same win-the-row shape as
 * `maybeNotifyAutoStartBlocked`, status predicate included), NOT written at
 * the end. That is a deliberate at-most-once choice over at-least-once, because
 * the expensive steps are the non-idempotent ones: `notifyAchievementUnlocks`
 * does a bare INSERT with no unique index (a second pass = duplicate varsler in
 * everyone's feed; `notifyFriendsOfAchievements` the same in the friends', and
 * `notifyEveryoneOfRareShots` in everyone's), `generateAndPersistRoundReport` bills an Anthropic call per
 * pass, and the «Resultatet er klart»-mail is re-sendable to real inboxes. A
 * crash between the claim and the last step therefore costs a missing tail on
 * one game — visible, fixable, silent to players — while the alternative costs
 * duplicate mail and double billing on every retry. The claim MUST go through
 * the service role: `guard_games_finish_pipeline_at` (0169) raises 42501 for any
 * non-admin authenticated writer, and the web path admits a non-admin creator.
 *
 * NEXT ROUND (#2460). «Gjenta hver uke» creates the next round here, after
 * the results are out (only the notice to everyone, #2894, comes later), and
 * not in a cron of its own: this tail is the one place both
 * finish paths reach (the web synchronously, the app through the sweep), and it
 * already runs once per finish. The claim is NOT what keeps it to one round,
 * though: `reopenGame` clears `finish_pipeline_at`, so a reopened round that is
 * finished again runs the tail a second time. The unique
 * `games.repeated_from_game_id` (0240) is what holds, and `spawnWeeklyRepeat`
 * reads its 23505 as «already there». Best-effort like the rest of the tail.
 */

/** The `games` fields the tail reads. Same shape `endGameCore` already selects. */
export type FinishPipelineGame = {
  id: string;
  name: string;
  course_id: string;
  game_mode: GameMode;
  mode_config: GameModeConfig;
  hole_from: number;
  hole_to: number;
  /** #2712: a league flight; the result mail has no placement. */
  league_round_id: string | null;
  /** #3174: a cup group's scorecard; nobody wins it, the matches on it are won. */
  is_round_card: boolean;
  /** The card a match reads its strokes from: the organiser can end one match from its own page. */
  source_game_id: string | null;
};

export type RunFinishPipelineInput = {
  game: FinishPipelineGame;
  /**
   * The FULL roster, unfiltered — withdrawn players included, exactly as
   * `endGameCore` reads it. `notifyPlayersGameFinished` decides who gets a
   * varsel; filtering here would silently change who is told the round is over.
   */
  players: Array<{ user_id: string }>;
  /** The `ended_at` stamped on the host game, reused for its derived games. */
  endedAt: string;
  /** Audit-log actor. The sweep resolves it from `games.created_by`. */
  actor: EndGameActor;
  /**
   * Cup (#1501): hold back the two per-match reveal signals (in-app
   * `game_finished` + «Resultatet er klart»-mail). Every persistence step still
   * runs. Cup-ness is ALWAYS caller-supplied — never derived from
   * `tournament_id` in here, because the same game row is finished by two
   * callers with two different notification contracts. A cup group's scorecard
   * never sends them, whoever finishes it: it has no result of its own (#3174).
   */
  suppressPerGameNotifications?: boolean;
  /** Extra fields merged into the `game.finished` audit payload. */
  auditExtras?: Record<string, unknown>;
  /** Log prefix. `'endGame'` / `'endGameWithSideWinners'` from the web,
   *  `'finishPipeline'` from the sweep. */
  logContext?: string;
  /**
   * Audit 2026-11-20: where the SLOW, best-effort part of the tail runs
   * (achievement notices, the AI round report, the «Resultatet er klart»
   * notices and mail, the weekly repeat). The audit row stays in the action. The web finish
   * passes Next's `after()`, so the server action returns right after the
   * persistence steps: Next flushes `revalidateTag` only when the action
   * returns, and until then every board reads the cached «active» game.
   * Without it (the sweep) the whole tail runs before this returns, as before.
   * A returned promise is awaited (the fallback when `after()` is unavailable).
   */
  defer?: (task: () => Promise<void>) => void | Promise<void>;
  /** Called when the slow part is done (or failed), e.g. to expire the game
   *  cache again for what it wrote (the round report). */
  onTailDone?: () => void;
};

export type RunFinishPipelineResult = {
  /**
   * `false` means the marker was already claimed — another runner owns this
   * finish and nothing was done here. It is a normal outcome, not a failure:
   * the sweep and a synchronous web finish can legitimately race.
   */
  ran: boolean;
};

/**
 * Win the `finish_pipeline_at` row for `gameId`. Returns true only for the
 * caller that flipped it from null ON A GAME THAT IS STILL FINISHED.
 *
 * The `status = 'finished'` predicate is part of the claim, not a separate
 * check, for the same reason `maybeNotifyAutoStartBlocked` puts
 * `status = 'scheduled'` inside its win-the-row UPDATE: any status read done
 * BEFORE the claim is a different transaction. The sweep reads its candidates,
 * an admin reopens the game a moment later, and a pre-claim check has already
 * passed — without this predicate the claim then succeeds and the tail mails
 * results for a round that is live again, burning the marker on the way out
 * (and `reopenGame` has already cleared it once, so nothing clears it a second
 * time). With the predicate the claim simply finds 0 rows and the tail returns.
 *
 * Every caller already guarantees `finished` at this point, which is what makes
 * the predicate free: `endGameCore` calls in only after its own optimistic
 * `active → finished` flip WON, and `runFinishPipelineForGame` refuses anything
 * whose status is not `finished`. The predicate is here for the window between
 * that guarantee and this UPDATE.
 *
 * Best-effort in the pessimistic direction: any error (including a missing
 * service-role key) is logged and reported as "not claimed", so a broken
 * environment skips the tail instead of running it twice. The tail could not
 * have completed without that key anyway — every step below opens its own
 * admin client.
 */
async function claimFinishPipeline(
  gameId: string,
  logContext: string,
): Promise<boolean> {
  try {
    const admin = getAdminClient();
    const { data: claimed, error } = await admin
      .from('games')
      .update({ finish_pipeline_at: new Date().toISOString() })
      .eq('id', gameId)
      .eq('status', 'finished')
      .is('finish_pipeline_at', null)
      .select('id')
      .maybeSingle<{ id: string }>();

    if (error) {
      console.error(`[${logContext}] finish-pipeline claim failed`, error);
      return false;
    }
    return claimed != null;
  } catch (e) {
    console.error(`[${logContext}] finish-pipeline claim threw`, e);
    return false;
  }
}

/**
 * Run the finish tail exactly once for a game whose status is already
 * `'finished'`.
 *
 * Every step below is best-effort by its own internal contract (they log and
 * swallow), which is why there is no result to collect: the game is finished
 * either way, and this function's only real decision is whether it owns the run.
 */
export async function runFinishPipeline(
  supabase: SupabaseClient<Database>,
  input: RunFinishPipelineInput,
): Promise<RunFinishPipelineResult> {
  const { game, endedAt, actor, auditExtras, logContext = 'finishPipeline' } = input;

  // Claim before any work — see the file header. 0 rows back = someone else
  // owns this finish.
  if (!(await claimFinishPipeline(game.id, logContext))) {
    return { ran: false };
  }

  // #1441 (D3): fan the finish out to every derived game (back9 singles
  // etc.) in the same operation, including their own result summaries +
  // score differentials. Best-effort — 0 derived games (the vast majority
  // of finishes) is a cheap no-op; a real failure is logged but never
  // blocks the host's own finish, which has already committed.
  await finishDerivedGames(supabase, game.id, endedAt);

  // #572: beregn og lagre per-spiller-resultatet for avsluttede-spill-kortene.
  // Best-effort — feiler aldri ut av avslutningen (egen try/catch internt).
  // #1441: hole_segment sendes med slik at et segment-HOST-spill (front9/
  // back9) får sitt eget resultat regnet over sine 9 hull, ikke alle 18.
  if (game.game_mode === 'mini_cup') {
    // #3199: the organiser can decide a match while the round ends, so the setup
    // is read again there.
    await storeMiniCupResult(game.id);
  } else {
    await persistResultSummaries({
      id: game.id,
      game_mode: game.game_mode,
      mode_config: game.mode_config,
      course_id: game.course_id,
      hole_from: game.hole_from,
      hole_to: game.hole_to,
      source_game_id: game.source_game_id,
      is_round_card: game.is_round_card,
    });
  }

  // #941: fryser WHS score-differensial per spiller. Best-effort — se
  // persistScoreDifferentials for fullstendig begrunnelse.
  await persistScoreDifferentials(game.id);

  // The audit row stays in the action (audit 2026-11-20): a throwing round
  // report in the deferred part must not lose it.
  await logAdminEvent({
    actorId: actor.id,
    actorName: actor.name,
    eventType: 'game.finished',
    targetType: 'game',
    targetId: game.id,
    // #1488 (K1): `auditExtras` carries the side-winners caller's
    // `{ sideTournament: true, sideWinners }` so the audit payload is
    // byte-identical to the old inline action.
    payload: { gameName: game.name, ...auditExtras },
  });

  // Audit 2026-11-20: everything below is slow and best-effort. With `defer`
  // it runs after the response, so the finish returns (and its cache expiry
  // reaches the boards) without waiting for the AI report and the mail.
  const slowTail = async (): Promise<void> => {
    try {
      await runSlowTail(input);
    } catch (e) {
      console.error(`[${logContext}] finish tail threw`, e);
    } finally {
      input.onTailDone?.();
    }
  };
  if (input.defer) await input.defer(slowTail);
  else await slowTail();

  return { ran: true };
}

/** The slow, best-effort part of the tail (see `defer`), in its documented order. */
async function runSlowTail(input: RunFinishPipelineInput): Promise<void> {
  const { game, players, suppressPerGameNotifications = false, logContext = 'finishPipeline' } = input;

  // #947: best-effort bragd-varsel til spillere som låste opp et øyeblikk
  // (hole-in-one/eagle/turkey/snowman) i runden. Feiler aldri ut avslutningen.
  await notifyAchievementUnlocks(game.id);

  // #2800: best-effort varsel til vennene (og ligaen) om brutto eagle,
  // albatross og hole-in-one. Inne i samme claim, så en ny sveip aldri sender
  // to ganger. Feiler aldri ut avslutningen.
  await notifyFriendsOfAchievements(game.id);

  // #1008: best-effort AI-rundereferat («Pressetribunen»). Må kjøre FØR
  // mail-blasten lenger ned slik at teksten kan bli med i «Resultatet er
  // klart»-mailen — feiler den (manglende nøkkel, tynn data, SDK-feil)
  // fortsetter avslutningen som i dag, bare uten referat.
  const { report: roundReport } = await generateAndPersistRoundReport(game.id);

  // #1501: cup-avslutningen undertrykker de to reveal-signalene per kamp —
  // cup-mailen er reveal-signalet der. Vanlig enkeltspill-avslutning kjører
  // begge som før. Et rundekort har ingen egen tavle, så det sender dem aldri (#3174).
  if (!suppressPerGameNotifications && !isGroupScorecard(game)) {
    // Best-effort in-app `game_finished`-varsel til hver deltaker. Loopen fyres
    // parallelt med mail-blasten lenger ned. Phase 4-gating: aktive spillere
    // (last_seen_at < 5 min) får kun in-app; off-app-spillere får mail som
    // backup. Notify-feil → ikke send mail (samme rasjonale som inni notify()).
    const sendMailByUserId = await notifyPlayersGameFinished(
      players,
      { id: game.id, name: game.name, reportStart: reportStart(roundReport) },
      logContext,
    );

    // Best-effort: send "Resultatet er klart"-mail kun til off-app-spillere.
    // Failures er loggført men aborter aldri actionen — leaderboardet er
    // tilgjengelig in-app uansett, og admin kan re-trigge ved behov (ingen
    // resend-flyt finnes ennå, men DB er source of truth).
    //
    // Mode-aware payload: for stableford regner helperen ut leaderboard og
    // legger per-spiller rank/poeng på hver mottaker; for best-ball returnerer
    // den kun userId/email/name (mailen bruker da default nøytral copy).
    //
    // #2213: service-role, ikke kallerens klient — se punkt 1 i filhodet.
    const recipients = await buildGameFinishedRecipients(getAdminClient(), game.id, {
      course_id: game.course_id,
      game_mode: game.game_mode,
      mode_config: game.mode_config,
      league_round_id: game.league_round_id,
      is_round_card: game.is_round_card,
      hole_from: game.hole_from,
      hole_to: game.hole_to,
      source_game_id: game.source_game_id,
    });
    const mailRecipients = recipients.filter(
      (r) => sendMailByUserId.get(r.userId) === true,
    );
    if (mailRecipients.length > 0) {
      const results = await Promise.allSettled(
        mailRecipients.map((r) =>
          sendGameFinishedNotification({
            to: r.email,
            playerFirstName: firstName(r.name),
            gameName: game.name,
            gameId: game.id,
            mode: r.mode,
            locale: r.locale,
            roundReport,
          }),
        ),
      );
      for (const r of results) {
        if (r.status === 'rejected') {
          console.error(`[${logContext}] game-finished mail failed`, r.reason);
        }
      }
    }
  }

  // #2460: «Gjenta hver uke» — the next round, last, after the results are
  // out. See NEXT ROUND in the file header. Never stops the finish.
  try {
    const repeat = await spawnWeeklyRepeat(game.id);
    if (repeat.spawned) {
      console.log(`[${logContext}] weekly repeat ${game.id} → ${repeat.gameId}`);
    }
  } catch (e) {
    console.error(`[${logContext}] weekly repeat threw`, e);
  }

  // #2894: best-effort varsel til alle andre i Tørny om brutto hole-in-one og
  // albatross. Inne i samme claim, så en ny sveip aldri sender to ganger. Sist,
  // fordi det er det eneste steget som vokser med antall brukere: blir sveipen
  // kuttet av `maxDuration`, mister bare dette steget noe, ikke referatet,
  // e-posten eller neste runde. Det regner ut vennene selv, så det trenger
  // ikke kjøre rett etter vennevarselet.
  await notifyEveryoneOfRareShots(game.id);
}

/**
 * Sweep entry point: load everything `runFinishPipeline` needs for `gameId`
 * straight from the DB, then run it.
 *
 * Exists so the cron sweep never has to re-derive the game/roster shape the tail
 * depends on (bug-prevention trap #4 — one rule, one home). Refuses, with a log
 * line and `ran: false`, on anything it cannot attribute or that is not actually
 * finished; a refusal leaves `finish_pipeline_at` null, so the next sweep sees
 * the same game again rather than the tail being lost silently.
 *
 * `created_by` is the audit actor: an app-finished game was finished by its
 * creator (that is the only RLS path the phone has), so attributing the tail to
 * them matches what the web writes for the same action.
 *
 * Pass the SERVICE-ROLE client. This function reads the game and the whole
 * roster with it, and `finishDerivedGames` inside reads every derived game,
 * which no request-scoped client is guaranteed to see.
 */
export async function runFinishPipelineForGame(
  supabase: SupabaseClient<Database>,
  gameId: string,
  options: {
    suppressPerGameNotifications?: boolean;
    logContext?: string;
  } = {},
): Promise<RunFinishPipelineResult> {
  const { logContext = 'finishPipeline' } = options;

  const { data: game, error: gameErr } = await supabase
    .from('games')
    .select(
      'id, name, status, ended_at, created_by, course_id, game_mode, mode_config, hole_from, hole_to, league_round_id, is_round_card, source_game_id, users!games_created_by_fkey(name)',
    )
    .eq('id', gameId)
    .maybeSingle<{
      id: string;
      name: string;
      status: string;
      ended_at: string | null;
      created_by: string | null;
      course_id: string;
      game_mode: GameMode;
      mode_config: GameModeConfig;
      hole_from: number;
      hole_to: number;
      league_round_id: string | null;
      is_round_card: boolean;
      source_game_id: string | null;
      users: { name: string | null } | null;
    }>();

  if (gameErr || !game) {
    console.error(`[${logContext}] game ${gameId} not readable`, gameErr);
    return { ran: false };
  }
  if (game.status !== 'finished') {
    // The sweep's own WHERE already filters on this; a mismatch means the row
    // changed under us (reopened), and the tail must not run on a live game.
    console.log(
      `[${logContext}] game ${gameId} is ${game.status}, not finished — skipping`,
    );
    return { ran: false };
  }
  if (!game.created_by) {
    console.error(
      `[${logContext}] game ${gameId} has no created_by — no actor to attribute the finish to`,
    );
    return { ran: false };
  }

  const { data: players } = await supabase
    .from('game_players')
    .select('user_id')
    .eq('game_id', gameId)
    .returns<{ user_id: string }[]>();

  return runFinishPipeline(supabase, {
    game: {
      id: game.id,
      name: game.name,
      course_id: game.course_id,
      game_mode: game.game_mode,
      mode_config: game.mode_config,
      hole_from: game.hole_from,
      hole_to: game.hole_to,
      league_round_id: game.league_round_id,
      is_round_card: game.is_round_card,
      source_game_id: game.source_game_id,
    },
    players: players ?? [],
    // A finished game without `ended_at` is possible on old/service-role-written
    // rows; the derived-game stamp then uses now() rather than writing null.
    endedAt: game.ended_at ?? new Date().toISOString(),
    actor: { id: game.created_by, name: game.users?.name?.trim() || 'Arrangør' },
    suppressPerGameNotifications: options.suppressPerGameNotifications,
    logContext,
  });
}
