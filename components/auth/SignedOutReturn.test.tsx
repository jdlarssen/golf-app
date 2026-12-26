import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SignedOutReturn } from './SignedOutReturn';

// Type C: a signed-in page that is shown again after the logout leads to the login.
const replace = vi.fn();
let arrivedBy: string;

beforeEach(() => {
  replace.mockClear();
  arrivedBy = 'navigate';
  vi.stubGlobal('location', { ...window.location, replace });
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

it('frozen by the browser and shown again after the logout: the login', async () => {
  render(<SignedOutReturn />);
  logOut();
  await shown(true);
  expect(replace.mock.calls).toEqual([['/login']]);
});

it('taken from the browser’s cache by the back button after the logout: the login', () => {
  logOut();
  arrivedBy = 'back_forward';
  render(<SignedOutReturn />);
  expect(replace.mock.calls).toEqual([['/login']]);
});

it.each([
  ['with network', true],
  ['without network', false],
])('still logged in, %s: the page stands, both ways', async (_name, online) => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  arrivedBy = 'back_forward';
  render(<SignedOutReturn />);
  await shown(true);
  expect(replace).not.toHaveBeenCalled();
});
