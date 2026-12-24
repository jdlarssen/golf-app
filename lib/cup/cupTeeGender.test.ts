import { describe, expect, it } from 'vitest';
import type { TeeBoxRatings } from '../games/teeRating';
import { cupTeeGender } from './cupTeeGender';

const mens = { slope_mens: 113, course_rating_mens: 71, par_total_mens: 72 };
const noLadies = { slope_ladies: null, course_rating_ladies: null, par_total_ladies: null };
const juniors = { slope_juniors: 110, course_rating_juniors: 70, par_total_juniors: 72 };
const noJuniors = { slope_juniors: null, course_rating_juniors: null, par_total_juniors: null };

const RATED: TeeBoxRatings = { ...mens, ...noLadies, ...juniors };
const UNRATED: TeeBoxRatings = { ...mens, ...noLadies, ...noJuniors };

describe('cupTeeGender', () => {
  it.each([
    ['a junior guest plays from the junior tee', { gender: null, level: 'junior' }, RATED, 'juniors'],
    ['and from the men’s when the tee has no junior rating', { gender: null, level: 'junior' }, UNRATED, 'mens'],
    ['a player with a gender is as before, junior or not', { gender: 'mens', level: 'junior' }, RATED, 'mens'],
    ['also on a tee that does not rate it', { gender: 'ladies', level: 'normal' }, RATED, 'ladies'],
    ['nothing known', null, RATED, 'mens'],
  ])('%s', (_name, profile, tee, expected) => {
    expect(cupTeeGender(profile, tee)).toBe(expected);
  });
});
