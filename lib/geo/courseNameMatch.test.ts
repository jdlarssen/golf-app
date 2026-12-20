import { describe, expect, it } from 'vitest';
import { courseNameMatch, nameWords } from './courseNameMatch';
import osmCourses from './osmGolfCoursesNo.json';

/** An excerpt of the real list (lib/geo/osmGolfCoursesNo.json, 20.12). */
const EXCERPT = osmCourses.filter((c) =>
  /oslo|grønmo|losby|trondheim|byneset|stiklestad|sola|lofoten/i.test(c.name),
);

describe('nameWords', () => {
  it('drops short words and the words every golf course has', () => {
    expect(nameWords('Oslo Golfklubb')).toEqual(['oslo']);
    expect(nameWords('P19 par 3-test')).toEqual(['p19', 'test']);
    expect(nameWords('Lofoten Links GK')).toEqual(['lofoten']);
    expect(nameWords('Sør-Varanger Golfbane')).toEqual(['varanger']);
  });
});

describe('courseNameMatch on the real list', () => {
  it('has the excerpt it is meant to test', () => {
    expect(EXCERPT.map((c) => c.name)).toEqual(
      expect.arrayContaining(['Oslo Golfklubb Bogstad', 'Grønmo Golfklubb', 'Losby Golfklubb', 'Trondheim Golfklubb']),
    );
  });

  it('puts «Oslo Golfklubb» at Bogstad, not Grønmo', () => {
    expect(courseNameMatch('Oslo Golfklubb', EXCERPT)?.name).toBe('Oslo Golfklubb Bogstad');
  });

  it('finds Losby Golfklubb for «Losby Golfpark»', () => {
    expect(courseNameMatch('Losby Golfpark', EXCERPT)?.name).toBe('Losby Golfklubb');
  });

  it('finds the course for a test name with a real place in it', () => {
    expect(courseNameMatch('E2E-2485 Byneset Golfklubb', EXCERPT)?.name).toBe('Byneset Golfklubb');
    expect(courseNameMatch('Stiklestad Golfklubb', EXCERPT)?.name).toBe('Stiklestad Golfklubb');
  });

  it('gives no hit when two courses fit as well («Trondheim Golfklubb»)', () => {
    expect(courseNameMatch('Trondheim Golfklubb', EXCERPT)).toBeNull();
  });

  it('gives no hit for «P19 par 3-test»', () => {
    expect(courseNameMatch('P19 par 3-test', osmCourses)).toBeNull();
  });

  it('gives no hit without a shared word, or for a name of only golf words', () => {
    expect(courseNameMatch('Testbane uten sted 2464', osmCourses)).toBeNull();
    expect(courseNameMatch('Golfklubb', osmCourses)).toBeNull();
    expect(courseNameMatch('Oslo', [])).toBeNull();
  });

  it('prefers the candidate that shares more of the name', () => {
    const candidates = [
      { name: 'Sola golfklubb' },
      { name: 'Solastranden Golfklubb' },
    ];
    expect(courseNameMatch('Solastranden', candidates)?.name).toBe('Solastranden Golfklubb');
  });
});
