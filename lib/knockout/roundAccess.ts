import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { isTeeOffInPast } from '@/lib/games/gamePayload';
import { guestOnlyRoster } from '@/lib/games/guestOnlyRoster';
import { findForeignGuestIds } from '@/lib/games/guestOwnership';
import { getInviteEligibleIds } from '@/lib/games/inviteEligibility';
import { getBlockedPairIds } from '@/lib/moderation/blockedPairs';
import { getAdminClient } from '@/lib/supabase/admin';
import type { RoundPlan } from './roundPlan';
import type { KnockoutRound } from './setup';

// Who can be put in a ball, when, and on which tee (#3199). The balls are written
// with the service role, so these questions are asked here, before anything is
// written. The rules are the ones for every round.

export type RoundRefusal =
  | { reason: 'player_twice' | 'tee_off_in_past' | 'tee_unavailable' }
  /** Round 1 only: the organiser can still move the players in {@link guestOnlyBalls}. */
  | { reason: 'only_guests'; balls: number[] }
  | { reason: 'player_not_allowed'; userIds: string[] };

/** What stops a round, the first or the next: the time, the tee, or somebody who cannot be in it. */
export async function roundRefusal(args: {
  round: KnockoutRound;
  actorId: string;
  isAdmin: boolean;
  /** Reads as the one who asks. */
  caller: SupabaseClient<Database>;
  plan: RoundPlan;
  /** Those the organiser chose now. A player who goes on from round 1 has another rule. */
  newPlayers: readonly string[];
  guestIds: ReadonlySet<string>;
}): Promise<RoundRefusal | null> {
  const { plan, newPlayers: userIds } = args;
  const all = plan.balls.flat();
  if (new Set(all).size !== all.length) return { reason: 'player_twice' };
  // The first ball goes out first, so it answers for all of them.
  if (isTeeOffInPast(plan.firstTeeOffAt)) return { reason: 'tee_off_in_past' };
  if (!(await isTeeOpen(args.caller, plan))) return { reason: 'tee_unavailable' };
  const onlyGuests = guestOnlyBalls(plan, args.guestIds);
  if (args.round === 1 && onlyGuests.length > 0) return { reason: 'only_guests', balls: onlyGuests };
  const notAllowed = await playersNotAllowed({ ...args, userIds });
  return notAllowed.length > 0 ? { reason: 'player_not_allowed', userIds: notAllowed } : null;
}

/**
 * Who in `userIds` is a guest. Throws when it cannot be read: who may be in a
 * ball, and who has accepted the invitation, follow from it.
 */
export async function guestsAmong(userIds: readonly string[]): Promise<Set<string>> {
  const { data, error } = await getAdminClient().from('users').select('id').in('id', [...userIds]).eq('is_guest', true);
  if (error) throw new Error(`guestsAmong: ${error.message}`);
  return new Set(data.map((user) => user.id));
}

/**
 * The balls, by number, where nobody has an account and so nobody enters a score.
 * In round 2 the results decide who plays together, so such a ball is allowed
 * there, and the organiser decides its matches.
 */
export function guestOnlyBalls({ balls }: Pick<RoundPlan, 'balls'>, guestIds: ReadonlySet<string>): number[] {
  return balls.flatMap((playerIds, i) =>
    guestOnlyRoster({ playerIds, guestIds, inviteEmailCount: 0 }) === 'block' ? i + 1 : [],
  );
}

/** Asked as the one who asks: a proposed tee is only there for those who may see it (0268). */
async function isTeeOpen(caller: SupabaseClient<Database>, { courseId, teeBoxId }: RoundPlan): Promise<boolean> {
  const { data, error } = await caller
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
