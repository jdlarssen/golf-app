import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { MiniCupLine } from './MiniCupLine';

// Type B (#3199): the right side has two lines, or one that never breaks at the dash.
it('shows the holes of the match whole when that is all there is to say', () => {
  const { rerender } = render(<MiniCupLine line={{ title: 'Finale mot Eva', sub: null, side: ['Hull 1–18'] }} />);
  const side = () => screen.getByTestId('mini-cup-line-side');
  expect(side()).toHaveTextContent(/^Hull 1–18$/);
  expect(screen.getByText('Hull 1–18')).toHaveClass('whitespace-nowrap');
  rerender(<MiniCupLine line={{ title: 'Semifinale mot Eva', sub: null, side: ['Hull 10:', 'finaler'] }} />);
  expect(side()).toHaveTextContent('Hull 10: finaler');
  expect(screen.getByText('Hull 10:')).not.toHaveClass('whitespace-nowrap');
});
