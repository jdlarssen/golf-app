import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { ballTeeOffs, type KnockoutRequest, type RoundPlan } from './roundPlan';
import type { KnockoutRound } from './setup';

/**
 * The round that is there, and whether it is the one in `plan`: the same players
 * on the same seats, on the same course and tee, at the same times. A second try
 * gets the round from the first, and anything else is another round (#3199).
 *
 * `null` when the round has no balls. Throws when it cannot be read.
 */
export async function findRound(args: {
  knockoutId: string;
  round: KnockoutRound;
  plan: RoundPlan;
  choices: Pick<KnockoutRequest, 'allowancePct' | 'eveningReminder'>;
}): Promise<{ gameIds: string[]; isSame: boolean } | null> {
  const { plan } = args;
  const admin = getAdminClient();
  const balls = await admin
    .from('knockout_balls')
    .select('ball_no, game_id')
    .eq('knockout_id', args.knockoutId)
    .eq('round_no', args.round);
  if (balls.error) throw new Error(`findRound: ${balls.error.message}`);
  if (balls.data.length === 0) return null;
  const gameIds = balls.data.sort((a, b) => a.ball_no - b.ball_no).map((ball) => ball.game_id);

  const [games, players] = await Promise.all([
    admin
      .from('games')
      .select('id, course_id, tee_box_id, timezone, scheduled_tee_off_at, hcp_allowance_pct, evening_reminder')
      .in('id', gameIds),
    admin.from('game_players').select('game_id, user_id, team_number').in('game_id', gameIds),
  ]);
  if (games.error) throw new Error(`findRound games: ${games.error.message}`);
  if (players.error) throw new Error(`findRound players: ${players.error.message}`);

  const teeOffs = ballTeeOffs(plan.firstTeeOffAt, plan.intervalMinutes, plan.balls.length);
  const isSameBall = (gameId: string, i: number) => {
    const game = games.data.find((g) => g.id === gameId);
    const seated = players.data.filter((p) => p.game_id === gameId);
    return (
      game !== undefined &&
      game.course_id === plan.courseId &&
      game.tee_box_id === plan.teeBoxId &&
      game.timezone === plan.timezone &&
      game.hcp_allowance_pct === args.choices.allowancePct &&
      game.evening_reminder === args.choices.eveningReminder &&
      // The database writes the same moment in another way.
      game.scheduled_tee_off_at !== null &&
      Date.parse(game.scheduled_tee_off_at) === Date.parse(teeOffs[i]) &&
      seated.length === plan.balls[i].length &&
      plan.balls[i].every((userId, s) => seated.some((p) => p.user_id === userId && p.team_number === s + 1))
    );
  };
  return { gameIds, isSame: gameIds.length === plan.balls.length && gameIds.every(isSameBall) };
}
