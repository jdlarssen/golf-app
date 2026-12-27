import { Activity, Fragment, type ReactElement } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AddressMessage, AddressMessageScope } from '@/components/ui/AddressMessage';
import { findMount, readsByTable } from '@/tests/pageMount';

// Next keeps the last pages alive while they are hidden, with what the fields held.
// The form has a key of the stored values, so a player who was changed meanwhile
// gets a new form, and an old handicap is not saved over the new one.

const { state } = vi.hoisted(() => ({ state: { client: null as unknown } }));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'no', getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => state.client }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => state.client }));
vi.mock('@/lib/admin/auth', () => ({ requireAdmin: vi.fn() }));
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => 'admin' }));
vi.mock('@/lib/users/deleteAccount', () => ({ getDeleteBlockReason: async () => null }));
vi.mock('./actions', () => ({ updateUser: vi.fn() }));

import AdminPlayerPage from './page';
import { PlayerForm } from './PlayerForm';
import { updateUser } from './actions';

const NINA = {
  id: 'nina',
  name: 'Nina',
  nickname: null as string | null,
  email: 'nina@example.test',
  hcp_index: 18,
  is_admin: false,
  created_at: '2026-05-01T10:00:00Z',
  last_seen_at: null as string | null,
  gender: 'ladies',
  level: 'normal',
};

async function drawn(row: Partial<typeof NINA>, address: { status?: string; error?: string } = {}) {
  state.client = readsByTable(() => ({ ...NINA, ...row }));
  return AdminPlayerPage({ params: Promise.resolve({ id: 'nina' }), searchParams: Promise.resolve(address) });
}

async function form(row: Partial<typeof NINA>) {
  return (await findMount(await drawn(row), PlayerForm)) as ReactElement;
}

const hcp = () => screen.getByLabelText('formHcp') as HTMLInputElement;

function leaveAndReturn(before: ReactElement, after: ReactElement, typed?: string) {
  const { rerender } = render(<Activity mode="visible">{before}</Activity>);
  if (typed) hcp().value = typed;
  rerender(<Activity mode="hidden">{before}</Activity>);
  rerender(<Activity mode="hidden">{after}</Activity>);
  rerender(<Activity mode="visible">{after}</Activity>);
}

it('back to a player whose handicap was changed: the field has the new one', async () => {
  leaveAndReturn(await form({}), await form({ hcp_index: 12 }), '18.0');
  expect(hcp().value).toBe('12');
});

it('the player has only been here since: what was typed stands', async () => {
  leaveAndReturn(await form({}), await form({ last_seen_at: '2026-12-26T10:00:00Z' }), '15');
  expect(hcp().value).toBe('15');
});

it('a refused save says why, and everything that was typed and chosen stands', async () => {
  const sent: string[][] = [];
  vi.mocked(updateUser).mockImplementation(async (_prev, data) => {
    sent.push([...data].map(([name, value]) => `${name}=${value}`));
    return { error: 'email_in_use' };
  });
  render(await form({}));
  fireEvent.change(screen.getByLabelText('formNickname'), { target: { value: 'Nina B' } });
  fireEvent.click(screen.getByLabelText('levelSenior'));
  const save = () => act(async () => void fireEvent.click(screen.getByRole('button')));
  await save();
  expect(screen.getByTestId('admin-player-form-error')).toHaveTextContent('allerede registrert');
  expect(screen.getByLabelText('formNickname')).toHaveValue('Nina B');
  await save();
  expect(sent[0]).toEqual(expect.arrayContaining(['nickname=Nina B', 'level=senior']));
  expect(sent[1]).toEqual(sent[0]);
});

it.each([
  ['the receipt of the last save', { status: 'updated' }, 'admin-player-updated'],
  ['an old error', { error: 'target_active' }, 'admin-player-error'],
])('a refused save takes away %s from the address', async (_what, address, shown) => {
  vi.mocked(updateUser).mockResolvedValue({ error: 'email_in_use' });
  const page = await drawn({}, address);
  expect(page.type).toBe(AddressMessageScope);
  render(
    <AddressMessageScope>
      {await findMount(page, AddressMessage)}
      {await findMount(page, PlayerForm)}
    </AddressMessageScope>,
  );
  expect(screen.getByTestId(shown)).toBeInTheDocument();
  await act(async () => void fireEvent.click(screen.getByRole('button')));
  expect(screen.getByTestId('admin-player-form-error')).toBeInTheDocument();
  expect(screen.queryByTestId(shown)).toBeNull();
});

// The save after a refusal goes through: the stored player is another, so the form is a new one.
it('the receipt stands when the next save goes through', async () => {
  vi.mocked(updateUser).mockResolvedValue({ error: 'email_in_use' });
  const shown = async (row: Partial<typeof NINA>, address: { status?: string }) => {
    const page = await drawn(row, address);
    return (
      <AddressMessageScope>
        <Fragment key="message">{await findMount(page, AddressMessage)}</Fragment>
        <Fragment key="form">{await findMount(page, PlayerForm)}</Fragment>
      </AddressMessageScope>
    );
  };
  const { rerender } = render(await shown({}, {}));
  await act(async () => void fireEvent.click(screen.getByRole('button')));
  expect(screen.getByTestId('admin-player-form-error')).toBeInTheDocument();
  rerender(await shown({ nickname: 'Nina B' }, { status: 'updated' }));
  expect(screen.getByTestId('admin-player-updated')).toBeInTheDocument();
});
