import { Activity } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MonthlyDigestToggle } from './MonthlyDigestToggle';
import { toggleProductUpdates } from './actions';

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

  // The save answers with the new page («on»), so the «off» from the mail is news.
  it('turned on here and off again in the mail: the switch is off', async () => {
    vi.mocked(toggleProductUpdates).mockResolvedValue({ ok: true });
    const { rerender } = render(<MonthlyDigestToggle initialOptIn={false} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('switch'));
    });
    rerender(<MonthlyDigestToggle initialOptIn />);
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
    rerender(<MonthlyDigestToggle initialOptIn={false} />);
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  });

  it('a second press while the first is being saved does nothing', async () => {
    vi.mocked(toggleProductUpdates).mockClear();
    let answer: (result: { ok: true }) => void = () => {};
    vi.mocked(toggleProductUpdates).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<MonthlyDigestToggle initialOptIn={false} />);
    const toggle = screen.getByRole('switch');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(toggleProductUpdates).toHaveBeenCalledTimes(1);
    await act(async () => answer({ ok: true }));
    expect(toggle).not.toHaveAttribute('aria-disabled');
  });
});
