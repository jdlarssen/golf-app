import { describe, it, expect } from 'vitest';
import {
  countRoundAchievements,
  parForGender,
  toHoleScores,
  selectNotableMoments,
  underParKind,
  underParMoment,
  EMPTY_ACHIEVEMENTS,
  type HoleScore,
} from './achievements';
import type { CourseHoleRow } from '@/lib/supabase/queryFragments';

const hole = (holeNumber: number, par: number, strokes: number | null): HoleScore => ({
  holeNumber,
  par,
  strokes,
});

describe('countRoundAchievements — per-hole brags', () => {
  it.each([
    ['hole-in-one (par 3)', 3, 1, { holeInOne: 1, eagle: 1, birdie: 0 }],
    ['hole-in-one (par 4)', 4, 1, { holeInOne: 1, eagle: 1, birdie: 0 }],
    ['eagle (par 5, 3 strokes)', 5, 3, { holeInOne: 0, eagle: 1, birdie: 0 }],
    ['birdie (par 4, 3 strokes)', 4, 3, { holeInOne: 0, eagle: 0, birdie: 1 }],
    ['par (no brag)', 4, 4, { holeInOne: 0, eagle: 0, birdie: 0 }],
    ['bogey (no brag)', 4, 5, { holeInOne: 0, eagle: 0, birdie: 0 }],
  ])('%s', (_label, par, strokes, expected) => {
    const a = countRoundAchievements([hole(1, par, strokes)]);
    expect(a.holeInOne).toBe(expected.holeInOne);
    expect(a.eagle).toBe(expected.eagle);
    expect(a.birdie).toBe(expected.birdie);
  });

  it('counts a snowman on exactly 8 strokes, regardless of par', () => {
    const a = countRoundAchievements([hole(1, 4, 8), hole(2, 5, 8), hole(3, 3, 7)]);
    expect(a.snowman).toBe(2);
  });

  it('ignores unplayed holes (null strokes) and invalid par (0)', () => {
    const a = countRoundAchievements([hole(1, 4, null), hole(2, 0, 3), hole(3, 4, 1)]);
    expect(a.holeInOne).toBe(1);
    expect(a.birdie).toBe(0);
    expect(a.eagle).toBe(1);
  });

  it('does not mutate the shared EMPTY_ACHIEVEMENTS constant', () => {
    countRoundAchievements([hole(1, 4, 3)]);
    expect(EMPTY_ACHIEVEMENTS).toEqual({
      holeInOne: 0,
      eagle: 0,
      birdie: 0,
      turkey: 0,
      snowman: 0,
    });
  });
});

describe('countRoundAchievements — turkey (3 consecutive birdie-or-better)', () => {
  const birdieHoles = (count: number, startHole = 1): HoleScore[] =>
    Array.from({ length: count }, (_, i) => hole(startHole + i, 4, 3));

  it('counts one turkey for exactly 3 consecutive birdies', () => {
    expect(countRoundAchievements(birdieHoles(3)).turkey).toBe(1);
  });

  it('counts two non-overlapping turkeys for 6 consecutive birdies', () => {
    expect(countRoundAchievements(birdieHoles(6)).turkey).toBe(2);
  });

  it('does not count a turkey for only 2 consecutive birdies', () => {
    expect(countRoundAchievements(birdieHoles(2)).turkey).toBe(0);
  });

  it('breaks the streak on a hole-number gap (unplayed hole between)', () => {
    const a = countRoundAchievements([hole(1, 4, 3), hole(2, 4, 3), hole(4, 4, 3)]);
    expect(a.turkey).toBe(0);
  });

  it('counts eagle-or-better as qualifying for the streak', () => {
    const a = countRoundAchievements([hole(1, 5, 3), hole(2, 4, 3), hole(3, 3, 1)]);
    expect(a.turkey).toBe(1);
  });
});

describe('parForGender', () => {
  const h: CourseHoleRow = {
    hole_number: 1,
    par_mens: 4,
    par_ladies: 5,
    par_juniors: 3,
    stroke_index: 7,
  };

  it.each([
    ['mens', 'mens', 4],
    ['ladies', 'ladies', 5],
    ['juniors', 'juniors', 3],
    ['null falls back to mens', null, 4],
  ] as const)('%s', (_label, gender, expected) => {
    expect(parForGender(h, gender)).toBe(expected);
  });
});

describe('selectNotableMoments — unlock-notification eligibility (#947)', () => {
  const ace = (n: number) => hole(n, 3, 1);
  const eagle = (n: number) => hole(n, 5, 3);
  const birdie = (n: number) => hole(n, 4, 3);
  const snowman = (n: number) => hole(n, 4, 8);

  it.each<[string, HoleScore[], ReturnType<typeof selectNotableMoments>]>([
    ['nothing for an empty round', [], []],
    ['never a birdie (too common → inbox spam)', [birdie(1), birdie(3), birdie(5)], []],
    ['never a snowman (negatively charged → surfaced nowhere)', [snowman(2)], []],
    ['nothing for a hole not played', [hole(4, 5, null)], []],
    ['an eagle on its own', [eagle(4)], [{ kind: 'eagle', times: [[4]] }]],
    ['an ace is not an eagle as well', [ace(7)], [{ kind: 'hole_in_one', times: [[7]] }]],
    ['a turkey, with its three holes', [birdie(6), birdie(4), birdie(5)], [{ kind: 'turkey', times: [[4, 5, 6]] }]],
    [
      'two turkeys in six birdies in a row',
      [1, 2, 3, 4, 5, 6].map(birdie),
      [{ kind: 'turkey', times: [[1, 2, 3], [4, 5, 6]] }],
    ],
    [
      'hole-in-one → eagle → turkey, the holes in order, and an eagle beside the ace survives',
      [eagle(9), ace(12), birdie(1), birdie(2), birdie(3), eagle(5), snowman(15)],
      [
        { kind: 'hole_in_one', times: [[12]] },
        { kind: 'eagle', times: [[5], [9]] },
        { kind: 'turkey', times: [[1, 2, 3]] },
      ],
    ],
  ])('%s', (_label, holes, expected) => {
    expect(selectNotableMoments(holes)).toEqual(expected);
  });
});

describe('underParMoment — the newest hole\'s word on the follow page (#2286)', () => {
  it.each([
    ['hole-in-one on a par 3', 1, 3, 'hole_in_one'],
    ['hole-in-one on a par 4 wins over albatross', 1, 4, 'hole_in_one'],
    ['albatross (par 5, 2 strokes)', 2, 5, 'albatross'],
    ['eagle (par 5, 3 strokes)', 3, 5, 'eagle'],
    ['birdie (par 4, 3 strokes)', 3, 4, 'birdie'],
    ['par', 4, 4, null],
    ['bogey', 5, 4, null],
    ['invalid par 0', 1, 0, null],
  ] as const)('%s', (_label, strokes, par, expected) => {
    expect(underParMoment(strokes, par)).toBe(expected);
  });
});

describe('underParKind — the counting rule behind the brags', () => {
  it.each([
    ['albatross counts as an eagle', 2, 5, 'eagle'],
    ['eagle', 3, 5, 'eagle'],
    ['birdie', 3, 4, 'birdie'],
    ['par', 4, 4, null],
    ['invalid par 0', 3, 0, null],
  ] as const)('%s', (_label, strokes, par, expected) => {
    expect(underParKind(strokes, par)).toBe(expected);
  });
});

describe('toHoleScores (moved from the kavalkade loader, #2259)', () => {
  const courseHole = (n: number): CourseHoleRow => ({
    hole_number: n,
    par_mens: 4,
    par_ladies: 5,
    par_juniors: 3,
    stroke_index: n,
  });
  const holes = new Map([[1, courseHole(1)]]);

  it('picks par by gender', () => {
    const scores = [{ hole_number: 1, strokes: 4 }];
    expect(toHoleScores(scores, holes, null)[0].par).toBe(4);
    expect(toHoleScores(scores, holes, 'ladies')[0].par).toBe(5);
    expect(toHoleScores(scores, holes, 'juniors')[0].par).toBe(3);
  });

  it('gives par 0 to a hole the course has no row for, so it can never be a birdie', () => {
    const [h] = toHoleScores([{ hole_number: 9, strokes: 1 }], holes, null);
    expect(h).toEqual({ holeNumber: 9, strokes: 1, par: 0 });
    expect(countRoundAchievements([h]).birdie).toBe(0);
  });
});
