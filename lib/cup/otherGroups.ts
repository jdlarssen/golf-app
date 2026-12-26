import type { CupRound } from './cupLive';
import { roundGroupNumber } from './roundPlan';

/**
 * The people who can go into a match, for the app's list and the web's (#3174).
 * A player who already stands on another group's scorecard gets that group's
 * number: the swap leaves them there, so the organiser has to swap them out of
 * it too. The free ones come first, since a screen picks the first one.
 *
 * `root` is the scorecard the match reads. A match beside the round has no
 * group, and then nobody gets a number.
 */
export function withOtherGroup<Person extends { userId: string; name: string }>(
  rounds: readonly CupRound[],
  root: string,
  people: readonly Person[],
): (Person & { otherGroup?: number })[] {
  const groupOf = new Map<string, number>();
  if (rounds.some((round) => round.gameId === root)) {
    rounds.forEach((round, index) => {
      if (round.gameId === root) return;
      for (const player of round.players) {
        if (player.withdrawnAt === null) groupOf.set(player.userId, roundGroupNumber(round.label) ?? index + 1);
      }
    });
  }
  return people
    .map((person) => {
      const otherGroup = groupOf.get(person.userId);
      return otherGroup === undefined ? person : { ...person, otherGroup };
    })
    .sort(
      (a, b) =>
        Number(groupOf.has(a.userId)) - Number(groupOf.has(b.userId)) || a.name.localeCompare(b.name, 'no'),
    );
}
