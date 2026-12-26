import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { strokeFetches } from './strokeFetches';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

// The waiting itself is tested through the two listeners that use it.
it('a clock set back on the phone does not stretch the 15 seconds', () => {
  const refresh = vi.fn();
  const { onStroke } = strokeFetches(refresh);
  onStroke();
  vi.advanceTimersByTime(300);
  vi.setSystemTime(Date.now() - 10 * 60_000);
  onStroke();
  vi.advanceTimersByTime(15_000);
  expect(refresh).toHaveBeenCalledTimes(2);
});
