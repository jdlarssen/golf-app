import { countingCards } from '../league/countingCards';

// What is missing when the organiser finishes a round. Shared by the web
// finish pages and the app's finish screen, which imports it by relative path,
// so everything it imports must be dependency-free (#1901).

export type HoleCounts = {
  total: number;
  /** Holes entered per player without a card, of the round's own holes. */
  byUser: Record<string, number>;
  /** The players whose delivered card lacks holes. Left out by an older server. */
  shortCards?: string[];
};

/** Do any of these players lack holes? False without numbers: then we know nothing. */
export function anyHolesLeft(holes: HoleCounts | null, userIds: readonly string[]): boolean {
  if (holes === null) return false;
  return userIds.some((id) => id in holes.byUser && holes.byUser[id]! < holes.total);
}

type LeagueCard = {
  user_id: string;
  withdrawn_at: string | null;
  submitted_at: string | null;
  approved_at: string | null;
};

/**
 * Who a league flight will not count for if it is finished now. The rule is the
 * season table's own (`countingCards`), asked as if the flight were finished.
 *
 *  - `notDelivered`: no card handed in.
 *  - `shortCards`: a card handed in that lacks holes. The league counts only full
 *    cards (`computeFlightRoundValues`).
 *  - `tooFew`: a card handed in, but the flight has fewer than the marker rule
 *    needs, so it does not count either. Always empty in a simulator league,
 *    where one card is enough.
 *
 * Each player is in one list only. `shortIds` may be older than `players`.
 */
export function leagueFinishGap<P extends LeagueCard>(
  players: readonly P[],
  isSimulator: boolean,
  shortIds: readonly string[] = [],
): { notDelivered: P[]; shortCards: P[]; tooFew: P[] } {
  const active = players.filter((p) => p.withdrawn_at === null);
  const counting = new Set(countingCards('finished', active, isSimulator));
  const delivered = active.filter((p) => p.submitted_at !== null);
  const isShort = (p: P) => shortIds.includes(p.user_id);
  return {
    notDelivered: active.filter((p) => p.submitted_at === null),
    shortCards: delivered.filter(isShort),
    tooFew: isSimulator ? [] : delivered.filter((p) => !counting.has(p) && !isShort(p)),
  };
}
