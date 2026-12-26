import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CourseHead } from './CourseHead';

// #3198: the app's ticket names the nine in every state, so every course card on
// the game page does too.

const game = (hole_from: number, hole_to: number, nine_holes = false) => ({
  hole_from,
  hole_to,
  courses: { name: 'Byneset North', nine_holes },
});

describe('CourseHead', () => {
  it.each([
    ['the front nine', game(1, 9), 'Første ni'],
    ['the back nine', game(10, 18), 'Siste ni'],
    ['a nine-hole course played once', game(1, 9, true), '9 hull'],
  ])('%s', (_name, round, expected) => {
    render(<CourseHead game={round} />);
    expect(screen.getByText('Byneset North')).toBeInTheDocument();
    expect(screen.getByTestId('course-holes')).toHaveTextContent(expected);
  });

  it('all 18 holes: said only next to the tee figures', () => {
    const { rerender } = render(<CourseHead game={game(1, 18)} />);
    expect(screen.queryByTestId('course-holes')).toBeNull();
    rerender(<CourseHead game={game(1, 18)} figures=" · Par 72" />);
    expect(screen.getByTestId('course-holes')).toHaveTextContent('18 hull · Par 72');
  });

  // The page is an async server component with no render rig. The course label has
  // one home, so a card that builds its own head shows up here.
  it.each([
    ['page.tsx', 3],
    ['OrganiserGameView.tsx', 1],
  ])('every course card in %s uses it', (file, cards) => {
    const source = readFileSync(join(__dirname, file), 'utf8');
    expect(source.match(/<CourseHead\b/g) ?? []).toHaveLength(cards);
    expect(source).not.toContain("t('courseLabel')");
  });
});
