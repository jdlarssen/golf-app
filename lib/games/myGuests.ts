import 'server-only';
import { guestsToOffer, guestTeeOf, isUnchangedGuest, pickEarlierGuests, type EarlierGuest } from '@/lib/games/earlierGuests';
import { getAdminClient } from '@/lib/supabase/admin';

/** The newest guests are enough. */
const READ_MAX = 200;

/**
 * The guests `organiserId` has made and had in a round or a cup, for the list
 * above the guest form (#3174). Only their own, and only those who are still
 * guests. No e-mail address: it is private (#2207), and the form has no use for
 * it. Throws when the read fails.
 */
export async function myEarlierGuests(organiserId: string): Promise<EarlierGuest[]> {
  const { data, error } = await getAdminClient()
    .from('users')
    .select(
      `id, name, hcp_index, gender, level,
       game_players!game_players_user_id_fkey(games!game_players_game_id_fkey(id, created_at)),
       tournament_participants!tournament_participants_user_id_fkey(tournament_id, created_at)`,
    )
    .eq('guest_created_by', organiserId)
    .eq('is_guest', true)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(READ_MAX);
  if (error) throw new Error(`myEarlierGuests: ${error.message}`);
  return pickEarlierGuests(
    data.flatMap((user) =>
      user.name === null || user.hcp_index === null
        ? []
        : [
            {
              id: user.id,
              name: user.name,
              hcpIndex: Number(user.hcp_index),
              tee: guestTeeOf(user),
              places: [
                ...user.game_players.map(({ games }) => ({ id: games.id, at: games.created_at })),
                ...user.tournament_participants.map((cup) => ({ id: cup.tournament_id, at: cup.created_at })),
              ],
            },
          ],
    ),
  );
}

/**
 * The same for a page that shows more than the guest form. `null` is a list that could
 * not be read: it is logged, the form says so, and the page and the form work.
 */
export async function myEarlierGuestsOrNull(organiserId: string): Promise<EarlierGuest[] | null> {
  try {
    return await myEarlierGuests(organiserId);
  } catch (error) {
    console.error('[myEarlierGuestsOrNull] read failed', error);
    return null;
  }
}

/**
 * The guests from before a player can bring to the round («Ta med en gjest»): their
 * own, without those who are on the roster, withdrawn or not, and those the player has
 * brought to this round before. Left out here and not in the browser, so the page sends
 * only the player's own guests. `null`: one of the lists could not be read.
 */
export async function guestsToBring(hostId: string, gameId: string): Promise<EarlierGuest[] | null> {
  const admin = getAdminClient();
  const [earlier, seats, requests] = await Promise.all([
    myEarlierGuestsOrNull(hostId),
    admin.from('game_players').select('user_id, users!game_players_user_id_fkey(name)').eq('game_id', gameId),
    admin
      .from('game_registration_requests')
      .select('user_id, users!game_registration_requests_user_id_fkey(name)')
      .eq('game_id', gameId)
      .eq('brought_by_user_id', hostId),
  ]);
  if (seats.error || requests.error) {
    console.error('[guestsToBring] read failed', { gameId, error: seats.error ?? requests.error });
    return null;
  }
  if (!earlier) return null;
  const inRound = [...seats.data, ...requests.data].map((row) => ({ id: row.user_id, name: row.users.name }));
  return guestsToOffer(earlier, inRound, Infinity);
}

/**
 * Whether the organiser can use this guest again: their own, still a guest, and the
 * form says the same as the guest does (`isUnchangedGuest`). Anything else, a failed
 * read too, is `false`, and the caller makes a new guest.
 */
export async function canUseGuestAgain(
  organiserId: string,
  guestId: string,
  raw: { name: unknown; hcp: unknown; tee: unknown },
): Promise<boolean> {
  const { data, error } = await getAdminClient()
    .from('users')
    .select('name, hcp_index, gender, level')
    .eq('id', guestId)
    .eq('guest_created_by', organiserId)
    .eq('is_guest', true)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) console.error('[canUseGuestAgain] read failed', { guestId, error });
  if (!data || data.name === null || data.hcp_index === null) return false;
  return isUnchangedGuest({ name: data.name, hcpIndex: Number(data.hcp_index), tee: guestTeeOf(data) }, raw);
}
