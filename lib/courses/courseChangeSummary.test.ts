import { describe, expect, it } from 'vitest';
import { parsedCourse, savedTee } from './__fixtures__/parsedCourse';
import { summarizeCourseChange } from './courseChangeSummary';

const redLadies = savedTee({
  id: null,
  name: 'Rød',
  color: 'red',
  slope_mens: null,
  course_rating_mens: null,
  par_total_mens: null,
  slope_ladies: 126,
  course_rating_ladies: 71.4,
  par_total_ladies: 72,
});

describe('summarizeCourseChange (#3104 B6)', () => {
  it('no change: no lines, holes untouched', () => {
    expect(summarizeCourseChange(parsedCourse(), parsedCourse())).toEqual({
      changes: [],
      holesChanged: false,
    });
  });

  it('a new ladies tee: one line with its rating, holes untouched', () => {
    const after = parsedCourse({ teeBoxes: [savedTee(), redLadies] });
    expect(summarizeCourseChange(parsedCourse(), after)).toEqual({
      changes: [
        {
          kind: 'teeAdded',
          name: 'Rød',
          ratings: [{ gender: 'ladies', slope: 126, courseRating: 71.4 }],
        },
      ],
      holesChanged: false,
    });
  });

  it('a par change on hole 7: one line, and the finished rounds get new points', () => {
    const after = parsedCourse();
    after.holes[6] = { ...after.holes[6], par_mens: 5, par_ladies: 5, par_juniors: 5 };
    const summary = summarizeCourseChange(parsedCourse(), after);
    expect(summary.holesChanged).toBe(true);
    expect(summary.changes).toEqual([
      { kind: 'par', hole: 7, gender: 'mens', from: 4, to: 5 },
      { kind: 'par', hole: 7, gender: 'ladies', from: 4, to: 5 },
      { kind: 'par', hole: 7, gender: 'juniors', from: 4, to: 5 },
    ]);
  });

  it('two swapped indices: two lines', () => {
    const after = parsedCourse();
    const [a, b] = [after.holes[0].stroke_index, after.holes[1].stroke_index];
    after.holes[0] = { ...after.holes[0], stroke_index: b };
    after.holes[1] = { ...after.holes[1], stroke_index: a };
    expect(summarizeCourseChange(parsedCourse(), after).changes).toEqual([
      { kind: 'index', hole: 1, from: a, to: b },
      { kind: 'index', hole: 2, from: b, to: a },
    ]);
  });

  it('the order is name, hole count, tees, holes; a removed and a changed tee each get a line', () => {
    const before = parsedCourse({ teeBoxes: [savedTee(), savedTee({ id: 'tee-hvit', name: 'Hvit' })] });
    const after = parsedCourse({
      name: 'Losby GK',
      teeBoxes: [savedTee({ slope_mens: 130 }), redLadies],
    });
    after.holes[2] = { ...after.holes[2], par_mens: 3 };
    expect(summarizeCourseChange(before, after).changes.map((c) => c.kind)).toEqual([
      'name',
      'teeAdded',
      'teeChanged',
      'teeRemoved',
      'par',
    ]);
  });

  it('a 9-hole course: a par change shows once, not again on the mirrored hole', () => {
    const nine = (par3: number) => {
      const c = parsedCourse({ nineHoles: true });
      c.holes = c.holes.map((h) =>
        h.hole_number === 3 || h.hole_number === 12 ? { ...h, par_mens: par3 } : h,
      );
      return c;
    };
    expect(summarizeCourseChange(nine(4), nine(5)).changes).toEqual([
      { kind: 'par', hole: 3, gender: 'mens', from: 4, to: 5 },
    ]);
  });

  it('switching to 9 holes is a hole change', () => {
    const summary = summarizeCourseChange(parsedCourse(), parsedCourse({ nineHoles: true }));
    expect(summary.changes[0]).toEqual({ kind: 'holeCount', nineHoles: true });
    expect(summary.holesChanged).toBe(true);
  });
});
