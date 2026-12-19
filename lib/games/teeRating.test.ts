import { describe, it, expect } from 'vitest';
import {
  getRatingForGender,
  playerTee,
  type TeeBoxRatings,
  type TeeGender,
} from './teeRating';

const fullTee: TeeBoxRatings = {
  slope_mens: 122,
  course_rating_mens: 70.1,
  par_total_mens: 72,
  slope_ladies: 132,
  course_rating_ladies: 71.5,
  par_total_ladies: 72,
  slope_juniors: null,
  course_rating_juniors: null,
  par_total_juniors: null,
};

const partialTee: TeeBoxRatings = {
  slope_mens: 122,
  course_rating_mens: 70.1,
  par_total_mens: null,
  slope_ladies: null,
  course_rating_ladies: null,
  par_total_ladies: null,
  slope_juniors: null,
  course_rating_juniors: null,
  par_total_juniors: null,
};

describe('getRatingForGender', () => {
  it('returns full rating when all three values are present', () => {
    expect(getRatingForGender(fullTee, 'mens')).toEqual({
      slope: 122,
      courseRating: 70.1,
      par: 72,
    });
  });

  it('returns null when any of slope/cr/par is missing', () => {
    expect(getRatingForGender(partialTee, 'mens')).toBe(null);
  });

  it('returns null when gender rating-set is entirely empty', () => {
    expect(getRatingForGender(fullTee, 'juniors')).toBe(null);
  });

  it('returns ladies rating when requested', () => {
    expect(getRatingForGender(fullTee, 'ladies')).toEqual({
      slope: 132,
      courseRating: 71.5,
      par: 72,
    });
  });

  // #1678: `gender` is typed, but the value comes off the DB row, so a value
  // outside the union does reach this function. The lookup yields `undefined`,
  // and before the `== null` guard that produced a Rating with `undefined`
  // slope/par — NaN course-handicaps, frozen into game_players at start.
  // Unknown gender must take the same path as a missing rating-set: null.
  it('returns null for a gender outside TeeGender (no NaN rating leaks out)', () => {
    expect(getRatingForGender(fullTee, 'M' as unknown as TeeGender)).toBe(null);
  });
});

// #3105: the player's own tee (game_players.tee_box_id) wins over the round's
// (games.tee_box_id); null or a missing embed means the round's tee.
describe('playerTee (#3105)', () => {
  const round = { name: 'Gul' };
  const own = { name: 'Rød' };

  it('takes the player\'s own tee when there is one', () => {
    expect(playerTee(own, round)).toBe(own);
  });

  it('takes the round\'s tee when the player has none (null)', () => {
    expect(playerTee(null, round)).toBe(round);
  });

  it('takes the round\'s tee when the row was read without the column (undefined)', () => {
    expect(playerTee(undefined, round)).toBe(round);
  });

  it('is null when neither is known', () => {
    expect(playerTee(null, null)).toBeNull();
    expect(playerTee(undefined, undefined)).toBeNull();
  });

  it('resolves rating-sets: the own tee\'s numbers, not the round\'s', () => {
    expect(getRatingForGender(playerTee(partialTee, fullTee) as TeeBoxRatings, 'mens')).toBe(null);
    expect(getRatingForGender(playerTee(null, fullTee) as TeeBoxRatings, 'mens')).toEqual({
      slope: 122,
      courseRating: 70.1,
      par: 72,
    });
  });
});
