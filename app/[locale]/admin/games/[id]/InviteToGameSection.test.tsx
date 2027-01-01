import { beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';

/**
 * #3174: a guest is added from the guest form, so the admin's list of players asks for
 * accounts only, and the admin's own guests stand over the form.
 */

const KARI = { id: 'u1', name: 'Kari Nordmann', nickname: null, email: 'kari@example.com', hcp_index: 12.3 };
const fake = createAdminClientMock({ respond: () => ({ data: [KARI] }) });
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => 'admin' }));
const myEarlierGuestsOrNull = vi.fn(async (_adminId: string) => [
  { id: 'anna', name: 'Anna', hcpIndex: 24.6, tee: 'D' },
  { id: 'bo', name: 'Bo', hcpIndex: 9, tee: 'M' },
]);
vi.mock('@/lib/games/myGuests', () => ({ myEarlierGuestsOrNull: (id: string) => myEarlierGuestsOrNull(id) }));
vi.mock('./inviteToGameActions', () => ({ addExistingPlayerToGame: vi.fn(), inviteEmailToGame: vi.fn() }));
vi.mock('@/app/[locale]/games/guestPlayerActions', () => ({ addGuestToGame: vi.fn() }));

import { EmailInviteScope } from '@/components/ui/EmailInviteForm';
import { InviteToGameSection } from './InviteToGameSection';

beforeEach(() => fake.reset());

async function show(action: React.ComponentProps<typeof EmailInviteScope>['action']) {
  const section = await InviteToGameSection({
    gameId: 'g1',
    status: 'scheduled',
    gameMode: 'stableford',
    modeConfig: null,
    inRound: [{ id: 'bo', name: 'Bo' }],
    activePlayerCount: 1,
  });
  render(<EmailInviteScope action={action}>{section}</EmailInviteScope>);
}

describe('InviteToGameSection', () => {
  it('accounts in the list, the admin’s own guests over the form', async () => {
    await show(async () => null);
    expect(fake.ops[0].filters).toContainEqual({ op: 'eq', column: 'is_guest', value: false });
    expect(screen.getByText('Kari Nordmann')).toBeInTheDocument();
    expect(myEarlierGuestsOrNull).toHaveBeenCalledWith('admin');
    expect(screen.getByRole('button', { name: /^Anna, handicap/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Bo, handicap/ })).toBeNull();
  });

  it('a refused invitation keeps the address, with the reason under it', async () => {
    await show(async (_before, form) => ({ reason: 'game_full', email: String(form.get('email')) }));
    const field = screen.getByLabelText('E-post');
    fireEvent.change(field, { target: { value: 'kari@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send invitasjon' }));
    expect(await screen.findByText(/^Spillet er fullt/)).toBeInTheDocument();
    expect(field).toHaveValue('kari@example.test');
  });
});
