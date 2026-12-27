import 'server-only';
import { readInChunks } from '@/lib/notifications/inboxReads';
import { getAdminClient } from '@/lib/supabase/admin';
import { knockoutStepFor } from './knockoutStep';
import { readKnockout } from './readKnockout';
import type { MyKnockout } from './wire';

/**
 * The knockouts `userId` plays in or has made, while they are being played
 * (#3199). One without balls is not shown, and neither is one where every match
 * in the last round has a winner: from then on each ball stands among the
 * finished rounds.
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
    if (!view || view.balls.length === 0 || view.state === 'finished') return [];
    const step = knockoutStepFor(view, userId);
    const opponent = step?.kind === 'match' ? step.opponent : null;
    return {
      id: view.id,
      name: view.name,
      state: view.state,
      isOrganiser: view.createdBy === userId,
      gameIds: view.balls.map((ball) => ball.gameId),
      step,
      opponentName: opponent && 'userId' in opponent ? (view.players[opponent.userId]?.name ?? null) : null,
    };
  });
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
