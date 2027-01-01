'use server';

import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getServerClient } from '@/lib/supabase/server';
import { canApproveScorecardFor } from '@/lib/games/flightScope';
import { readSimulatorLeagueFlight } from '@/lib/league/leagueFlight';
import { markerReviewAccess } from '@/lib/league/markerReviewAccess';
import {
  approveScorecardCore,
  rejectScorecardCore,
} from '@/lib/games/reviewScorecardCore';
import { cardModeOf, type GameMode } from '@/lib/scoring/modes/types';

type AuthorizationResult = {
  ok: boolean;
  isAdmin: boolean;
  /** A read failed, so a `false` in `ok` is not a «no»: the page says «prøv igjen». */
  unanswered: boolean;
};

/**
 * Returns the supabase client, the current user, and whether the user is
 * authorised to act on `playerUserId`'s scorecard in `gameId`. Authorisation
 * means admin, or `canApproveScorecardFor` — the shared attestation rule
 * (#543/#1359), which the /approve page renders from too, so the page and the
 * action can never disagree. Defence in depth on top of the RLS policies.
 */
async function loadAndAuthorize(gameId: string, playerUserId: string) {
  const locale = await getLocale();
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect({ href: '/login', locale });
  }

  // Refuse to act on finished games.
  const { data: game, error: gameError } = await supabase
    .from('games')
    .select('status, game_mode, mode_config')
    .eq('id', gameId)
    .maybeSingle<{ status: 'draft' | 'scheduled' | 'active' | 'finished'; game_mode: string; mode_config: unknown }>();
  if (gameError) {
    console.error('[approve] game read failed', { gameId, gameError });
    redirect({ href: `/games/${gameId}/approve?error=db`, locale });
  }
  if (!game || game.status !== 'active') {
    redirect({ href: `/games/${gameId}/approve?error=not_active`, locale });
  }
  const gameMode = game.game_mode as GameMode;
  // #3174: a round card with team ball shares the captain's row, so a reject reopens the team.
  const cardMode = cardModeOf(gameMode, game.mode_config);

  // A failed answer stops only the one who needs it: a flightmate may approve
  // without being an admin.
  const { data: profile, error: profileError } = await supabase
    .from('users')
    .select('is_admin')
    .eq('id', user.id)
    .maybeSingle<{ is_admin: boolean }>();
  if (profileError) console.error('[approve] admin read failed', { gameId, profileError });
  const isAdmin = !!profile?.is_admin;

  // #2661: in a simulator league the marker answers on the marker page. Here
  // only a global admin may answer, in the marker's stead and never on a card
  // they own or delivered (`mayApproveAsMarker` behind `markerReviewAccess`,
  // the same rule as the marker page and the app route). The write goes
  // through this page's RLS client, which 0220 lets through for an admin only.
  if (await readSimulatorLeagueFlight(gameId)) {
    const review = isAdmin ? await markerReviewAccess(user.id, gameId, playerUserId) : null;
    return {
      supabase,
      user,
      locale,
      cardMode,
      authz: { ok: review?.ok === true, isAdmin, unanswered: profileError !== null } satisfies AuthorizationResult,
    };
  }

  if (isAdmin) {
    return {
      supabase,
      user,
      locale,
      cardMode,
      authz: { ok: true, isAdmin, unanswered: false } satisfies AuthorizationResult,
    };
  }

  // #543: attestant-regelen — tillat når spillet er én-flight (≤4 aktive
  // spillere eller wolf) ELLER spillerne er i samme tildelte flight.
  // #2200: den som leverte kortet for eieren, kan ikke godkjenne det.
  const { data: allPlayers, error: playersError } = await supabase
    .from('game_players')
    .select('user_id, flight_number, withdrawn_at, submitted_by_user_id, marker_user_id')
    .eq('game_id', gameId)
    .returns<
      {
        user_id: string;
        flight_number: number | null;
        withdrawn_at: string | null;
        submitted_by_user_id: string | null;
        // #2661: a card that names a marker has no attestant in the flight.
        marker_user_id: string | null;
      }[]
    >();

  if (playersError) console.error('[approve] roster read failed', { gameId, playersError });

  const canApprove = canApproveScorecardFor(
    allPlayers ?? [],
    gameMode,
    user.id,
    playerUserId,
    allPlayers?.find((p) => p.user_id === playerUserId)?.submitted_by_user_id ?? null,
  );
  return {
    supabase,
    user,
    locale,
    cardMode,
    authz: {
      ok: canApprove,
      isAdmin,
      unanswered: profileError !== null || playersError !== null,
    } satisfies AuthorizationResult,
  };
}

/** Where someone goes who got no right to the card: home, or back to try again. */
function refusedHref(gameId: string, authz: AuthorizationResult): string {
  return authz.unanswered ? `/games/${gameId}/approve?error=db` : '/';
}

/**
 * Approve a flight-mate's scorecard. Idempotent — if already approved this
 * is a no-op. Clears any prior rejection_reason so it can't linger.
 *
 * #2215: the write, the 0-row guard (#704), the `scorecard_approved` varsel
 * and the cache expiry live in `approveScorecardCore`, which the app route
 * `app/api/games/[id]/scorecards/[userId]` calls too. This wrapper keeps the
 * gate and the redirects.
 */
export async function approveScorecard(gameId: string, playerUserId: string) {
  const { supabase, user, locale, authz } = await loadAndAuthorize(
    gameId,
    playerUserId,
  );
  if (!authz.ok) redirect({ href: refusedHref(gameId, authz), locale });

  // #1598: this path is always a flight-mate — admin/organizer approve through
  // adminApproveScorecard — so the role is 'peer' even when an admin lands here
  // (loadAndAuthorize lets admins through). Deriving it from `authz.isAdmin`
  // would change what a nameless approver's card says.
  const result = await approveScorecardCore({
    client: supabase,
    gameId,
    approverUserId: user.id,
    playerUserId,
    approverRole: 'peer',
    // #2200: admin is the guard's exemption (0191); loadAndAuthorize has
    // already refused a non-admin who delivered this card.
    delivererMayApprove: authz.isAdmin,
  });

  // `not_pending` and `db` share the existing `db` code («Klarte ikke å lagre
  // endringen») rather than a new i18n key.
  if (!result.ok) {
    redirect({ href: `/games/${gameId}/approve?error=db`, locale });
  }
  redirect({ href: `/games/${gameId}/approve?status=approved`, locale });
}

/**
 * Reject a flight-mate's scorecard. Clears submitted_at / approved_at and
 * stores the reason on game_players so the game home page can show it. Fires a
 * best-effort `scorecard_rejected` notification (in-app + push when the player
 * is off-app) so the player learns the round has stalled without having to
 * reopen the game — the /approve banner promises exactly this (#1358).
 *
 * Idempotent since #1395 — a second reject of the same card is a no-op that
 * still lands on the success banner, but sends no second notification.
 *
 * Admin rejection runs through this same action (loadAndAuthorize lets admins
 * straight through), so peer and admin rejection are covered by one call site.
 *
 * #2213: in the one-ball team formats the rejection reopens the whole active
 * team through the service role, since every card there reads the captain's
 * rows. Every other mode keeps the one-row RLS write.
 *
 * #2215: all of that lives in `rejectScorecardCore`, shared with the app route
 * `app/api/games/[id]/scorecards/[userId]`. This wrapper keeps the gate and the
 * redirects.
 */
export async function rejectScorecard(gameId: string, formData: FormData) {
  const locale = await getLocale();
  const playerUserId = String(formData.get('player_user_id') ?? '');
  if (!playerUserId) {
    redirect({ href: `/games/${gameId}/approve?error=bad_request`, locale });
  }

  const { supabase, user, authz, cardMode } = await loadAndAuthorize(
    gameId,
    playerUserId,
  );
  if (!authz.ok) redirect({ href: refusedHref(gameId, authz), locale });

  const result = await rejectScorecardCore({
    client: supabase,
    gameId,
    gameMode: cardMode,
    rejecterUserId: user.id,
    playerUserId,
    rawReason: String(formData.get('reason') ?? ''),
  });

  // Same mapping as approveScorecard: both refusals share the `db` code.
  if (!result.ok) {
    redirect({ href: `/games/${gameId}/approve?error=db`, locale });
  }
  redirect({ href: `/games/${gameId}/approve?status=rejected`, locale });
}
