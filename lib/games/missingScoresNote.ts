import 'server-only';
import { getTranslations } from 'next-intl/server';
import { holesMissingFor, missingScoresText } from '@/lib/leaderboard/mixedRoundText';
import { getAdminClient } from '@/lib/supabase/admin';
import { selectAllRowsResult } from '@/lib/supabase/selectAllRows';

/**
 * Byttelag (#3209): «Even mangler score på hull 7–8. …», said before a player
 * withdraws. `name` is `null` for the reader. The caller has checked that the
 * reader plays in the game or runs it. A failed read leaves the sentence out.
 */
export async function missingScoresNote(
  gameId: string,
  userId: string,
  name: string | null,
): Promise<string | null> {
  const { data, error } = await selectAllRowsResult(
    (from, to) =>
      getAdminClient()
        .from('scores')
        .select('user_id, hole_number, strokes')
        .eq('game_id', gameId)
        .order('id')
        .range(from, to)
        .returns<{ user_id: string; hole_number: number; strokes: number | null }[]>(),
    'missingScoresNote',
  );
  if (error) {
    console.error('[missingScoresNote] scores read failed', error);
    return null;
  }
  const t = await getTranslations('mixedRound');
  const rows = (data ?? []).map((s) => ({ userId: s.user_id, holeNumber: s.hole_number, gross: s.strokes }));
  return missingScoresText(holesMissingFor(rows, userId), name, (key, values) =>
    t(key as Parameters<typeof t>[0], values),
  );
}
