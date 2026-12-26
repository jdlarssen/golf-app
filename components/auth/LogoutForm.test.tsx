import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/no.json';

/** Type C: «Logg ut» never leaves strokes behind without saying so. The count itself is tested in `lib/sync/localDataCleanup.test.ts`. */

const unsentAfterDrainBrowser = vi.fn<() => Promise<number>>();
const prepareLogoutBrowser = vi.fn(async () => 'kept' as const);
vi.mock('@/lib/sync/localDataCleanup', () => ({
  unsentAfterDrainBrowser: () => unsentAfterDrainBrowser(),
  prepareLogoutBrowser: () => prepareLogoutBrowser(),
}));
vi.mock('@/lib/pwa/push', () => ({ disablePush: vi.fn() }));
vi.mock('@/app/[locale]/profile/pushActions', () => ({ removePushSubscription: vi.fn() }));
vi.mock('@/app/[locale]/profile/apnsActions', () => ({ removeApnsToken: vi.fn() }));

import { LeavablePage } from './leavePageHarness';
import { LogoutForm } from './LogoutForm';

/** What the form would send, per submit. */
const sent: (FormDataEntryValue | null)[] = [];
const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
  sent.push(new FormData(this).get('scope'));
});
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole('button', { name })));

beforeEach(() => {
  vi.clearAllMocks();
  sent.length = 0;
  render(
    <NextIntlClientProvider locale="no" messages={messages}>
      <LeavablePage>
        <LogoutForm label="Logg ut" pendingLabel="Logger ut …" />
      </LeavablePage>
    </NextIntlClientProvider>,
  );
});

describe('LogoutForm', () => {
  it('two strokes are left: says so, and logs out only when the player says yes', async () => {
    unsentAfterDrainBrowser.mockResolvedValue(2);
    await press('Logg ut');
    expect(await screen.findByRole('status')).toHaveTextContent(
      '2 slag er ikke lagret i Tørny. Logger du ut nå, blir de liggende på telefonen til du logger inn igjen, med mindre noen andre logger inn før deg.',
    );
    expect(submit).not.toHaveBeenCalled();
    // The device's push registration belongs to a player who may stay.
    expect(prepareLogoutBrowser).not.toHaveBeenCalled();

    await press('Logg ut likevel');
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(prepareLogoutBrowser).toHaveBeenCalledTimes(1);
  });

  it('«Avbryt» takes the question away, and the next tap counts again', async () => {
    unsentAfterDrainBrowser.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    await press('Logg ut');
    expect(await screen.findByRole('status')).toHaveTextContent('1 slag er ikke lagret i Tørny. Logger du ut nå, blir det liggende');
    await press('Avbryt');
    expect(screen.queryByRole('status')).toBeNull();
    await press('Logg ut');
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
  });

  it('«Logg ut på alle enheter» asks the same question, once', async () => {
    unsentAfterDrainBrowser.mockResolvedValue(2);
    await press('Logg ut på alle enheter');
    expect(await screen.findByRole('status')).toHaveTextContent('2 slag er ikke lagret i Tørny.');
    expect(screen.queryByRole('button', { name: 'Logg ut på alle enheter' })).toBeNull();
    await press('Logg ut likevel');
    await waitFor(() => expect(sent).toEqual(['global']));
    expect(unsentAfterDrainBrowser).toHaveBeenCalledTimes(1);
  });

  it('«Avbryt» after all devices, then «Logg ut»: this device only', async () => {
    unsentAfterDrainBrowser.mockResolvedValueOnce(2).mockResolvedValueOnce(0);
    await press('Logg ut på alle enheter');
    await press('Avbryt');
    await press('Logg ut');
    await waitFor(() => expect(sent).toEqual([null]));
  });

  it('has its scope on the button too, for a page that has not loaded its scripts yet', () => {
    const button = screen.getByRole('button', { name: 'Logg ut på alle enheter' });
    expect([button.getAttribute('type'), button.getAttribute('name'), button.getAttribute('value')]).toEqual([
      'submit',
      'scope',
      'global',
    ]);
  });

  it.each(['Logg ut', 'Logg ut på alle enheter'])('%s without network: says so, and nothing is cleaned up', async (name) => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await press(name);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Du er uten nett og fortsatt logget inn. Koble til og prøv igjen.',
    );
    expect(unsentAfterDrainBrowser).not.toHaveBeenCalled();
    expect(prepareLogoutBrowser).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();

    online.mockRestore();
    unsentAfterDrainBrowser.mockResolvedValue(0);
    await press(name);
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
  });

  it.each([false, true])('the player leaves while the strokes are sent (and returns before the answer: %s): stays logged in', async (returns) => {
    let answer: (left: number) => void = () => {};
    unsentAfterDrainBrowser.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await press('Logg ut');
    await waitFor(() => expect(unsentAfterDrainBrowser).toHaveBeenCalled());
    await act(async () => void fireEvent.click(screen.getByText('Hjem')));
    if (!returns) await act(async () => answer(0));
    await act(async () => void fireEvent.click(screen.getByText('Tilbake')));
    if (returns) await act(async () => answer(0));
    expect(prepareLogoutBrowser).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();

    // The page is as new: the next tap logs out.
    unsentAfterDrainBrowser.mockResolvedValue(0);
    await press('Logg ut');
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
  });

  it('the browser froze the page during a logout and shows it again: the button works', async () => {
    unsentAfterDrainBrowser.mockResolvedValue(0);
    await press('Logg ut');
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: 'Logger ut …' })).toBeDisabled();
    await act(async () => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false })));
    expect(screen.getByRole('button', { name: 'Logger ut …' })).toBeDisabled();
    await act(async () => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })));
    expect(screen.getByRole('button', { name: 'Logg ut' })).toBeEnabled();
  });

  it('the question is gone when the player comes back to the page', async () => {
    unsentAfterDrainBrowser.mockResolvedValue(2);
    await press('Logg ut');
    expect(await screen.findByRole('status')).toBeInTheDocument();
    await act(async () => void fireEvent.click(screen.getByText('Hjem')));
    await act(async () => void fireEvent.click(screen.getByText('Tilbake')));
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('button', { name: 'Logg ut' })).toBeEnabled();
  });

  it('storage that does not answer never stops a logout', async () => {
    unsentAfterDrainBrowser.mockRejectedValue(new Error('storage'));
    await press('Logg ut');
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
  });
});
