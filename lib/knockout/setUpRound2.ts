import 'server-only';
import { findGuestIds } from '@/lib/games/createGuestPlayer';
import type { MiniCupTieRule } from '@/lib/games/miniCup';
import type { TextGuardError } from '@/lib/moderation/textGuardError';
import { announceBalls, linkRound } from './linkRound';
import { readKnockoutWithRows, type ReadBall } from './readKnockout';
import { playersWhoCannotGoOn, roundRefusal, type RoundRefusal } from './roundAccess';
import type { RoundPlan } from './roundPlan';
import { organiserRefusal, type KnockoutBallView, type KnockoutView } from './view';

// Round 2 of a knockout (#3199). The app sends the balls it showed, and the
// server works them out again from the cards. A seat may only differ where the
// player from round 1 cannot go on.

export type SetUpRound2Result =
  | { ok: true }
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

/** What `link_knockout_round` refuses with when something happened after the results were read. */
const SINCE_WE_READ: Record<string, 'changed' | 'ball_deleted' | 'player_twice'> = {
  knockout_previous_changed: 'changed',
  knockout_previous_not_finished: 'changed',
  knockout_ball_deleted: 'ball_deleted',
  knockout_player_twice: 'player_twice',
};

export async function setUpRound2(args: {
  actorId: string;
  isAdmin: boolean;
  knockoutId: string;
  plan: RoundPlan;
}): Promise<SetUpRound2Result> {
  const { actorId, isAdmin, knockoutId, plan } = args;
  const read = await readKnockoutWithRows(knockoutId);
  if (!read) return { ok: false, reason: 'not_found' };
  const { view, knockout } = read;
  const notTheirs = organiserRefusal(view, args);
  if (notTheirs) return { ok: false, reason: notTheirs };

  const earlier = await sameRoundBefore(view, plan, actorId);
  if (earlier) return earlier;
  if (view.state === 'stopped') return { ok: false, reason: 'ball_deleted' };
  if (view.state !== 'round1_done') {
    return { ok: false, reason: 'round1_not_done', balls: view.balls.filter((b) => !b.order).map((b) => b.ball) };
  }

  const refused = await seatRefusal(view, plan);
  if (refused) return refused;
  const fromRound1 = new Set(playersIn(view, 1).flat());
  const newPlayers = plan.balls.flat().filter((id) => !fromRound1.has(id));
  const guestIds = await findGuestIds(plan.balls.flat());
  const roundIsRefused = await roundRefusal({ actorId, isAdmin, plan, newPlayers, guestIds });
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
    // 0289 holds every ball in the knockout to one share.
    allowancePct: read.balls[0].hcp_allowance_pct,
    actorId,
    guestIds,
    link: { p_previous: previousRound(view, read.balls) },
  });
  if (linked.ok) {
    await announceBalls(linked.gameIds, actorId);
    return { ok: true };
  }
  // Another call set it up first.
  if (linked.refusal === 'knockout_round_exists') {
    const now = await readKnockoutWithRows(knockoutId);
    const other = now && (await sameRoundBefore(now.view, plan, actorId));
    if (other) return other;
  }
  const since = linked.refusal ? SINCE_WE_READ[linked.refusal] : undefined;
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

/** The answer when round 2 is there: a second try gets the round from the first. */
async function sameRoundBefore(
  view: KnockoutView,
  plan: RoundPlan,
  actorId: string,
): Promise<SetUpRound2Result | null> {
  const balls = view.balls.filter((ball) => ball.round === 2);
  if (balls.length === 0) return null;
  if (!isSame(playersIn(view, 2), plan.balls)) return { ok: false, reason: 'round_exists' };
  await announceBalls(balls.map((ball) => ball.gameId), actorId);
  return { ok: true };
}

/** Every seat is either the player the results give, or somebody else for one who cannot go on. */
async function seatRefusal(view: KnockoutView, plan: RoundPlan): Promise<SetUpRound2Result | null> {
  const expected = view.upcoming.map((ball) => ball.flatMap((seat) => ('userId' in seat ? seat.userId : [])));
  const seats = expected.flat();
  const sent = plan.balls.flat();
  if (seats.length !== sent.length) return { ok: false, reason: 'changed' };

  const round1 = playersIn(view, 1).flat();
  const out = await playersWhoCannotGoOn(view.createdBy, round1);
  if (seats.some((userId, i) => sent[i] !== userId && !out.has(userId))) return { ok: false, reason: 'changed' };
  const needAnother = sent.filter((userId) => out.has(userId));
  return needAnother.length > 0 ? { ok: false, reason: 'pick_another', userIds: needAnother } : null;
}

/** Ball by ball, by seat. */
function playersIn(view: KnockoutView, round: KnockoutBallView['round']): string[][] {
  return view.balls
    .filter((ball) => ball.round === round)
    .map((ball) => [...ball.players].sort((a, b) => a.seat - b.seat).map((p) => p.userId));
}

function isSame(balls: string[][], others: readonly string[][]): boolean {
  return JSON.stringify(balls) === JSON.stringify(others);
}
