import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { findGuestIds } from '@/lib/games/createGuestPlayer';
import type { TextGuardError } from '@/lib/moderation/textGuardError';
import { KNOCKOUT_NAME_MAX } from '@/lib/moderation/textLimits';
import { getAdminClient } from '@/lib/supabase/admin';
import { announceBalls, linkRound } from './linkRound';
import { ROUND_EXISTS } from './refusals';
import { roundRefusal, type RoundRefusal } from './roundAccess';
import type { KnockoutRequest } from './roundPlan';
import { findRound } from './sameRound';
import type { KnockoutSize } from './setup';

// A new knockout for eight or sixteen, with round 1 (#3199). The caller has
// checked who is asking; this file checks what they ask for.

export type CreateKnockoutResult =
  | { ok: true; id: string }
  | ({ ok: false } & (
      | RoundRefusal
      | { reason: 'size_not_allowed' | 'write_failed' | TextGuardError }
      /** The organiser has a knockout with this id, and it is another one than this. */
      | { reason: 'other_setup' }
    ));

export async function createKnockout(args: {
  actorId: string;
  isAdmin: boolean;
  /** Reads as the one who asks. */
  caller: SupabaseClient<Database>;
  allowedSizes: readonly KnockoutSize[];
  request: KnockoutRequest;
}): Promise<CreateKnockoutResult> {
  const { actorId, isAdmin, caller, request } = args;
  if (!args.allowedSizes.includes(request.size)) return { ok: false, reason: 'size_not_allowed' };
  const earlier = await sameIdBefore(actorId, request);
  if (earlier) return earlier;

  if (request.name.length > KNOCKOUT_NAME_MAX) return { ok: false, reason: 'text_too_long' };
  const userIds = request.balls.flat();
  const guestIds = await findGuestIds(userIds);
  const refused = await roundRefusal({ round: 1, actorId, isAdmin, caller, plan: request, newPlayers: userIds, guestIds });
  if (refused) return { ok: false, ...refused };

  const { id, name, size, tie, draw, round2For } = request;
  const linked = await linkRound({
    knockout: { id, name, createdBy: actorId, size, tie },
    round: 1,
    plan: request,
    allowancePct: request.allowancePct,
    actorId,
    guestIds,
    link: { p_knockout: { name, created_by: actorId, size, tie, draw, round2_for: round2For } },
  });
  if (linked.ok) {
    await announceBalls(linked.gameIds, actorId);
    return { ok: true, id };
  }
  // Another call with the same id came first.
  if (linked.refusal === ROUND_EXISTS) {
    const other = await sameIdBefore(actorId, request);
    if (other) return other;
  }
  if (linked.refusal) console.error('[createKnockout] refused', { id, refusal: linked.refusal });
  return { ok: false, reason: linked.textGuard ?? 'write_failed' };
}

/**
 * The answer for an id that is in use, or `null` for a new one. A second try gets
 * the knockout from the first, and only when it asks for the same one.
 */
async function sameIdBefore(actorId: string, request: KnockoutRequest): Promise<CreateKnockoutResult | null> {
  const { id } = request;
  const { data: stored, error } = await getAdminClient()
    .from('knockouts')
    .select('created_by, name, size, tie, draw, round2_for')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(`createKnockout: ${error.message}`);
  if (!stored) return null;
  if (stored.created_by !== actorId) {
    console.error('[createKnockout] the id cannot be used', { id });
    return { ok: false, reason: 'write_failed' };
  }

  const isSameKnockout =
    stored.name === request.name &&
    stored.size === request.size &&
    stored.tie === request.tie &&
    stored.draw === request.draw &&
    stored.round2_for === request.round2For;
  const found = await findRound({ knockoutId: id, round: 1, plan: request, allowancePct: request.allowancePct });
  if (!isSameKnockout || !found?.isSame) return { ok: false, reason: 'other_setup' };
  await announceBalls(found.gameIds, actorId);
  return { ok: true, id };
}
