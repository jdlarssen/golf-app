import { guestTeeToLevel, guestTeeToUserGender, parseGuestProfile, type GuestTee } from '@/lib/games/guestProfile';

/**
 * The guests an organiser has had with them before (#3174): which ones the guest
 * form offers, and when a picked one is used again. Pure and client-safe: the
 * server picks the list (`myGuests.ts`), the app leaves out those already in the
 * round and asks the same rule as the server whether anything was changed.
 */

/** At most so many above the form in the app. The website folds the rest away. */
export const EARLIER_GUESTS_MAX = 12;

export type EarlierGuest = {
  id: string;
  name: string;
  /** Signed index, a plus handicap is negative. */
  hcpIndex: number;
  tee: GuestTee;
};

/** A guest with the rounds and cups they have been in. `at` is when each was made. */
export type GuestWithPlaces = EarlierGuest & { places: readonly { id: string; at: string }[] };

const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('nb');

function byName<T extends { name: string }>(guests: readonly T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const guest of guests) {
    const key = nameKey(guest.name);
    groups.set(key, [...(groups.get(key) ?? []), guest]);
  }
  return groups;
}

const lastUsed = (guest: GuestWithPlaces) => Math.max(...guest.places.map(({ at }) => Date.parse(at)));

/** How many of these have been in one and the same round or cup. */
function mostTogether(guests: readonly GuestWithPlaces[]): number {
  const count = new Map<string, number>();
  for (const { places } of guests) {
    for (const id of new Set(places.map((place) => place.id))) count.set(id, (count.get(id) ?? 0) + 1);
  }
  return Math.max(...count.values());
}

/**
 * The list, newest first. A guest who was never in a round or a cup is left out.
 * A guest whose handicap was changed is a new guest with the same name, so a name
 * is one row, the newest. Two with the same name in one round are two people, and
 * then the two newest stand.
 */
export function pickEarlierGuests(guests: readonly GuestWithPlaces[]): EarlierGuest[] {
  const used = guests.filter(({ places }) => places.length > 0).sort((a, b) => lastUsed(b) - lastUsed(a));
  const kept = new Set<string>();
  for (const same of byName(used).values()) {
    for (const { id } of same.slice(0, mostTogether(same))) kept.add(id);
  }
  return used
    .filter(({ id }) => kept.has(id))
    .map(({ id, name, hcpIndex, tee }) => ({ id, name, hcpIndex, tee }));
}

/**
 * The list without those already in the round, at most `max`. A guest
 * who is there with an older handicap has another id, so each name there also takes
 * one row of that name.
 */
export function guestsToOffer(
  guests: readonly EarlierGuest[],
  inRound: readonly { id: string; name: string | null }[],
  max = EARLIER_GUESTS_MAX,
): EarlierGuest[] {
  const names = new Map(inRound.map(({ id, name }) => [id, name ?? ''] as const));
  const there = byName([...names.values()].map((name) => ({ name })));
  const offered = new Set<string>();
  for (const [key, same] of byName(guests)) {
    const room = same.length - (there.get(key)?.length ?? 0);
    const free = same.filter(({ id }) => !names.has(id));
    for (const { id } of free.slice(0, Math.max(0, room))) offered.add(id);
  }
  return guests.filter(({ id }) => offered.has(id)).slice(0, max);
}

/** Nothing was changed after the guest was picked: the same guest is used again. */
export function isUnchangedGuest(
  guest: Pick<EarlierGuest, 'name' | 'hcpIndex' | 'tee'>,
  raw: { name: unknown; hcp: unknown; tee: unknown },
): boolean {
  const parsed = parseGuestProfile(raw);
  return (
    parsed.ok &&
    parsed.profile.name === guest.name.trim() &&
    parsed.profile.hcpIndex === guest.hcpIndex &&
    parsed.profile.tee === guest.tee
  );
}

/** The category the form chose, as `createGuestUser` stored it. */
export function guestTeeOf(user: { gender: string | null; level: string | null }): GuestTee {
  if (user.level === 'junior') return 'J';
  return user.gender === 'ladies' ? 'D' : 'M';
}

/** The other way: what `createGuestUser` stores for a category. */
export function guestTeeDb(tee: GuestTee): { gender: 'mens' | 'ladies' | null; level: 'junior' | 'normal' } {
  return { gender: guestTeeToUserGender(tee), level: guestTeeToLevel(tee) };
}
