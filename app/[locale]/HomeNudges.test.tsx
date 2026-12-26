import { Activity, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

// Type C: the cards on Home after a trip to another page. Next keeps Home
// alive, hidden, so a new visit is a hide and a show, not a new mount.
const server = vi.hoisted(() => ({
  aiConsent: 'yes' as string | null,
  kavalkade: null as 'teaser' | 'link' | null,
  update: null as { id: string; title: string } | null,
}));
const device = vi.hoisted(() => ({ standalone: false, push: 'off' }));

vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => {
    const query: Record<string, unknown> = {
      maybeSingle: async () => ({
        data: server.update && {
          id: server.update.id,
          payload: { source_id: 's', title: server.update.title, body: '' },
          created_at: '',
        },
      }),
    };
    for (const step of ['from', 'select', 'eq', 'is', 'order', 'limit']) query[step] = () => query;
    return query;
  },
}));
vi.mock('@/lib/auth/passkeyEnrollAccess', () => ({ getPasskeyEnrollAccess: async () => false }));
vi.mock('@/lib/ai/consent', () => ({ readOwnAiConsent: async () => server.aiConsent }));
vi.mock('@/lib/kavalkade/hasKavalkadeRound', () => ({ hasFinishedRoundInKavalkadeYear: async () => true }));
vi.mock('@/lib/kavalkade/release', () => ({ KAVALKADE_YEAR: 2026, kavalkadeHomeSlot: () => server.kavalkade }));
vi.mock('@/app/[locale]/profile/actions', () => ({ setAiConsent: async () => ({ ok: true }) }));
const markOneAsRead = vi.hoisted(() => vi.fn(async (_id: string) => ({ ok: true })));
vi.mock('@/app/[locale]/innboks/actions', () => ({ markOneAsRead }));
vi.mock('@/app/[locale]/profile/pushActions', () => ({ savePushSubscription: vi.fn() }));
vi.mock('@/app/[locale]/profile/apnsActions', () => ({ registerApnsToken: vi.fn() }));
vi.mock('@/lib/pwa/detect', async (original) => ({
  ...(await original<typeof import('@/lib/pwa/detect')>()),
  isStandalone: () => device.standalone,
  isIos: () => true,
}));
vi.mock('@/lib/pwa/push', async (original) => ({
  ...(await original<typeof import('@/lib/pwa/push')>()),
  getPushState: async () => device.push,
  enablePush: async () => (device.push = 'on'),
}));

import { HomeNudges } from './HomeNudges';

const home = (mode: 'visible' | 'hidden', children: ReactNode) => <Activity mode={mode}>{children}</Activity>;

/** Home, with the steps a player takes on it. The server is asked on each `open` and `answer`. */
async function openHome() {
  let cards = await HomeNudges({ userId: 'kari' });
  const view = render(home('visible', cards));
  const show = async (mode: 'visible' | 'hidden') => act(async () => view.rerender(home(mode, cards)));
  await show('visible');
  return {
    leave: () => show('hidden'),
    /** The browser's «back»: Next shows the cards it has, without asking the server. */
    goBack: () => show('visible'),
    async comeBack() {
      cards = await HomeNudges({ userId: 'kari' });
      await show('visible');
    },
  };
}
const click = (el: HTMLElement) => act(async () => fireEvent.click(el));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('torny-install-banner-dismissed', '1');
  Object.assign(server, { aiConsent: 'yes', kavalkade: null, update: null });
  Object.assign(device, { standalone: false, push: 'off' });
});

describe('Home cards on a new visit', () => {
  it('the next card in the queue comes after the AI question is answered', async () => {
    Object.assign(server, { aiConsent: null, kavalkade: 'link' });
    const page = await openHome();
    await click(screen.getByTestId('ai-consent-home-yes'));
    server.aiConsent = 'yes';
    // The answer brings a fresh Home with it, and no new card in the same visit.
    await page.comeBack();
    expect(screen.queryByTestId('kavalkade-home-nudge')).toBeNull();
    await page.leave();
    await page.comeBack();
    expect(screen.getByTestId('kavalkade-home-nudge')).toBeInTheDocument();
  });

  it('news that came while the player was away is shown, also after one was closed', async () => {
    const page = await openHome();
    await page.leave();
    server.update = { id: 'a', title: 'Nyhet A' };
    await page.comeBack();
    expect(screen.getByText('Nyhet A')).toBeInTheDocument();
    await click(screen.getByRole('button'));
    expect(screen.queryByText('Nyhet A')).toBeNull();
    await page.leave();
    server.update = { id: 'b', title: 'Nyhet B' };
    await page.comeBack();
    expect(screen.getByText('Nyhet B')).toBeInTheDocument();
  });

  it('news that was closed stays closed on the browser’s way back, and comes back if it was not saved', async () => {
    server.update = { id: 'c', title: 'Nyhet C' };
    const page = await openHome();
    await click(screen.getByRole('button'));
    await page.leave();
    await page.goBack();
    expect(screen.queryByText('Nyhet C')).toBeNull();
    await page.leave();

    server.update = { id: 'd', title: 'Nyhet D' };
    markOneAsRead.mockResolvedValueOnce({ ok: false });
    await page.comeBack();
    await click(screen.getByRole('button'));
    expect(screen.getByText('Nyhet D')).toBeInTheDocument();
    await page.leave();
    await page.goBack();
    expect(screen.getByText('Nyhet D')).toBeInTheDocument();
  });

  it('the push card is gone when notifications were turned on elsewhere', async () => {
    device.standalone = true;
    const page = await openHome();
    expect(screen.getByText('Få beskjed med en gang')).toBeInTheDocument();
    await page.leave();
    device.push = 'on';
    await page.comeBack();
    expect(screen.queryByText('Få beskjed med en gang')).toBeNull();
  });

  it('the receipt after turning them on is shown once', async () => {
    device.standalone = true;
    const page = await openHome();
    await click(screen.getByRole('button', { name: 'Slå på varsler' }));
    expect(screen.getByRole('status')).toBeInTheDocument();
    await page.leave();
    await page.comeBack();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('counts each visit', async () => {
    const page = await openHome();
    await page.leave();
    await page.comeBack();
    expect(localStorage.getItem('torny-home-visits')).toBe('2');
  });
});
