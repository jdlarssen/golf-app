'use server';

import { redirect } from '@/i18n/navigation';
import { getLocale } from 'next-intl/server';
import { expireGameCache } from '@/lib/games/expireGameCache';
import { undoWithdrawOpen } from '@/lib/games/softWithdrawRule';
import { revalidatePath } from '@/lib/i18n/revalidateLocalePath';
import { getServerClient } from '@/lib/supabase/server';
import { getAdminClient } from '@/lib/supabase/admin';
import { requireAdmin, requireAdminOrCreator } from '@/lib/admin/auth';
import { readFailed, reopenBlock, startByHand } from '@/lib/games/roundBundle';
import { startScheduledGame } from '@/lib/games/startScheduledGame';
import { endGameCore } from '@/lib/games/endGameCore';
import { startRestOfRound, syncDerivedGamesStatus } from '@/lib/games/syncDerivedGamesStatus';
import { announceStartedGame } from '@/lib/games/announceStartedGame';
import { logAdminEvent } from '@/lib/admin/auditLog';
import type { GameStatus } from '@/lib/games/status';
import {
  cardModeOf,
  sharesBallOnSomeHole,
  type GameMode,
} from '@/lib/scoring/modes/types';
import { reopenScorecardCore } from '@/lib/games/reviewScorecardCore';
import { rosterErrorHref } from '@/lib/games/rosterErrorCodes';
import { notify } from '@/lib/notifications/notify';
import { notifyOrganizerIfAllDelivered } from '@/lib/notifications/organizerNotices';
import { expectAffected, NoRowsAffectedError } from '@/lib/supabase/affectedRows';
import { notifyPlayersGameReopened } from '@/lib/notifications/events';
import { supportsWithdrawal } from '@/lib/scoring';
import { readSimulatorLeagueFlight } from '@/lib/league/leagueFlight';
import { markerReviewAccess } from '@/lib/league/markerReviewAccess';
import { finishSimulatorFlightIfApproved } from '@/lib/league/finishSimulatorFlight';

/**
 * Self-gate + load action context for the game-detail actions. Wraps the
 * shared `requireAdmin` helper so each action below can keep destructuring
 * `{ supabase, user, actorName }` like it did with the previously-inlined
 * `requireAdmin()` function. Prepares for Fase 4 chunk 2 (#223) lifting
 * the admin-layout-gate.
 *
 * Two name shapes on purpose (#1670), same split `loadAdminOrCreatorContext`
 * has carried since #1364: `actorName` is the audit-log string (non-null and
 * Norwegian by contract — `logAdminEvent` types it that way), while `name` is
 * the raw profile name for notification payloads, which are read in the
 * RECIPIENT's locale and therefore must not carry Norwegian prose. Having only
 * `actorName` here is what let 'Admin' leak into the `game_reopened` payload.
 */
async function loadAdminContext() {
  const supabase = await getServerClient();
  const role = await requireAdmin(supabase);
  return {
    supabase,
    user: { id: role.userId },
    name: role.name?.trim() || null,
    actorName: role.name?.trim() || 'Admin',
  };
}

/**
 * Like `loadAdminContext`, but also lets a game's CREATOR run the action on
 * their own game (#429 — roster withdraw + scorecard approval-override). The
 * returned `detailPath` is branched on role so redirects land where the actor
 * came from: admin in Sekretariatet, creator on their `/games/[id]/spillere`
 * cockpit. Admin behavior is byte-identical — `requireAdminOrCreator` returns
 * straight after the same `loadRole` users-read, with no extra query on the
 * admin path.
 *
 * Two name shapes on purpose (#1364): `actorName` is the audit-log string (it
 * must be non-null and stays Norwegian — `logAdminEvent` types it that way),
 * while `name` is the raw profile name for notification payloads, which are
 * read in the RECIPIENT's locale and therefore must not carry Norwegian prose.
 */
async function loadAdminOrCreatorContext(gameId: string) {
  const supabase = await getServerClient();
  const ctx = await requireAdminOrCreator(supabase, gameId);
  return {
    supabase,
    user: { id: ctx.userId },
    name: ctx.name?.trim() || null,
    actorName: ctx.name?.trim() || (ctx.isAdmin ? 'Admin' : 'En arrangør'),
    isAdmin: ctx.isAdmin,
    detailPath: ctx.isAdmin
      ? `/admin/games/${gameId}`
      : `/games/${gameId}/spillere`,
  };
}

/**
 * «Start runden nå»: flip a scheduled game to active. Delegates to the
 * shared `startScheduledGame` helper (in `lib/games/`) which is also used
 * by the E1 server-side auto-start fallback on `/games/[id]`.
 *
 * #2202: the game's organiser may start it too, from the game page. The gate
 * is `requireAdminOrCreator`; after it the start runs on the service-role
 * client, like the app's start route (#2215), so a cup match or a derived
 * game is never half-started because the organiser's RLS client cannot see
 * the cup. Admin lands in the Sekretariat; the organiser, and an admin who
 * pressed the button on the game page (`returnTo: 'game'`), on `/games/[id]`,
 * where the error banners live.
 *
 * The publish path (D2 createAndStartAction) deliberately leaves
 * `course_handicap = null` because the round hasn't started yet and the
 * roster can still be edited. The helper freezes handicaps just before
 * flipping to 'active' so they reflect each player's hcp_index at tee-off.
 */
export async function startScheduledGameAction(gameId: string, returnTo?: 'game') {
  const locale = await getLocale();
  const { userId, isAdmin } = await requireAdminOrCreator(
    await getServerClient(),
    gameId,
  );
  // The button on the game page binds 'game', so an admin who also plays and
  // starts from the waiting room comes back to the game, not the Sekretariat.
  const toSekretariat = isAdmin && returnTo !== 'game';
  const detailPath = toSekretariat ? `/admin/games/${gameId}` : `/games/${gameId}`;
  const admin = getAdminClient();

  // #3174: a match that reads another round starts with it, never before.
  const start = await startByHand(admin, gameId).catch(readFailed);
  if (!start) redirect({ href: `${detailPath}?error=db_game`, locale });
  if (start === 'waits') redirect({ href: `${detailPath}?error=derived_match_locked`, locale });
  const result = await startScheduledGame(admin, gameId);
  if (!result.ok) {
    if (result.reason === 'pending_players' && result.pendingUserIds && toSekretariat) {
      // #2207: ids, never addresses, in the URL — the detail page looks the
      // addresses up after its requireAdmin gate. The organiser's game page
      // shows no names (#2202), so its URL carries no ids either.
      const qs = new URLSearchParams({
        error: 'pending_players',
        pending: result.pendingUserIds.join(','),
      });
      redirect({ href: `${detailPath}?${qs.toString()}`, locale });
    }
    if (result.reason === 'rotation_player_count' && result.rotationMode) {
      // #969: carry format + active count so the banner reads
      // «Wolf trenger 3–5 spillere — N påmeldt».
      const qs = new URLSearchParams({
        error: 'rotation_player_count',
        mode: result.rotationMode,
        count: String(result.rotationActiveCount ?? 0),
      });
      redirect({ href: `${detailPath}?${qs.toString()}`, locale });
    }
    redirect({ href: `${detailPath}?error=${result.reason}`, locale });
  }

  // #1441 (D3) + #502: the button won the flip → start the derived games and
  // send game_started to every active player except whoever clicked.
  // started=false means a concurrent cron sweep or page visit won and owns the
  // fan-out. Shared with the app's start route (#2215); best-effort, never
  // throws.
  if (result.started) {
    await announceStartedGame(admin, gameId, userId, 'startScheduledGameAction');
  } else {
    // #3174: it is already being played. Matches the round started without start now.
    await startRestOfRound(admin, gameId);
  }

  expireGameCache(gameId);
  revalidatePath(`/admin/games/${gameId}`);
  revalidatePath(`/games/${gameId}`);
  redirect({ href: `${detailPath}?status=${start === 'without_round' ? 'match_started' : 'started'}`, locale });
}

/**
 * Admin/creator override: approve a submitted scorecard regardless of flight
 * membership (#429 opens this to the game's creator). Same idempotent guard as
 * the peer flow (only updates rows that are still pending approval). Refuses to
 * run on non-active games. Redirects to the actor's cockpit (Sekretariatet for
 * admin, `/games/[id]/spillere` for creator).
 */
export async function adminApproveScorecard(
  gameId: string,
  playerUserId: string,
) {
  const locale = await getLocale();
  const { supabase, user, name, actorName, isAdmin, detailPath } =
    await loadAdminOrCreatorContext(gameId);

  // #2661: in a simulator league the marker approves (or the league's
  // organiser, through the marker page); the player who started the flight is
  // not its organiser here. A global admin may answer in the marker's stead,
  // but never on a card they own or delivered (`mayApproveAsMarker`, the same
  // rule as the marker page and the app route). The pages show no button
  // (`card_awaits_marker`); this stops a hand-made post, and 0220 refuses
  // the write anyway.
  const simulator = await readSimulatorLeagueFlight(gameId);
  if (simulator) {
    const review = isAdmin ? await markerReviewAccess(user.id, gameId, playerUserId) : null;
    if (!review?.ok) redirect({ href: rosterErrorHref(detailPath, 'db_players'), locale });
  }

  const { data: game, error: gameError } = await supabase
    .from('games')
    .select('status')
    .eq('id', gameId)
    .maybeSingle<{ status: 'draft' | 'scheduled' | 'active' | 'finished' }>();
  if (gameError) {
    console.error('[adminApproveScorecard] game read failed', { gameId, gameError });
    redirect({ href: rosterErrorHref(detailPath, 'db_players'), locale });
  }
  if (!game) redirect({ href: rosterErrorHref(detailPath, 'not_found'), locale });
  if (game.status !== 'active') {
    redirect({ href: rosterErrorHref(detailPath, 'not_active'), locale });
  }

  // #712: expectAffected turns a silent 0-row UPDATE into an explicit failure.
  // 0 rows here means the scorecard was already approved (idempotent no-op),
  // the player row doesn't exist — or the write was filtered away by RLS. The
  // catch below tells those apart before claiming success (#1595).
  try {
    expectAffected(
      await supabase
        .from('game_players')
        .update({
          approved_at: new Date().toISOString(),
          approved_by_user_id: user.id,
          rejection_reason: null,
        })
        .eq('game_id', gameId)
        .eq('user_id', playerUserId)
        .not('submitted_at', 'is', null)
        .is('approved_at', null)
        .select('user_id'),
      'adminApproveScorecard',
    );
  } catch (err) {
    // NoRowsAffectedError → already approved (idempotent). Plain Error → DB failure.
    // instanceof (not constructor.name) survives prod server minification — the
    // helper restores the prototype chain for exactly this check.
    const isNoRows = err instanceof NoRowsAffectedError;
    if (!isNoRows) {
      console.error('[adminApproveScorecard] approve update failed', err);
      redirect({ href: rosterErrorHref(detailPath, 'db_players'), locale });
    }

    // #1595: "0 rows" has two opposite meanings and the mutation itself cannot
    // tell them apart — PostgREST reports no error either way. Until 0160 a
    // non-playing creator hit an RLS SELECT blind spot, matched 0 rows, and got
    // the success banner while the scorecard stayed unapproved. So re-read the
    // row through the service-role client (RLS-free, so it sees the truth):
    //   • row gone, or approved_at already set → nothing left to do → idempotent
    //     success, exactly as before
    //   • row still pending → the write was blocked, not redundant → say so
    // Keeps I3 (absence of error ≠ success) honest if RLS ever drifts again.
    const admin = getAdminClient();
    const { data: playerRow, error: readError } = await admin
      .from('game_players')
      .select('approved_at')
      .eq('game_id', gameId)
      .eq('user_id', playerUserId)
      .maybeSingle<{ approved_at: string | null }>();

    // A failed re-read is not evidence of success either — treat it as a failure
    // rather than guessing.
    if (readError || playerRow?.approved_at === null) {
      console.error(
        '[adminApproveScorecard] approve matched 0 rows and the scorecard is still pending',
        { gameId, playerUserId, readError },
      );
      redirect({ href: rosterErrorHref(detailPath, 'db_players'), locale });
    }

    // Idempotent: scorecard already approved (or the row is gone) → treat as
    // success without re-notifying.
    expireGameCache(gameId);
    redirect({ href: `${detailPath}?status=admin_approved#leverte-scorekort`, locale });
  }

  await logAdminEvent({
    actorId: user.id,
    actorName,
    eventType: 'scorecard.approved',
    targetType: 'scorecard',
    targetId: gameId,
    payload: { gameId, playerUserId },
  });

  // Best-effort in-app varsel til submitter — admin-godkjenning teller på
  // samme måte som peer-godkjenning fra spillerens perspektiv. Vi henter
  // game.name og bruker det RÅ navnet (ikke audit-strengen): mangler det,
  // fyller kortet fallbacken i mottakerens locale (#1364).
  // #1598: `approver_role: 'organizer'` gjør at den fallbacken blir
  // «Arrangøren», ikke «En spiller». Gjelder både admin og oppretter — begge
  // er arrangøren sett fra spilleren som får varselet.
  try {
    const { data: gameRow } = await supabase
      .from('games')
      .select('name')
      .eq('id', gameId)
      .single<{ name: string }>();
    await notify({
      userId: playerUserId,
      kind: 'scorecard_approved',
      payload: {
        game_id: gameId,
        game_name: gameRow?.name ?? null,
        approver_name: name,
        approver_role: 'organizer',
      },
    });
  } catch (err) {
    console.error(
      '[adminApproveScorecard] scorecard_approved notify failed',
      err,
    );
  }

  // #2661: in a simulator league the last approval finishes the flight on its
  // own, as on the marker page. A finish that failed leaves «Alle har levert»
  // to the player as before, so they can finish it themselves.
  const simulatorFinish = simulator
    ? await finishSimulatorFlightIfApproved(gameId, user.id)
    : 'not_simulator';

  // #2203: the last approval can make the round ready to finish. Best-effort,
  // never throws; when the organiser approved it themselves, nothing is sent.
  if (simulatorFinish === 'not_simulator' || simulatorFinish === 'failed') {
    await notifyOrganizerIfAllDelivered(gameId, user.id, 'adminApproveScorecard');
  }

  expireGameCache(gameId);
  // #1067: the `#leverte-scorekort` hash is a best-effort UX nicety — Next.js
  // strips URL fragments when replaying a server-action redirect on the
  // client (see ScrollToAnchorOnStatus for the evidence + the client-side
  // fallback that actually performs the scroll). Kept here anyway so a
  // hard/MPA navigation (no-JS, or the RSC redirect falling back to a plain
  // Location header) still lands on the anchor.
  redirect({ href: `${detailPath}?status=admin_approved#leverte-scorekort`, locale });
}

/**
 * Admin: end an active game. All players must have submitted, and (if peer
 * approval is required) all submissions must be approved. Flips the game to
 * `finished` and stamps `ended_at`, which opens the leaderboard for everyone.
 *
 * `allowMissing` is the «avslutt likevel»-escape (#375): when true, players who
 * never submitted are skipped instead of blocking the end. Their `submitted_at`
 * stays `null` — they're never marked as a false submission; the «ikke
 * levert»-state is derived (`finished && submitted_at == null`) and their
 * registered scores still count in the leaderboard. The peer-approval gate is
 * intentionally NOT relaxed (that lock is #360's domain): a submitted-but-
 * unapproved scorecard still blocks, even when forcing.
 */
export async function endGame(gameId: string, allowMissing = false) {
  const locale = await getLocale();
  // #427: a game's creator — not just admins — can finish their own game.
  // requireAdminOrCreator gates on is_admin() OR games.created_by; the status
  // flip below runs on the request-scoped client under the creator-UPDATE RLS
  // policy (migration 0071). Redirects branch on isAdmin so a creator lands on
  // the player game-home, not the admin shell.
  const supabase = await getServerClient();
  const role = await requireAdminOrCreator(supabase, gameId);
  const actorName = role.name?.trim() || (role.isAdmin ? 'Admin' : 'Arrangør');
  const detailPath = role.isAdmin
    ? `/admin/games/${gameId}`
    : `/games/${gameId}`;

  // #1501: the finish pipeline lives in `endGameCore` now (so the cup one-tap
  // finish can drive the real per-match finish). This wrapper keeps its exact
  // prior behaviour: same request-scoped client (creator-UPDATE RLS), same
  // per-game reveal notifications (mail + in-app), same redirects — the core
  // returns a result instead of redirecting, and this maps it back 1:1.
  const result = await endGameCore(
    supabase,
    gameId,
    { id: role.userId, name: actorName },
    { allowMissing },
  );

  if (!result.ok) {
    redirect({ href: `${detailPath}?error=${result.reason}`, locale });
  }
  // endGameCore already revalidated `game-${gameId}` + the game paths.
  redirect({ href: `${detailPath}?status=finished`, locale });
}

/**
 * Admin/creator: clear a player's submission so they can edit and re-submit.
 * Wipes submitted_at, any approval, and any prior rejection_reason — the row
 * goes back to a clean in-progress state. Players see the game as active again
 * and can write scores.
 *
 * #1362 opens this to the game's creator (same gate as adminApproveScorecard /
 * adminWithdrawPlayer, #429): admins land back in Sekretariatet, the creator in
 * their own roster cockpit, via `detailPath`. Reopening the creator's OWN
 * approved card also needs the narrow trigger exception from migration 0159 —
 * the guard otherwise blocks every approval-column write on one's own row.
 *
 * No-op safety: only runs when the row currently has submitted_at set.
 *
 * #2213: in the one-ball team formats the whole active team reopens, since
 * every card there reads the captain's rows.
 *
 * #2215: the write, the shared-card cascade, the `scorecard_reopened` varsel
 * and the cache expiry live in `reopenScorecardCore`, which the app route
 * `app/api/games/[id]/scorecards/[userId]` calls too. This wrapper keeps the
 * gate, the game read, the redirects and the audit log.
 */
export async function reopenScorecard(gameId: string, playerUserId: string) {
  const locale = await getLocale();
  const { supabase, user, name, actorName, detailPath } =
    await loadAdminOrCreatorContext(gameId);

  const { data: game, error: gameError } = await supabase
    .from('games')
    .select('name, status, game_mode, mode_config')
    .eq('id', gameId)
    .maybeSingle<{ name: string; status: GameStatus; game_mode: GameMode; mode_config: unknown }>();
  if (gameError) {
    console.error('[reopenScorecard] game read failed', { gameId, gameError });
    redirect({ href: rosterErrorHref(detailPath, 'db_players'), locale });
  }
  if (!game) redirect({ href: rosterErrorHref(detailPath, 'not_found'), locale });
  if (game.status !== 'active') {
    redirect({ href: rosterErrorHref(detailPath, 'not_active'), locale });
  }

  // #1598: `name` is the raw profile name for the varsel payload; `actorName`
  // (with its hardcoded 'Admin' fallback) stays in the audit log below.
  const result = await reopenScorecardCore({
    client: supabase,
    gameId,
    gameMode: cardModeOf(game.game_mode, game.mode_config),
    gameName: game.name,
    actorName: name,
    playerUserId,
  });
  if (!result.ok) {
    redirect({ href: rosterErrorHref(detailPath, 'db_players'), locale });
  } else if (!result.alreadyDone) {
    // #1363: 0 rows (never submitted, or already reopened) is an idempotent
    // success too — but WITHOUT the audit log for a write that never happened,
    // which is why the log only runs on this branch.
    await logAdminEvent({
      actorId: user.id,
      actorName,
      eventType: 'scorecard.reopened',
      targetType: 'scorecard',
      targetId: gameId,
      payload: sharesBallOnSomeHole(cardModeOf(game.game_mode, game.mode_config))
        ? { gameId, playerUserId, reopenedUserIds: result.reopenedUserIds }
        : { gameId, playerUserId },
    });
    revalidatePath(`/admin/games/${gameId}`);
  }
  redirect({ href: `${detailPath}?status=scorecard_reopened`, locale });
}

/**
 * Admin/creator: mark a player as withdrawn (WD) in an active game (#386;
 * #429 opens this to the game's creator).
 *
 * The player's existing scores are preserved in DB but excluded from the
 * leaderboard. Only supported for `supportsWithdrawal` modes. Redirects to
 * the actor's cockpit on success or on any validation failure.
 */
export async function adminWithdrawPlayer(gameId: string, userId: string) {
  const locale = await getLocale();
  const { supabase, user, actorName, detailPath } =
    await loadAdminOrCreatorContext(gameId);

  const { data: game, error: gameError } = await supabase
    .from('games')
    .select('id, name, status, game_mode, mode_config')
    .eq('id', gameId)
    .maybeSingle<{ id: string; name: string; status: GameStatus; game_mode: GameMode; mode_config: unknown }>();
  if (gameError) {
    console.error('[adminWithdrawPlayer] game read failed', { gameId, gameError });
    redirect({ href: rosterErrorHref(detailPath, 'db_players'), locale });
  }
  if (!game) redirect({ href: rosterErrorHref(detailPath, 'not_found'), locale });
  if (game.status !== 'active') redirect({ href: rosterErrorHref(detailPath, 'not_active'), locale });
  if (!supportsWithdrawal(cardModeOf(game.game_mode, game.mode_config))) redirect({ href: detailPath, locale });

  // #2030: the write only matches a player who is still in, and 0 rows (stale
  // tab, double click, withdrawn from the app, player gone) is its own error,
  // never a success with an audit row. Only expectAffected sits in the try:
  // redirect() throws NEXT_REDIRECT, and the catch must never swallow it.
  try {
    expectAffected(
      await supabase
        .from('game_players')
        .update({
          withdrawn_at: new Date().toISOString(),
          withdrawn_by_user_id: user.id,
        })
        .eq('game_id', gameId)
        .eq('user_id', userId)
        .is('withdrawn_at', null)
        .select('user_id'),
      'adminWithdrawPlayer',
    );
  } catch (err) {
    if (!(err instanceof NoRowsAffectedError)) {
      console.error('[adminWithdrawPlayer] withdraw update failed', err);
      redirect({ href: rosterErrorHref(detailPath, 'db_players'), locale });
    }
    // Older app builds write withdrawn_at without revalidating the web cache;
    // refresh it so the roster stops offering the same button.
    expireGameCache(gameId);
    redirect({ href: rosterErrorHref(detailPath, 'withdraw_stale'), locale });
  }

  await logAdminEvent({
    actorId: user.id,
    actorName,
    eventType: 'game.player_withdrawn',
    targetType: 'game',
    targetId: gameId,
    payload: { gameId, userId },
  });

  // No in-app notification yet: there is no «du ble trukket»-kind, and reusing
  // an unrelated one (e.g. scorecard_approved) would mislead the player. A
  // dedicated WD notification is deferred — the audit-log entry above is the
  // record for now.

  // #2203: withdrawing the last missing player can make the round ready to
  // finish. Best-effort, never throws; nothing is sent when the organiser
  // did it themselves.
  await notifyOrganizerIfAllDelivered(gameId, user.id, 'adminWithdrawPlayer');

  expireGameCache(gameId);
  redirect({ href: `${detailPath}?status=player_withdrawn`, locale });
}

/**
 * Admin/creator: undo a withdrawal — nulls `withdrawn_at` and
 * `withdrawn_by_user_id` so the player is re-included in readiness counts and
 * the leaderboard (#386; #429 opens this to the game's creator). Only while
 * the game is still active.
 */
export async function adminUndoWithdraw(gameId: string, userId: string) {
  const locale = await getLocale();
  const { supabase, user, actorName, detailPath } =
    await loadAdminOrCreatorContext(gameId);

  const { data: game, error: gameError } = await supabase
    .from('games')
    .select('id, name, status, game_mode, mode_config')
    .eq('id', gameId)
    .maybeSingle<{ id: string; name: string; status: GameStatus; game_mode: GameMode; mode_config: unknown }>();
  if (gameError) {
    console.error('[adminUndoWithdraw] game read failed', { gameId, gameError });
    redirect({ href: rosterErrorHref(detailPath, 'db_players'), locale });
  }
  if (!game) redirect({ href: rosterErrorHref(detailPath, 'not_found'), locale });
  if (game.status !== 'active') redirect({ href: rosterErrorHref(detailPath, 'not_active'), locale });
  const mode = cardModeOf(game.game_mode, game.mode_config);
  if (!supportsWithdrawal(mode)) redirect({ href: detailPath, locale });

  // #3209: a player of Byttelag without a seat has nothing to come back to.
  if (mode === 'mixed_round') {
    const { data: player, error } = await getAdminClient()
      .from('game_players')
      .select('team_number')
      .eq('game_id', gameId)
      .eq('user_id', userId)
      .maybeSingle<{ team_number: number | null }>();
    if (error) redirect({ href: rosterErrorHref(detailPath, 'db_players'), locale });
    if (player && !undoWithdrawOpen({ status: game.status, mode, seat: player.team_number })) {
      redirect({ href: rosterErrorHref(detailPath, 'reinstate_no_seat'), locale });
    }
  }

  // #2030: mirror of adminWithdrawPlayer. 0 rows means the player is already
  // back in (or gone), which is the opposite state, so it gets its own code.
  try {
    expectAffected(
      await supabase
        .from('game_players')
        .update({
          withdrawn_at: null,
          withdrawn_by_user_id: null,
        })
        .eq('game_id', gameId)
        .eq('user_id', userId)
        .not('withdrawn_at', 'is', null)
        .select('user_id'),
      'adminUndoWithdraw',
    );
  } catch (err) {
    if (!(err instanceof NoRowsAffectedError)) {
      console.error('[adminUndoWithdraw] undo-withdraw update failed', err);
      redirect({ href: rosterErrorHref(detailPath, 'db_players'), locale });
    }
    expireGameCache(gameId);
    redirect({ href: rosterErrorHref(detailPath, 'reinstate_stale'), locale });
  }

  await logAdminEvent({
    actorId: user.id,
    actorName,
    eventType: 'game.player_reinstated',
    targetType: 'game',
    targetId: gameId,
    payload: { gameId, userId },
  });

  expireGameCache(gameId);
  redirect({ href: `${detailPath}?status=player_reinstated`, locale });
}

/**
 * Admin: flip a finished game back to active. Clears ended_at so the
 * leaderboard hides again. Useful when the round was ended prematurely or a
 * result needs correction.
 *
 * The scorecards stay submitted (#2213): reopening every card would make ~150
 * players deliver and get approved again for one correction. The admin opens
 * the cards that need fixing one by one with `reopenScorecard` (a whole team
 * at a time in the one-ball formats), and the notification and banner texts
 * say exactly that.
 */
export async function reopenGame(gameId: string) {
  const locale = await getLocale();
  const { supabase, user, name, actorName } = await loadAdminContext();
  const detailPath = `/admin/games/${gameId}`;

  const { data: game, error: gameError } = await supabase
    .from('games')
    .select('id, name, status, tournament_id, source_game_id, tournament:tournaments(status)')
    .eq('id', gameId)
    .maybeSingle<{
      id: string;
      name: string;
      status: GameStatus;
      tournament_id: string | null;
      source_game_id: string | null;
      tournament: { status: string } | null;
    }>();
  if (gameError) {
    console.error('[reopenGame] game read failed', { gameId, gameError });
    redirect({ href: `${detailPath}?error=db_game`, locale });
  }
  if (!game) redirect({ href: `${detailPath}?error=not_found`, locale });
  if (game.status !== 'finished') {
    redirect({ href: `${detailPath}?error=not_finished`, locale });
  }
  // #2214: a finished cup stands. Reopening a match in it would make an active
  // match in a finished cup and move the points under a winner who is already
  // named, so it is refused before any write. The caller is an admin
  // (loadAdminContext → requireAdmin), so is_admin() lets them read the cup.
  // #3174: and a match is opened with its round. The page asks the same rule.
  const block = await reopenBlock(supabase, game).catch(readFailed);
  if (block !== null) redirect({ href: `${detailPath}?error=${block ?? 'db_game'}`, locale });

  let failure: unknown = null;
  try {
    expectAffected(
      await supabase
        .from('games')
        // #1008: nuller AI-rundereferatet — en re-finish kan skippe regenerering
        // (manglende ANTHROPIC_API_KEY, tynn data), så et gammelt referat med
        // tall fra FØR reopen må ikke overleve og villede spillerne.
        //
        // #1856: `finish_pipeline_at` MUST be cleared alongside it. The marker is
        // the finish tail's at-most-once claim (see `runFinishPipeline`): leave it
        // set and the re-finish finds 0 rows to claim, so the ENTIRE tail is
        // skipped — no fresh result_summary, no score_differential, no
        // derived-game finish, no achievement varsler, no audit row, no mail. And
        // since the line above just nulled `round_report`, the referat the comment
        // promises can be regenerated would be gone for good. Reopening is exactly
        // the case where the tail SHOULD run again: the numbers changed.
        // This write is admin-only (`loadAdminContext` → `requireAdmin`), so
        // 0169's `guard_games_finish_pipeline_at` passes it on the `is_admin()`
        // escape hatch; a creator-facing reopen would have to use the admin client.
        .update({
          status: 'active',
          ended_at: null,
          round_report: null,
          finish_pipeline_at: null,
          // #2298: a game finished again starts without a prize-giving on the
          // big screen; the old ceremony's step belongs to the old result.
          ceremony_step: null,
        })
        .eq('id', gameId)
        .select('id'),
      'reopenGame',
    );
  } catch (e) {
    failure = e;
  }
  // #2293: 0 rows is a failure too — never «gjenåpnet» with an audit row and
  // varsler for a game the write never touched. redirect() stays outside the
  // try: it throws NEXT_REDIRECT.
  if (failure) {
    console.error('[reopenGame] status flip to active failed', failure);
    redirect({ href: `${detailPath}?error=db_game`, locale });
  }

  // #1441 (D3): reopening the host reopens every derived game too — same
  // raw patch (no per-player computation needed, unlike a fresh start).
  // Best-effort, see syncDerivedGamesStatus: the round stays open either way.
  const matches = await syncDerivedGamesStatus(supabase, gameId, {
    status: 'active',
    ended_at: null,
    round_report: null,
    // Same reason as the host patch above (#1856): a derived game reopened
    // with its marker still set would never get its tail re-run either.
    finish_pipeline_at: null,
    ceremony_step: null,
  });

  await logAdminEvent({
    actorId: user.id,
    actorName,
    eventType: 'game.reopened',
    targetType: 'game',
    targetId: gameId,
    payload: { gameName: game.name },
  });

  // #1363: fan-out til alle aktive deltakere — resultatlista forsvinner for
  // ALLE ved en gjenåpning, ikke bare for dem som hadde levert. Trukkede
  // spillere (withdrawn_at satt) og aktøren selv står utenfor. Best-effort:
  // helperen svelger notify-feil, og et roster-oppslag som feiler dropper bare
  // varselet — gjenåpningen har allerede skjedd.
  const { data: roster, error: rosterError } = await supabase
    .from('game_players')
    .select('user_id')
    .eq('game_id', gameId)
    .is('withdrawn_at', null)
    .returns<{ user_id: string }[]>();
  if (rosterError) {
    console.error('[reopenGame] roster lookup for varsel failed', rosterError);
  } else {
    // #1670: `actorName` here is the RAW profile name (null when the arrangør
    // has none), not the audit string destructured above — the payload is read
    // in the RECIPIENT's locale, so a hardcoded 'Admin' would ship Norwegian
    // prose as data. On null the card fills `organizerFallback` at render.
    // Same cure #1598 applied to reopenScorecard; `logAdminEvent` above still
    // gets the audit string.
    await notifyPlayersGameReopened(
      (roster ?? []).filter((p) => p.user_id !== user.id),
      { id: gameId, name: game.name, actorName: name },
      'reopenGame',
    );
  }

  expireGameCache(gameId);
  revalidatePath(`/admin/games/${gameId}`);
  revalidatePath(`/games/${gameId}`);
  revalidatePath(`/games/${gameId}/leaderboard`);
  redirect({ href: `${detailPath}?${matches.failed ? 'error=matches_not_reopened' : 'status=game_reopened'}`, locale });
}

