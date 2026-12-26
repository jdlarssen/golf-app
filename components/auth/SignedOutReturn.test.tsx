import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SignedOutReturn } from './SignedOutReturn';

// Type C: a page that is shown again after the session ended is loaded anew.
const reload = vi.fn();
let arrivedBy: string;

beforeEach(() => {
  reload.mockClear();
  arrivedBy = 'navigate';
  vi.stubGlobal('location', { ...window.location, reload });
  vi.spyOn(performance, 'getEntriesByType').mockImplementation(() => [{ type: arrivedBy }] as unknown as PerformanceEntryList);
  document.cookie = 'sb-test-auth-token=x; path=/';
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const logOut = () => void (document.cookie = 'sb-test-auth-token=; path=/; max-age=0');
const shown = (persisted: boolean) =>
  act(async () => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted })));

it('frozen by the browser and shown again after the logout: loaded anew', async () => {
  render(<SignedOutReturn />);
  logOut();
  await shown(true);
  expect(reload).toHaveBeenCalledTimes(1);
});

it('taken from the browser’s cache by the back button after the logout: loaded anew', () => {
  logOut();
  arrivedBy = 'back_forward';
  render(<SignedOutReturn />);
  expect(reload).toHaveBeenCalledTimes(1);
});

it('still logged in: the page stands, both ways', async () => {
  arrivedBy = 'back_forward';
  render(<SignedOutReturn />);
  await shown(true);
  expect(reload).not.toHaveBeenCalled();
});

it('loaded anew already: not once more, so it cannot go in a ring', async () => {
  logOut();
  arrivedBy = 'reload';
  render(<SignedOutReturn />);
  await shown(false);
  expect(reload).not.toHaveBeenCalled();
});
