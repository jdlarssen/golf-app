import 'server-only';
import { gameOrganiserAccess } from '@/lib/api/appAuth';
import { readBroughtGuests } from '@/lib/games/broughtGuests';
import { getAdminClient } from '@/lib/supabase/admin';

/**
 * Who may send a guest's result (#1009, #3138): the one home for the rule.
 * The web action (`sendGuestResult` in `guestPlayerActions.ts`) and the app's
 * route (`/api/games/[id]/guest-result`) both ask here, through the core in
 * `sendGuestResult.ts`. No other file decides it.
 *
 * - The organiser and an admin may send for every guest in the round
 *   (`gameOrganiserAccess`, with its simulator-league exception, #2688).
 * - The host may send for the guests they brought into this round: «Ta med en
 *   gjest» (`brought_by_user_id`, 0230) and, for a team captain, the guests on
 *   the team (`team_request_id`). `readBroughtGuests` is the home for who
 *   brought whom; only approved sign-ups count here.
 *
 * `users.guest_created_by` (0251) is not used: it says who made the guest, for
 * every round the guest is in, not who brought them to this one.
 */
export type GuestClaimScope =
  | { kind: 'all' }
  | { kind: 'brought'; guestIds: ReadonlySet<string> }
  | { kind: 'none' }
  | { kind: 'game_not_found' }
  /** The host read failed. Never read as «no guests» (#1445). */
  | { kind: 'read_failed' };

export async function guestClaimScope(
  actorUserId: string,
  gameId: string,
): Promise<GuestClaimScope> {
  const access = await gameOrganiserAccess(actorUserId, gameId);
  if (access === 'game_not_found') return { kind: 'game_not_found' };
  if (access === 'organiser') return { kind: 'all' };

  const brought = await readBroughtGuests(getAdminClient(), gameId, actorUserId);
  if (!brought.ok) return { kind: 'read_failed' };
  const guestIds = new Set(
    brought.guests.filter((g) => g.status === 'approved').map((g) => g.userId),
  );
  return guestIds.size > 0 ? { kind: 'brought', guestIds } : { kind: 'none' };
}

/** May the caller with this scope send `guestUserId`'s result? */
export function canSendGuestResult(scope: GuestClaimScope, guestUserId: string): boolean {
  switch (scope.kind) {
    case 'all':
      return true;
    case 'brought':
      return scope.guestIds.has(guestUserId);
    case 'none':
    case 'game_not_found':
    case 'read_failed':
      return false;
  }
}
