import type { ParsedCourseForm, ParsedTeeBox } from '../parseCourseForm';
import { REAL_SI } from './courseForm';

/** A saved tee, men's rating only. */
export function savedTee(overrides: Partial<ParsedTeeBox> = {}): ParsedTeeBox {
  return {
    id: 'tee-gul',
    name: 'Gul',
    color: 'yellow',
    length_meters: 5800,
    slope_mens: 128,
    course_rating_mens: 71.2,
    par_total_mens: 72,
    slope_ladies: null,
    course_rating_ladies: null,
    par_total_ladies: null,
    slope_juniors: null,
    course_rating_juniors: null,
    par_total_juniors: null,
    ...overrides,
  };
}

/** «Losby» as saved: 18 par-4 holes on a real index order, one tee. */
export function parsedCourse(overrides: Partial<ParsedCourseForm> = {}): ParsedCourseForm {
  return {
    name: 'Losby',
    nineHoles: false,
    holes: REAL_SI.map((si, i) => ({
      hole_number: i + 1,
      par_mens: 4,
      par_ladies: 4,
      par_juniors: 4,
      stroke_index: si,
    })),
    teeBoxes: [savedTee()],
    ...overrides,
  };
}
