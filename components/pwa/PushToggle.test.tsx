import { Activity } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PushToggle } from './PushToggle';
import type { PushState } from '@/lib/pwa/push';
import type { DevicePlatform } from '@/lib/pwa/detect';

const mocks = vi.hoisted(() => ({
  getPushState: vi.fn<() => Promise<PushState>>(),
  enablePush: vi.fn<() => Promise<PushState>>(),
  disablePush: vi.fn<() => Promise<PushState>>(),
  storePlatform: vi.fn<() => DevicePlatform>(),
}));
vi.mock('@/lib/pwa/push', () => ({
  getPushState: mocks.getPushState,
  enablePush: mocks.enablePush,
  disablePush: mocks.disablePush,
}));
vi.mock('@/lib/pwa/detect', () => ({ storePlatform: mocks.storePlatform }));
vi.mock('@/app/[locale]/profile/pushActions', () => ({
  savePushSubscription: vi.fn(),
  removePushSubscription: vi.fn(),
}));
vi.mock('@/app/[locale]/profile/apnsActions', () => ({
  registerApnsToken: vi.fn(),
  removeApnsToken: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.storePlatform.mockReturnValue('other');
});

describe('PushToggle says where the block sits (#3199)', () => {
  it('a computer: the browser, never the phone', async () => {
    mocks.getPushState.mockResolvedValue('blocked');
    const { container } = render(<PushToggle />);
    expect(await screen.findByText('Varsler er blokkert i nettleseren')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Åpne nettleserens innstillinger for denne siden. I Chrome og Edge trykker du på ikonet til venstre for adressen.',
      'Sett Varsler til Tillat',
      'Last siden på nytt',
    ]);
    expect(container).not.toHaveTextContent(/telefon/i);
  });

  it('a phone: the phone, as before', async () => {
    mocks.storePlatform.mockReturnValue('ios');
    mocks.getPushState.mockResolvedValue('blocked');
    render(<PushToggle />);
    expect(await screen.findByText('Varsler er blokkert i telefonen')).toBeInTheDocument();
    expect(screen.getByText('Åpne Innstillinger på telefonen')).toBeInTheDocument();
  });

  it.each<[DevicePlatform, string]>([
    ['other', 'Nettleseren spør deg om lov én gang.'],
    ['android', 'Telefonen spør deg om lov én gang.'],
  ])('%s: «%s» under the switch that is off', async (platform, note) => {
    mocks.storePlatform.mockReturnValue(platform);
    mocks.getPushState.mockResolvedValue('off');
    render(<PushToggle />);
    expect(await screen.findByText(note)).toBeInTheDocument();
  });
});

describe('PushToggle says so when the change did not go through (#3199)', () => {
  beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}));
  const FAILED = 'Fikk ikke lagret. Prøv igjen.';

  it('turning on: the switch stays off with the reason, and the next try clears it', async () => {
    mocks.getPushState.mockResolvedValue('off');
    mocks.enablePush.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce('on');
    render(<PushToggle />);
    const control = await screen.findByRole('switch');
    fireEvent.click(control);
    expect(await screen.findByText(FAILED)).toHaveAttribute('role', 'status');
    expect(control).not.toBeChecked();
    expect(control).not.toBeDisabled();

    fireEvent.click(control);
    await vi.waitFor(() => expect(control).toBeChecked());
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  // The browser lets go of the subscription before the server forgets it: the
  // notifications are off, as asked, and «try again» would turn them on.
  it('turning off: nothing to say when the device is off after all', async () => {
    mocks.getPushState.mockResolvedValueOnce('on').mockResolvedValueOnce('off');
    mocks.disablePush.mockRejectedValueOnce(new Error('down'));
    render(<PushToggle />);
    const control = await screen.findByRole('switch');
    fireEvent.click(control);
    await vi.waitFor(() => expect(control).not.toBeChecked());
    await vi.waitFor(() => expect(control).not.toBeDisabled());
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it('turning off: says so while the device is still on', async () => {
    mocks.getPushState.mockResolvedValue('on');
    mocks.disablePush.mockRejectedValueOnce(new Error('down'));
    render(<PushToggle />);
    const control = await screen.findByRole('switch');
    fireEvent.click(control);
    expect(await screen.findByText(FAILED)).toBeInTheDocument();
    expect(control).toBeChecked();
  });

  // Next keeps a page you left, and runs its effects again when you come back.
  it('an old failure is gone when the page is shown again', async () => {
    mocks.getPushState.mockResolvedValue('off');
    mocks.enablePush.mockRejectedValueOnce(new Error('down'));
    const at = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <PushToggle />
      </Activity>
    );
    const { rerender } = render(at('visible'));
    fireEvent.click(await screen.findByRole('switch'));
    await screen.findByText(FAILED);
    rerender(at('hidden'));
    rerender(at('visible'));
    await vi.waitFor(() => expect(screen.queryByText(FAILED)).toBeNull());
  });
});
