// K7-18 (#3042): which way out «Avslutt runden» names when a card still lacks
// approval. No rule of its own: it reads the shared ones, `fellowPlayerCanApprove`
// (who may approve a card) and `ownCardApproval` / `canApproveOnBehalf`
// (`roster.ts`, the same rule the waiting list uses).
import { fellowPlayerCanApprove } from '../../../../lib/games/flightScope';
import type { GameMode } from '../../../../lib/scoring/modes/types';
import type { ApprovalHelp } from './endGameCopy';
import { canApproveOnBehalf, ownCardApproval, type RosterEntry } from './roster';

/**
 * The cards are read together. `peer`: a fellow player can approve one of them;
 * it keeps the old line. `marker`: a card waits for its marker, and nobody else
 * answers it. Otherwise nobody but the organiser can do anything: `on_behalf` when every card is another player's,
 * `own_card` when the only card is the organiser's own, and `per_card` when it
 * is both, since the two have different ways out.
 */
export function approvalHelpFor(
  roster: readonly RosterEntry[],
  gameMode: GameMode,
  organiserUserId: string,
  blockedUserIds: readonly string[],
): ApprovalHelp {
  if (blockedUserIds.length === 0) return 'peer';
  if (fellowPlayerCanApprove([...roster], gameMode, organiserUserId, blockedUserIds)) return 'peer';
  const others = blockedUserIds.filter((cardUserId) => cardUserId !== organiserUserId);
  if (!others.every((cardUserId) => canApproveOnBehalf(roster, gameMode, organiserUserId, cardUserId))) {
    return 'marker';
  }
  if (others.length === blockedUserIds.length) return 'on_behalf';
  if (ownCardApproval(roster, gameMode, organiserUserId) === 'card_awaits_marker') return 'marker';
  return others.length === 0 ? 'own_card' : 'per_card';
}
