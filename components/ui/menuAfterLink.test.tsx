import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GlobalSyncBannerGate } from '@/components/sync/GlobalSyncBannerGate';
import { BottomNavGate } from './BottomNavGate';

/**
 * Type C (#3192): an open page comes from the server without a user, and Next
 * keeps the root layout on the way into Tørny. The menu, the sync banner and
 * `SignedOutReturn` then ask the browser who is logged in, once per address.
 */
let pathname: string;
let serverUser: string | null;
const deviceUser = vi.fn<() => Promise<string | null>>();
const counted = vi.fn();
const replace = vi.fn();

vi.mock('@/i18n/navigation', () => ({ usePathname: () => pathname }));
vi.mock('next/navigation', () => ({ usePathname: () => pathname, useRouter: () => ({ prefetch: () => {} }) }));
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => serverUser }));
vi.mock('@/lib/sync/currentUser', () => ({ currentDeviceUserId: () => deviceUser() }));
vi.mock('@/hooks/useUnreadNotificationsCount', () => ({
  useUnreadNotificationsCount: (id: string) => {
    counted(id);
    return { count: 0, loading: false };
  },
}));
const SyncBanner = () => <p data-testid="sync-banner" />;
const loadBanner = vi.fn<() => Promise<typeof SyncBanner>>();
vi.mock('@/components/sync/GlobalSyncBanner', () => ({ GlobalSyncBanner: () => <SyncBanner /> }));
vi.mock('@/components/sync/loadGlobalSyncBanner', () => ({ loadGlobalSyncBanner: () => loadBanner() }));

const logIn = () => void (document.cookie = 'sb-test-auth-token=x; path=/');
const logOut = () => void (document.cookie = 'sb-test-auth-token=; path=/; max-age=0');

/** The layout as the server sent it, and a way to go on without a reload. */
async function open(path: string) {
  pathname = path;
  const layout = async () => (
    <>
      {await GlobalSyncBannerGate()}
      {await BottomNavGate()}
    </>
  );
  const view = render(await layout());
  const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 30))));
  await settle();
  return {
    goTo: async (next: string) => {
      pathname = next;
      view.rerender(await layout());
      await settle();
    },
  };
}
const shown = () => [screen.queryByTestId('bottom-nav') !== null, screen.queryByTestId('sync-banner') !== null];

beforeEach(() => {
  serverUser = null;
  deviceUser.mockReset().mockResolvedValue('kari');
  loadBanner.mockReset().mockResolvedValue(SyncBanner);
  counted.mockClear();
  replace.mockClear();
  vi.stubGlobal('location', { ...window.location, replace });
  logIn();
});
afterEach(() => {
  cleanup();
  logOut();
  vi.unstubAllGlobals();
});

describe('from an open page into Tørny', () => {
  it('the menu and the sync banner come, from one answer', async () => {
    const { goTo } = await open('/signup/abc12345');
    expect(shown()).toEqual([false, false]);
    expect(deviceUser).not.toHaveBeenCalled();
    await goTo('/');
    expect(shown()).toEqual([true, true]);
    expect(deviceUser).toHaveBeenCalledTimes(1);
    expect(counted).toHaveBeenLastCalledWith('kari');
  });

  it('`SignedOutReturn` comes with them: shown again after the logout, the login', async () => {
    const { goTo } = await open('/signup/abc12345');
    await goTo('/');
    logOut();
    act(() => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })));
    expect(replace.mock.calls).toEqual([['/login']]);
  });

  it('a visitor who is not logged in: nothing is asked', async () => {
    logOut();
    const { goTo } = await open('/baner/abc');
    await goTo('/baner/def');
    await goTo('/demo');
    expect(deviceUser).not.toHaveBeenCalled();
    expect(loadBanner).not.toHaveBeenCalled();
    expect(shown()).toEqual([false, false]);
  });

  it('a login that cannot be read gives no menu, and is asked about once per address', async () => {
    deviceUser.mockResolvedValue(null);
    const { goTo } = await open('/signup/abc12345');
    await goTo('/');
    await goTo('/');
    expect(shown()).toEqual([false, false]);
    expect(deviceUser).toHaveBeenCalledTimes(1);
    deviceUser.mockResolvedValue('kari');
    await goTo('/innboks');
    expect(shown()).toEqual([true, true]);
  });

  it('a later read that fails does not take the menu away', async () => {
    const { goTo } = await open('/signup/abc12345');
    await goTo('/');
    deviceUser.mockResolvedValue(null);
    await goTo('/innboks');
    expect(shown()).toEqual([true, true]);
  });

  it('after the logout the menu is gone, and the next one to log in gets their own', async () => {
    const { goTo } = await open('/signup/abc12345');
    await goTo('/');
    logOut();
    await goTo('/baner/abc');
    expect(shown()).toEqual([false, false]);
    logIn();
    deviceUser.mockResolvedValue('ola');
    counted.mockClear();
    await goTo('/');
    expect(shown()).toEqual([true, true]);
    expect(counted.mock.calls.flat()).not.toContain('kari');
  });
});

it('without the sync banner’s code the menu is there, and the next address tries again', async () => {
  loadBanner.mockRejectedValueOnce(new Error('no network'));
  const { goTo } = await open('/signup/abc12345');
  await goTo('/');
  expect(shown()).toEqual([true, false]);
  await goTo('/innboks');
  expect(shown()).toEqual([true, true]);
  expect(loadBanner).toHaveBeenCalledTimes(2);
});

it('a page the server knows the user on asks nothing', async () => {
  serverUser = 'kari';
  const { goTo } = await open('/');
  await goTo('/innboks');
  expect(shown()).toEqual([true, true]);
  expect(deviceUser).not.toHaveBeenCalled();
});
