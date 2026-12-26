import type { AppCupSwapReserve } from './appCupManageView';
import type { CupSnapshot } from './getCupSnapshot';
import { roundGroupNumber } from './roundPlan';

/**
 * The people who can go into a match, for the app's list and the web's (#3174).
 * A player who already stands on another group's scorecard gets that group's
 * number: the swap leaves them there, so the organiser has to swap them out of
 * it too. `otherGroupBlocked` says why the swap would refuse that, in its own
 * code. The free ones come first, and those who have withdrawn come last.
 *
 * `root` is the scorecard the match reads. A match beside the round has no
 * group, and then nobody gets a number.
 */
export function withOtherGroup<Person extends { userId: string; name: string }>(
  { rounds, roster }: Pick<CupSnapshot, 'rounds' | 'roster'>,
  root: string,
  people: readonly Person[],
): (Person & Pick<AppCupSwapReserve, 'otherGroup' | 'otherGroupBlocked' | 'withdrawn'>)[] {
  // The scorecard has the withdrawal also where the partner plays on alone.
  const gone = rounds.flatMap((round) => round.players).filter((player) => player.withdrawnAt !== null);
  const withdrawn = new Set(
    [
      ...[...roster.team1, ...roster.team2].filter((player) => player.withdrawn),
      ...gone.filter((player) => !player.withdrawalUndone),
    ].map((player) => player.userId),
  );
  const groupOf = new Map<string, Pick<AppCupSwapReserve, 'otherGroup' | 'otherGroupBlocked'>>();
  if (rounds.some((round) => round.gameId === root)) {
    rounds.forEach((round, index) => {
      if (round.gameId === root) return;
      const otherGroup = roundGroupNumber(round.label) ?? index + 1;
      const blocked = round.matches.some((match) => match.status !== 'scheduled')
        ? ('already_started' as const)
        : round.matches.some((match) => match.withdrawal) || round.players.some((player) => gone.includes(player))
          ? ('match_has_withdrawal' as const)
          : null;
      for (const player of round.players) {
        if (player.withdrawnAt === null) {
          groupOf.set(player.userId, { otherGroup, ...(blocked && { otherGroupBlocked: blocked }) });
        }
      }
    });
  }
  const rank = (id: string) => (withdrawn.has(id) ? 2 : groupOf.has(id) ? 1 : 0);
  return people
    .map((person) => ({
      ...person,
      ...groupOf.get(person.userId),
      ...(withdrawn.has(person.userId) && { withdrawn: true }),
    }))
    .sort((a, b) => rank(a.userId) - rank(b.userId) || a.name.localeCompare(b.name, 'no'));
}
