import 'server-only';
import { knockoutBallOf } from '@/lib/games/miniCup';
import { knockoutStepFor } from '@/lib/knockout/knockoutStep';
import { readKnockout } from '@/lib/knockout/readKnockout';
import { knockoutOfBall } from './knockoutOfBall';

/**
 * «Delt 5. plass» (#3199): the place of a player whose last ball was this one, in round 1.
 * It follows from who plays round 2, so the ball cannot say it alone. `null` for everybody
 * else, and while the place is open.
 */
export async function sharedPlaceOf({
  gameId,
  modeConfig,
  viewerId,
}: {
  gameId: string;
  modeConfig: unknown;
  viewerId: string;
}): Promise<number | null> {
  if (knockoutBallOf(modeConfig)?.round !== 1) return null;
  const knockoutId = await knockoutOfBall(gameId);
  if (!knockoutId) return null;
  try {
    const knockout = await readKnockout(knockoutId);
    const step = knockout && knockoutStepFor(knockout, viewerId);
    return step?.kind === 'done' && step.shared ? step.place : null;
  } catch (error) {
    // The result stands without the line about the place.
    console.error('[sharedPlaceOf]', error);
    return null;
  }
}
