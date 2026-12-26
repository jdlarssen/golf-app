import {
  fellowPlayerCanApprove,
  organizerApprovalRow,
  type FlightPlayer,
  type OrganizerApprovalRow,
} from './flightScope';
import type { GameMode } from '@/lib/scoring/modes/types';

/**
 * What the finish page can offer the organiser while cards lack approval
 * (#2213). A non-admin organiser can't approve their own card (0168's guard), so
 * the approval override only helps for the other cards. When nobody can approve
 * the organiser's card, the way out is to reopen it on /spillere and finish
 * anyway.
 */
export type FinishApproval = {
  /** The organiser can approve at least one card on behalf of the group. */
  anyCanApprove: boolean;
  /** How the organiser's own card stands, when it is among them. */
  ownCardRow: OrganizerApprovalRow | undefined;
  /**
   * A fellow player can approve at least one card. False in a simulator league
   * too (#2661): the marker approves there, not the flight.
   */
  fellowCanApprove: boolean;
  /** Someone else's card waits for its marker (#2661). The own card has its own line. */
  markerMustApprove: boolean;
};

export function finishApproval(
  players: (FlightPlayer & { submitted_by_user_id: string | null; is_guest: boolean })[],
  gameMode: GameMode,
  viewer: { userId: string; isAdmin: boolean },
  unapprovedUserIds: readonly string[],
): FinishApproval {
  const rows = unapprovedUserIds.map((userId) => ({
    userId,
    row: organizerApprovalRow(players, gameMode, viewer, userId),
  }));
  return {
    anyCanApprove: rows.some((r) => r.row === 'can_approve'),
    ownCardRow: rows.find((r) => r.userId === viewer.userId)?.row,
    fellowCanApprove: fellowPlayerCanApprove(players, gameMode, viewer.userId, unapprovedUserIds),
    markerMustApprove: players.some(
      (p) =>
        p.marker_user_id != null &&
        p.user_id !== viewer.userId &&
        unapprovedUserIds.includes(p.user_id),
    ),
  };
}
