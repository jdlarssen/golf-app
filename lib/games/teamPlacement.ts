type Seat = { team_number: number | null };

/**
 * #3192: the organiser gave the teammate a seat that is not on the captain's
 * team: another team number, or a seat while the captain waits for one. Their
 * old request holds no seat on this team. Moving the captain does the same.
 *
 * A captain who is approved and taken off the round has no team number to
 * compare with, so then nobody is placed elsewhere.
 *
 * The rule's one home: the team page leaves these players out, «Velg en venn»
 * fills their seat, and they do not hold the captain back on «Trekk meg».
 */
export function isPlacedElsewhere(
  seat: Seat | undefined,
  captain: { status: string | undefined; seat: Seat | undefined },
): boolean {
  if (!seat) return false;
  if (!captain.seat) return captain.status !== 'approved';
  return seat.team_number !== captain.seat.team_number;
}
