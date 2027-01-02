// K7-18 (#3042): which way out «Avslutt runden» names when a card still lacks
// approval. No rule of its own: it reads the shared `noPeerApproves` (can any
// fellow player approve a card) and `canApproveOnBehalf` (`roster.ts`, the same
// rule the waiting list uses).
import { noPeerApproves } from '../../../../lib/games/flightScope';
import type { GameMode } from '../../../../lib/scoring/modes/types';
import type { ApprovalHelp } from './endGameCopy';
import { canApproveOnBehalf, type RosterEntry } from './roster';

/**
 * `peer`: a fellow player can approve at least one of the cards. Otherwise no
 * fellow player can: `own_card` when the only card is the organiser's own,
 * `on_behalf` when the cards are the other players', and `on_behalf_and_own` when
 * it is both (#3174).
 */
export function approvalHelpFor(
  roster: readonly RosterEntry[],
  gameMode: GameMode,
  organiserUserId: string,
  blockedUserIds: readonly string[],
): ApprovalHelp {
  const others = blockedUserIds.filter((cardUserId) => cardUserId !== organiserUserId);
  if (
    !noPeerApproves([...roster], gameMode, blockedUserIds) ||
    !others.every((cardUserId) => canApproveOnBehalf(roster, gameMode, organiserUserId, cardUserId))
  ) {
    return 'peer';
  }
  if (others.length === 0) return 'own_card';
  return others.length === blockedUserIds.length ? 'on_behalf' : 'on_behalf_and_own';
}
