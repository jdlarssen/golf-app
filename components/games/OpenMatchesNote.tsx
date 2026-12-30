import { getTranslations } from 'next-intl/server';
import { isKnockoutBall } from '@/lib/games/miniCup';
import { openFinalsLine, openMatchesLine } from '@/lib/knockout/openMatches';
import { readGames, readKnockout } from '@/lib/knockout/readKnockout';
import type { MiniCupT } from '@/lib/leaderboard/miniCupText';
import { buildModeResultForGame } from '@/lib/scoring/buildModeResultForGame';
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
    const admin = getAdminClient();
    const [game] = await readGames([gameId]);
    if (!game?.course_id) return null;
    if (!isKnockoutBall(game.mode_config)) {
      const result = await buildModeResultForGame(admin, { ...game, course_id: game.course_id, game_mode: 'mini_cup' });
      return result?.kind === 'mini_cup' ? openFinalsLine(result, t) : null;
    }
    // Whether a match can be decided afterwards depends on the other balls.
    const { data: link, error } = await admin.from('knockout_balls').select('knockout_id').eq('game_id', gameId).maybeSingle();
    if (error) throw error;
    const knockout = link && (await readKnockout(link.knockout_id));
    return knockout ? openMatchesLine(knockout, gameId, t) : null;
  } catch (error) {
    console.error('[OpenMatchesNote] read failed', { gameId, error });
    return null;
  }
}
