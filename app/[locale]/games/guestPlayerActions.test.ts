import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildSupabaseMock,
  makeLocaleRedirectMock,
  RedirectError,
} from '@/tests/serverActionMocks';

/**
 * `addGuestToGame` — the capacity gate (#2059). A guest counts as a player
 * against the format cap, and the cap is the one the signup link reads
 * (`teamModePlayerCap` via `organizerPlayerCap`), counted over active players.
 */

const redirectMock = makeLocaleRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string } | string) =>
    redirectMock(arg),
}));
vi.mock('next-intl/server', () => ({
  getLocale: async () => 'no',
}));
vi.mock('next/cache', () => ({
  revalidateTag: vi.fn(),
}));

const createGuestUserMock = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ ok: true, userId: 'new-guest' }));
const createGuestPlayerMock = vi.fn<(...args: unknown[]) => Promise<unknown>>(
  async () => ({ ok: true }),
);
vi.mock('@/lib/games/createGuestPlayer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/games/createGuestPlayer')>();
  return {
    ...actual,
    createGuestPlayer: (...args: unknown[]) => createGuestPlayerMock(...args),
    createGuestUser: (...args: unknown[]) => createGuestUserMock(...args),
  };
});

// #3174: the rule has its own test (`lib/games/myGuests.test.ts`).
const canUseGuestAgainMock = vi.fn<(...args: unknown[]) => Promise<boolean>>(async () => false);
vi.mock('@/lib/games/myGuests', () => ({
  canUseGuestAgain: (...args: unknown[]) => canUseGuestAgainMock(...args),
}));

let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => supabaseMock,
}));
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => buildSupabaseMock([]),
}));

// #3138: `sendGuestResult` is transport; the core has its suite in the route's
// test (`app/api/games/[id]/guest-result/route.test.ts`).
const sendGuestResultCoreMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('@/lib/games/sendGuestResult', () => ({
  sendGuestResultCore: (...args: unknown[]) => sendGuestResultCoreMock(...args),
}));
vi.mock('@/lib/admin/rateLimit', () => ({
  getClientIp: async () => '203.0.113.7',
}));

const ADMIN_ID = '11111111-1111-1111-1111-111111111111';
const GAME_ID = '33333333-3333-3333-3333-333333333333';

const ADMIN_ROLE_READ = {
  data: { is_admin: true, email: 'admin@example.test', name: 'Jørgen' },
  error: null,
};

function authedAsAdmin(): void {
  (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
    data: { user: { id: ADMIN_ID, email: 'admin@example.test' } },
  });
}

function gameRow(
  game_mode: string,
  mode_config: Record<string, unknown>,
  tee_boxes?: Record<string, number | null>,
) {
  return {
    data: { id: GAME_ID, status: 'draft', game_mode, mode_config, tee_boxes },
    error: null,
  };
}

function guestForm(tee = 'M'): FormData {
  const fd = new FormData();
  fd.set('guest_name', 'Gjest Gjestesen');
  fd.set('guest_hcp', '18');
  fd.set('guest_tee', tee);
  return fd;
}

// Men and ladies rated, juniors not.
const TEE_WITHOUT_JUNIORS = {
  slope_mens: 125,
  course_rating_mens: 71.2,
  par_total_mens: 72,
  slope_ladies: 128,
  course_rating_ladies: 73.1,
  par_total_ladies: 72,
  slope_juniors: null,
  course_rating_juniors: null,
  par_total_juniors: null,
};

function lastRedirect(): string | undefined {
  const arg = redirectMock.mock.calls.at(-1)?.[0];
  if (!arg) return undefined;
  return typeof arg === 'string' ? arg : arg.href;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('addGuestToGame — a cup group\'s scorecard and its matches (#3174)', () => {
  it.each([
    [{ is_round_card: true }, []],
    [{ source_game_id: 'card-1' }, []],
    [{ tournament_id: 'cup-1' }, [{ id: 'back-9' }]],
    [{ tournament_id: 'cup-1' }, null], // the read failed
  ])('%o, read by %o, takes no guest on its own', async (links, matches) => {
    if (!matches) vi.spyOn(console, 'error').mockImplementation(() => {});
    const row = gameRow('solo_strokeplay', {});
    supabaseMock = buildSupabaseMock([ADMIN_ROLE_READ, { ...row, data: { ...row.data, ...links } }, { data: matches, error: matches ? null : { message: 'timeout' } }]);
    authedAsAdmin();

    const { addGuestToGame } = await import('./guestPlayerActions');
    await expect(addGuestToGame(GAME_ID, guestForm())).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?error=${matches ? 'cup_roster_locked' : 'db_players'}`);
    expect(createGuestPlayerMock).not.toHaveBeenCalled();
  });
});

describe('addGuestToGame — a read that fails (#3199)', () => {
  const DOWN = { data: null, error: { message: 'nede' } };
  it.each([
    ['the round cannot be read', [DOWN], 'db_players'],
    ['the round is gone', [{ data: null, error: null }], 'not_found'],
    ['the players cannot be counted', [gameRow('patsome', { team_size: 2 }), DOWN], 'db_players'],
  ])('%s → no guest is made', async (_what, reads, code) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    supabaseMock = buildSupabaseMock([ADMIN_ROLE_READ, ...reads], {}, { strictSingle: true });
    authedAsAdmin();
    const { addGuestToGame } = await import('./guestPlayerActions');
    await expect(addGuestToGame(GAME_ID, guestForm())).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?error=${code}`);
    expect(createGuestPlayerMock).not.toHaveBeenCalled();
  });
});

describe('addGuestToGame — format-taket (#2059)', () => {
  it('patsome med 40 aktive → game_full, ingen gjest opprettes', async () => {
    supabaseMock = buildSupabaseMock([
      ADMIN_ROLE_READ,
      gameRow('patsome', { team_size: 2 }),
      { data: [], error: null, count: 40 } as never,
    ]);
    authedAsAdmin();

    const { addGuestToGame } = await import('./guestPlayerActions');
    await expect(addGuestToGame(GAME_ID, guestForm())).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?error=game_full`);
    expect(createGuestPlayerMock).not.toHaveBeenCalled();
    expect(
      supabaseMock.__fromCalls
        .filter((c) => c.table === 'game_players' && c.method === 'is')
        .map((c) => c.args),
    ).toContainEqual(['withdrawn_at', null]);
  });

  it('stableford har ikke noe tak her → gjesten legges til', async () => {
    supabaseMock = buildSupabaseMock([
      ADMIN_ROLE_READ,
      gameRow('stableford', {}),
    ]);
    authedAsAdmin();

    const { addGuestToGame } = await import('./guestPlayerActions');
    await expect(addGuestToGame(GAME_ID, guestForm())).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(createGuestPlayerMock).toHaveBeenCalledTimes(1);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?status=guest_added`);
  });
});

describe('addGuestToGame — plassen følger teen (#2437), gjesten beholder kategorien sin (#3174)', () => {
  it('Skins på en tee uten juniorrating: gjesten lagres som junior og får herreplass', async () => {
    supabaseMock = buildSupabaseMock([
      ADMIN_ROLE_READ,
      gameRow('skins', {}, TEE_WITHOUT_JUNIORS),
    ]);
    authedAsAdmin();

    const { addGuestToGame } = await import('./guestPlayerActions');
    await expect(addGuestToGame(GAME_ID, guestForm('J'))).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(createGuestPlayerMock).toHaveBeenCalledTimes(1);
    expect(createGuestPlayerMock.mock.calls[0]?.[1]).toMatchObject({ tee: 'J' });
    expect(createGuestPlayerMock.mock.calls[0]?.[3]).toMatchObject({ seatTee: 'M' });
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?status=guest_added`);
  });
});

describe('a guest from before (#3174)', () => {
  const RAW = { name: 'Gjest Gjestesen', hcp: '18', tee: 'J' };
  function pickedForm(): FormData {
    const fd = guestForm('J');
    fd.set('guest_id', 'guest-before');
    return fd;
  }

  it.each([
    [true, 'guest-before'],
    [false, null],
  ])('in a round: may be used again %s → %s, with the tee the form chose', async (usable, again) => {
    supabaseMock = buildSupabaseMock([ADMIN_ROLE_READ, gameRow('skins', {}, TEE_WITHOUT_JUNIORS)]);
    authedAsAdmin();
    canUseGuestAgainMock.mockResolvedValueOnce(usable);

    const { addGuestToGame } = await import('./guestPlayerActions');
    await expect(addGuestToGame(GAME_ID, pickedForm())).rejects.toBeInstanceOf(RedirectError);

    expect(canUseGuestAgainMock).toHaveBeenCalledWith(ADMIN_ID, 'guest-before', RAW);
    expect(createGuestPlayerMock).toHaveBeenCalledWith(
      GAME_ID,
      { name: 'Gjest Gjestesen', hcpIndex: 18, tee: 'J' },
      { createdBy: ADMIN_ID },
      { again, seatTee: 'M' },
    );
  });

  it.each([
    [true, 'guest-before', 0],
    [false, 'new-guest', 1],
  ])('in the wizard: may be used again %s → %s', async (usable, id, made) => {
    supabaseMock = buildSupabaseMock([]);
    authedAsAdmin();
    canUseGuestAgainMock.mockResolvedValueOnce(usable);

    const { createGuestForWizard } = await import('./guestPlayerActions');
    expect(await createGuestForWizard(pickedForm())).toMatchObject({
      ok: true,
      player: { id, name: 'Gjest Gjestesen', hcp_index: 18, level: 'junior', isGuest: true },
      tee: 'J',
    });
    expect(canUseGuestAgainMock).toHaveBeenCalledWith(ADMIN_ID, 'guest-before', RAW);
    expect(createGuestUserMock).toHaveBeenCalledTimes(made);
  });

  it('a form without a picked guest asks nobody', async () => {
    supabaseMock = buildSupabaseMock([]);
    authedAsAdmin();
    const { createGuestForWizard } = await import('./guestPlayerActions');
    await createGuestForWizard(guestForm());
    expect(canUseGuestAgainMock).not.toHaveBeenCalled();
  });
});

describe('sendGuestResult — transport foran kjernen (#3138)', () => {
  function claimForm(): FormData {
    const fd = new FormData();
    fd.set('guest_user_id', ' guest-1 ');
    fd.set('guest_email', 'Kari@Example.com');
    return fd;
  }

  async function send(outcome: unknown): Promise<void> {
    supabaseMock = buildSupabaseMock([ADMIN_ROLE_READ]);
    authedAsAdmin();
    sendGuestResultCoreMock.mockResolvedValue(outcome);
    const { sendGuestResult } = await import('./guestPlayerActions');
    await expect(sendGuestResult(GAME_ID, claimForm())).rejects.toBeInstanceOf(RedirectError);
  }

  it('gir kjernen avsenderen fra sesjonen, gjesten og den rå adressen', async () => {
    await send({ ok: true, sentTo: 'kari@example.com', mail: 'sent' });
    expect(sendGuestResultCoreMock).toHaveBeenCalledWith({
      gameId: GAME_ID,
      actorUserId: ADMIN_ID,
      guestUserId: 'guest-1',
      rawEmail: 'Kari@Example.com',
      ip: '203.0.113.7',
    });
    expect(lastRedirect()).toBe(
      `/games/${GAME_ID}/spillere?status=guest_claim_sent&email=kari%40example.com`,
    );
  });

  it('en feilet e-post gir samme redirect som før', async () => {
    await send({ ok: true, sentTo: 'kari@example.com', mail: 'failed' });
    expect(lastRedirect()).toBe(
      `/games/${GAME_ID}/spillere?error=guest_claim_mail_failed&email=kari%40example.com`,
    );
  });

  it.each(['guest_email_taken', 'guest_claim_not_finished', 'rate_limited'])(
    '%s går tilbake til spillere-siden med koden',
    async (reason) => {
      await send({ ok: false, reason });
      expect(lastRedirect()).toBe(`/games/${GAME_ID}/spillere?error=${reason}`);
    },
  );

  it('guest_claim_not_maker tar med gjesten, så siden kan nevne navnet', async () => {
    await send({ ok: false, reason: 'guest_claim_not_maker' });
    expect(lastRedirect()).toBe(`/games/${GAME_ID}/spillere?error=guest_claim_not_maker&guest=guest-1`);
  });

  it('forbidden sender til forsiden, som requireAdminOrCreator gjorde', async () => {
    await send({ ok: false, reason: 'forbidden' });
    expect(lastRedirect()).toBe('/');
  });
});
