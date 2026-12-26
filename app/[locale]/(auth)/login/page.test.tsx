import { render, screen } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import { expect, it, vi } from 'vitest';
import messages from '@/messages/no.json';

/** Type B: the login page tells a player who was sent here what happened. */

vi.mock('next-intl/server', () => ({
  getLocale: async () => 'no',
  getTranslations: async (namespace: 'auth') => createTranslator({ locale: 'no', messages, namespace }),
}));
vi.mock('@/lib/auth/getInviteLoginContext', () => ({ isInviteToken: () => false, getInviteLoginContext: vi.fn() }));
vi.mock('@/lib/auth/sendLoginCode', () => ({ selfRegistrationOpen: () => true }));
vi.mock('@/lib/games/getGameSocialProof', () => ({ getGameSocialProof: vi.fn() }));
vi.mock('@/components/ui/AppShell', () => ({ AppShell: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/components/LocaleSwitcher', () => ({ LocaleSwitcher: () => null }));
vi.mock('@/components/app/AppCtaLink', () => ({ AppCtaLink: () => null }));
vi.mock('@/components/app/OpenInAppButton', () => ({ OpenInAppButton: () => null }));
vi.mock('@/components/games/InvitationCard', () => ({ InvitationCard: () => null }));
vi.mock('@/components/passkey/PasskeyLoginButton', () => ({ PasskeyLoginButton: () => null }));
vi.mock('./_components/LoginBand', () => ({ LoginBand: () => null }));
vi.mock('./_components/SendCodeForm', () => ({ SendCodeForm: ({ next }: { next: string }) => <p>next:{next}</p> }));
vi.mock('./_components/VerifyCodeForm', () => ({ VerifyCodeForm: ({ notice }: { notice: React.ReactNode }) => notice }));

import LoginPage from './page';

const open = async (params: Record<string, string>) =>
  render(await LoginPage({ searchParams: Promise.resolve(params) }));

it('the other devices were not logged out: says so, and goes to the profile afterwards', async () => {
  await open({ error: 'other_devices_kept', next: '/profile' });
  expect(screen.getByRole('alert')).toHaveTextContent('De andre enhetene ble ikke logget ut. Logg inn og prøv igjen.');
  expect(screen.getByText('next:/profile')).toBeInTheDocument();
});

it('the account is deleted: a message, not an error', async () => {
  await open({ melding: 'konto_slettet' });
  expect(screen.getByRole('status')).toHaveTextContent('Kontoen din er slettet.');
  expect(screen.queryByRole('alert')).toBeNull();
});

it('the network’s limit at the code step: the code is still good', async () => {
  await open({ step: 'verify', email: 'a@example.com', error: 'verify_rate_limited' });
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Mange logger inn akkurat nå. Vent et minutt og prøv igjen. Koden din gjelder fortsatt.',
  );
});

it('nothing to say: no message', async () => {
  await open({ melding: 'noe_annet' });
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});
