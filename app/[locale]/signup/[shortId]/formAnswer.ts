import 'server-only';
import { getGameByShortId } from '@/lib/games/getGameByShortId';
import { isCupRound } from '@/lib/games/signupClosed';

export type CupRefusal = { ok: false; error: 'cup_round' };

/**
 * What a signup form is told (#3174). A read that failed is an answer in the
 * form, so what the player filled in stays. A no because the round belongs to a
 * cup says so, as the page does; the cores answer `signup_closed`, the code the
 * app's routes send.
 */
export async function formAnswer<R extends { ok: boolean }>(
  shortId: string,
  run: () => Promise<R>,
): Promise<R | CupRefusal | { ok: false; error: 'db_error' }> {
  try {
    const result = await run();
    if ('error' in result && result.error === 'signup_closed') {
      const game = await getGameByShortId(shortId);
      if (game && isCupRound(game)) return { ok: false, error: 'cup_round' };
    }
    return result;
  } catch (err) {
    console.error('[signup] the form got no answer', { shortId, err });
    return { ok: false, error: 'db_error' };
  }
}
