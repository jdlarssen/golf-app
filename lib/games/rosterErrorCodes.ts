import type { InviteRefusal } from './inviteToGame';

/**
 * The `?error=` codes the roster actions send to `/games/[id]/spillere` and, for
 * a global admin, to `/admin/games/[id]`. Each has a sentence in
 * `game.players.errorMessages` (locked by `rosterErrorCodes.test.ts`), which
 * both pages read.
 */
export const ROSTER_ERROR_CODES = [
  'disposable_email',
  'invite_invalid_email',
  'invite_missing_user',
  'invite_not_allowed',
  // Under the e-mail field, where «Inviter andre med e-post» is no help.
  'invite_not_allowed_email',
  'remove_missing_user',
  'game_locked',
  'game_finished',
  'roster_locked',
  'cup_roster_locked',
  'game_full',
  'knockout_player_twice',
  'db_players',
  'withdraw_stale',
  'reinstate_stale',
  'reinstate_no_seat',
  'invite_failed',
  'mail_failed',
  'cancel_failed',
  'not_found',
  'not_active',
  'guest_invalid_name',
  'guest_invalid_hcp',
  'guest_invalid_tee',
  'blocked_word',
  'guest_auth_create_failed',
  'guest_profile_update_failed',
  'guest_roster_insert_failed',
  'guest_claim_not_finished',
  'guest_claim_invalid_email',
  'guest_claim_not_guest',
  'guest_claim_not_maker',
  'guest_email_taken',
  'guest_claim_failed',
  'guest_claim_mail_failed',
  // #3138: «Send resultatet» has a cap per sender, shared with invitations.
  'rate_limited',
  // #2321: the game was published, but an e-mail invitation from the wizard
  // did not go out.
  'invites_failed',
] as const;

export type RosterErrorCode = (typeof ROSTER_ERROR_CODES)[number];

/**
 * The code a page shows for an `?error=` value, or `undefined` for one that is
 * not on the list. The actions answer «in progress» whether the round is in
 * progress or over; the page knows which, and withdrawing a player is no advice
 * once it is over (`softWithdrawOpen`).
 */
export function shownRosterError(
  value: string | undefined,
  gameStatus: string,
): RosterErrorCode | undefined {
  const code = ROSTER_ERROR_CODES.find((c) => c === value);
  const locked = code === 'game_locked' || code === 'roster_locked';
  return locked && gameStatus === 'finished' ? 'game_finished' : code;
}

/**
 * The code for each reason an invitation is refused. The core's `invalid_email`
 * is `invite_invalid_email` here.
 */
export const REFUSAL_ERROR: Record<InviteRefusal, RosterErrorCode> = {
  invalid_email: 'invite_invalid_email',
  disposable_email: 'disposable_email',
  not_found: 'not_found',
  game_locked: 'game_locked',
  cup_roster_locked: 'cup_roster_locked',
  game_full: 'game_full',
  invite_not_allowed: 'invite_not_allowed',
  knockout_player_twice: 'knockout_player_twice',
  db_players: 'db_players',
  invite_failed: 'invite_failed',
  mail_failed: 'mail_failed',
};

/** The sentence under the e-mail field for each of them, on both pages. */
export function inviteRefusalTexts(
  text: (code: RosterErrorCode, values: { max: number; email: string; name: string }) => string,
  cap: number | null,
): Record<string, string> {
  return Object.fromEntries(
    Object.values(REFUSAL_ERROR).map((code) => [
      code,
      text(code === 'invite_not_allowed' ? 'invite_not_allowed_email' : code, { max: cap ?? 0, email: '', name: '' }),
    ]),
  );
}

/** The page with the error on it. A code without a sentence fails `tsc`. */
export function rosterErrorHref(page: string, code: RosterErrorCode): string {
  return `${page}?error=${code}`;
}
