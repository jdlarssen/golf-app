// Type C: the page is read again when the strokes in this browser's queue have been
// sent (#3199). What waits is Type A in `components/sync/queueLockStore.test.ts`.
import { beforeEach, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

const { refresh, gate } = vi.hoisted(() => ({ refresh: vi.fn(), gate: { state: 'unread' } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/components/sync/QueueGatedSubmitButton', () => ({ useQueueLockGate: () => gate }));

import { RefreshWhenSent } from './RefreshWhenSent';

function through(...states: string[]) {
  gate.state = 'unread';
  const { rerender } = render(<RefreshWhenSent gameId="g1" />);
  for (const state of states) {
    gate.state = state;
    rerender(<RefreshWhenSent gameId="g1" />);
  }
}

beforeEach(() => refresh.mockClear());

it('reads the page again once, when the strokes that waited are sent', () => {
  through('waiting', 'clear', 'clear');
  expect(refresh).toHaveBeenCalledTimes(1);
});

it('also when the queue could not be read for a moment in between', () => {
  through('waiting', 'unread', 'clear');
  expect(refresh).toHaveBeenCalledTimes(1);
});

it('does nothing when no stroke waited', () => {
  through('clear');
  expect(refresh).not.toHaveBeenCalled();
});
