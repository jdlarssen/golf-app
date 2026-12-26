import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { getBlockedPairIds } from '@/lib/moderation/blockedPairs';
import { playerName } from '@/lib/names/playerName';
import { getCupCandidatePlayers } from './getCupCandidatePlayers';

export type CupSwapCandidate = { id: string; displayName: string; pending?: boolean };

/**
 * Who can be swapped into a match that has not started (#3174): the people the
 * organiser can add to the cup, and whoever is on its list already. The app, the
 * web and the swap itself ask here, so a name on the list is never refused.
 *
 * In a club cup only a guest comes from the list. A player with an account has to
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
        'user_id, users!tournament_participants_user_id_fkey(name, nickname, is_guest, deleted_at, profile_completed_at)',
      )
      .eq('tournament_id', tournamentId),
    opts.groupId === null ? getBlockedPairIds(opts.userId) : new Set<string>(),
  ]);
  if (signedUp.error) throw new Error(`cup swap candidates: ${signedUp.error.message}`);

  const known = new Set(people.map((person) => person.id));
  const fromList = signedUp.data.filter(
    ({ user_id, users }) =>
      !known.has(user_id) &&
      !blocked.has(user_id) &&
      users.deleted_at === null &&
      users.profile_completed_at !== null &&
      (users.is_guest || opts.groupId === null),
  );
  return [
    ...people,
    ...fromList.map(({ user_id, users }) => ({
      id: user_id,
      displayName: playerName(users) ?? opts.unknownLabel,
    })),
  ];
}
