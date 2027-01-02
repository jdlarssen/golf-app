import 'server-only';
import { gameOrganiserAccess } from '@/lib/api/appAuth';
import { getAdminClient } from '@/lib/supabase/admin';
import type { CupSnapshot } from './getCupSnapshot';

/**
 * The finished rounds of a cup where the caller sends a guest's result: someone in the
 * group is still a guest, and the caller organises the round (`gameOrganiserAccess`, the
 * rule `guestClaimScope` uses). It only decides a line of text on the cup page, so a
 * failed read gives no line instead of no cup.
 */
export async function guestResultRounds(
  userId: string,
  cup: Pick<CupSnapshot, 'rounds' | 'roundCards'>,
): Promise<Set<string>> {
  // #3174: a round nobody started has no result to send, also when the cup is finished.
  const finished = new Set(cup.roundCards.filter((card) => card.status === 'finished').map((card) => card.gameId));
  const rounds = cup.rounds.filter((round) => finished.has(round.gameId));
  const playerIds = [...new Set(rounds.flatMap((round) => round.players.map((player) => player.userId)))];
  if (playerIds.length === 0) return new Set();

  const { data, error } = await getAdminClient()
    .from('users')
    .select('id')
    .in('id', playerIds)
    .eq('is_guest', true)
    .is('deleted_at', null)
    .returns<{ id: string }[]>();
  if (error) {
    console.error('[guestResultRounds] guest read failed', { error });
    return new Set();
  }
  const guests = new Set((data ?? []).map((row) => row.id));
  const withGuests = rounds.filter((round) => round.players.some((player) => guests.has(player.userId)));
  const access = await Promise.all(withGuests.map((round) => gameOrganiserAccess(userId, round.gameId)));
  return new Set(withGuests.filter((_, i) => access[i] === 'organiser').map((round) => round.gameId));
}
