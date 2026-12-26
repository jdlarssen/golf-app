import { modeCollapsesToTeamCard, type CardMode } from '@/lib/scoring/modes/types';
import { teamScoreOwnerId } from './teamCaptain';
import type { TeamPlayer } from './teamScope';

/**
 * Where a team shares a ball, its strokes stand on one player's rows
 * (`teamScoreOwnerId`). A move that gives a team another owner leaves the
 * strokes behind with the old one, and the new one brings their own. These two
 * tell whether a move does that once strokes are entered.
 */

/** A team that gets another owner of its rows. */
export type OwnerChange = {
  team: number;
  /** The old and the new owner, whichever exist. */
  ownerIds: string[];
};

type MovedPlayer = Pick<TeamPlayer, 'user_id' | 'team_number' | 'withdrawn_at'>;

/** The teams `moves` gives another row owner, the team moved from first. */
export function ownerChanges(
  players: readonly MovedPlayer[],
  moves: readonly { user_id: string; team_number: number }[],
): OwnerChange[] {
  const target = new Map(moves.map((move) => [move.user_id, move.team_number]));
  const after = players.map((p) => ({ ...p, team_number: target.get(p.user_id) ?? p.team_number }));
  const ownerOf = (roster: readonly MovedPlayer[], team: number) =>
    teamScoreOwnerId(roster.filter((p) => p.team_number === team));

  const from = players.filter((p) => target.has(p.user_id)).map((p) => p.team_number);
  const teams = new Set([...from, ...target.values()].filter((team) => team != null));
  return [...teams].flatMap((team) => {
    const owners = [ownerOf(players, team), ownerOf(after, team)];
    if (owners[0] === owners[1]) return [];
    return [{ team, ownerIds: owners.filter((id) => id != null) }];
  });
}

/**
 * The first of those teams with a stroke on a hole where the team shares the
 * ball, else `null`. A cleared hole keeps its row with no number, and does not
 * count.
 */
export function teamWithStrokes(
  changes: readonly OwnerChange[],
  scores: readonly { user_id: string; hole_number: number; strokes: number | null }[],
  mode: CardMode,
): number | null {
  const withStrokes = new Set(
    scores
      .filter((s) => s.strokes != null && modeCollapsesToTeamCard(mode, s.hole_number))
      .map((s) => s.user_id),
  );
  return changes.find((change) => change.ownerIds.some((id) => withStrokes.has(id)))?.team ?? null;
}
