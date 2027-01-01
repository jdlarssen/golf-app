// When two names look alike in a list. Shared by the website and the app.

/** The name as it is compared: capitals and extra spaces make no difference. */
export const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('nb');

/**
 * What a guest form says when the typed name is in the round or the cup already. It is
 * advice and stops nothing: two people can have the same name. `key` is the text under
 * `game.players.guestForm`. A name that has a last name is asked for something else.
 */
export function sameNameHint(
  typed: string,
  names: readonly (string | null)[],
): { key: 'sameName' | 'sameFullName'; name: string } | null {
  const name = typed.trim().replace(/\s+/g, ' ');
  if (name === '') return null;
  const key = nameKey(name);
  if (!names.some((other) => other !== null && nameKey(other) === key)) return null;
  return { key: name.includes(' ') ? 'sameFullName' : 'sameName', name };
}
