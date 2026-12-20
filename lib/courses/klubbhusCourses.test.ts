// Vercel runs UTC (#648): the Oslo year must not depend on the host's zone.
process.env.TZ = 'UTC';

import { describe, expect, it } from 'vitest';
import {
  filterCourses,
  foldKlubbhusCourses,
  type KlubbhusCourseRow,
  type KlubbhusPlayedRow,
} from './klubbhusCourses';

// Type A: the Baner list in Klubbhuset (#2495). Which rounds count as played,
// how many fall in this Oslo year, which courses are yours, where a row leads.

const ME = 'user-me';
const OTHER = 'user-other';
const TODAY = '2026-12-20';

/** 18 holes, par 4 each (72) unless overridden. */
function holes(count = 18, par = 4) {
  return Array.from({ length: count }, (_, i) => ({ hole_number: i + 1, par_mens: par }));
}

function course(over: Partial<KlubbhusCourseRow> & { id: string }): KlubbhusCourseRow {
  return {
    name: `Bane ${over.id}`,
    slug: over.id,
    created_by: OTHER,
    created_at: '2026-01-01T10:00:00Z',
    nine_holes: false,
    course_holes: holes(),
    ...over,
  };
}

function round(
  id: string,
  courseId: string | null,
  over: Partial<KlubbhusPlayedRow['games']> & { withdrawn_at?: string | null } = {},
): KlubbhusPlayedRow {
  const { withdrawn_at = null, ...game } = over;
  return {
    withdrawn_at,
    games: {
      id,
      course_id: courseId,
      status: 'finished',
      scheduled_tee_off_at: '2026-06-01T08:00:00Z',
      ended_at: '2026-06-01T13:00:00Z',
      source_game_id: null,
      ...game,
    },
  };
}

const fold = (
  courses: KlubbhusCourseRow[],
  playedRows: KlubbhusPlayedRow[],
  publicSlugs: string[] = [],
  today = TODAY,
) => foldKlubbhusCourses({ courses, playedRows, userId: ME, today, publicSlugs });

describe('foldKlubbhusCourses — which rounds count as played', () => {
  it('is empty with no courses and no rounds', () => {
    expect(fold([], [])).toEqual({ played: [], own: [], all: [] });
  });

  it.each<[string, KlubbhusPlayedRow]>([
    ['a draft', round('g1', 'a', { status: 'draft' })],
    ['a scheduled round', round('g1', 'a', { status: 'scheduled' })],
    ['a round in progress', round('g1', 'a', { status: 'active' })],
    ['a round you withdrew from', round('g1', 'a', { withdrawn_at: '2026-06-01T09:00:00Z' })],
    ['a derived round (#1449)', round('g1', 'a', { source_game_id: 'g0' })],
    ['a round without a course', round('g1', null)],
    ['a round on a course you cannot read', round('g1', 'gone')],
  ])('%s gives no row', (_label, row) => {
    expect(fold([course({ id: 'a' })], [row]).played).toEqual([]);
  });

  it('counts a finished round you played', () => {
    const { played } = fold([course({ id: 'a', name: 'Oppdal' })], [round('g1', 'a')]);
    expect(played).toEqual([
      {
        courseId: 'a',
        name: 'Oppdal',
        slug: 'a',
        holeCount: 18,
        par: 72,
        roundsThisYear: 1,
        lastPlayedAt: '2026-06-01T08:00:00Z',
        href: '/baner/a/rett?next=%2Fklubbhuset%2Fbaner',
      },
    ]);
  });

  it('counts the same game once', () => {
    const { played } = fold([course({ id: 'a' })], [round('g1', 'a'), round('g1', 'a')]);
    expect(played[0].roundsThisYear).toBe(1);
  });
});

describe('foldKlubbhusCourses — rounds this year and order', () => {
  it('counts only this Oslo year and sorts by the last round, newest first', () => {
    const { played } = fold(
      [course({ id: 'a' }), course({ id: 'b' })],
      [
        round('g1', 'a', { scheduled_tee_off_at: '2026-05-01T08:00:00Z' }),
        round('g2', 'a', { scheduled_tee_off_at: '2026-04-01T08:00:00Z' }),
        round('g3', 'a', { scheduled_tee_off_at: '2025-09-12T08:00:00Z' }),
        round('g4', 'b', { scheduled_tee_off_at: '2026-11-01T08:00:00Z' }),
      ],
    );
    expect(played.map((p) => [p.courseId, p.roundsThisYear, p.lastPlayedAt])).toEqual([
      ['b', 1, '2026-11-01T08:00:00Z'],
      ['a', 2, '2026-05-01T08:00:00Z'],
    ]);
  });

  it('keeps a course with no round this year, with the date of the last one', () => {
    const { played } = fold(
      [course({ id: 'a' })],
      [round('g1', 'a', { scheduled_tee_off_at: '2025-09-12T08:00:00Z' })],
    );
    expect(played.map((p) => [p.roundsThisYear, p.lastPlayedAt])).toEqual([
      [0, '2025-09-12T08:00:00Z'],
    ]);
  });

  it('dates a round without a tee time by when it ended', () => {
    const { played } = fold(
      [course({ id: 'a' })],
      [round('g1', 'a', { scheduled_tee_off_at: null, ended_at: '2026-03-03T15:00:00Z' })],
    );
    expect(played[0].lastPlayedAt).toBe('2026-03-03T15:00:00Z');
  });

  it.each<[string, string, number]>([
    // 23:30 UTC on 31.12 is 00:30 on 1 January in Oslo.
    ['New Year in Oslo counts in the new year', '2027-01-05', 1],
    ['and not in the old one', '2026-12-31', 0],
  ])('%s', (_label, today, expected) => {
    const { played } = fold(
      [course({ id: 'a' })],
      [round('g1', 'a', { scheduled_tee_off_at: '2026-12-31T23:30:00Z' })],
      [],
      today,
    );
    expect(played[0].roundsThisYear).toBe(expected);
  });

  it('puts an undated round last and breaks a tie on the name', () => {
    const { played } = fold(
      [course({ id: 'a', name: 'Ørland' }), course({ id: 'b', name: 'Byneset' }), course({ id: 'c', name: 'Askim' })],
      [
        round('g1', 'a', { scheduled_tee_off_at: null, ended_at: null }),
        round('g2', 'b', { scheduled_tee_off_at: '2026-06-01T08:00:00Z' }),
        round('g3', 'c', { scheduled_tee_off_at: '2026-06-01T08:00:00Z' }),
      ],
    );
    expect(played.map((p) => [p.name, p.roundsThisYear, p.lastPlayedAt])).toEqual([
      ['Askim', 1, '2026-06-01T08:00:00Z'],
      ['Byneset', 1, '2026-06-01T08:00:00Z'],
      ['Ørland', 0, null],
    ]);
  });
});

describe('foldKlubbhusCourses — your courses, holes and par', () => {
  it('lists the courses you added, newest first, also when you played them', () => {
    const { played, own } = fold(
      [
        course({ id: 'a', created_by: ME, created_at: '2026-09-12T10:00:00Z' }),
        course({ id: 'b', created_by: ME, created_at: '2026-10-01T10:00:00Z' }),
        course({ id: 'c', created_by: OTHER }),
        course({ id: 'd', created_by: null }),
      ],
      [round('g1', 'a')],
    );
    expect(own.map((o) => [o.courseId, o.createdAt])).toEqual([
      ['b', '2026-10-01T10:00:00Z'],
      ['a', '2026-09-12T10:00:00Z'],
    ]);
    expect(played.map((p) => p.courseId)).toEqual(['a']);
  });

  it.each<[string, Partial<KlubbhusCourseRow>, number, number]>([
    ['18 holes', { course_holes: holes(18, 4) }, 18, 72],
    // #2484: a 9-hole course is stored as 18 rows; 10–18 are the second round.
    ['a 9-hole course', { nine_holes: true, course_holes: holes(18, 4) }, 9, 36],
    ['a course without holes', { course_holes: [] }, 0, 0],
    ['holes the read left out', { course_holes: null }, 0, 0],
  ])('%s → %i holes, par %i', (_label, over, holeCount, par) => {
    const { all } = fold([course({ id: 'a', ...over })], []);
    expect([all[0].holeCount, all[0].par]).toEqual([holeCount, par]);
  });
});

describe('foldKlubbhusCourses — where a row leads', () => {
  it('opens the course page for a public course, else «Rett banen», on every row', () => {
    const { all, played, own } = fold(
      [
        course({ id: 'pub', slug: 'stiklestad-golfbane', created_by: ME }),
        course({ id: 'priv', slug: 'oppdal' }),
      ],
      [round('g1', 'pub'), round('g2', 'priv')],
      ['stiklestad-golfbane'],
    );
    const hrefOf = (rows: { courseId: string; href: string }[], id: string) =>
      rows.find((r) => r.courseId === id)?.href;
    expect(hrefOf(all, 'pub')).toBe('/baner/stiklestad-golfbane?kilde=baner');
    expect(hrefOf(played, 'pub')).toBe('/baner/stiklestad-golfbane?kilde=baner');
    expect(hrefOf(all, 'priv')).toBe('/baner/oppdal/rett?next=%2Fklubbhuset%2Fbaner');
    // A course you added leads where every row does (owner's answer 20.12:
    // «Rett banen» stands inside the course, not on the row).
    expect(hrefOf(own, 'pub')).toBe('/baner/stiklestad-golfbane?kilde=baner');
  });

  it('encodes a slug that needs it', () => {
    const { all } = fold([course({ id: 'a', slug: 'bø gk' })], []);
    expect(all[0].href).toBe('/baner/b%C3%B8%20gk/rett?next=%2Fklubbhuset%2Fbaner');
  });

  it('sorts all courses by name, Norwegian order', () => {
    const { all } = fold(
      [course({ id: 'a', name: 'Ålesund' }), course({ id: 'b', name: 'Oslo' }), course({ id: 'c', name: 'Ørland' })],
      [],
    );
    expect(all.map((c) => c.name)).toEqual(['Oslo', 'Ørland', 'Ålesund']);
  });
});

describe('filterCourses', () => {
  const ALL = [{ name: 'Stiklestad Golfbane' }, { name: 'Oppdal Golfklubb' }, { name: 'Byneset North' }];

  it.each<[string, string[]]>([
    ['styk', []],
    ['stik', ['Stiklestad Golfbane']],
    ['  GOLF ', ['Stiklestad Golfbane', 'Oppdal Golfklubb']],
    ['zzz', []],
    ['', []],
    ['   ', []],
  ])('%o → %o', (query, expected) => {
    expect(filterCourses(ALL, query).map((c) => c.name)).toEqual(expected);
  });
});
