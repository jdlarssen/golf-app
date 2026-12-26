import 'server-only';
import { getTranslations } from 'next-intl/server';
import { withdrawalOfGameRow } from '@/lib/cup/cupWithdrawalOutcome';
import { getAdminClient } from '@/lib/supabase/admin';

/**
 * #3174: what whoever finishes a round must know about its matches, or `null`
 * when no match reads it: «De 3 matchene på runden avsluttes samtidig.», and the
 * ones that never started. A failed read says nothing: the sentence explains the
 * finish, it does not guard it.
 */
export async function matchesFinishNote(gameId: string): Promise<string | null> {
  const { data, error } = await getAdminClient()
    .from('games')
    .select('status, tournament_match_label, game_mode, mode_config, scheduled_tee_off_at, game_players(user_id, team_number, withdrawn_at)')
    .eq('source_game_id', gameId)
    .neq('status', 'finished')
    .order('created_at');
  if (error) console.error('[matchesFinishNote] read failed', { gameId, error });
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
  ].filter(Boolean);
  return note.length > 0 ? note.join(' ') : null;
}
