import 'server-only';
import { getGameByShortId } from '@/lib/games/getGameByShortId';
import { loadSignupFacts } from '@/lib/games/loadSignupFacts';
import { isDirectJoinView, signupView, type SignupView } from '@/lib/games/signupOffer';
import { wasTurnedDown } from '@/lib/games/turnedDown';
import type { getAdminClient } from '@/lib/supabase/admin';

export type AfterWithdrawal = {
  /** Somebody turned the player's request down, so it is not deleted. */
  requestStays: boolean;
  canSignUpAgain: boolean;
};

/** The signup page has no form of the player's own here, so the organiser must act. */
const NO_WAY_IN: ReadonlySet<SignupView> = new Set([
  'locked',
  'closed',
  'invite_team_only',
  'team_unsupported_mode',
]);

/**
 * #3192: what «Trekk meg» before the start means for a player who is not a
 * captain, for the confirmation page. A request somebody turned down stands
 * (`wasTurnedDown`), so asking again is refused; only a form that signs the
 * player up directly is still a way back in.
 *
 * What cannot be read is not promised. The page only explains, `withdrawSelf`
 * decides, so a failed read is logged and never stops it.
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
    return { requestStays: false, canSignUpAgain: false };
  }
  const requestStays = own !== null && wasTurnedDown(own);

  try {
    const signupGame = await getGameByShortId(game.short_id);
    if (!signupGame) return { requestStays, canSignUpAgain: false };
    const facts = await loadSignupFacts(signupGame, userId);
    // As the signup page reads once the player is off the list.
    const view = signupView({
      game: signupGame,
      ...facts,
      isAlreadyRegistered: false,
      requestView: 'none',
      isFull: false,
    });
    return { requestStays, canSignUpAgain: requestStays ? isDirectJoinView(view) : !NO_WAY_IN.has(view) };
  } catch (err) {
    console.error('[afterWithdrawal] reading the signup facts failed', { gameId: game.id, err });
    return { requestStays, canSignUpAgain: false };
  }
}
