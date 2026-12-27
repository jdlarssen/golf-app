import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import type { MiniCupTieRule } from '@/lib/games/miniCup';
import type { TextGuardError } from '@/lib/moderation/textGuardError';
import { announceBalls, linkRound } from './linkRound';
import { readKnockoutWithRows, type ReadBall } from './readKnockout';
import { ROUND_EXISTS, ROUND_REFUSED, wordFor } from './refusals';
import { guestOnlyBalls, guestsAmong, playersWhoCannotGoOn, roundRefusal, type RoundRefusal } from './roundAccess';
import type { RoundPlan } from './roundPlan';
import { findRound } from './sameRound';
import { organiserRefusal, type KnockoutView } from './view';

// Round 2 of a knockout (#3199). The app sends the balls it showed, and the
// server works them out again from the cards. A seat may only differ where the
// player from round 1 cannot go on.

export type SetUpRound2Result =
  /** `guestOnlyBalls`: nobody can enter a score there, so the organiser decides the matches. */
  | { ok: true; guestOnlyBalls: number[] }
  | ({ ok: false } & (
      | RoundRefusal
      | { reason: 'not_found' | 'not_organiser' | 'ball_deleted' | 'round_exists' | 'write_failed' | TextGuardError }
      /** The balls in round 1 that are not finished, or have a match without a winner. */
      | { reason: 'round1_not_done'; balls: number[] }
      /** The results give other balls than the app showed. It must read them again. */
      | { reason: 'changed' }
      /** The seats of these players need somebody else. The answer never says why. */
      | { reason: 'pick_another'; userIds: string[] }
    ));

export async function setUpRound2(args: {
  actorId: string;
  isAdmin: boolean;
  /** Reads as the one who asks. */
  caller: SupabaseClient<Database>;
  knockoutId: string;
  plan: RoundPlan;
}): Promise<SetUpRound2Result> {
  const { actorId, isAdmin, caller, knockoutId, plan } = args;
  const read = await readKnockoutWithRows(knockoutId);
  if (!read) return { ok: false, reason: 'not_found' };
  const { view, knockout } = read;
  const notTheirs = organiserRefusal(view, args);
  if (notTheirs) return { ok: false, reason: notTheirs };

  const earlier = await sameRoundBefore(read, plan, actorId);
  if (earlier) return earlier;
  if (view.state === 'stopped') return { ok: false, reason: 'ball_deleted' };
  if (view.state !== 'round1_done') {
    return { ok: false, reason: 'round1_not_done', balls: view.balls.filter((b) => !b.order).map((b) => b.ball) };
  }

  const refused = await seatRefusal(view, plan);
  if (refused) return refused;
  const fromRound1 = new Set(playersInRound1(view));
  const newPlayers = plan.balls.flat().filter((id) => !fromRound1.has(id));
  const guestIds = await guestsAmong(plan.balls.flat());
  const roundIsRefused = await roundRefusal({ round: 2, actorId, isAdmin, caller, plan, newPlayers, guestIds });
  if (roundIsRefused) return { ok: false, ...roundIsRefused };

  const linked = await linkRound({
    knockout: {
      id: knockoutId,
      name: knockout.name,
      createdBy: knockout.created_by,
      size: view.size,
      // The CHECK on `knockouts.tie` holds it to the list in miniCup.ts.
      tie: knockout.tie as MiniCupTieRule,
    },
    round: 2,
    plan,
    ...choicesFromRound1(read.balls),
    actorId,
    guestIds,
    link: { p_previous: previousRound(view, read.balls) },
  });
  if (linked.ok) {
    await announceBalls(linked.gameIds, actorId);
    return { ok: true, guestOnlyBalls: guestOnlyBalls(plan, guestIds) };
  }
  // Another call set it up first.
  if (linked.refusal === ROUND_EXISTS) {
    const now = await readKnockoutWithRows(knockoutId);
    const other = now && (await sameRoundBefore(now, plan, actorId));
    if (other) return other;
  }
  const since = wordFor(ROUND_REFUSED, linked.refusal);
  if (since) return { ok: false, reason: since };
  if (linked.refusal) console.error('[setUpRound2] refused', { knockoutId, refusal: linked.refusal });
  return { ok: false, reason: linked.textGuard ?? 'write_failed' };
}

/** Round 1 as the order was worked out from it. The database refuses if it has changed since. */
function previousRound(view: KnockoutView, rows: readonly ReadBall[]) {
  return rows
    .map(({ gameId, ended_at, mode_config }) => ({
      game_id: gameId,
      ended_at,
      mode_config,
      places: view.balls.find((ball) => ball.gameId === gameId)?.order ?? null,
    }))
    .sort((a, b) => a.game_id.localeCompare(b.game_id));
}

/**
 * What the organiser chose for the whole knockout. The share is the same in every
 * ball; the reminder can be changed in one, and round 2 follows ball A.
 */
function choicesFromRound1([ball]: readonly ReadBall[]) {
  return { allowancePct: ball.hcp_allowance_pct, eveningReminder: ball.evening_reminder };
}

/** The answer when round 2 is there: a second try gets the round from the first. */
async function sameRoundBefore(
  { view, balls }: { view: KnockoutView; balls: readonly ReadBall[] },
  plan: RoundPlan,
  actorId: string,
): Promise<SetUpRound2Result | null> {
  if (!view.balls.some((ball) => ball.round === 2)) return null;
  const found = await findRound({ knockoutId: view.id, round: 2, plan, choices: choicesFromRound1(balls) });
  if (!found?.isSame) return { ok: false, reason: 'round_exists' };
  const guestIds = await guestsAmong(plan.balls.flat());
  await announceBalls(found.gameIds, actorId);
  return { ok: true, guestOnlyBalls: guestOnlyBalls(plan, guestIds) };
}

/** Every seat is either the player the results give, or somebody else for one who cannot go on. */
async function seatRefusal(view: KnockoutView, plan: RoundPlan): Promise<SetUpRound2Result | null> {
  const expected = view.upcoming.map((ball) => ball.flatMap((seat) => ('userId' in seat ? seat.userId : [])));
  const seats = expected.flat();
  const sent = plan.balls.flat();
  if (seats.length !== sent.length) return { ok: false, reason: 'changed' };

  const out = await playersWhoCannotGoOn(view.createdBy, playersInRound1(view));
  if (seats.some((userId, i) => sent[i] !== userId && !out.has(userId))) return { ok: false, reason: 'changed' };
  const needAnother = sent.filter((userId) => out.has(userId));
  return needAnother.length > 0 ? { ok: false, reason: 'pick_another', userIds: needAnother } : null;
}

function playersInRound1(view: KnockoutView): string[] {
  return view.balls.filter((ball) => ball.round === 1).flatMap((ball) => ball.players.map((p) => p.userId));
}
