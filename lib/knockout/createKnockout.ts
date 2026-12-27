import 'server-only';
import { findGuestIds } from '@/lib/games/createGuestPlayer';
import type { TextGuardError } from '@/lib/moderation/textGuardError';
import { KNOCKOUT_NAME_MAX } from '@/lib/moderation/textLimits';
import { getAdminClient } from '@/lib/supabase/admin';
import { announceBalls, linkRound } from './linkRound';
import { playersNotAllowed } from './playerAccess';
import type { KnockoutRequest, RoundPlan } from './roundPlan';
import type { KnockoutSize } from './setup';

// A new knockout for eight or sixteen, with round 1 (#3199). The caller has
// checked who is asking; this file checks what they ask for.

export type RoundRefusal =
  | { reason: 'player_twice' | 'tee_unavailable' | 'write_failed' }
  | { reason: 'player_not_allowed'; userIds: string[] };

export type CreateKnockoutResult =
  | { ok: true; id: string }
  | ({ ok: false } & (RoundRefusal | { reason: 'size_not_allowed' | 'id_taken' | TextGuardError }));

export async function createKnockout(args: {
  actorId: string;
  isAdmin: boolean;
  allowedSizes: readonly KnockoutSize[];
  request: KnockoutRequest;
}): Promise<CreateKnockoutResult> {
  const { actorId, isAdmin, request } = args;
  const earlier = await sameIdBefore(request.id, actorId);
  if (earlier) return earlier;

  if (!args.allowedSizes.includes(request.size)) return { ok: false, reason: 'size_not_allowed' };
  if (request.name.length > KNOCKOUT_NAME_MAX) return { ok: false, reason: 'text_too_long' };
  const userIds = request.balls.flat();
  const guestIds = await findGuestIds(userIds);
  const refused = await roundRefusal({ actorId, isAdmin, plan: request, newPlayers: userIds, guestIds });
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
  if (linked.refusal === 'knockout_round_exists') {
    const other = await sameIdBefore(id, actorId);
    if (other) return other;
  }
  if (linked.refusal) console.error('[createKnockout] refused', { id, refusal: linked.refusal });
  return { ok: false, reason: linked.textGuard ?? 'write_failed' };
}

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

/** The answer for an id that is in use, or `null` for a new one. A second try gets the knockout from the first. */
async function sameIdBefore(id: string, actorId: string): Promise<CreateKnockoutResult | null> {
  const admin = getAdminClient();
  const { data, error } = await admin.from('knockouts').select('created_by').eq('id', id).maybeSingle();
  if (error) throw new Error(`createKnockout: ${error.message}`);
  if (!data) return null;
  if (data.created_by !== actorId) return { ok: false, reason: 'id_taken' };

  const { data: balls, error: ballsError } = await admin
    .from('knockout_balls')
    .select('game_id')
    .eq('knockout_id', id)
    .eq('round_no', 1);
  if (ballsError) console.error('[createKnockout] could not read the balls to invite', { id, error: ballsError });
  await announceBalls((balls ?? []).map((ball) => ball.game_id), actorId);
  return { ok: true, id };
}
