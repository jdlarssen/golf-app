/**
 * #2482: whether the signup is closed, and why — the rule's one home. Closed
 * by hand («Steng påmeldingen», `signups_closed_at`, #543), by the deadline
 * the organiser set (`signup_deadline`), or because the round belongs to a cup,
 * where the players are set (#3174). The deadline needs no scheduled job:
 * it is checked here when someone tries, and again under the seat claim's lock
 * (`claim_open_registration_seat`, 0239, `now() >= signup_deadline`).
 *
 * Pure and import-free, so the signup page, the app's route, the lists and the
 * writes read the same answer.
 */

export type SignupClosedReason = 'manual' | 'deadline';

export type SignupClosure = { reason: SignupClosedReason; at: string } | { reason: 'cup' };

/** What ties a round to a cup. The last two stay when the cup is deleted. */
export type CupLinks = {
  tournament_id?: string | null;
  is_round_card?: boolean | null;
  source_game_id?: string | null;
};

type ClosableGame = CupLinks & {
  signups_closed_at?: string | null;
  signup_deadline?: string | null;
};

/** #3174: nobody signs up for a round in a cup, also after the cup is deleted. */
export function isCupRound(game: CupLinks): boolean {
  return !!game.tournament_id || !!game.source_game_id || !!game.is_round_card;
}

/** The same rule in a query, so the cup's rounds do not fill a list's window. */
export function outsideCups<Q extends { is(column: string, value: boolean | null): Q }>(query: Q): Q {
  return query.is('tournament_id', null).is('source_game_id', null).is('is_round_card', false);
}

/**
 * Why and since when the signup is closed, or null while it is open. When both
 * have passed, the one that came first is the reason.
 */
export function signupClosure(game: ClosableGame, now: Date = new Date()): SignupClosure | null {
  if (isCupRound(game)) return { reason: 'cup' };
  const manual = game.signups_closed_at ?? null;
  const deadline = game.signup_deadline ?? null;
  const deadlinePassed = deadline != null && now.getTime() >= new Date(deadline).getTime();
  if (manual != null && (!deadlinePassed || new Date(manual).getTime() < new Date(deadline!).getTime())) {
    return { reason: 'manual', at: manual };
  }
  if (deadlinePassed) return { reason: 'deadline', at: deadline! };
  return null;
}

export function isSignupClosed(game: ClosableGame, now: Date = new Date()): boolean {
  return signupClosure(game, now) !== null;
}
