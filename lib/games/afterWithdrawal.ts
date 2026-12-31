import 'server-only';
import { getGameByShortId } from '@/lib/games/getGameByShortId';
import { loadSignupFacts } from '@/lib/games/loadSignupFacts';
import { hasWayIn, isDirectJoinView, signupView } from '@/lib/games/signupOffer';
import { wasTurnedDown } from '@/lib/games/turnedDown';
import type { getAdminClient } from '@/lib/supabase/admin';

/** `null`: could not be read, so the page says nothing about it. */
export type AfterWithdrawal = {
  /** Somebody turned the player's request down, so it is not deleted. */
  requestStays: boolean | null;
  canSignUpAgain: boolean | null;
};

/**
 * #3192: what «Trekk meg» before the start means for a player who is not a
 * captain, for the confirmation page. A request somebody turned down stands
 * (`wasTurnedDown`), so asking again is refused; only a form that signs the
 * player up directly is still a way back in.
 *
 * The page only explains, `withdrawSelf` decides, so a failed read is logged
 * and never stops it.
 */
export async function afterWithdrawal(
  admin: ReturnType<typeof getAdminClient>,
  game: { id: string; short_id: string },
  userId: string,
): Promise<AfterWithdrawal> {
  const { data: own, error } = await admin
    .from('game_registration_requests')
    .select('user_id, status, decided_by_user_id')
    .eq('game_id', game.id)
    .eq('user_id', userId)
    .maybeSingle<Parameters<typeof wasTurnedDown>[0]>();
  if (error) {
    console.error('[afterWithdrawal] own request read failed', { gameId: game.id, error });
    return { requestStays: null, canSignUpAgain: null };
  }
  const requestStays = own !== null && wasTurnedDown(own);

  try {
    const signupGame = await getGameByShortId(game.short_id);
    // The page has the game already. No row means it is gone; a failed read throws, and is caught below.
    if (!signupGame) return { requestStays, canSignUpAgain: null };
    const facts = await loadSignupFacts(signupGame, userId);
    // As the signup page reads once the player is off the list.
    const view = signupView({
      game: signupGame,
      ...facts,
      isAlreadyRegistered: false,
      requestView: 'none',
      isFull: false,
    });
    return {
      requestStays,
      canSignUpAgain: requestStays ? isDirectJoinView(view) : hasWayIn(view, signupGame),
    };
  } catch (err) {
    console.error('[afterWithdrawal] reading the signup facts failed', { gameId: game.id, err });
    return { requestStays, canSignUpAgain: null };
  }
}
