// The three ways to split four seats in two pairs. One home for the table:
// Round Robin and the round with new teams along the way (#3209) read it.
//
// A seat is `game_players.team_number`, 1–4: a place in the setup, not a team.
// Pure file, no imports.

export const FOUR_SEAT_PAIRINGS = ['12-34', '13-24', '14-23'] as const;
export type FourSeatPairing = (typeof FOUR_SEAT_PAIRINGS)[number];

/** The two pairs of each split. The lowest seat comes first. */
export const SEATS_BY_PAIRING: Record<FourSeatPairing, [[number, number], [number, number]]> = {
  '12-34': [[1, 2], [3, 4]],
  '13-24': [[1, 3], [2, 4]],
  '14-23': [[1, 4], [2, 3]],
};
