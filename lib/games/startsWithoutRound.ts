import { isNotStartedCupMatch } from '@/lib/cup/cupWithdrawalOutcome';

/** Keys in `admin.game.errors`. */
export type StartsAloneReason = 'match_left_behind' | 'match_round_decided';

/**
 * Is this a match that is started on its own, without the round it reads
 * (#3174)? The pages then call it a match, and say why. `why` is `null` when
 * the round could not be read. The website and the app both ask here.
 *
 * Import-pure: the React Native app imports it by path.
 */
export function startsWithoutRound({
  canStart,
  sourceGameId,
  roundStatus,
}: {
  /** It is scheduled, and nothing about the round, the cup or a withdrawal stops it. */
  canStart: boolean;
  sourceGameId: string | null | undefined;
  roundStatus: string | null | undefined;
}): { why: StartsAloneReason | null } | null {
  if (!canStart || !sourceGameId) return null;
  if (!roundStatus) return { why: null };
  // A round that has not started, and is not waited for, is one a withdrawal decided.
  return { why: isNotStartedCupMatch(roundStatus) ? 'match_round_decided' : 'match_left_behind' };
}
