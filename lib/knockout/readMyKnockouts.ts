import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { knockoutStepFor } from './knockoutStep';
import { readKnockout } from './readKnockout';
import type { MyKnockout } from './wire';

/**
 * The knockouts `userId` plays in or has made, while they are being played
 * (#3199). One without balls is not shown, and neither is one where the last
 * round is finished: from then on each ball stands among the finished rounds.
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

  const views = await Promise.all((await notOver([...ids])).map(readKnockout));
  return views.flatMap((view) => {
    if (!view || view.balls.length === 0) return [];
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

/** Those with a ball, and not with every ball in round 2 finished. Found from the status alone, before any card is read. */
async function notOver(ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const admin = getAdminClient();
  const { data: balls, error } = await admin
    .from('knockout_balls')
    .select('knockout_id, round_no, game_id')
    .in('knockout_id', ids);
  if (error) throw new Error(`readMyKnockouts rounds: ${error.message}`);
  if (balls.length === 0) return [];
  const { data: open, error: gamesError } = await admin
    .from('games')
    .select('id')
    .in('id', balls.map((ball) => ball.game_id))
    .neq('status', 'finished');
  if (gamesError) throw new Error(`readMyKnockouts games: ${gamesError.message}`);
  const openGames = new Set(open.map((game) => game.id));
  return ids.filter((id) => {
    const own = balls.filter((ball) => ball.knockout_id === id);
    const last = own.filter((ball) => ball.round_no === 2);
    return own.length > 0 && (last.length === 0 || last.some((ball) => openGames.has(ball.game_id)));
  });
}
