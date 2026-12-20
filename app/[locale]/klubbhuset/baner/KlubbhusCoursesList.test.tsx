import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { KlubbhusCourses } from '@/lib/courses/klubbhusCourses';
import { KlubbhusCoursesList } from './KlubbhusCoursesList';

// Type C render test for the Baner list in Klubbhuset (#2495): the two groups,
// «Rett banen» inside the row's one link, the search swapping the groups for
// matches and back, and the error box with the doors still there. Asserts on
// data-testid/role/href only, never on Norwegian copy. Which rounds and
// courses land in which group is Type A (`lib/courses/klubbhusCourses.test.ts`).

const BYNESET = {
  courseId: 'a',
  name: 'Byneset North',
  slug: 'byneset',
  holeCount: 18,
  par: 72,
  href: '/baner/byneset?kilde=baner',
};
const OPPDAL = {
  courseId: 'b',
  name: 'Oppdal Golfklubb',
  slug: 'oppdal',
  holeCount: 18,
  par: 72,
  href: '/baner/oppdal/rett?next=%2Fklubbhuset%2Fbaner',
};
const STIKLESTAD = {
  courseId: 'c',
  name: 'Stiklestad Golfbane',
  slug: 'stiklestad',
  holeCount: 9,
  par: 35,
  href: '/baner/stiklestad?kilde=baner',
};

const COURSES: KlubbhusCourses = {
  played: [{ ...BYNESET, roundsThisYear: 6, lastPlayedAt: '2026-11-01T08:00:00Z' }],
  own: [{ ...OPPDAL, createdAt: '2026-09-12T10:00:00Z' }],
  all: [BYNESET, OPPDAL, STIKLESTAD],
};

const rowIds = (testId: string) =>
  screen.queryAllByTestId(testId).map((a) => a.getAttribute('data-course-id'));

describe('KlubbhusCoursesList (#2495)', () => {
  it('shows the groups, swaps them for matches while you search, and shows an error box on a failed read', () => {
    const { rerender } = render(<KlubbhusCoursesList courses={COURSES} />);

    expect(rowIds('klubbhus-course-played-row')).toEqual(['a']);
    expect(screen.getByTestId('klubbhus-course-played-row')).toHaveAttribute('href', BYNESET.href);
    // «Rett banen» is part of the row's one link, not a second one.
    const own = screen.getByTestId('klubbhus-courses-own');
    expect(within(own).getAllByRole('link')).toHaveLength(1);
    expect(screen.getByTestId('klubbhus-course-own-row')).toHaveAttribute('href', OPPDAL.href);
    expect(screen.getByTestId('klubbhus-course-own-row').querySelector('svg')).toBeNull();
    expect(screen.getByTestId('klubbhus-course-hit-count')).toBeEmptyDOMElement();

    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'GOLF' } });
    expect(screen.queryByTestId('klubbhus-courses-played')).toBeNull();
    expect(screen.queryByTestId('klubbhus-courses-own')).toBeNull();
    expect(rowIds('klubbhus-course-hits-row')).toEqual(['b', 'c']);
    expect(screen.getByTestId('klubbhus-course-hit-count')).not.toBeEmptyDOMElement();

    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(rowIds('klubbhus-course-hits-row')).toEqual([]);
    expect(screen.getByTestId('klubbhus-courses-hits-empty')).toBeInTheDocument();

    fireEvent.change(search, { target: { value: '' } });
    expect(screen.getByTestId('klubbhus-courses-played')).toBeInTheDocument();
    expect(screen.getByTestId('klubbhus-courses-own')).toBeInTheDocument();
    expect(screen.queryByTestId('klubbhus-courses-hits')).toBeNull();

    expect(screen.getByTestId('klubbhus-courses-all')).toHaveAttribute('href', '/baner');
    expect(screen.getByTestId('klubbhus-course-add')).toHaveAttribute('href', '/opprett-bane?kilde=baner');

    // A failed read (#2490): the error box, no groups, the search and the doors.
    rerender(<KlubbhusCoursesList courses={null} />);
    expect(screen.getByTestId('klubbhus-courses-error')).toBeInTheDocument();
    expect(screen.queryByTestId('klubbhus-courses-played')).toBeNull();
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
    expect(screen.getByTestId('klubbhus-course-add')).toBeInTheDocument();
  });
});
