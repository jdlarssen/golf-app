import 'server-only';
import { getTranslations } from 'next-intl/server';
import { finishedCupBlocksPlay } from '@/lib/cup/finishedCup';
import { getCupSnapshot } from '@/lib/cup/getCupSnapshot';
import { undecidedMatches } from '@/lib/cup/undecidedMatches';
import { undecidedNote, type UndecidedMatch } from '@/lib/cup/undecidedNote';
import { withdrawalOfGameRow } from '@/lib/cup/cupWithdrawalOutcome';
import { getAdminClient } from '@/lib/supabase/admin';

/**
 * #3174: what whoever finishes a round must know about its matches, or `null`
 * when there is nothing to say: «De 3 matchene på runden avsluttes samtidig.», the
 * ones that never started, and the ones without a result. A failed read says nothing: the sentence explains the
 * finish, it does not guard it.
 */
/** The cup's own answer: the game itself, when it is a match, and the matches reading it. */
async function undecidedOn(gameId: string): Promise<UndecidedMatch[]> {
  const { data: game, error } = await getAdminClient()
    .from('games')
    .select('tournament_id, tournament:tournaments(status)')
    .eq('id', gameId)
    .maybeSingle();
  if (error) throw error;
  if (!game?.tournament_id || finishedCupBlocksPlay(game.tournament?.status)) return [];
  const snapshot = await getCupSnapshot(game.tournament_id, '');
  const matches = snapshot?.leaderboard.matches ?? [];
  return undecidedMatches(
    matches.filter((match) => match.gameId === gameId || match.sourceGameId === gameId),
    { all: true },
  );
}

export async function matchesFinishNote(gameId: string): Promise<string | null> {
  const { data, error } = await getAdminClient()
    .from('games')
    .select('status, tournament_match_label, game_mode, mode_config, scheduled_tee_off_at, game_players(user_id, team_number, withdrawn_at)')
    .eq('source_game_id', gameId)
    .neq('status', 'finished')
    .order('created_at');
  if (error) console.error('[matchesFinishNote] read failed', { gameId, error });
  const undecided = await undecidedOn(gameId).catch((err: unknown) => {
    console.error('[matchesFinishNote] undecided read failed', { gameId, error: err });
    return [];
  });
  const [t, tCup] = await Promise.all([getTranslations('admin.game.cta'), getTranslations('cup')]);
  const playing = (data ?? []).filter((match) => match.status === 'active');
  // One a withdrawal decided has its points.
  const unstarted = (data ?? []).filter((match) => match.status !== 'active' && !withdrawalOfGameRow(match, match.game_players));
  const note = [
    playing.length > 0 && t('matchesFinishToo', { count: playing.length }),
    unstarted.length > 0 &&
      t('matchesNeverStarted', {
        count: unstarted.length,
        matches: unstarted.map((match) => match.tournament_match_label ?? tCup('matchFallback')).join(', '),
      }),
    undecidedNote(undecided, tCup('matchFallback'), (key, values) => tCup(`undecided.${key}`, values)),
  ].filter(Boolean);
  return note.length > 0 ? note.join(' ') : null;
}
