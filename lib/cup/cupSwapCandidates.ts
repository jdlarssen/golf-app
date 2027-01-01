import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { getBlockedPairIds } from '@/lib/moderation/blockedPairs';
import { playerName } from '@/lib/names/playerName';
import { cameAsGuest } from './cupGuests';
import { getCupCandidatePlayers } from './getCupCandidatePlayers';

/** `team` is the one fixed on the cup's list. The other team cannot use them. */
export type CupSwapCandidate = { id: string; displayName: string; pending?: boolean; team?: 1 | 2 };

/**
 * Who can be swapped into a match that has not started (#3174): the people the
 * organiser can add to the cup, and whoever is on its list already. The app, the
 * web and the swap itself ask here, so nobody on the list is refused for not
 * being on it. The other rules are in `validateMatchSwap`: the team, for one.
 *
 * In a club cup only someone who came as a guest comes from the list. A player with an account has to
 * be a member still, and the members are already there, without those the
 * organiser has a block with (#3019).
 *
 * Throws when a read fails. The block lookup too: nothing after this one stops
 * a pair with a block between them.
 */
export async function getCupSwapCandidates(
  caller: SupabaseClient<Database>,
  admin: SupabaseClient<Database>,
  opts: {
    tournamentId: string;
    groupId: string | null;
    userId: string;
    isAdmin: boolean;
    unknownLabel: string;
  },
): Promise<CupSwapCandidate[]> {
  const { tournamentId, ...context } = opts;
  const [people, signedUp, blocked] = await Promise.all([
    getCupCandidatePlayers(caller, context),
    admin
      .from('tournament_participants')
      .select(
        'user_id, team_number, users!tournament_participants_user_id_fkey(name, nickname, is_guest, guest_created_by, deleted_at, profile_completed_at)',
      )
      .eq('tournament_id', tournamentId),
    opts.groupId === null ? getBlockedPairIds(opts.userId) : new Set<string>(),
  ]);
  if (signedUp.error) throw new Error(`cup swap candidates: ${signedUp.error.message}`);

  const teamOf = new Map(signedUp.data.map((row) => [row.user_id, row.team_number]));
  const known = new Set(people.map((person) => person.id));
  const fromList = signedUp.data.filter(
    ({ user_id, users }) =>
      !known.has(user_id) &&
      !blocked.has(user_id) &&
      users.deleted_at === null &&
      users.profile_completed_at !== null &&
      (cameAsGuest(users) || opts.groupId === null),
  );
  return [
    ...people,
    ...fromList.map(({ user_id, users }) => ({
      id: user_id,
      displayName: playerName(users) ?? opts.unknownLabel,
    })),
  ].map((person) => {
    const team = teamOf.get(person.id);
    return team === 1 || team === 2 ? { ...person, team } : person;
  });
}
