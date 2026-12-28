/** The word migration 0289 raises when a player would stand in two balls of one round (#3199). */
export const KNOCKOUT_PLAYER_TWICE = 'knockout_player_twice';

/** The save put a player in the ball who is in another ball of the same round. */
export const isKnockoutPlayerTwice = (err: unknown): boolean => messageOf(err).includes(KNOCKOUT_PLAYER_TWICE);

const messageOf = (err: unknown): string => (err as { message?: string } | null)?.message ?? '';
