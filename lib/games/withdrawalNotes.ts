import 'server-only';
import { getTranslations } from 'next-intl/server';
import {
  holesMissingFor,
  missingScoresText,
  pointsAfterWithdrawal,
  withdrawalText,
  type MixedRoundT,
  type PlayerLeaving,
  type RoundToLeave,
} from '@/lib/leaderboard/mixedRoundText';
import { getAdminClient } from '@/lib/supabase/admin';
import { selectAllRowsResult } from '@/lib/supabase/selectAllRows';
import { readMixedRoundConfig } from './mixedRound';

export interface WithdrawalNotes {
  /** The page for one player: what happens, and the holes they lack a score on. */
  dialog: (player: PlayerLeaving) => { text: string; missing: string | null };
  /** A list where any of `players` can be withdrawn. The page is written before anybody is ticked. */
  ending: (players: readonly PlayerLeaving[]) => { text: string; notes: string[] };
  /** Only the holes, where nobody can be withdrawn. */
  missing: (players: readonly PlayerLeaving[]) => string[];
}

/**
 * Byttelag (#3209): what the web says before somebody withdraws or the round ends.
 * The caller has checked that the reader plays in the game or runs it. A failed
 * read asks for the scores without a name and promises no hole: silence would
 * mean that nobody lacks one.
 */
export async function withdrawalNotes(game: { id: string; mode_config: unknown }): Promise<WithdrawalNotes> {
  const next = await getTranslations('mixedRound');
  const t: MixedRoundT = (key, values) => next(key as Parameters<typeof next>[0], values);
  const round = await readRound(game);
  const { scores } = round;

  const missing = ({ userId, name }: PlayerLeaving) =>
    scores && missingScoresText(holesMissingFor(scores, userId), name, t);
  const missingIn = (players: readonly PlayerLeaving[]) =>
    scores === null && players.length > 0
      ? [t('withdraw.scoresFirst')]
      : players.flatMap((player) => missing(player) ?? []);

  return {
    dialog: (player) => ({ text: withdrawalText(round, player, t), missing: missingIn([player])[0] ?? null }),
    missing: missingIn,
    ending: (players) => {
      const losses = players.map((player) => pointsAfterWithdrawal(round, player, t));
      const text = t('withdraw.ending', { lost: losses.some((points) => points !== null) ? 'yes' : 'no' });
      if (scores === null) return { text, notes: missingIn(players) };
      const notes = players.flatMap((player, i) => {
        const points = losses[i];
        const who = { who: player.name === null ? 'you' : 'other', name: player.name ?? '' };
        const lines = [missing(player), points && t('withdraw.points.ifWithdrawn', { ...who, points })];
        return lines.filter(Boolean).join(' ') || [];
      });
      // Then the points end where the first of them ended.
      const several = round.withdrawal === 'stop' && losses.filter((points) => points !== null).length > 1;
      return { text, notes: several ? [...notes, t('withdraw.points.several')] : notes };
    },
  };
}

async function readRound({ id, mode_config }: { id: string; mode_config: unknown }): Promise<RoundToLeave> {
  const [scores, withdrawn] = await Promise.all([
    selectAllRowsResult(
      (from, to) =>
        getAdminClient()
          .from('scores')
          .select('user_id, hole_number, strokes')
          .eq('game_id', id)
          .order('id')
          .range(from, to)
          .returns<{ user_id: string; hole_number: number; strokes: number | null }[]>(),
      'withdrawalNotes',
    ),
    getAdminClient()
      .from('game_players')
      .select('user_id')
      .eq('game_id', id)
      .not('withdrawn_at', 'is', null)
      .returns<{ user_id: string }[]>(),
  ]);
  const error = scores.error ?? withdrawn.error;
  if (error) console.error('[withdrawalNotes] read failed', error);
  return {
    scores: error
      ? null
      : (scores.data ?? []).map((s) => ({ userId: s.user_id, holeNumber: s.hole_number, gross: s.strokes })),
    withdrawal: readMixedRoundConfig(mode_config)?.withdrawal ?? 'play_on',
    withdrawnUserIds: (withdrawn.data ?? []).map((p) => p.user_id),
  };
}
