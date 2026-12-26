// Type C: the notice about a choice that was not saved on another hole. The
// list itself is tested in lib/choices/unsavedChoices.test.ts.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearUnsavedChoices, startChoiceSave } from '@/lib/choices/unsavedChoices';

const path = vi.hoisted(() => ({ current: '/games/g1/holes/8' }));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => path.current,
  Link: ({ href, children, ...rest }: React.ComponentProps<'a'>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { UnsavedChoiceNotice } from './UnsavedChoiceNotice';

beforeEach(() => {
  clearUnsavedChoices();
  path.current = '/games/g1/holes/8';
});

const start = (holeNumber: number, key = 'bingoUserId', what = 'Bingo til Nina', gameId = 'g1') =>
  startChoiceSave({ gameId, holeNumber, keys: [key], what });

describe('UnsavedChoiceNotice', () => {
  it('hole 7, the save is running, the player goes on to hole 8, and it fails: a notice about hole 7', () => {
    const save = start(7);
    render(<UnsavedChoiceNotice gameId="g1" />);
    expect(screen.queryByRole('alert')).toBeNull();
    act(() => save.failed('nett'));
    expect(screen.getByRole('alert')).toHaveTextContent('Hull 7: Bingo til Nina ble ikke lagret.');
    expect(screen.getByRole('link', { name: 'Gå til hull 7' })).toHaveAttribute('href', '/games/g1/holes/7');
    // Saved later: the notice goes away on its own.
    act(() => start(7).saved());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('is silent about the hole on the screen, also under a language prefix, and about other rounds', () => {
    start(8).failed('nett');
    start(3, 'wolf', 'Wolf-valget', 'g2').failed('nett');
    const { rerender } = render(<UnsavedChoiceNotice gameId="g1" />);
    expect(screen.queryByRole('alert')).toBeNull();
    path.current = '/games/g1/scorecard';
    rerender(<UnsavedChoiceNotice gameId="g1" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Hull 8');
    expect(screen.queryByText(/Hull 3/)).toBeNull();
  });

  it('«Lukk» removes the notice for that hole only', () => {
    start(6).failed('nett');
    start(7, 'gir:a', 'GIR').failed('nett');
    render(<UnsavedChoiceNotice gameId="g1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Lukk varselet om hull 6' }));
    expect(screen.queryByText(/Hull 6/)).toBeNull();
    expect(screen.getByText('Hull 7: GIR ble ikke lagret.')).toBeInTheDocument();
  });
});
