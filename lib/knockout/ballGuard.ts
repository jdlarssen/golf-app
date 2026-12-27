/**
 * The words migration 0289 raises when a save would change a linked ball on its
 * own (#3199). The trigger is the rule; these are how the edit form recognises
 * the refusal and says what happened.
 */
export const KNOCKOUT_ALLOWANCE_LOCKED = 'knockout_allowance_locked';
export const KNOCKOUT_SETUP_LOCKED = 'knockout_setup_locked';

/** The save changed the handicap share, the format or the setup of a linked ball. */
export function isKnockoutBallLocked(err: unknown): boolean {
  const message = (err as { message?: string } | null)?.message ?? '';
  return message.includes(KNOCKOUT_ALLOWANCE_LOCKED) || message.includes(KNOCKOUT_SETUP_LOCKED);
}
