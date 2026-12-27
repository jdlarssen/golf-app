'use server';

import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { revalidatePath } from '@/lib/i18n/revalidateLocalePath';
import { getServerClient } from '@/lib/supabase/server';
import { getAdminClient } from '@/lib/supabase/admin';
import { approveScorecardCore, rejectScorecardCore } from '@/lib/games/reviewScorecardCore';
import { markerReviewAccess } from '@/lib/league/markerReviewAccess';

// The marker's two answers on a simulator-league card (#2661): approve, or
// send it back with a reason. Thin wrappers like /games/[id]/approve: the gate
// is `markerReviewAccess` (the named marker, the league's organiser or a
// global admin), and the write, the notice and the cache live in the cores.
//
// The cores write with the service role: the marker is not in the game, so
// RLS gives them no row, and 0220 lets only the server approve in a simulator
// flight. The gate is therefore the whole check, run again on every post.
// The marker's approval also requires `marker_user_id` in the write.

const pagePath = (leagueId: string, gameId: string, playerUserId: string) =>
  `/liga/${leagueId}/godkjenn/${gameId}/${playerUserId}`;

async function gate(leagueId: string, gameId: string, playerUserId: string) {
  const locale = await getLocale();
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect({ href: '/login', locale });

  const here = pagePath(leagueId, gameId, playerUserId);
  const review = await markerReviewAccess(user.id, gameId, playerUserId);
  if (!review.ok || review.flight.leagueId !== leagueId) {
    redirect({ href: `${here}?error=forbidden`, locale });
  }
  if (review.state !== 'pending') redirect({ href: `${here}?error=not_pending`, locale });
  return { locale, userId: user.id, review, here };
}

export async function approveAsMarker(leagueId: string, gameId: string, playerUserId: string) {
  const { locale, userId, review, here } = await gate(leagueId, gameId, playerUserId);
  const result = await approveScorecardCore({
    client: getAdminClient(),
    gameId,
    approverUserId: userId,
    playerUserId,
    approverRole: review.role === 'marker' ? 'peer' : 'organizer',
    // mayApproveAsMarker already refused the one who delivered the card.
    delivererMayApprove: false,
    markerUserId: review.role === 'marker' ? userId : undefined,
  });
  if (!result.ok) redirect({ href: `${here}?error=db`, locale });
  revalidatePath(`/liga/${leagueId}`);
  // The round counts once the whole flight is approved and finished. A card
  // still open in the flight gets its own receipt, and a flight whose finish
  // failed (nothing left to approve, not finished) promises nothing, so the
  // banner never overclaims.
  const admin = getAdminClient();
  const [{ data: game }, { data: open }] = await Promise.all([
    admin.from('games').select('status').eq('id', gameId).maybeSingle<{ status: string }>(),
    admin
      .from('game_players')
      .select('user_id')
      .eq('game_id', gameId)
      .is('withdrawn_at', null)
      .or('submitted_at.is.null,approved_at.is.null'),
  ]);
  const status =
    game?.status === 'finished'
      ? 'approved'
      : (open ?? []).length > 0
        ? 'approved_waiting'
        : 'approved_only';
  redirect({ href: `${here}?status=${status}`, locale });
}

export async function rejectAsMarker(leagueId: string, gameId: string, formData: FormData) {
  const playerUserId = String(formData.get('player_user_id') ?? '');
  const { locale, userId, review, here } = await gate(leagueId, gameId, playerUserId);
  const result = await rejectScorecardCore({
    client: getAdminClient(),
    gameId,
    gameMode: review.game.gameMode,
    rejecterUserId: userId,
    playerUserId,
    rawReason: String(formData.get('reason') ?? ''),
  });
  // Approved between the gate's read and the write: the same answer as the gate.
  // A round that ended meanwhile means the same here: the card no longer waits.
  if (!result.ok) {
    const code = result.reason === 'db' ? 'db' : 'not_pending';
    redirect({ href: `${here}?error=${code}`, locale });
  }
  revalidatePath(`/liga/${leagueId}`);
  redirect({ href: `${here}?status=rejected`, locale });
}
