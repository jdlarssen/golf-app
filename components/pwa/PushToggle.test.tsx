import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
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
