import 'server-only';
import { findForeignGuestIds } from '@/lib/games/guestOwnership';
import { getInviteEligibleIds } from '@/lib/games/inviteEligibility';
import { getBlockedPairIds } from '@/lib/moderation/blockedPairs';
import { getAdminClient } from '@/lib/supabase/admin';
import type { RoundPlan } from './roundPlan';

// Who can be put in a ball, and on which tee (#3199). The balls are written with the service role,
// so these questions are asked here, before anything is written.

export type RoundRefusal =
  | { reason: 'player_twice' | 'tee_unavailable' }
  | { reason: 'player_not_allowed'; userIds: string[] };

/** What stops a round, the first or the next: the tee, or somebody who cannot be in it. */
export async function roundRefusal(args: {
  actorId: string;
  isAdmin: boolean;
  plan: RoundPlan;
  /** Those the organiser chose now. A player who goes on from round 1 has another rule. */
  newPlayers: readonly string[];
  guestIds: ReadonlySet<string>;
}): Promise<RoundRefusal | null> {
  const { plan, newPlayers: userIds } = args;
  const all = plan.balls.flat();
  if (new Set(all).size !== all.length) return { reason: 'player_twice' };
  if (!(await isTeeOpen(plan))) return { reason: 'tee_unavailable' };
  const notAllowed = await playersNotAllowed({ ...args, userIds });
  return notAllowed.length > 0 ? { reason: 'player_not_allowed', userIds: notAllowed } : null;
}

async function isTeeOpen({ courseId, teeBoxId }: RoundPlan): Promise<boolean> {
  const { data, error } = await getAdminClient()
    .from('tee_boxes')
    .select('id')
    .eq('id', teeBoxId)
    .eq('course_id', courseId)
    .is('archived_at', null)
    .maybeSingle();
  if (error) throw new Error(`isTeeOpen: ${error.message}`);
  return data !== null;
}

/**
 * The players in `userIds` that `actorId` may not add. The rule is the one for
 * every round (`mayAddExistingUser` in `lib/games/inviteToGame.ts`), asked for
 * many at once: a global admin and the person themselves are always fine.
 *
 * Throws when nobody can say whose guest somebody is. The two other lookups
 * answer with fewer people when they fail, and those are refused.
 */
async function playersNotAllowed(args: {
  actorId: string;
  isAdmin: boolean;
  userIds: readonly string[];
  guestIds: ReadonlySet<string>;
}): Promise<string[]> {
  const others = args.userIds.filter((id) => id !== args.actorId);
  if (args.isAdmin || others.length === 0) return [];
  const foreignGuests = await findForeignGuestIds(args.actorId, others);
  const eligible = await getInviteEligibleIds(args.actorId, null);
  return others.filter(
    (id) => foreignGuests.has(id) || (!args.guestIds.has(id) && !eligible.has(id)),
  );
}

/**
 * The players from round 1 who cannot go on: the account is gone, or there is a
 * block between them and the one who made the knockout. The answer never says
 * which. Throws when it cannot be read.
 */
export async function playersWhoCannotGoOn(
  createdBy: string,
  userIds: readonly string[],
): Promise<Set<string>> {
  const [blocked, accounts] = await Promise.all([
    getBlockedPairIds(createdBy),
    getAdminClient().from('users').select('id').in('id', [...userIds]).is('deleted_at', null),
  ]);
  if (accounts.error) throw new Error(`playersWhoCannotGoOn: ${accounts.error.message}`);
  const present = new Set(accounts.data.map((user) => user.id));
  return new Set(userIds.filter((id) => blocked.has(id) || !present.has(id)));
}
