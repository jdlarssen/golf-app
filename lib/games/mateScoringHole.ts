import { modeCollapsesToTeamCard, type CardMode, type GameMode } from '@/lib/scoring/modes/types';
import { resolveFlight, type FlightPlayer } from './flightScope';
import { nextUnfilledHoleOf } from './nextHole';
import { scoreOwnerForHole } from './scoreOwner';
import type { StartType } from './startType';
import { formerTeamRowOwnerIds, teamScoreOwnerId } from './teamCaptain';

/**
 * A player who has withdrawn can still keep score for the rest of the group.
 * These two decide whether the round page offers «Før for de andre», and which
 * hole it opens. Shared by the web and the app.
 */
export type MatePlayer = FlightPlayer & {
  team_number: number | null;
  submitted_at: string | null;
};

/** The others in my group whose cards are still open. Nobody when I have delivered: I keep no more score. */
export function openMates<T extends MatePlayer>(gameMode: GameMode, players: readonly T[], me: MatePlayer): T[] {
  if (me.submitted_at != null) return [];
  return resolveFlight(gameMode, players, me).filter((p) => p.user_id !== me.user_id && p.submitted_at == null);
}

/** Everyone who may hold the player's stroke on the hole: themselves, or the team's row owners where it shares a ball. */
function rowHolders(player: MatePlayer, players: readonly MatePlayer[], cardMode: CardMode, hole: number): string[] {
  if (player.team_number == null || !modeCollapsesToTeamCard(cardMode, hole)) return [player.user_id];
  const team = players.filter((p) => p.team_number === player.team_number);
  const owner = scoreOwnerForHole(cardMode, hole, player.user_id, teamScoreOwnerId(team));
  return [owner, ...formerTeamRowOwnerIds(team, cardMode)];
}

/**
 * The first hole where one of `mates` has no stroke, in the order the group
 * plays the round. When every hole is filled, the round's first hole.
 */
export function mateScoringHole({
  mates,
  players,
  cardMode,
  rows,
  holes,
  startType,
}: {
  mates: readonly MatePlayer[];
  players: readonly MatePlayer[];
  cardMode: CardMode;
  /** The holes that have a stroke, by the player who holds the row. */
  rows: readonly { userId: string; holeNumber: number }[];
  holes: readonly number[];
  startType?: StartType;
}): number {
  const entered = new Set(rows.map((r) => `${r.userId}:${r.holeNumber}`));
  const filled = holes.filter((hole) =>
    mates.every((mate) => rowHolders(mate, players, cardMode, hole).some((id) => entered.has(`${id}:${hole}`))),
  );
  return nextUnfilledHoleOf(holes, new Set(filled), startType) ?? holes[0];
}
