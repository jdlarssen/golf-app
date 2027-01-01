import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { getClientIp, consumeAdminInviteRateLimit } from '@/lib/admin/rateLimit';
import {
  createGuestUser,
  parseGuestProfile,
  type GuestValidationError,
} from '@/lib/games/createGuestPlayer';
import { canUseGuestAgain } from '@/lib/games/myGuests';
import { playerName } from '@/lib/names/playerName';
import type { CupGuestSeat } from './appCupSetupView';
import { groupPlacementError, type CupTeam, type GroupPlacementError } from './cupGroups';
import { exceedsPersonalPlayerCap } from './limits';

/**
 * Guests on a cup's list (#3174). A guest has no account, is nobody's friend and
 * in no club, so the list itself is what lets them play: only the server writes
 * it, for someone who runs the cup. That is why the club check on a round and on
 * a swap asks here, and not `group_members`, for a guest.
 */

export type CupGuest = { id: string; name: string | null; hcpIndex: number };

/**
 * Whether someone on the list came there as a guest. A guest who has logged in since is
 * an ordinary player, but the organiser put them on the list, and they still play.
 */
export const cameAsGuest = (user: { is_guest: boolean | null; guest_created_by: string | null }) =>
  user.is_guest === true || Boolean(user.guest_created_by);

/** The guests on the cup's list (`cameAsGuest`). Throws when the read fails. */
export async function signedUpGuests(
  admin: SupabaseClient<Database>,
  tournamentId: string,
): Promise<CupGuest[]> {
  const { data, error } = await admin
    .from('tournament_participants')
    .select('user_id, users!tournament_participants_user_id_fkey(name, nickname, hcp_index, is_guest, guest_created_by, deleted_at)')
    .eq('tournament_id', tournamentId);
  if (error) throw new Error(`cup guests: ${error.message}`);
  return data
    .filter((row) => cameAsGuest(row.users) && row.users.deleted_at === null)
    .map((row) => ({
      id: row.user_id,
      name: playerName(row.users),
      hcpIndex: Number(row.users.hcp_index ?? 0),
    }));
}

const seatOf = (row: { team_number: number | null; group_number: number | null }): CupGuestSeat => ({
  teamNumber: row.team_number === 1 || row.team_number === 2 ? row.team_number : null,
  groupNumber: row.group_number,
});

export type AddCupGuestError =
  | GuestValidationError
  | GroupPlacementError
  | 'not_found'
  | 'not_draft'
  | 'too_many_players'
  | 'rate_limited'
  | 'blocked_word'
  | 'guest_add_failed';

/**
 * «Legg til gjest»: a guest on the list with a team and a group. The caller has
 * checked that the actor runs the cup. The guest is made last of all, and deleted
 * again if the list refuses them, so a failure leaves nothing behind.
 *
 * `guestId` is a guest from before. If the actor can use them again they go on the
 * list as they are, and they are never deleted here: they have other rounds.
 * Otherwise a new guest is made. `seat` is where a guest who was on the list already
 * stands: that seat is kept, also when the request names another.
 *
 * Two organisers who take the last seat at the same moment can both get it. The
 * round setup then fills the group with two from each team and leaves one out,
 * by name.
 */
export async function addCupGuest(
  admin: SupabaseClient<Database>,
  args: {
    tournamentId: string;
    /** `null` for a personal cup, which has a player cap. */
    groupId: string | null;
    actor: { userId: string; isAdmin: boolean };
    guest: { name: unknown; hcp: unknown; tee: unknown };
    guestId?: string | null;
    teamNumber: CupTeam;
    groupNumber: number | null;
  },
): Promise<{ ok: true; userId: string; seat?: CupGuestSeat } | { ok: false; error: AddCupGuestError }> {
  const { tournamentId, groupId, actor, teamNumber, groupNumber } = args;
  const refuse = (error: AddCupGuestError) => ({ ok: false as const, error });

  const parsed = parseGuestProfile(args.guest);
  if (!parsed.ok) return refuse(parsed.error);

  const [cupRes, listRes] = await Promise.all([
    admin.from('tournaments').select('status').eq('id', tournamentId).maybeSingle(),
    admin.from('tournament_participants').select('user_id, team_number, group_number').eq('tournament_id', tournamentId),
  ]);
  if (cupRes.error || listRes.error) {
    console.error('[cup] addCupGuest read failed', { tournamentId, error: cupRes.error ?? listRes.error });
    return refuse('guest_add_failed');
  }
  if (!cupRes.data) return refuse('not_found');
  if (cupRes.data.status !== 'draft') return refuse('not_draft');

  const { guestId } = args;
  const again = guestId && (await canUseGuestAgain(actor.userId, guestId, args.guest)) ? guestId : null;
  // The answer to the first tap was lost, and this is the second.
  const there = again && listRes.data.find((row) => row.user_id === again);
  if (there) return { ok: true, userId: there.user_id, seat: seatOf(there) };

  if (!groupId && exceedsPersonalPlayerCap(listRes.data.length + 1, actor.isAdmin)) return refuse('too_many_players');
  const misplaced = groupPlacementError(
    listRes.data.map((row) => ({ userId: row.user_id, ...seatOf(row) })),
    teamNumber,
    groupNumber,
  );
  if (misplaced) return refuse(misplaced);

  const putOnList = (userId: string) =>
    admin.from('tournament_participants').insert({
      tournament_id: tournamentId,
      user_id: userId,
      team_number: teamNumber,
      group_number: groupNumber,
    });
  if (again) {
    const { error } = await putOnList(again);
    if (!error) return { ok: true, userId: again };
    if (error.code !== '23505') {
      console.error('[cup] addCupGuest insert failed', { tournamentId, error });
      return refuse('guest_add_failed');
    }
    // Came on the list since it was read. Without the seat the app says what was sent.
    const { data: row } = await admin
      .from('tournament_participants')
      .select('team_number, group_number')
      .eq('tournament_id', tournamentId)
      .eq('user_id', again)
      .maybeSingle();
    return { ok: true, userId: again, ...(row && { seat: seatOf(row) }) };
  }

  const allowed = await consumeAdminInviteRateLimit({ adminId: actor.userId, ip: await getClientIp() });
  if (!allowed) return refuse('rate_limited');

  const created = await createGuestUser(parsed.profile, { createdBy: actor.userId });
  if (!created.ok) return refuse(created.error === 'blocked_word' ? 'blocked_word' : 'guest_add_failed');

  const { error: insertError } = await putOnList(created.userId);
  if (insertError) {
    console.error('[cup] addCupGuest insert failed', { tournamentId, error: insertError });
    const { error: undoError } = await admin.auth.admin.deleteUser(created.userId);
    if (undoError) console.error('[cup] addCupGuest could not delete the guest again', undoError);
    return refuse('guest_add_failed');
  }
  return { ok: true, userId: created.userId };
}
