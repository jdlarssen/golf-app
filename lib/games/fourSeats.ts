// Four seats: who sits where, and the three ways to split them in two pairs. One
// home for both. Round Robin, the minicup (#3199) and the round with new teams
// along the way (#3209) read the table; the last two also share the seat rule.
//
// A seat is `game_players.team_number`, 1–4: a place in the setup, not a team.
// Pure file, no imports.

const SEATS = [1, 2, 3, 4] as const;

export function isFourSeat(seat: number | null): seat is number {
  return seat !== null && (SEATS as readonly number[]).includes(seat);
}

/**
 * Seats the players in a format with four seats. A player who has a seat keeps
 * it; the others get the free ones in the order of the list, so a list nobody
 * has touched is seats 1–4 from the top. A player past the fourth gets none.
 *
 * All four are one group on the course, so the flight is always 1. The two
 * columns are set together or not at all (`game_players_team_flight_consistency`).
 */
export function seatFourPlayers<T extends { team_number: number | null }>(
  players: readonly T[],
): (T & { team_number: number | null; flight_number: number | null })[] {
  const taken = new Set<number>();
  const kept = players.map(({ team_number: seat }) => {
    if (!isFourSeat(seat) || taken.has(seat)) return null;
    taken.add(seat);
    return seat;
  });
  const free = SEATS.filter((seat) => !taken.has(seat));
  return players.map((player, i) => {
    const seat = kept[i] ?? free.shift() ?? null;
    return { ...player, team_number: seat, flight_number: seat === null ? null : 1 };
  });
}

export const FOUR_SEAT_PAIRINGS = ['12-34', '13-24', '14-23'] as const;
export type FourSeatPairing = (typeof FOUR_SEAT_PAIRINGS)[number];

/** The two pairs of each split. The lowest seat comes first. */
export const SEATS_BY_PAIRING: Record<FourSeatPairing, [[number, number], [number, number]]> = {
  '12-34': [[1, 2], [3, 4]],
  '13-24': [[1, 3], [2, 4]],
  '14-23': [[1, 4], [2, 3]],
};
