import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PushNudge } from './PushNudge';
import { enablePush } from '@/lib/pwa/push';

vi.mock('@/lib/pwa/push', () => ({
  getPushState: vi.fn(async () => 'off'),
  enablePush: vi.fn(),
}));
// An installed app on a phone: the only place the card shows.
vi.mock('@/lib/pwa/detect', () => ({ isStandalone: () => true, isIos: () => true }));
vi.mock('@/app/[locale]/profile/pushActions', () => ({ savePushSubscription: vi.fn() }));
vi.mock('@/app/[locale]/profile/apnsActions', () => ({ registerApnsToken: vi.fn() }));

// #3199: a save that failed left the card as it was, without a word.
it('the card stays and says so when the notifications could not be turned on', async () => {
  localStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(enablePush).mockRejectedValueOnce(new Error('down'));
  render(<PushNudge visible onVerdict={() => {}} />);
  const button = await screen.findByRole('button', { name: 'Slå på varsler' });
  fireEvent.click(button);
  expect(await screen.findByText('Fikk ikke lagret. Prøv igjen.')).toHaveAttribute('role', 'status');
  expect(button).not.toBeDisabled();
});
