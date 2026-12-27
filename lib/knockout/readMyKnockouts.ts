import 'server-only';
import { readInChunks } from '@/lib/notifications/inboxReads';
import { getAdminClient } from '@/lib/supabase/admin';
import { playerShortName } from '@/lib/names/playerName';
import { knockoutStepFor } from './knockoutStep';
import { readKnockout } from './readKnockout';
import { canDecideMatch, type KnockoutBallView, type KnockoutView } from './view';
import type { BallTime, MyKnockout } from './wire';

/**
 * The knockouts `userId` plays in or has made, while they are being played
 * (#3199). One where nothing more can happen is not shown: from then on each
 * ball stands among the finished rounds.
 *
 * Reads with the service role. `userId` must come from the login, never from the
 * request: this only answers for the person themselves.
 */
export async function readMyKnockouts(userId: string): Promise<MyKnockout[]> {
  const admin = getAdminClient();
  const [made, plays] = await Promise.all([
    admin.from('knockouts').select('id').eq('created_by', userId),
    admin
      .from('knockout_balls')
      .select('knockout_id, games!inner(game_players!inner(user_id))')
      .eq('games.game_players.user_id', userId),
  ]);
  if (made.error) throw new Error(`readMyKnockouts: ${made.error.message}`);
  if (plays.error) throw new Error(`readMyKnockouts balls: ${plays.error.message}`);
  const ids = new Set([...made.data.map((k) => k.id), ...plays.data.map((ball) => ball.knockout_id)]);

  const views = await Promise.all((await maybeOpen([...ids])).map(readKnockout));
  return views.flatMap((view) => {
    if (!view || isOver(view)) return [];
    const step = knockoutStepFor(view, userId);
    const opponent = step?.kind === 'match' ? step.opponent : null;
    return {
      id: view.id,
      name: view.name,
      size: view.size,
      state: view.state,
      isOrganiser: view.createdBy === userId,
      gameIds: view.balls.map((ball) => ball.gameId),
      step,
      opponentName: opponent && 'userId' in opponent ? shortNameIn(view, opponent.userId) : null,
      ball: ballTime(view.balls.findLast((ball) => ball.players.some((p) => p.userId === userId))),
      round2: ballTime(view.balls.find((ball) => ball.round === 2)),
      hasOpenMatch: hasOpenMatch(view),
    };
  });
}

/**
 * Every match in the last round has a winner, or every ball that is left is
 * finished and nobody can move the knockout on: a ball is deleted, or a match
 * stands without a player.
 */
function isOver(view: KnockoutView): boolean {
  if (view.state === 'finished') return true;
  if (view.state === 'round1_done') return false;
  return view.balls.every((ball) => ball.status === 'finished') && !hasOpenMatch(view);
}

/** A stopped knockout goes nowhere, so nobody has to decide a match in it. */
function hasOpenMatch(view: KnockoutView): boolean {
  return (
    view.state !== 'stopped' &&
    view.balls.some(
      (ball) =>
        ball.status === 'finished' &&
        ball.matches.some((match) => match.status !== 'decided' && canDecideMatch(view, ball, match)),
    )
  );
}

function shortNameIn({ players }: KnockoutView, userId: string): string | null {
  const others = Object.entries(players).flatMap(([id, player]) => (id === userId ? [] : player.name));
  return playerShortName(players[userId], others);
}

function ballTime(ball: KnockoutBallView | undefined): BallTime | null {
  if (!ball) return null;
  const { round, ball: number, status, teeOffAt, timeZone } = ball;
  return { round, ball: number, status, teeOffAt, timeZone };
}

/**
 * Those with a ball, without the ones that are surely over: every ball in round 2
 * is finished, and everybody in it has a place. Found without reading a card. The
 * rest are read, and the view has the last word.
 */
async function maybeOpen(ids: string[]): Promise<string[]> {
  const balls = await readInChunks(ids, (slice) =>
    getAdminClient()
      .from('knockout_balls')
      .select('knockout_id, round_no, games!inner(status, game_players(result_summary))')
      .in('knockout_id', slice),
  );
  const hasPlaces = ({ games: { status, game_players } }: (typeof balls)[number]) =>
    status === 'finished' && game_players.every((player) => player.result_summary !== null);
  return ids.filter((id) => {
    const own = balls.filter((ball) => ball.knockout_id === id);
    const last = own.filter((ball) => ball.round_no === 2);
    return own.length > 0 && (last.length === 0 || !last.every(hasPlaces));
  });
}
