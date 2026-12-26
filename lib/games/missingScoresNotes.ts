import 'server-only';
import { getTranslations } from 'next-intl/server';
import { holesMissingFor, missingScoresText } from '@/lib/leaderboard/mixedRoundText';
import { getAdminClient } from '@/lib/supabase/admin';
import { selectAllRowsResult } from '@/lib/supabase/selectAllRows';

/**
 * Byttelag (#3209): «Even mangler score på hull 7–8. …», one sentence for each of
 * `players` who lacks a score, said before somebody withdraws or the round ends.
 * `name` is `null` for the reader. The caller has checked that the reader plays
 * in the game or runs it. A failed read asks for the scores without a name:
 * silence would mean that nobody lacks one.
 */
export async function missingScoresNotes(
  gameId: string,
  players: readonly { userId: string; name: string | null }[],
): Promise<string[]> {
  if (players.length === 0) return [];
  const t = await getTranslations('mixedRound');
  const { data, error } = await selectAllRowsResult(
    (from, to) =>
      getAdminClient()
        .from('scores')
        .select('user_id, hole_number, strokes')
        .eq('game_id', gameId)
        .order('id')
        .range(from, to)
        .returns<{ user_id: string; hole_number: number; strokes: number | null }[]>(),
    'missingScoresNotes',
  );
  if (error) {
    console.error('[missingScoresNotes] scores read failed', error);
    return [t('withdraw.scoresFirst')];
  }
  const rows = (data ?? []).map((s) => ({ userId: s.user_id, holeNumber: s.hole_number, gross: s.strokes }));
  return players.flatMap(
    ({ userId, name }) =>
      missingScoresText(holesMissingFor(rows, userId), name, (key, values) =>
        t(key as Parameters<typeof t>[0], values),
      ) ?? [],
  );
}
