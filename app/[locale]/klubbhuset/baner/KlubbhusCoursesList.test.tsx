import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { KlubbhusCoursesList, type CourseListLabels, type CourseListRows } from './KlubbhusCoursesList';

// Type C render test for the Baner list in Klubbhuset (#2495): the two groups,
// «Rett banen» inside the row's one link, the search swapping the groups for
// matches and back, and the error box with the doors still there. Asserts on
// data-testid/role/href only, never on copy; the labels are placeholders. Which
// rounds and courses land in which group is Type A
// (`lib/courses/klubbhusCourses.test.ts`).

const BYNESET = { courseId: 'a', name: 'Byneset North', href: '/baner/byneset?kilde=baner', line: 'a-line' };
const OPPDAL = {
  courseId: 'b',
  name: 'Oppdal Golfklubb',
  href: '/baner/oppdal/rett?next=%2Fklubbhuset%2Fbaner',
  line: 'b-line',
};
const STIKLESTAD = { courseId: 'c', name: 'Stiklestad Golfbane', href: '/baner/stiklestad?kilde=baner', line: 'c-line' };

const ROWS: CourseListRows = { played: [BYNESET], own: [OPPDAL], all: [BYNESET, OPPDAL, STIKLESTAD] };

const LABELS: CourseListLabels = {
  searchLabel: 'search-label',
  searchPlaceholder: 'search-placeholder',
  playedLabel: 'played-label',
  ownLabel: 'own-label',
  hitsLabel: 'hits-label',
  playedEmpty: 'played-empty',
  ownEmpty: 'own-empty',
  noMatch: 'no-match',
  fix: 'fix',
  seeAll: 'see-all',
  add: 'add',
};

const rowIds = (testId: string) =>
  screen.queryAllByTestId(testId).map((a) => a.getAttribute('data-course-id'));

describe('KlubbhusCoursesList (#2495)', () => {
  it('shows the groups, swaps them for matches while you search, and shows an error box on a failed read', () => {
    const { rerender } = render(<KlubbhusCoursesList rows={ROWS} labels={LABELS} />);

    expect(rowIds('klubbhus-course-played-row')).toEqual(['a']);
    expect(screen.getByTestId('klubbhus-course-played-row')).toHaveAttribute('href', BYNESET.href);
    // «Rett banen» is part of the row's one link, not a second one.
    const own = screen.getByTestId('klubbhus-courses-own');
    expect(within(own).getAllByRole('link')).toHaveLength(1);
    expect(screen.getByTestId('klubbhus-course-own-row')).toHaveAttribute('href', OPPDAL.href);
    // «Rett banen» takes the place of the row's «›».
    expect(screen.getByTestId('klubbhus-course-played-row').querySelector('[aria-hidden]')).not.toBeNull();
    expect(screen.getByTestId('klubbhus-course-own-row').querySelector('[aria-hidden]')).toBeNull();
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
    rerender(<KlubbhusCoursesList rows={null} labels={LABELS} />);
    expect(screen.getByTestId('klubbhus-courses-error')).toBeInTheDocument();
    expect(screen.queryByTestId('klubbhus-courses-played')).toBeNull();
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
    expect(screen.getByTestId('klubbhus-course-add')).toBeInTheDocument();
  });
});
