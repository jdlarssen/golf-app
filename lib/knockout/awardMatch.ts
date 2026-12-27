import 'server-only';
import { readMiniCupConfig, type MiniCupAward } from '@/lib/games/miniCup';
import { expireGameCache } from '@/lib/games/expireGameCache';
import { storeMiniCupResult } from '@/lib/games/storeMiniCupResult';
import { getAdminClient } from '@/lib/supabase/admin';
import { refusalWord } from './linkRound';
import { readGames, readKnockoutWithRows } from './readKnockout';
import { AWARD_REFUSED, wordFor } from './refusals';
import { organiserRefusal } from './view';

// The organiser says who goes through in a match nobody won (#3199), usually
// because a player did not come or went home. It stands until round 2 is set up.

export type AwardMatchResult =
  /** `resultUpdated: false`: the choice is stored, but the history may still show the old result. */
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
        /** The match has another winner than the app showed, or got one right after. It must read it again. */
        | 'changed'
        | 'write_failed';
    };

export async function awardMatch(args: {
  actorId: string;
  isAdmin: boolean;
  knockoutId: string;
  gameId: string;
  matchId: string;
  winnerUserId: string;
  /** The winner the app showed, or `null` when the match was open. */
  shownWinnerUserId: string | null;
}): Promise<AwardMatchResult> {
  const { gameId, matchId, winnerUserId } = args;
  const read = await readKnockoutWithRows(args.knockoutId);
  if (!read) return { ok: false, reason: 'not_found' };
  const { view } = read;
  const notTheirs = organiserRefusal(view, args);
  if (notTheirs) return { ok: false, reason: notTheirs };
  const ball = view.balls.find((b) => b.gameId === gameId);
  if (!ball) return { ok: false, reason: 'not_found' };
  if (ball.status !== 'active' && ball.status !== 'finished') return { ok: false, reason: 'not_started' };
  if (view.balls.some((b) => b.round > ball.round)) return { ok: false, reason: 'next_round_exists' };

  const match = ball.matches.find((m) => m.id === matchId);
  if (!match || match.sides.includes(null)) return { ok: false, reason: 'match_not_ready' };
  if (match.status === 'decided' && match.decision?.by !== 'organiser') return { ok: false, reason: 'match_decided' };
  const seat = ball.players.find((p) => p.userId === winnerUserId)?.seat;
  if (!match.sides.includes(winnerUserId) || seat === undefined) return { ok: false, reason: 'not_in_match' };
  // The same choice once more is a second try, whatever the app showed.
  const isSecondTry = match.winnerUserId === winnerUserId;
  if (!isSecondTry && match.winnerUserId !== args.shownWinnerUserId) return { ok: false, reason: 'changed' };

  const { data: modeConfig, error } = await getAdminClient().rpc('award_knockout_match', {
    p_game_id: gameId,
    p_match: matchId,
    p_seat: seat,
  });
  // The answer is the new setup. Without it nothing says the choice is stored.
  if (error || !modeConfig) {
    const since = error ? wordFor(AWARD_REFUSED, refusalWord(error)) : undefined;
    if (!since) console.error('[awardMatch] failed', { gameId, matchId, error });
    return { ok: false, reason: since ?? 'write_failed' };
  }

  try {
    return await afterTheChoice(gameId, { match: match.id, seat });
  } catch (cause) {
    // The choice is stored, so this is never an error for the one who made it.
    console.error('[awardMatch] the ball could not be read again', { gameId, error: cause });
    return { ok: true, resultUpdated: false };
  } finally {
    expireGameCache(gameId);
  }
}

/**
 * Reads the ball again, since the round can end and somebody else can choose
 * while the choice is stored. A finished ball has its places in the history, and
 * may have a report that says the match is open: both are done again.
 */
async function afterTheChoice(gameId: string, choice: MiniCupAward): Promise<AwardMatchResult> {
  const [game] = await readGames([gameId]);
  const stands = readMiniCupConfig(game?.mode_config)?.awarded?.some(
    (award) => award.match === choice.match && award.seat === choice.seat,
  );
  if (!game || !stands) return { ok: false, reason: 'changed' };
  // While the ball is played there is no result yet. Its end reads the setup again.
  if (game.status !== 'finished') return { ok: true, resultUpdated: true };
  const isReportCleared = await clearRoundReport(gameId);
  const arePlacesStored = await storeMiniCupResult(gameId);
  return { ok: true, resultUpdated: isReportCleared && arePlacesStored };
}

/** The report is written once, when the round ends. No report is better than one that is wrong. */
async function clearRoundReport(gameId: string): Promise<boolean> {
  // 0 rows is fine: most balls have no report.
  const { error } = await getAdminClient()
    .from('games')
    .update({ round_report: null })
    .eq('id', gameId)
    .not('round_report', 'is', null);
  if (error) console.error('[awardMatch] the report was not cleared', { gameId, error });
  return !error;
}
