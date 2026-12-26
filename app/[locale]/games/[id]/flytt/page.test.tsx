import { Activity, isValidElement, type ReactElement, type ReactNode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSupabaseMock, makeRedirectMock, RedirectError } from '@/tests/serverActionMocks';

const redirectMock = makeRedirectMock();
vi.mock('@/i18n/navigation', () => ({ redirect: (arg: { href: string }) => redirectMock(arg.href) }));
const { client } = vi.hoisted(() => ({ client: { current: null as unknown } }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => client.current }));
vi.mock('@/lib/admin/auth', () => ({ requireAdminOrCreator: async () => ({ userId: 'org', isAdmin: false }) }));
vi.mock('@/lib/notifications/notifyGameMoved', () => ({ loadGameMovedRecipients: vi.fn() }));
vi.mock('@/components/ui/AppShell', () => ({ AppShell: () => null }));

import { loadGameMovedRecipients } from '@/lib/notifications/notifyGameMoved';
import { MoveGameForm } from './MoveGameForm';
import MoveGamePage from './page';

// #3174: the page sends on for the same reasons as the save, before a time is chosen.
describe('«Flytt runden»: who gets the form', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ['a match that reads another round', { source_game_id: 'card-1' }, '/games/card-1/flytt'],
    ['a card in a draft cup', { is_round_card: true, tournaments: { status: 'draft' } }, '/games/g1?error=card_time_in_setup'],
    ['a started card in a draft cup', { status: 'active', is_round_card: true, tournaments: { status: 'draft' } }, '/games/g1'],
    ['a match in a draft cup', { tournaments: { status: 'draft' } }, '/games/g1?error=card_time_in_setup'],
    ['a round in a finished cup', { tournaments: { status: 'finished' } }, '/games/g1?error=finished_cup_time'],
    ['a card without a time, in a draft cup', { scheduled_tee_off_at: null, is_round_card: true, tournaments: { status: 'draft' } }, '/games/g1?error=card_time_in_setup'],
  ])('%s', async (_what, row, landing) => {
    client.current = buildSupabaseMock([
      {
        data: { id: 'g1', name: 'Gruppe 1', status: 'scheduled', scheduled_tee_off_at: '2027-05-08T08:00:00.000Z', timezone: 'Europe/Oslo', is_round_card: false, source_game_id: null, courses: null, tournaments: null, ...row },
        error: null,
      },
    ]);
    const page = MoveGamePage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) });
    await expect(page).rejects.toBeInstanceOf(RedirectError);
    expect(redirectMock).toHaveBeenLastCalledWith(landing);
  });

  it('a round without a time in a started cup gets the form, and no list of people to tell', async () => {
    client.current = buildSupabaseMock([
      {
        data: { id: 'g1', name: 'Gruppe 1', status: 'scheduled', scheduled_tee_off_at: null, timezone: 'Europe/Oslo', is_round_card: true, source_game_id: null, courses: null, tournaments: { status: 'active' } },
        error: null,
      },
    ]);
    await expect(MoveGamePage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) })).resolves.toBeTruthy();
    expect(redirectMock).not.toHaveBeenCalled();
    expect(loadGameMovedRecipients).not.toHaveBeenCalled();
  });
});

/** The form as the page draws it, with its key. */
function formIn(node: ReactNode): ReactElement | null {
  if (Array.isArray(node)) return node.map(formIn).find(Boolean) ?? null;
  if (!isValidElement<{ children?: ReactNode }>(node)) return null;
  return node.type === MoveGameForm ? node : formIn(node.props.children);
}

describe('«Flytt runden»: back after the round was moved', () => {
  async function formAt(teeOff: string | null) {
    client.current = buildSupabaseMock([
      {
        data: { id: 'g1', name: 'Runde', status: 'scheduled', scheduled_tee_off_at: teeOff, timezone: 'Europe/Oslo', is_round_card: false, source_game_id: null, courses: null, tournaments: null },
        error: null,
      },
    ]);
    vi.mocked(loadGameMovedRecipients).mockResolvedValue({ recipients: [] } as never);
    return formIn(await MoveGamePage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) }))!;
  }

  it('the page Next kept hidden opens on the new time, with nothing to save', async () => {
    const before = await formAt('2027-05-08T08:00:00.000Z');
    const after = await formAt('2027-05-08T09:00:00.000Z');
    const page = (mode: 'visible' | 'hidden', form: ReactElement) => <Activity mode={mode}>{form}</Activity>;
    const { container, rerender } = render(page('visible', before));
    const time = () => container.querySelector<HTMLInputElement>('input[name="time"]')!.value;
    expect(time()).toBe('10:00');
    rerender(page('hidden', before));
    rerender(page('hidden', after));
    rerender(page('visible', after));
    expect(time()).toBe('11:00');
    expect((screen.getByTestId('move-submit') as HTMLButtonElement).disabled).toBe(true);
  });

  // Without a time the page suggests the next Saturday at 09:00. The clock moves
  // that suggestion on; the round is the same.
  it('a round without a time keeps the choice when the suggestion moves on', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-05-08T06:55:00.000Z') });
    try {
      const before = await formAt(null);
      vi.setSystemTime(new Date('2027-05-08T07:05:00.000Z'));
      const after = await formAt(null);
      expect(after.props).not.toMatchObject({ teeOffIso: (before.props as { teeOffIso: string }).teeOffIso });
      const { container, rerender } = render(before);
      const day = () => container.querySelector<HTMLInputElement>('input[name="day"]')!.value;
      const choice = [...container.querySelectorAll<HTMLInputElement>('input[name="day_choice"]')].find(
        (radio) => !radio.disabled && !radio.checked && radio.value !== 'other',
      )!;
      fireEvent.click(choice);
      expect(day()).toBe(choice.value);
      rerender(after);
      expect(day()).toBe(choice.value);
    } finally {
      vi.useRealTimers();
    }
  });
});
