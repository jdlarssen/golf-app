'use server';

import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { expireGameCache } from '@/lib/games/expireGameCache';
import { gameHasStarted } from '@/lib/games/gameHasStarted';
import { isMiniCupRosterLocked } from '@/lib/games/miniCupGuard';
import { promoteWaitlist } from '@/lib/games/promoteWaitlist';
import { rosterErrorHref, type RosterErrorCode } from '@/lib/games/rosterErrorCodes';
import { removalLockedCode } from '@/lib/games/softWithdrawRule';
import { getServerClient } from '@/lib/supabase/server';
import { requireAdminOrCreator } from '@/lib/admin/auth';
import { expectAffected } from '@/lib/supabase/affectedRows';
import type { GameStatus } from '@/lib/games/status';
import { readFailed, removalLocked } from '@/lib/games/roundBundle';
import { getAdminClient } from '@/lib/supabase/admin';
import {
  expectedTeamSize,
  modeRequiresTeamNumber,
  readShambleCount,
  teamSizeStatus,
} from '@/lib/games/teamScope';
import { allowedTeamSizes } from '@/lib/games/teamFormatLimits';
import { cardModeOf, type GameMode } from '@/lib/scoring/modes/types';

/**
 * Creator/admin roster actions for the `/games/[id]/spillere` cockpit (#429).
 *
 * These complement the shared admin actions opened to creators elsewhere
 * (addExistingPlayerToGame / inviteEmailToGame in inviteToGameActions.ts;
 * adminWithdrawPlayer / adminApproveScorecard in ../actions.ts). The two below
 * are creator-surface-specific: pre-start roster removal and cancelling a
 * pending game-invite.
 */

/**
 * Remove a player from a game's roster before it starts. Only draft/scheduled —
 * once a round is active, a player leaves via withdrawal (#386), not deletion,
 * so their scores aren't silently dropped. Gated on requireAdminOrCreator; the
 * delete runs on the request-scoped client (RLS "game_players creator delete"
 * for creators, the is_admin() branch for admins).
 *
 * Cup matches (tournament_id set) are refused for non-admins (#1937): a deleted
 * row leaves the side short and blocks auto-start (#1814). The organizer swaps
 * players on the cup instead. RLS enforces the same rule (0178) — the guard here
 * gives a predictable message instead of a silent 0-row delete. An admin is
 * refused too when the match shares its round with others, and both may remove a
 * player who is in none of the matches (#3174, `removalLocked`).
 *
 * #2569: in a team format the team is read again after the delete, and the
 * status says what the withdrawal did (`teamSizeStatus`): the team now plays
 * one short, with its handicap worked out for those left
 * (`player_removed_team_short`, or `_shamble` where each counts their own),
 * or it has too few and must be filled before the round can start
 * (`player_removed_team_uneven`; the start guard says `uneven_teams`). The
 * read is best effort: when it fails, the removal still reports
 * `player_removed`.
 *
 * #2607: the guests the player brought leave with them, in the same
 * transaction as the delete (the trigger in 0229), so the team read above
 * already counts the team without them. Teammates with an account stay.
 */
export async function removePlayerFromGame(
  gameId: string,
  formData: FormData,
): Promise<void> {
  const locale = await getLocale();
  const supabase = await getServerClient();
  const ctx = await requireAdminOrCreator(supabase, gameId);
  // The page the form is on, also for an admin: the receipt belongs there.
  const detailPath = `/games/${gameId}/spillere`;

  const playerUserId = String(formData.get('user_id') ?? '').trim();
  if (!playerUserId) {
    redirect({ href: rosterErrorHref(detailPath, 'remove_missing_user'), locale });
  }

  const { data: game, error: gameError } = await supabase
    .from('games')
    .select('status, tournament_id, is_round_card, source_game_id, game_mode, mode_config')
    .eq('id', gameId)
    .maybeSingle<{
      status: GameStatus;
      tournament_id: string | null;
      is_round_card: boolean;
      source_game_id: string | null;
      game_mode: GameMode;
      mode_config: unknown;
    }>();
  if (gameError) {
    console.error('[removePlayerFromGame] game read failed', { gameId, gameError });
    redirect({ href: rosterErrorHref(detailPath, 'db_players'), locale });
  }
  if (!game) redirect({ href: rosterErrorHref(detailPath, 'not_found'), locale });
  const locked = await removalLocked(getAdminClient(), gameId, game, playerUserId, ctx.isAdmin).catch(readFailed);
  if (locked !== false) redirect({ href: rosterErrorHref(detailPath, locked ? 'cup_roster_locked' : 'db_players'), locale });
  const lockedCode = removalLockedCode(cardModeOf(game.game_mode, game.mode_config));
  if (game.status !== 'draft' && game.status !== 'scheduled') {
    // Active/finished: removal isn't allowed — use withdrawal where there is one.
    redirect({ href: rosterErrorHref(detailPath, lockedCode), locale });
  }

  // A delete RLS refuses matches 0 rows with error == null (trap 2), so the
  // affected rows are asserted rather than trusting the missing error.
  // #3174: 0178 lets no organiser delete a cup row, so the one `removalLocked`
  // let through goes with the service role.
  const client = game.tournament_id !== null && !ctx.isAdmin ? getAdminClient() : supabase;
  let removedTeam: number | null = null;
  let refusal: RosterErrorCode | null = null;
  try {
    const [row] = expectAffected(
      await client
        .from('game_players')
        .delete()
        .eq('game_id', gameId)
        .eq('user_id', playerUserId)
        .select('user_id, team_number'),
      'removePlayerFromGame',
    );
    removedTeam = row?.team_number ?? null;
  } catch (err) {
    console.error('[removePlayerFromGame] delete failed', err);
    // #3199: an organiser's delete after the start hits 0 rows without an error
    // (0251), so the status is read again before the answer.
    const started = isMiniCupRosterLocked(err) || (await gameHasStarted(supabase, gameId));
    refusal = started ? lockedCode : 'db_players';
  }
  if (refusal) {
    redirect({ href: rosterErrorHref(detailPath, refusal), locale });
  }

  expireGameCache(gameId);
  // #2482: the freed seat goes to the first on the waiting list. Never throws.
  await promoteWaitlist(gameId);
  const teamStatus = await teamStatusAfterRemoval(supabase, gameId, game, removedTeam);
  redirect({ href: `${detailPath}?${teamStatus ?? 'status=player_removed'}`, locale });
}

/**
 * #2569: the status query for a team left short by a removal, or `null` for
 * the plain `player_removed` (no team format, no team, an emptied team, a
 * full team, or a failed read).
 */
async function teamStatusAfterRemoval(
  supabase: Awaited<ReturnType<typeof getServerClient>>,
  gameId: string,
  game: { game_mode: GameMode; mode_config: unknown },
  team: number | null,
): Promise<string | null> {
  if (team === null || !game.game_mode) return null;
  const mode = game.game_mode;
  const teamSize = expectedTeamSize(game.mode_config as { team_size?: number } | null);
  if (!modeRequiresTeamNumber(mode, teamSize)) return null;

  const { data, error } = await supabase
    .from('game_players')
    .select('user_id')
    .eq('game_id', gameId)
    .eq('team_number', team)
    .is('withdrawn_at', null);
  if (error || !data) {
    console.error('[removePlayerFromGame] team re-read failed', { gameId, team, error });
    return null;
  }
  const count = data.length;
  if (count === 0) return null;

  const shambleCount = readShambleCount(game.mode_config);
  const status = teamSizeStatus(mode, teamSize, count, shambleCount);
  if (status === 'full') return null;
  if (status === 'outside') {
    // How many the team lacks up to the smallest size it may have: 2 → 1 in
    // a game à 4 lacks two, so the banner says «Flytt 2 spillere dit».
    const missing = Math.min(...allowedTeamSizes(mode, teamSize, shambleCount)) - count;
    return `status=player_removed_team_uneven&team=${team}&count=${count}&missing=${missing}`;
  }
  const code = mode === 'shamble' ? 'player_removed_team_short_shamble' : 'player_removed_team_short';
  return `status=${code}&team=${team}&count=${count}`;
}

/**
 * Cancel a pending game-scoped invitation. Gated on requireAdminOrCreator; the
 * delete runs on the request-scoped client. For a creator, RLS 0072 only lets
 * them cancel invites they themselves sent (invited_by = auth.uid()); admins
 * may cancel any via admin-write.
 */
export async function cancelGameInvitation(
  gameId: string,
  formData: FormData,
): Promise<void> {
  const locale = await getLocale();
  const supabase = await getServerClient();
  await requireAdminOrCreator(supabase, gameId);
  const detailPath = `/games/${gameId}/spillere`;

  const invitationId = String(formData.get('invitation_id') ?? '').trim();
  if (!invitationId) {
    redirect({ href: rosterErrorHref(detailPath, 'cancel_failed'), locale });
  }

  // Audit 2026-11-20 (AGENTS.md trap 2): a delete RLS refuses, or one that
  // finds nothing, answers `error: null` with 0 rows. Counted, so the page
  // never says «invitasjonen er avbrutt» for nothing.
  let cancelled = false;
  try {
    expectAffected(
      await supabase
        .from('invitations')
        .delete()
        .eq('id', invitationId)
        .eq('game_id', gameId)
        .select('id'),
      '[cancelGameInvitation] delete',
    );
    cancelled = true;
  } catch (err) {
    console.error('[cancelGameInvitation] delete failed', err);
  }
  if (!cancelled) redirect({ href: rosterErrorHref(detailPath, 'cancel_failed'), locale });

  expireGameCache(gameId);
  redirect({ href: `${detailPath}?status=invite_cancelled`, locale });
}
