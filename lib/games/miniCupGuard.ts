// Import-pure on purpose (no imports, no 'server-only'): the app imports this
// file relatively (native/app/src/data/rosterActions.ts), like sideWinnerGuard.ts.

/**
 * The messages migration 0282 raises (#3199). The triggers are the rule; these
 * tokens are how the clients recognise a refusal and say what happened.
 */
export const MINI_CUP_NEEDS_FOUR_SEATS = 'mini_cup_needs_four_seats';
export const MINI_CUP_ROSTER_LOCKED = 'mini_cup_roster_locked';

/** `includes`, since `expectAffected` puts its own label in front of the message. */
const carries = (token: string) => (err: unknown) =>
  ((err as { message?: string } | null)?.message ?? '').includes(token);

/** The start was refused: the players still in it do not hold seat 1 to 4. */
export const isMiniCupNeedsFourSeats = carries(MINI_CUP_NEEDS_FOUR_SEATS);

/** A roster write was refused: the minicup has started. */
export const isMiniCupRosterLocked = carries(MINI_CUP_ROSTER_LOCKED);
