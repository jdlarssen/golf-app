import 'server-only';
import { gameOrganiserAccess } from '@/lib/api/appAuth';
import { readBroughtGuests } from '@/lib/games/broughtGuests';
import { getAdminClient } from '@/lib/supabase/admin';
import { selectAllRows } from '@/lib/supabase/selectAllRows';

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
 * A guest who is also in a round someone else organises: the one who added the guest
 * (`users.guest_created_by`, 0251) sends (`guestsOthersSendFor`). The rounds of one cup
 * count as one place.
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

/**
 * The guests among `guestIds` whose result someone else sends: the actor did not
 * add the guest, and the guest is also in a round the actor does not organise. This
 * round, the matches that read it and the other rounds in the same cup count as one.
 * An admin organises every round.
 * `null` when a read fails.
 */
export async function guestsOthersSendFor(
  actorUserId: string,
  gameId: string,
  guestIds: readonly string[],
): Promise<Set<string> | null> {
  if (guestIds.length === 0) return new Set();
  const admin = getAdminClient();
  const [actor, makers, rounds] = await Promise.all([
    admin.from('users').select('is_admin').eq('id', actorUserId).maybeSingle(),
    admin.from('users').select('id, guest_created_by').in('id', [...guestIds]),
    selectAllRows(
      (from, to) =>
        admin
          .from('game_players')
          .select('user_id, games!game_players_game_id_fkey(id, created_by, source_game_id, tournament_id)')
          .in('user_id', [...guestIds])
          .order('user_id')
          .order('game_id')
          .range(from, to),
      'guestsOthersSendFor',
    ).catch((error: unknown) => ({ error })),
  ]);
  const error = actor.error ?? makers.error ?? ('error' in rounds ? rounds.error : null);
  if (error || 'error' in rounds) {
    console.error('[guestsOthersSendFor] read failed', { gameId, error });
    return null;
  }
  if (actor.data?.is_admin === true) return new Set();

  const own = new Set((makers.data ?? []).filter((g) => g.guest_created_by === actorUserId).map((g) => g.id));
  const cupId = rounds.find(({ games: round }) => round.id === gameId)?.games.tournament_id ?? null;
  return new Set(
    rounds
      .filter(({ user_id: guestId, games: round }) => {
        const isHere =
          round.id === gameId || round.source_game_id === gameId || (cupId !== null && round.tournament_id === cupId);
        return !own.has(guestId) && !isHere && round.created_by !== actorUserId;
      })
      .map(({ user_id: guestId }) => guestId),
  );
}
