import 'server-only';
import { getTranslations } from 'next-intl/server';
import { finishedCupBlocksPlay } from '@/lib/cup/finishedCup';
import { matchSides, matchTitle } from '@/lib/cup/cupRoster';
import { getCupSnapshot } from '@/lib/cup/getCupSnapshot';
import { undecidedMatches } from '@/lib/cup/undecidedMatches';
import { withMatchNames } from '@/lib/cup/webMatchNames';
import { undecidedNote, type UndecidedMatch } from '@/lib/cup/undecidedNote';
import { withdrawalOfGameRow } from '@/lib/cup/cupWithdrawalOutcome';
import { holeRangeForGame } from '@/lib/scoring/holeSegment';
import { getAdminClient } from '@/lib/supabase/admin';

type CupText = Awaited<ReturnType<typeof getTranslations<'cup'>>>;

/** The cup's own answer: the game itself, when it is a match, and the matches reading it. */
async function undecidedOn(gameId: string, tCup: CupText): Promise<UndecidedMatch[]> {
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
    withMatchNames(matches.filter((match) => match.gameId === gameId || match.sourceGameId === gameId), tCup),
    { all: true, versus: tCup('manage.mot') },
  );
}

/**
 * #3174: what whoever finishes a round must know about its matches, or `null`
 * when there is nothing to say: «De 3 matchene på runden avsluttes samtidig.», the
 * ones that never started, and on lines of their own the ones without a result
 * (print it with `whitespace-pre-line`). A failed read says
 * nothing: the sentence explains the finish, it does not guard it.
 */
export async function matchesFinishNote(gameId: string): Promise<string | null> {
  const { data, error } = await getAdminClient()
    .from('games')
    .select('status, tournament_match_label, hole_from, hole_to, game_mode, mode_config, scheduled_tee_off_at, game_players(user_id, team_number, withdrawn_at, users!game_players_user_id_fkey(name, nickname))')
    .eq('source_game_id', gameId)
    .neq('status', 'finished')
    .order('created_at')
    .order('user_id', { referencedTable: 'game_players' });
  if (error) console.error('[matchesFinishNote] read failed', { gameId, error });
  const [t, tCup] = await Promise.all([getTranslations('admin.game.cta'), getTranslations('cup')]);
  const versus = tCup('manage.mot');
  const undecided = await undecidedOn(gameId, tCup).catch((err: unknown) => {
    console.error('[matchesFinishNote] undecided read failed', { gameId, error: err });
    return [];
  });
  const playing = (data ?? []).filter((match) => match.status === 'active');
  // One a withdrawal decided has its points.
  const unstarted = (data ?? []).filter((match) => match.status !== 'active' && !withdrawalOfGameRow(match, match.game_players));
  const sentences = [
    playing.length > 0 && t('matchesFinishToo', { count: playing.length }),
    unstarted.length > 0 &&
      t('matchesNeverStarted', {
        count: unstarted.length,
        matches: withMatchNames(
          unstarted.map((match) => ({
            matchLabel: match.tournament_match_label,
            gameMode: match.game_mode,
            holes: holeRangeForGame(match),
            sides: matchSides(match.game_players),
          })),
          tCup,
        )
          .map((match) => matchTitle(match.matchLabel, match.sides, versus) ?? tCup('matchFallback'))
          .join(', '),
      }),
  ].filter(Boolean).join(' ');
  const list = undecidedNote(undecided, tCup('matchFallback'), (key, values) => tCup(`undecided.${key}`, values));
  return [sentences, list].filter(Boolean).join('\n') || null;
}
