import 'server-only';
import type { MiniCupMatchId } from '@/lib/games/miniCup';
import { expireGameCache } from '@/lib/games/expireGameCache';
import { persistResultSummaries } from '@/lib/games/persistResultSummaries';
import { getAdminClient } from '@/lib/supabase/admin';
import { knockoutPlace } from './bracket';
import { refusalWord } from './linkRound';
import { readGames, readKnockoutWithRows, type ReadBall } from './readKnockout';
import type { KnockoutSize } from './setup';
import { organiserRefusal } from './view';

// The organiser says who goes through in a match nobody won (#3199), usually
// because a player did not come or went home. It stands until round 2 is set up.

export type AwardMatchResult =
  /** `resultUpdated: false`: the choice is stored, but the places in the history are not. */
  | { ok: true; resultUpdated: boolean }
  | {
      ok: false;
      reason:
        | 'not_found'
        | 'not_organiser'
        | 'not_started'
        | 'next_round_exists'
        /** A player in the match is not known yet. */
        | 'match_not_ready'
        /** Won on the course. */
        | 'match_decided'
        | 'not_in_match'
        | 'write_failed';
    };

/** What `award_knockout_match` refuses with when something happened after the ball was read. */
const SINCE_WE_READ: Record<string, 'not_found' | 'not_started' | 'next_round_exists'> = {
  knockout_ball_not_linked: 'not_found',
  knockout_ball_not_started: 'not_started',
  knockout_next_round_exists: 'next_round_exists',
};

export async function awardMatch(args: {
  actorId: string;
  isAdmin: boolean;
  knockoutId: string;
  gameId: string;
  matchId: string;
  winnerUserId: string;
}): Promise<AwardMatchResult> {
  const { gameId, matchId, winnerUserId } = args;
  const read = await readKnockoutWithRows(args.knockoutId);
  if (!read) return { ok: false, reason: 'not_found' };
  const { view } = read;
  const notTheirs = organiserRefusal(view, args);
  if (notTheirs) return { ok: false, reason: notTheirs };
  const ball = view.balls.find((b) => b.gameId === gameId);
  const row = read.balls.find((b) => b.gameId === gameId);
  if (!ball || !row) return { ok: false, reason: 'not_found' };
  if (ball.status !== 'active' && ball.status !== 'finished') return { ok: false, reason: 'not_started' };
  if (view.balls.some((b) => b.round > ball.round)) return { ok: false, reason: 'next_round_exists' };

  const match = ball.matches.find((m) => m.id === matchId);
  if (!match || match.sides.includes(null)) return { ok: false, reason: 'match_not_ready' };
  if (match.status === 'decided' && match.decision?.by !== 'organiser') return { ok: false, reason: 'match_decided' };
  const seat = ball.players.find((p) => p.userId === winnerUserId)?.seat;
  if (!match.sides.includes(winnerUserId) || seat === undefined) return { ok: false, reason: 'not_in_match' };

  const { data: modeConfig, error } = await getAdminClient().rpc('award_knockout_match', {
    p_game_id: gameId,
    p_match: matchId,
    p_seat: seat,
  });
  // The answer is the new setup. Without it nothing says the choice is stored.
  if (error || !modeConfig) {
    const since = error ? SINCE_WE_READ[refusalWord(error) ?? ''] : undefined;
    if (!since) console.error('[awardMatch] failed', { gameId, matchId, error });
    return { ok: false, reason: since ?? 'write_failed' };
  }

  const resultUpdated =
    ball.status !== 'finished' ||
    (await storeNewResult(row, {
      size: view.size,
      matchId: match.id,
      winnerUserId,
      loserUserId: match.sides.find((id) => id !== winnerUserId) ?? null,
    }));
  expireGameCache(gameId);
  return { ok: true, resultUpdated };
}

type Decided = { size: KnockoutSize; matchId: MiniCupMatchId; winnerUserId: string; loserUserId: string | null };

/**
 * A finished ball has its places in the history, and may have a report that says
 * the match is open. Both are done again. `false` when a place is not what the
 * choice gives.
 */
async function storeNewResult(ball: ReadBall, decided: Decided): Promise<boolean> {
  await clearRoundReport(ball.gameId);
  try {
    // Read again: the choice is in the setup now.
    const [game] = await readGames([ball.gameId]);
    if (!game?.course_id) throw new Error('the ball has no course');
    // Never throws, so the places are read back below.
    await persistResultSummaries({ ...game, course_id: game.course_id, game_mode: 'mini_cup', is_round_card: false });
    return await arePlacesStored(ball, decided);
  } catch (error) {
    console.error('[awardMatch] the result was not stored again', { gameId: ball.gameId, error });
    return false;
  }
}

/** The report is written once, when the round ends. No report is better than one that is wrong. */
async function clearRoundReport(gameId: string): Promise<void> {
  const { error } = await getAdminClient()
    .from('games')
    .update({ round_report: null })
    .eq('id', gameId)
    .not('round_report', 'is', null);
  if (error) console.error('[awardMatch] the report was not cleared', { gameId, error });
}

async function arePlacesStored(ball: ReadBall, { size, matchId, winnerUserId, loserUserId }: Decided): Promise<boolean> {
  const bracket = { size, round: ball.round, ball: ball.ball };
  // The first matches give no place, and neither does round 1.
  if (ball.round === 1 || (matchId !== 'final' && matchId !== 'bronze')) return true;
  const expected = new Map([
    [winnerUserId, knockoutPlace(bracket, matchId === 'final' ? 1 : 3)],
    [loserUserId, knockoutPlace(bracket, matchId === 'final' ? 2 : 4)],
  ]);
  const { data, error } = await getAdminClient()
    .from('game_players')
    .select('user_id, result_summary')
    .eq('game_id', ball.gameId);
  const stored = new Map((data ?? []).map((p) => [p.user_id, placeIn(p.result_summary)]));
  const isStored = !error && [...expected].every(([userId, place]) => userId !== null && stored.get(userId) === place);
  if (!isStored) console.error('[awardMatch] the places were not stored', { gameId: ball.gameId, matchId, error });
  return isStored;
}

function placeIn(summary: unknown): number | null {
  if (typeof summary !== 'object' || summary === null || !('rank' in summary)) return null;
  return typeof summary.rank === 'number' ? summary.rank : null;
}
