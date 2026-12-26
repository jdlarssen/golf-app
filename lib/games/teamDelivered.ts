import { modeCollapsesToTeamCard, type CardMode } from '@/lib/scoring/modes/types';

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

/** The holes where the team shares a ball and `teamDeliveredAt` has locked it. */
export function holesLockedByTeam(
  mode: CardMode,
  holes: readonly number[],
  team: Parameters<typeof teamDeliveredAt>[0],
): ReadonlySet<number> {
  return new Set(teamDeliveredAt(team) === null ? [] : holes.filter((hole) => modeCollapsesToTeamCard(mode, hole)));
}
