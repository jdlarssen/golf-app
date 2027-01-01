/**
 * What happens when you join with a team: `instant` puts you in the round at
 * once, `approval` waits for the organiser. The rule's one home: the website,
 * the team page API and the signup API all say what is decided here (#362, #3192).
 */
export type JoinEffect = 'instant' | 'approval';

/** A new team: open signup puts it straight in, otherwise the organiser approves it. */
export function newTeamEffect(registrationMode: string | null): JoinEffect {
  return registrationMode === 'open' ? 'instant' : 'approval';
}

/**
 * A yes to a team that is there already. The seat follows the captain's team
 * number in the round, as `acceptTeamInviteCore` gives it, whatever the signup
 * asks of a new team: an approved team takes the player in at once, and a
 * captain without a number has no seat to give.
 */
export function yesEffect(captainTeamNumber: number | null): JoinEffect {
  return captainTeamNumber !== null ? 'instant' : 'approval';
}
