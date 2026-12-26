/**
 * Who stands picked to go in (#3174), in the app and on the web: the organiser's
 * own choice, or else the first one who can take the seat. Someone who has the
 * other team on the cup's list is refused by the swap (`wrong_team`).
 */
export function pickSwapIn<Person extends { userId: string; team?: 1 | 2 }>(
  people: readonly Person[],
  chosen: string | null,
  outTeam: 1 | 2 | undefined,
): Person | undefined {
  return (
    people.find((person) => person.userId === chosen) ??
    people.find((person) => !person.team || !outTeam || person.team === outTeam) ??
    people[0]
  );
}
