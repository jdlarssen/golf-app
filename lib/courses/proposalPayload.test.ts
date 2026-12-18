import { describe, expect, it } from 'vitest';
import { parsedCourse, savedTee } from './__fixtures__/parsedCourse';
import { courseFormData, readProposalPayload } from './proposalPayload';
import { parseCourseHolesAndTees } from './parseCourseForm';
import { CourseFormRefusal, refuseCourseForm } from './courseFormState';
import { MAX_TEE_BOXES } from './constants';

const roundTrip = (v: unknown) => readProposalPayload(JSON.parse(JSON.stringify(v)));

describe('readProposalPayload (#3104)', () => {
  it('reads back what the form parsed, through JSON', () => {
    const course = parsedCourse({ teeBoxes: [savedTee(), savedTee({ id: null, name: 'Rød', color: 'red' })] });
    expect(roundTrip(course)).toEqual(course);
  });

  it('a missing tee field reads as null, like the parser leaves it', () => {
    const raw = JSON.parse(JSON.stringify(parsedCourse()));
    delete raw.teeBoxes[0].length_meters;
    expect(readProposalPayload(raw)?.teeBoxes[0].length_meters).toBeNull();
  });

  it.each([
    ['not an object', 'Losby'],
    ['no name', { ...parsedCourse(), name: '  ' }],
    ['17 holes', { ...parsedCourse(), holes: parsedCourse().holes.slice(1) }],
    ['a par as text', { ...parsedCourse(), holes: parsedCourse().holes.map((h, i) => (i ? h : { ...h, par_mens: '4' })) }],
    ['nineHoles missing', { ...parsedCourse(), nineHoles: undefined }],
    ['a colour off the palette', { ...parsedCourse(), teeBoxes: [savedTee({ color: 'pink' as never })] }],
    ['a slope as text', { ...parsedCourse(), teeBoxes: [{ ...savedTee(), slope_mens: '128' }] }],
    ['teeBoxes not a list', { ...parsedCourse(), teeBoxes: {} }],
  ])('%s → null', (_label, raw) => {
    expect(roundTrip(raw)).toBeNull();
  });
});

describe('courseFormData (#3104 B9)', () => {
  const parse = (c: Parameters<typeof courseFormData>[0]) =>
    parseCourseHolesAndTees(courseFormData(c), MAX_TEE_BOXES, refuseCourseForm);

  it('the parser reads back the course it was built from', () => {
    const course = parsedCourse({
      teeBoxes: [savedTee(), savedTee({ id: null, name: 'Rød', color: 'red', length_meters: null })],
    });
    expect(parse(course)).toEqual(course);
  });

  it('a 9-hole course goes through as one nine with two index rows', () => {
    const course = parsedCourse({ nineHoles: true });
    course.holes = course.holes.map((h) =>
      h.hole_number > 9 ? { ...h, ...pick(course.holes[h.hole_number - 10]), stroke_index: h.stroke_index } : h,
    );
    expect(parse(course)).toEqual(course);
  });

  it('the parser\'s rules hold: a par of 9 is refused', () => {
    const course = parsedCourse();
    course.holes[0] = { ...course.holes[0], par_mens: 9 };
    expect(() => parse(course)).toThrow(CourseFormRefusal);
  });

  it('par totals are the parser\'s, not the sender\'s', () => {
    const course = parsedCourse({ teeBoxes: [savedTee({ par_total_mens: 60 })] });
    expect(parse(course).teeBoxes[0].par_total_mens).toBe(72);
  });
});

function pick(h: { par_mens: number; par_ladies: number; par_juniors: number }) {
  return { par_mens: h.par_mens, par_ladies: h.par_ladies, par_juniors: h.par_juniors };
}
