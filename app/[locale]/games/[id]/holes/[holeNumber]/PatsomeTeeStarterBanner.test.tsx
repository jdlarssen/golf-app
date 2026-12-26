import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../../patsomeActions', () => ({ setPatsomeTeeStarter: vi.fn() }));

import { PatsomeTeeHint } from './PatsomeTeeStarterBanner';

describe('PatsomeTeeHint', () => {
  it.each([
    [13, 'Anna'],
    [14, 'Bo'],
  ])('hole %i: %s tees off when Anna is the stored player', (holeNumber, expected) => {
    render(
      <PatsomeTeeHint
        holeNumber={holeNumber}
        teeStarterUserId="anna"
        partners={[
          { userId: 'anna', displayName: 'Anna' },
          { userId: 'bo', displayName: 'Bo' },
        ]}
      />,
    );
    expect(screen.getByText(new RegExp(expected))).toBeInTheDocument();
  });
});
