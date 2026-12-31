import 'server-only';
import { cache } from 'react';
import { getServerClient } from '@/lib/supabase/server';

/**
 * The whole knockout a ball is in (#3199), read as the reader: `null` for somebody who may
 * not see it. Asked once per page.
 */
export const knockoutOfBall = cache(async (gameId: string): Promise<string | null> => {
  const supabase = await getServerClient();
  const { data, error } = await supabase
    .from('knockout_balls')
    .select('knockout_id')
    .eq('game_id', gameId)
    .maybeSingle();
  // The page is about the ball. It stands without the knockout.
  if (error) console.error('[knockoutOfBall]', error);
  return data?.knockout_id ?? null;
});
