// K7-18 (#3042): which way out «Avslutt runden» names when a card still lacks
// approval. No rule of its own: it reads the shared ones, `peersForApproval`
// (who may approve a card) and `ownCardApproval` / `canApproveOnBehalf`
// (`roster.ts`, the same rule the waiting list uses).
import { peersForApproval } from '../../../../lib/games/flightScope';
import type { GameMode } from '../../../../lib/scoring/modes/types';
import type { ApprovalHelp } from './endGameCopy';
import { canApproveOnBehalf, ownCardApproval, type RosterEntry } from './roster';

/**
 * `on_behalf`: every blocking card is another player's, no fellow player can
 * approve it (the organiser delivered it), and the organiser can approve it on
 * behalf of the group. `own_card`: the only blocking card is the organiser's
 * own, and no one can approve it (`own_card_no_peer`). Anything else is
 * `peer`, which keeps the old line.
 */
export function approvalHelpFor(
  roster: readonly RosterEntry[],
  gameMode: GameMode,
  organiserUserId: string,
  blockedUserIds: readonly string[],
): ApprovalHelp {
  if (blockedUserIds.length === 0) return 'peer';
  if (
    blockedUserIds.length === 1 &&
    blockedUserIds[0] === organiserUserId &&
    ownCardApproval(roster, gameMode, organiserUserId) === 'own_card_no_peer'
  ) {
    return 'own_card';
  }
  const onlyOrganiserCanApprove = blockedUserIds.every((cardUserId) => {
    if (cardUserId === organiserUserId) return false;
    const card = roster.find((entry) => entry.user_id === cardUserId);
    return (
      canApproveOnBehalf(roster, gameMode, organiserUserId, cardUserId) &&
      peersForApproval([...roster], gameMode, cardUserId, card?.submitted_by_user_id ?? null).length === 0
    );
  });
  return onlyOrganiserCanApprove ? 'on_behalf' : 'peer';
}
