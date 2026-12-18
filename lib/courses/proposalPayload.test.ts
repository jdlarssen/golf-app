import { describe, expect, it } from 'vitest';
import { parsedCourse, savedTee } from './__fixtures__/parsedCourse';
import { readProposalPayload } from './proposalPayload';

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
