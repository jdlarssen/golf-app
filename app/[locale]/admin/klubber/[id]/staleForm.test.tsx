import type { ReactElement } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { findMount } from '@/tests/pageMount';

// React resets the form when the save ends, also a refused one. The end date was
// then still on the screen, while «Uendelig» was what the next save sent.

const { club, sent } = vi.hoisted(() => ({
  club: { id: 'c1', name: 'Klubben', member_cap: null as number | null, valid_until: null as string | null },
  sent: [] as Record<string, unknown>[],
}));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'no', getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => ({}) }));
vi.mock('@/lib/admin/auth', () => ({ requireAdmin: vi.fn() }));
vi.mock('@/lib/clubs/getClubForAdmin', () => ({ getClubForAdmin: async () => ({ club: { ...club }, members: [] }) }));
vi.mock('./actions', () => ({ updateClubTerms: async (data: FormData) => void sent.push(Object.fromEntries(data)) }));

import AdminClubPage from './page';

const form = async () =>
  (await findMount(await AdminClubPage({ params: Promise.resolve({ id: 'c1' }), searchParams: Promise.resolve({}) }), 'form')) as ReactElement;
const radio = (name: RegExp) => screen.getByRole<HTMLInputElement>('radio', { name });
const save = () => act(async () => void fireEvent.click(screen.getByRole('button', { name: 'manage.saveButton' })));

beforeEach(() => {
  sent.length = 0;
  Object.assign(club, { member_cap: null, valid_until: null });
});

it('an end date the server refused stands, and the next save sends it', async () => {
  render(await form());
  fireEvent.click(radio(/sluttdato/i));
  fireEvent.change(document.querySelector('input[name=sluttdato]')!, { target: { value: '2027-06-01' } });
  await save();
  expect(radio(/sluttdato/i).checked).toBe(true);
  await save();
  expect(sent[1]).toEqual(sent[0]);
  expect(sent[0]).toMatchObject({ varighet_mode: 'dato', sluttdato: '2027-06-01' });
});

it('the form starts over when the terms are new', async () => {
  const { rerender } = render(await form());
  fireEvent.change(screen.getByLabelText('manage.memberCapLabel'), { target: { value: '40' } });
  Object.assign(club, { member_cap: 60, valid_until: '2027-06-01T00:00:00Z' });
  rerender(await form());
  expect(screen.getByLabelText<HTMLInputElement>('manage.memberCapLabel').value).toBe('60');
  expect(radio(/sluttdato/i).checked).toBe(true);
});
