export type TeeGender = 'mens' | 'ladies' | 'juniors';

export type TeeBoxRatings = {
  slope_mens: number | null;
  course_rating_mens: number | null;
  par_total_mens: number | null;
  slope_ladies: number | null;
  course_rating_ladies: number | null;
  par_total_ladies: number | null;
  slope_juniors: number | null;
  course_rating_juniors: number | null;
  par_total_juniors: number | null;
};

export type Rating = { slope: number; courseRating: number; par: number };

/**
 * #2455: just the nine rating columns of a wider tee-box row, so a loader can
 * hand them to the client without the row's other fields.
 */
export function teeBoxRatingsOf(row: TeeBoxRatings): TeeBoxRatings {
  return {
    slope_mens: row.slope_mens,
    course_rating_mens: row.course_rating_mens,
    par_total_mens: row.par_total_mens,
    slope_ladies: row.slope_ladies,
    course_rating_ladies: row.course_rating_ladies,
    par_total_ladies: row.par_total_ladies,
    slope_juniors: row.slope_juniors,
    course_rating_juniors: row.course_rating_juniors,
    par_total_juniors: row.par_total_juniors,
  };
}

/**
 * Resolve the (slope, course-rating, par) triple for a player's chosen
 * gender against a tee-box that may carry up to three independent rating
 * sets (mens/ladies/juniors). Returns `null` when the requested set is
 * incomplete — call-sites treat that as "this tee doesn't support that
 * gender" and surface an error.
 *
 * #1678: the guard is `== null`, not `=== null`, on purpose. `gender` is typed
 * as `TeeGender`, but the value arrives from the DB (`game_players.tee_gender`)
 * or a fixture, so a value outside the union reaches this function at runtime.
 * The lookup then yields `undefined`, `=== null` let that through, and callers
 * got a Rating with `undefined` slope/par — every downstream course-handicap
 * became NaN and was frozen into the row. `== null` catches both, so an unknown
 * gender takes the same "tee doesn't support that gender" path as a missing
 * rating-set: an error the user sees instead of a silent NaN.
 */
export function getRatingForGender(
  tee: TeeBoxRatings,
  gender: TeeGender,
): Rating | null {
  const slope = tee[`slope_${gender}`];
  const cr = tee[`course_rating_${gender}`];
  const par = tee[`par_total_${gender}`];
  if (slope == null || cr == null || par == null) return null;
  return { slope, courseRating: Number(cr), par };
}

/**
 * #3105: the tee a player plays from. `game_players.tee_box_id` is an
 * exception from the round's tee (`games.tee_box_id`): null — or a row read
 * without the column — means the round's tee. Generic over what was read about
 * the tee (rating-sets, name, colour), so every reader resolves it the same way:
 * `coalesce(game_players.tee_box_id, games.tee_box_id)`.
 */
export function playerTee<T>(own: T | null | undefined, round: T | null | undefined): T | null {
  return own ?? round ?? null;
}
