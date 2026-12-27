/**
 * #3174: when the team's strokes were locked: the first stamp among the players
 * on the team who have delivered and are still playing, null while it is open.
 * The database has the same rule in team_has_delivered (0279).
 */
export function teamDeliveredAt(
  team: readonly { submitted_at: string | null; withdrawn_at: string | null }[],
): string | null {
  return team.find((member) => member.withdrawn_at == null && member.submitted_at != null)?.submitted_at ?? null;
}
