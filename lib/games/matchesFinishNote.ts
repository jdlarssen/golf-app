import 'server-only';
import { getTranslations } from 'next-intl/server';
import { getAdminClient } from '@/lib/supabase/admin';

/**
 * #3174: «De 3 matchene på runden avsluttes samtidig.» for whoever finishes a
 * round, or `null` when no match being played reads it. A failed read says
 * nothing: the sentence explains the finish, it does not guard it.
 */
export async function matchesFinishNote(gameId: string): Promise<string | null> {
  const { data, error } = await getAdminClient().from('games').select('id').eq('source_game_id', gameId).eq('status', 'active');
  if (error) console.error('[matchesFinishNote] read failed', { gameId, error });
  if (!data?.length) return null;
  return (await getTranslations('admin.game.cta'))('matchesFinishToo', { count: data.length });
}
