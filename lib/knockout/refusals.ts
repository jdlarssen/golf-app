// What the two functions in 0289 refuse with, and the word the app gets for it
// (#3199). `setupDbCheck.test.ts` holds these lists and the SQL alike.

/** Another call with the same id or for the same round came first. */
export const ROUND_EXISTS = 'knockout_round_exists';

/** `link_knockout_round`: something happened after the results were read. */
export const ROUND_REFUSED = {
  knockout_previous_changed: 'changed',
  knockout_previous_not_finished: 'changed',
  knockout_ball_deleted: 'ball_deleted',
  knockout_player_twice: 'player_twice',
  knockout_not_found: 'not_found',
} as const;

/** `award_knockout_match`: something happened after the ball was read. */
export const AWARD_REFUSED = {
  knockout_ball_not_linked: 'not_found',
  knockout_ball_not_started: 'not_started',
  knockout_next_round_exists: 'next_round_exists',
} as const;

/** A mistake in our own code gives these. They are logged, and the app gets `write_failed`. */
export const UNEXPECTED_REFUSALS = {
  round: [
    'knockout_round_no',
    'knockout_previous_balls',
    'knockout_places',
    'knockout_ball_count',
    'knockout_ball_not_found',
    'knockout_ball_kind',
    'knockout_ball_owner',
    'knockout_ball_tie',
    'knockout_ball_bracket',
    'knockout_ball_allowance',
    'knockout_ball_plan',
    'knockout_ball_seats',
    'knockout_write',
  ],
  award: ['knockout_award_seat', 'knockout_award_match'],
} as const;

/** The app's word for a refusal, or `undefined` for one that is not in the list. */
export function wordFor<Word extends string>(list: Record<string, Word>, refusal: string | null): Word | undefined {
  return refusal !== null && Object.hasOwn(list, refusal) ? list[refusal] : undefined;
}
