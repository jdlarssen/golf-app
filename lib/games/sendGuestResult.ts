import 'server-only';
import { randomUUID } from 'node:crypto';
import { consumeAdminInviteRateLimit } from '@/lib/admin/rateLimit';
import { isDisposableEmailDomain } from '@/lib/auth/disposableEmail';
import { gameInviteExpiresAtFromNow } from '@/lib/auth/inviteExpiry';
import { firstName } from '@/lib/firstName';
import {
  claimGuestEmail,
  normalizeClaimEmail,
  type GuestClaimError,
} from '@/lib/games/claimGuestResult';
import { expireGameCache } from '@/lib/games/expireGameCache';
import { canSendGuestResult, guestClaimScope, guestsOthersSendFor } from '@/lib/games/guestClaimAccess';
import { isGuestPlaceholderEmail } from '@/lib/games/guestEmail';
import { sendGuestClaimNotification } from '@/lib/mail/guestClaimNotification';
import { getAdminClient } from '@/lib/supabase/admin';

/**
 * «Send resultatet til gjesten» (#1009, #3138): the steps behind the web
 * action on `/games/[id]/spillere` and the app's route
 * (`/api/games/[id]/guest-result`). Both are transport; the order and the
 * rules live here.
 *
 * Order: who may send (`guestClaimAccess.ts`) → the round is finished → the
 * address → the one who added the guest sends, when others have the guest too →
 * disposable domains (admin exempt, #422) → rate limit → the flip
 * (`claimGuestEmail`, compensated) → an `invitations` row (best-effort) → the
 * mail (best-effort: a failed mail keeps the flip, and the sender can send
 * again) → the game cache.
 *
 * Every read and write goes through the service role: the sender is a host or
 * an organiser, never the guest, and the guest's address is kept out of client
 * reads (#435). The gate above is therefore the whole authz for this path.
 *
 * #3174: a cup round gives each group one scorecard and many matches that read
 * it, all with the same players. The result belongs to the scorecard, so a
 * match with a `source_game_id` offers no guests and sends nothing. Otherwise a
 * guest could get one mail per match.
 */

export type SendGuestResultRefusal =
  | GuestClaimError
  | 'forbidden'
  | 'not_found'
  | 'guest_claim_not_finished'
  | 'guest_claim_not_maker'
  | 'disposable_email'
  | 'rate_limited';

export type SendGuestResultOutcome =
  | { ok: true; sentTo: string; mail: 'sent' | 'failed' }
  | { ok: false; reason: SendGuestResultRefusal };

type Admin = ReturnType<typeof getAdminClient>;

async function readFinishedGame(
  admin: Admin,
  gameId: string,
): Promise<{ name: string; finished: boolean; derived: boolean } | null> {
  const { data } = await admin
    .from('games')
    .select('name, status, source_game_id')
    .eq('id', gameId)
    .maybeSingle();
  return data
    ? { name: data.name, finished: data.status === 'finished', derived: data.source_game_id !== null }
    : null;
}

export async function sendGuestResultCore(opts: {
  gameId: string;
  actorUserId: string;
  guestUserId: string;
  rawEmail: unknown;
  ip: string;
}): Promise<SendGuestResultOutcome> {
  const { gameId, actorUserId, guestUserId } = opts;
  const admin = getAdminClient();

  const scope = await guestClaimScope(actorUserId, gameId);
  if (scope.kind === 'game_not_found') return { ok: false, reason: 'not_found' };
  if (scope.kind === 'read_failed') return { ok: false, reason: 'guest_claim_failed' };
  if (!canSendGuestResult(scope, guestUserId)) {
    return { ok: false, reason: 'forbidden' };
  }

  const game = await readFinishedGame(admin, gameId);
  if (!game || game.derived) return { ok: false, reason: 'not_found' };
  if (!game.finished) return { ok: false, reason: 'guest_claim_not_finished' };

  const email = normalizeClaimEmail(opts.rawEmail);
  if (!guestUserId || !email) return { ok: false, reason: 'guest_claim_invalid_email' };

  const othersSend = await guestsOthersSendFor(actorUserId, gameId, [guestUserId]);
  if (!othersSend) return { ok: false, reason: 'guest_claim_failed' };
  if (othersSend.has(guestUserId)) return { ok: false, reason: 'guest_claim_not_maker' };

  const { data: profile } = await admin
    .from('users')
    .select('is_admin, name')
    .eq('id', actorUserId)
    .maybeSingle<{ is_admin: boolean | null; name: string | null }>();
  const isAdmin = profile?.is_admin === true;

  // Samme disposable-guard som e-post-invitasjoner (#422): admin er unntatt
  // (kurator-modellen), alle andre blokkeres.
  if (!isAdmin && isDisposableEmailDomain(email)) {
    return { ok: false, reason: 'disposable_email' };
  }

  // «Send på nytt» med samme adresse sender e-posten igjen; taket holder en
  // vert eller et skript fra å sende mange e-poster på kort tid.
  if (!(await consumeAdminInviteRateLimit({ adminId: actorUserId, ip: opts.ip }))) {
    return { ok: false, reason: 'rate_limited' };
  }

  const claim = await claimGuestEmail({ gameId, guestUserId, email });
  if (!claim.ok) return { ok: false, reason: claim.error };

  // Invitations-rad (best-effort): gir claim-en et spor i invitasjonslista og
  // lar verifyCode-reconciliation koble venne-forholdet ved første innlogging.
  // Duplikater svelges og andre feil logges — raden er ikke nødvendig for selve
  // innloggingen (auth-brukeren finnes, signInWithOtp sender kode uansett).
  try {
    const { error: inviteError } = await admin.from('invitations').insert({
      email,
      token: randomUUID(),
      invited_by: actorUserId,
      game_id: gameId,
      expires_at: gameInviteExpiresAtFromNow(),
    });
    if (inviteError && inviteError.code !== '23505') {
      console.error('[sendGuestResult] invitations insert failed (best-effort)', {
        gameId,
        error: inviteError,
      });
    }
  } catch (err) {
    console.error('[sendGuestResult] invitations insert failed (best-effort)', err);
  }

  // null → «En arrangør» in the recipient's language (the mail fills it in).
  const invitedByName = profile?.name?.trim() || (isAdmin ? 'Admin' : null);
  let mail: 'sent' | 'failed' = 'sent';
  try {
    await sendGuestClaimNotification({
      to: email,
      guestFirstName: firstName(claim.guestName),
      invitedByName,
      gameName: game.name,
    });
  } catch (err) {
    // E-post-flippen beholdes (kontrakt-beslutning 7): gjesten kan logge inn
    // likevel, og avsenderen kan sende mailen på nytt.
    console.error('[sendGuestResult] claim mail failed (flip kept)', err);
    mail = 'failed';
  }

  expireGameCache(gameId);
  return { ok: true, sentTo: email, mail };
}

/** A guest the caller may send the result to, as the app's list shows it. */
export type GuestResultTarget = {
  userId: string;
  name: string | null;
  /**
   * The address the result went to, or `null` while it is the placeholder. Also
   * `null` when someone else sends for the guest.
   */
  sentTo: string | null;
};

/**
 * The guests the caller may send for, on a finished round: every guest for the
 * organiser and admin, the host's own guests for a host. Deleted guests are
 * left out (#1012), like on the web page. `null` = the round does not exist.
 * No access, a round that is not finished, or a failed read give `[]`: the
 * list is display only, and the send itself is gated again.
 */
export async function guestResultTargets(
  actorUserId: string,
  gameId: string,
): Promise<GuestResultTarget[] | null> {
  const scope = await guestClaimScope(actorUserId, gameId);
  if (scope.kind === 'game_not_found') return null;
  if (scope.kind !== 'all' && scope.kind !== 'brought') return [];

  const admin = getAdminClient();
  const game = await readFinishedGame(admin, gameId);
  if (!game) return null;
  if (!game.finished || game.derived) return [];

  const { data: rows, error: rowsError } = await admin
    .from('game_players')
    .select('user_id')
    .eq('game_id', gameId)
    .returns<{ user_id: string }[]>();
  if (rowsError) {
    console.error('[guestResultTargets] roster read failed', { gameId, error: rowsError });
    return [];
  }
  const ids = (rows ?? [])
    .map((r) => r.user_id)
    .filter((id) => canSendGuestResult(scope, id));
  if (ids.length === 0) return [];

  const { data: guests, error: guestsError } = await admin
    .from('users')
    .select('id, name, email')
    .in('id', ids)
    .eq('is_guest', true)
    .is('deleted_at', null)
    .returns<{ id: string; name: string | null; email: string }[]>();
  if (guestsError) {
    console.error('[guestResultTargets] guest read failed', { gameId, error: guestsError });
    return [];
  }
  const othersSend = await guestsOthersSendFor(actorUserId, gameId, (guests ?? []).map((g) => g.id));
  return (guests ?? []).map((g) => ({
    userId: g.id,
    name: g.name,
    sentTo: g.email && othersSend?.has(g.id) === false && !isGuestPlaceholderEmail(g.email) ? g.email : null,
  }));
}
