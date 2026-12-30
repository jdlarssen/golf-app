import { getTranslations } from 'next-intl/server';
import { openFinalsLine, openMatchesLine } from '@/lib/knockout/openMatches';
import { readKnockout } from '@/lib/knockout/readKnockout';
import { readOpenFinals } from '@/lib/knockout/readOpenFinals';
import type { MiniCupT } from '@/lib/leaderboard/miniCupText';
import type { GameMode } from '@/lib/scoring/modes/types';
import { getAdminClient } from '@/lib/supabase/admin';
import { RefreshWhenSent } from './RefreshWhenSent';

/**
 * «Finalen har ingen vinner ennå.», for the organiser on the pages that finish a round
 * (#3199). It never stops the finish, and says nothing when something cannot be read.
 *
 * Reads with the admin client: the page has checked the caller before it asks.
 */
export async function OpenMatchesNote({
  gameId,
  gameMode,
  className = 'mb-4',
}: {
  gameId: string;
  gameMode: GameMode;
  /** Spacing around the box, to fit each page's rhythm. */
  className?: string;
}) {
  const line = gameMode === 'mini_cup' ? await lineFor(gameId) : null;
  if (line === null) return null;
  return (
    <>
      <p
        data-testid="open-matches"
        className={`${className} rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-3 text-sm text-warning-text`}
      >
        {line}
      </p>
      <RefreshWhenSent gameId={gameId} />
    </>
  );
}

async function lineFor(gameId: string): Promise<string | null> {
  // The keys are chosen in `openMatches.ts`, which the app shares.
  const t = (await getTranslations('miniCup')) as unknown as MiniCupT;
  try {
    const finals = await readOpenFinals(gameId);
    if (finals) return openFinalsLine(finals, t);
    // Eight or sixteen: whether a match can be decided afterwards depends on the other balls.
    const { data: link, error } = await getAdminClient().from('knockout_balls').select('knockout_id').eq('game_id', gameId).maybeSingle();
    if (error) throw error;
    const knockout = link && (await readKnockout(link.knockout_id));
    return knockout ? openMatchesLine(knockout, gameId, t) : null;
  } catch (error) {
    console.error('[OpenMatchesNote] read failed', { gameId, error });
    return null;
  }
}
