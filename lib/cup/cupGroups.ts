import type { PairingStrategy } from './cupPairing';
import {
  buildGroups,
  orderPlayers,
  PLAYERS_PER_TEAM_IN_GROUP,
  type DraftGroup,
  type GroupPlayer,
} from './roundDraft';

/**
 * The group a player is in before the round exists (#3174, 0276), and the one
 * home for its rules: a group is four players, two from each team, so a player
 * without a team has no group. «Spillere» in the app offers what this allows,
 * the server asks the same functions before it writes, and the round setup
 * starts from the same numbers.
 *
 * Pure, with relative imports only: the app reads it.
 */

export const PLAYERS_IN_GROUP = 2 * PLAYERS_PER_TEAM_IN_GROUP;

export type CupTeam = 1 | 2;

/** A participant, as far as the groups are concerned. */
export type GroupMember = {
  userId: string;
  teamNumber: CupTeam | null;
  groupNumber: number | null;
};

export type GroupSeats = { number: number; taken: number };

function inGroup(members: readonly GroupMember[], group: number): GroupMember[] {
  return members.filter((m) => m.groupNumber === group);
}

function hasSeat(members: readonly GroupMember[], group: number, team: CupTeam): boolean {
  return inGroup(members, group).filter((m) => m.teamNumber === team).length < PLAYERS_PER_TEAM_IN_GROUP;
}

/** The highest number in use. The next one is the only new group on offer. */
function lastGroup(members: readonly GroupMember[]): number {
  return members.reduce((max, m) => Math.max(max, m.groupNumber ?? 0), 0);
}

/**
 * The groups with a free seat for a player on this team, the first empty one
 * last. `members` is everybody else: leave out the player who is moving.
 */
export function groupsWithSeat(members: readonly GroupMember[], team: CupTeam): GroupSeats[] {
  const seats: GroupSeats[] = [];
  for (let number = 1; number <= lastGroup(members) + 1; number++) {
    if (hasSeat(members, number, team)) seats.push({ number, taken: inGroup(members, number).length });
  }
  return seats;
}

/** The team that is short of a player. The first one when they are level. */
export function suggestTeam(members: readonly GroupMember[]): CupTeam {
  const size = (team: CupTeam) => members.filter((m) => m.teamNumber === team).length;
  return size(2) < size(1) ? 2 : 1;
}

/** The first group with a free seat. There always is one: the next, empty group. */
export function suggestGroup(members: readonly GroupMember[], team: CupTeam): number {
  return groupsWithSeat(members, team)[0].number;
}

export type GroupPlacementError = 'invalid_group' | 'group_needs_team' | 'group_full';

/** Why a player on this team cannot be in this group, or `null` when they can. */
export function groupPlacementError(
  others: readonly GroupMember[],
  team: CupTeam | null,
  group: number | null,
): GroupPlacementError | null {
  if (group === null) return null;
  if (!Number.isInteger(group) || group < 1 || group > lastGroup(others) + 1) return 'invalid_group';
  if (team === null) return 'group_needs_team';
  return hasSeat(others, group, team) ? null : 'group_full';
}

export type NumberedPlayer = GroupPlayer & { groupNumber: number | null };

/**
 * The groups of a round, from the numbers set in «Spillere». A group in
 * `groups` stands, with its swapped opponents, while its four players share a
 * number or have none. A number with free seats is filled up with players who
 * have none; one that cannot be filled is no group, and its players are left
 * for `regroup`. In number order, so «Gruppe 2» stays group 2.
 */
export function groupsFromNumbers(
  groups: readonly DraftGroup[],
  team1: readonly NumberedPlayer[],
  team2: readonly NumberedPlayer[],
  strategy: PairingStrategy,
  random?: () => number,
): DraftGroup[] {
  const numberOf = new Map([...team1, ...team2].map((p) => [p.id, p.groupNumber]));
  const membersOf = (g: DraftGroup) => [...g.team1, ...g.team2];
  const standing = groups.filter((g) => {
    const [first, ...rest] = membersOf(g).map((id) => numberOf.get(id));
    return first !== undefined && rest.every((number) => number === first);
  });
  const placed = new Set(standing.flatMap(membersOf));

  const free = (team: readonly NumberedPlayer[]) => team.filter((p) => !placed.has(p.id));
  const numbers = [...free(team1), ...free(team2)].flatMap((p) => p.groupNumber ?? []);
  const numbered: { number: number | null; group: DraftGroup }[] = standing.map((group) => ({
    number: numberOf.get(group.team1[0]) ?? null,
    group,
  }));

  for (const number of [...new Set(numbers)].sort((a, b) => a - b)) {
    const pick = (team: readonly NumberedPlayer[]) => {
      const byId = new Map(team.map((p) => [p.id, p]));
      const own = free(team).filter((p) => p.groupNumber === number);
      const spare = orderPlayers(free(team).filter((p) => p.groupNumber === null), strategy, random);
      return [...own, ...spare.map((id) => byId.get(id)!)].slice(0, PLAYERS_PER_TEAM_IN_GROUP);
    };
    const [group] = buildGroups(pick(team1), pick(team2), 'handicap').groups;
    if (!group) continue;
    numbered.push({ number, group });
    membersOf(group).forEach((id) => placed.add(id));
  }

  const last = Number.MAX_SAFE_INTEGER;
  return numbered.sort((a, b) => (a.number ?? last) - (b.number ?? last)).map(({ group }) => group);
}
