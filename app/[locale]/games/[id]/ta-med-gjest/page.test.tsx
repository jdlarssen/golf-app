import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { EarlierGuest } from '@/lib/games/earlierGuests';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

// Type C (#2607, fase 2): the page without a guest is the guest card
// (screen 2); with one it is «Gjesten din» with the status and «Fjern
// gjesten» (screen 3). The gate is `bringGuestBlock`'s own test.

vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => HOST }));
// redirect only runs without a logged-in user.
vi.mock('@/i18n/navigation', () => ({ redirect: () => {} }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/',
  notFound: () => {
    throw new Error('404');
  },
}));
const bringGuest = vi.fn<(gameId: string, fd: FormData) => Promise<unknown>>();
vi.mock('./actions', () => ({
  bringGuest: (gameId: string, fd: FormData) => bringGuest(gameId, fd),
  removeBroughtGuest: vi.fn(),
}));
// #3174: who is on the list has its own test (`lib/games/myGuests.test.ts`).
const guestsToBring = vi.fn<(hostId: string, gameId: string) => Promise<EarlierGuest[] | null>>(async () => []);
vi.mock('@/lib/games/myGuests', () => ({
  guestsToBring: (hostId: string, gameId: string) => guestsToBring(hostId, gameId),
}));

// #3174: the rule has its own test (`formerGuests.test.ts`).
const releaseFormerGuests = vi.fn<(gameId: string) => Promise<void>>(async () => {});
vi.mock('@/lib/games/formerGuests', () => ({
  releaseFormerGuests: (gameId: string) => releaseFormerGuests(gameId),
}));

let serverMock: ReturnType<typeof buildSupabaseMock>;
let adminMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => serverMock }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => adminMock }));

const HOST = '11111111-1111-1111-1111-111111111111';
const GAME = '33333333-3333-3333-3333-333333333333';

const game = {
  id: GAME,
  name: 'Lørdagsrunden',
  status: 'scheduled',
  created_by: '22222222-2222-2222-2222-222222222222',
  game_mode: 'stableford',
  registration_mode: 'manual_approval',
  registration_type: 'solo',
  signups_closed_at: null,
  tournament_id: null,
  league_round_id: null,
  courses: { name: 'Byneset North' },
  tee_boxes: null,
};

const hilde = {
  id: 'req-h',
  user_id: 'guest',
  status: 'pending',
  users: { is_guest: true, name: 'Hilde Moen', nickname: null, email: 'g@guest.tornygolf.no', hcp_index: 24.6, gender: 'ladies', level: 'normal' },
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('/games/[id]/ta-med-gjest', () => {
  it.each([
    ['no guest yet: the guest card and the note about the organiser', [], 'bring-guest-form'],
    ['a pending guest: «Gjesten din» with the status and «Fjern gjesten»', [hilde], 'bring-guest-card'],
  ])('%s', async (_label, brought, testId) => {
    serverMock = buildSupabaseMock([{ data: game, error: null }]);
    adminMock = buildSupabaseMock([], {}, {
      byTable: {
        game_players: [{ data: { withdrawn_at: null }, error: null }],
        users: [{ data: { is_guest: false }, error: null }],
        game_registration_requests: [{ data: brought, error: null }],
      },
    });
    const { default: Page } = await import('./page');
    render(
      await Page({ params: Promise.resolve({ id: GAME }), searchParams: Promise.resolve({}) }),
    );
    expect(screen.getByTestId(testId)).toBeTruthy();
    const main = screen.getByRole('heading', { level: 1 }).parentElement!;
    expect(
      Array.from(main.querySelectorAll('h1, h2, p, span.block, [data-testid="bring-guest-status"], button'), (el) =>
        el.textContent?.trim(),
      ).filter(Boolean),
    ).toMatchSnapshot();
  });

  // #3199: the page is where «Fjern gjesten» sends the player, whatever has
  // happened to the round since they opened it, while they can still read it.
  const LOCKED = 'Runden er i gang eller ferdig, så du kan ikke endre gjesten nå.';
  const GONE = 'Gjesten er alt fjernet eller står ikke lenger på lista.';
  const CLOSED = { signups_closed_at: '2026-10-30T10:00:00Z' };
  const STARTED = { status: 'active' };
  const SEAT = { withdrawn_at: null };
  it.each<[string, Record<string, unknown>, object | null, object[], Record<string, string>, string | null, boolean]>([
    ['removed while signup was open', {}, SEAT, [], { status: 'removed' }, 'Gjesten er fjernet.', false],
    ['removed after signup closed', CLOSED, SEAT, [], { status: 'removed' }, 'Gjesten er fjernet.', false],
    ['removed, and the round starts meanwhile', STARTED, SEAT, [], { status: 'removed' }, 'Gjesten er fjernet.', false],
    ['refused, the round has started', STARTED, SEAT, [hilde], { error: 'game_locked' }, LOCKED, false],
    ['refused, the round is finished', { status: 'finished' }, SEAT, [], { error: 'game_locked' }, LOCKED, false],
    ['a failed removal after the start', STARTED, SEAT, [hilde], { error: 'db_error' }, LOCKED, false],
    ['the guest was gone already, after the start', STARTED, SEAT, [], { error: 'not_your_guest' }, GONE, false],
    ['a failed removal after signup closed', CLOSED, SEAT, [hilde], { error: 'db_error' }, 'Klarte ikke å fullføre handlingen. Prøv igjen om litt.', true],
    ['the guest was gone already, after signup closed', CLOSED, SEAT, [], { error: 'not_your_guest' }, GONE, false],
    ['the organiser took both out of a round the player can still read', {}, null, [], { error: 'not_your_guest' }, GONE, false],
    ['a reload after signup closed, with the guest', CLOSED, SEAT, [hilde], {}, null, true],
    ['a reload after signup closed, without one', CLOSED, SEAT, [], {}, 'Påmeldingen er stengt. Arrangøren gjør de siste justeringene.', false],
    ['a failed removal after the organiser closed the round to others', { registration_mode: 'invite_only' }, SEAT, [hilde], { error: 'db_error' }, 'Klarte ikke å fullføre handlingen. Prøv igjen om litt.', true],
    ['a started round with nothing to answer', STARTED, SEAT, [], {}, '404', false],
    ['somebody who is not in the round', {}, null, [], {}, '404', false],
  ])('%s', async (_label, over, seat, brought, query, says, canRemove) => {
    serverMock = buildSupabaseMock([{ data: { ...game, ...over }, error: null }]);
    adminMock = buildSupabaseMock([], {}, {
      byTable: {
        game_players: [{ data: seat, error: null }],
        users: [{ data: { is_guest: false }, error: null }],
        game_registration_requests: [{ data: brought, error: null }],
      },
    });
    const { default: Page } = await import('./page');
    const page = Page({ params: Promise.resolve({ id: GAME }), searchParams: Promise.resolve(query) });
    if (says === '404') {
      await expect(page).rejects.toThrow('404');
      return;
    }
    render(await page);
    const banner = screen.queryByTestId(/^bring-guest-(receipt|page-error|page-answer)$/);
    expect(banner?.textContent ?? null).toBe(says);
    expect(screen.queryByTestId('bring-guest-remove') !== null).toBe(canRemove);
  });

  describe('the guests from before (#3174)', () => {
    const ANNA: EarlierGuest = { id: 'anna', name: 'Anna', hcpIndex: 24.6, tee: 'D' };

    async function open(
      list: EarlierGuest[] | null,
      brought: object[] = [],
      tee_boxes: object | null = null,
      guestSeat: { tee_gender: string } | null = null,
    ) {
      guestsToBring.mockResolvedValue(list);
      serverMock = buildSupabaseMock([{ data: { ...game, tee_boxes }, error: null }]);
      adminMock = buildSupabaseMock([], {}, {
        byTable: {
          game_players: [
            { data: { withdrawn_at: null }, error: null },
            { data: guestSeat, error: null },
          ],
          users: [{ data: { is_guest: false }, error: null }],
          game_registration_requests: [{ data: brought, error: null }],
        },
      });
      const { default: Page } = await import('./page');
      render(await Page({ params: Promise.resolve({ id: GAME }), searchParams: Promise.resolve({}) }));
    }
    const pill = () => screen.getByRole('button', { name: 'Anna, handicap 24,6' });
    const submit = () => act(async () => fireEvent.click(screen.getByTestId('bring-guest-submit')));
    const sent = () => Object.fromEntries(bringGuest.mock.calls[0]![1]);

    it('one tap and «Ta med gjesten»: the same guest is sent', async () => {
      await open([ANNA]);
      expect(guestsToBring).toHaveBeenCalledWith(HOST, GAME);
      expect(releaseFormerGuests.mock.calls).toEqual([[GAME]]);
      fireEvent.click(pill());
      await submit();
      expect(sent()).toEqual({ guest_id: 'anna', guest_name: 'Anna', guest_hcp: '24,6', guest_tee: 'D' });
    });

    it('a corrected handicap: a new guest is sent', async () => {
      await open([ANNA]);
      fireEvent.click(pill());
      fireEvent.change(screen.getByLabelText('Handicap'), { target: { value: '22' } });
      await submit();
      expect(sent()).toEqual({ guest_name: 'Anna', guest_hcp: '22', guest_tee: 'D' });
    });

    describe('the tee has no rating for the category', () => {
      const MEN = { slope_mens: 125, course_rating_mens: 71.2, par_total_mens: 72 };
      const LADIES = { slope_ladies: 128, course_rating_ladies: 73.1, par_total_ladies: 72 };
      const correct = () => {
        fireEvent.click(pill());
        fireEvent.change(screen.getByLabelText('Handicap'), { target: { value: '22' } });
        expect(screen.getByRole('radio', { name: 'Herre' })).toHaveAttribute('aria-checked', 'true');
      };

      it('a corrected handicap: the guest keeps their own', async () => {
        await open([ANNA], [], MEN);
        correct();
        await submit();
        expect(sent()).toEqual({ guest_name: 'Anna', guest_hcp: '22', guest_tee: 'D' });
      });

      // The card says what the form said: the category the guest plays with here.
      it.each<[string, object, string]>([
        ['a tee for men only', MEN, 'HCP 24,6 · Herre'],
        ['a tee with both', { ...MEN, ...LADIES }, 'HCP 24,6 · Dame'],
      ])('the card on %s', async (_label, tee, says) => {
        await open([], [hilde], tee);
        expect(screen.getByTestId('bring-guest-card')).toHaveTextContent(says);
      });

      // The handicap is counted from the seat, so the card reads it there: the
      // organiser may have changed the tee or the category since the guest came.
      it.each([
        ['mens', 'HCP 24,6 · Herre'],
        ['ladies', 'HCP 24,6 · Dame'],
        ['juniors', 'HCP 24,6 · Junior'],
      ])('a guest with a seat: the card says what the seat says (%s)', async (tee_gender, says) => {
        await open([], [{ ...hilde, status: 'approved' }], { ...MEN, ...LADIES }, { tee_gender });
        expect(screen.getByTestId('bring-guest-card')).toHaveTextContent(says);
      });

      it('the player chooses the one shown: then that one is stored', async () => {
        await open([ANNA], [], MEN);
        correct();
        fireEvent.click(screen.getByRole('radio', { name: 'Herre' }));
        await submit();
        expect(sent()).toMatchObject({ guest_tee: 'M' });
      });

      it('a new guest nobody chose a category for: the one shown', async () => {
        await open([], [], LADIES);
        fireEvent.change(screen.getByLabelText('Navn'), { target: { value: 'Ny Gjest' } });
        fireEvent.change(screen.getByLabelText('Handicap'), { target: { value: '22' } });
        expect(screen.getByRole('radio', { name: 'Dame' })).toHaveAttribute('aria-checked', 'true');
        await submit();
        expect(sent()).toMatchObject({ guest_tee: 'D' });
      });
    });

    it('a refusal stands in the card, and goes when another guest is picked', async () => {
      bringGuest.mockResolvedValueOnce({ ok: false, error: 'game_full' });
      await open([ANNA]);
      fireEvent.click(pill());
      await submit();
      expect(screen.getByRole('alert')).toHaveTextContent('Runden er full.');
      expect(screen.getByLabelText('Navn')).toHaveValue('Anna');
      fireEvent.click(pill());
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByLabelText('Navn')).toHaveValue('');
    });

    it('a list that could not be read says so, over the form', async () => {
      await open(null);
      expect(screen.getByText('Fikk ikke hentet gjestene dine fra før. Last siden på nytt.')).toBeTruthy();
      expect(screen.getByTestId('bring-guest-form')).toBeTruthy();
    });

    it('with a guest in the round already the list is not read', async () => {
      await open([ANNA], [hilde]);
      expect(guestsToBring).not.toHaveBeenCalled();
      expect(releaseFormerGuests).not.toHaveBeenCalled();
    });
  });
});
