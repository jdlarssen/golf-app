import { Activity } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useSyncPulse } from './holeScreenState';

function Probe() {
  const { syncing, pulse } = useSyncPulse('no');
  return <button onClick={pulse}>{syncing ? 'syncing' : 'idle'}</button>;
}
const page = (mode: 'visible' | 'hidden') => (
  <Activity mode={mode}>
    <Probe />
  </Activity>
);

afterEach(() => vi.useRealTimers());

it('«Sender…» does not stay when the player leaves the hole at once', () => {
  vi.useFakeTimers();
  const { rerender } = render(page('visible'));
  fireEvent.click(screen.getByRole('button'));
  expect(screen.getByRole('button')).toHaveTextContent('syncing');
  rerender(page('hidden'));
  rerender(page('visible'));
  act(() => vi.advanceTimersByTime(5_000));
  expect(screen.getByRole('button')).toHaveTextContent('idle');
});
