import { Activity } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MonthlyDigestToggle } from './MonthlyDigestToggle';

vi.mock('./actions', () => ({ toggleProductUpdates: vi.fn() }));

describe('MonthlyDigestToggle', () => {
  it('back to a profile Next kept hidden: the switch shows the choice made in the mail', () => {
    const page = (mode: 'visible' | 'hidden', optIn: boolean) => (
      <Activity mode={mode}>
        <MonthlyDigestToggle initialOptIn={optIn} />
      </Activity>
    );
    const { rerender } = render(page('visible', true));
    rerender(page('hidden', true));
    rerender(page('hidden', false));
    rerender(page('visible', false));
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  });
});
