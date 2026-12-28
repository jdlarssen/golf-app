/**
 * The words migration 0289 raises when a save would change a linked ball on its
 * own (#3199). The trigger is the rule; these are how the edit form recognises
 * the refusal and says what happened.
 */
export const KNOCKOUT_ALLOWANCE_LOCKED = 'knockout_allowance_locked';
export const KNOCKOUT_SETUP_LOCKED = 'knockout_setup_locked';
export const KNOCKOUT_PLAYER_TWICE = 'knockout_player_twice';

/** The save changed the handicap share, the format or the setup of a linked ball. */
export function isKnockoutBallLocked(err: unknown): boolean {
  const message = messageOf(err);
  return message.includes(KNOCKOUT_ALLOWANCE_LOCKED) || message.includes(KNOCKOUT_SETUP_LOCKED);
}

/** The save put a player in the ball who is in another ball of the same round. */
export const isKnockoutPlayerTwice = (err: unknown): boolean => messageOf(err).includes(KNOCKOUT_PLAYER_TWICE);

const messageOf = (err: unknown): string => (err as { message?: string } | null)?.message ?? '';
