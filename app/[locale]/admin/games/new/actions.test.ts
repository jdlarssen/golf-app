import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildSupabaseMock,
  makeRedirectMock,
  RedirectError,
} from '@/tests/serverActionMocks';

/**
 * Unit tests for the "create game" server actions.
 *
 * The module exports two entry points (`createGameDraft`, `createAndPublishGame`)
 * that both delegate to a private `createGameInternal(formData, mode)`. The
 * mode determines whether the full validation set runs (publish) or just
 * the loose draft subset.
 *
 * #427: creation is open to ANY logged-in user. The action authenticates
 * FIRST (so it knows `isAdmin`, which decides where success lands), then
 * validates. There is no service-role bypass anymore — creator-owned RLS
 * (migration 0071) covers a non-admin's writes on the request-scoped client.
 *
 * #2441: a player who has not finished their profile no longer stops the
 * publish. The rule lives at the start (startScheduledGameCore), so publish
 * never calls `incomplete_profile_ids`.
 *
 * #1379: validation and DB failures are RETURNED as `{ error: <code> }`, never
 * redirected. The wizard keeps its whole state client-side, so a redirect back
 * to the create route remounted the form and wiped course, tee-off, format,
 * players and teams. Only success (and the dead-session auth gate) redirects —
 * a returned value therefore always means something went wrong.
 *
 * Sequence for the publish-mode happy path:
 *   1. auth.getUser  → redirect /login if absent
 *   2. users.is_admin lookup (the gate)
 *   3. (only with a `group_id` in the form) group_members membership lookup —
 *      #2433: before the payload, since a valid club makes the roster optional.
 *      Every test that posts a `group_id` queues this row right after the
 *      gate, also the ones that return early.
 *   4. buildGameInsertPayload (pure)
 *   5. isValidActiveGameMode
 *   6. parseOsloDateTimeLocal — required for publish
 *   7. parseSideTournamentFromFormData (pure)
 *   8. games.insert(...).select('id').single
 *   9. game_players.insert(rows)
 *  10. (publish only) notifyRosterInvites
 *  11. redirect (publish → /games/[id]/klar, #2458; a draft: admin →
 *      /admin/games/[id], else → /games/[id])
 */

const redirectMock = makeRedirectMock();
// #2458: the history type of the last locale redirect ('replace' for the
// receipt, undefined = the server action's default push).
let lastRedirectType: string | undefined;
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string } | string, type?: string) => {
    lastRedirectType = type;
    return redirectMock(typeof arg === 'string' ? arg : arg.href);
  },
}));
vi.mock('next-intl/server', () => ({
  getLocale: async () => 'no',
}));
// A match added to a cup expires the cup caches before the redirect.
vi.mock('next/cache', () => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }));

const notifyInvitedToGameMock = vi.fn<
  (...args: unknown[]) => Promise<void>
>(async () => undefined);
vi.mock('@/lib/notifications/notifyInvitedToGame', () => ({
  notifyInvitedToGame: (...args: unknown[]) =>
    notifyInvitedToGameMock(...args),
}));

// #2445: publishing notifies the roster through notifyRosterInvites (who gets
// the notice is tested there); here only that the action calls it, when, and
// that a failure never stops the publish.
const notifyRosterInvitesMock = vi.fn<
  (...args: unknown[]) => Promise<{ ok: true; invited: number } | { ok: false; reason: string }>
>(async () => ({ ok: true, invited: 0 }));
vi.mock('@/lib/games/notifyRosterInvites', () => ({
  notifyRosterInvites: (...args: unknown[]) => notifyRosterInvitesMock(...args),
}));

let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => supabaseMock,
}));

// #1009: publish-stien slår opp gjeste-ids (service-role) for å rute
// gjeste-rader forbi 0115-guarden. Ingen gjester i disse fixturene → tomt
// sett, så hele rosteren går request-klient-veien som før.
vi.mock('@/lib/games/createGuestPlayer', () => ({
  findGuestIds: vi.fn(async () => new Set<string>()),
}));

// 0251: whose guest it is. No fixture has another organiser's guest unless
// the test says so.
vi.mock('@/lib/games/guestOwnership', () => ({
  findForeignGuestIds: vi.fn(async () => new Set<string>()),
}));

// #2570: the guest-only tests insert guest rows through the service role.
// Only they reach it; every other fixture has no guests.
let adminMock: ReturnType<typeof buildSupabaseMock> | null = null;
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => adminMock ?? buildSupabaseMock([{ data: null, error: null }]),
}));

// What a try finds when its round is already there has its own tests.
const earlierRoundMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('@/lib/games/earlierRound', () => ({
  earlierRound: (...args: unknown[]) => earlierRoundMock(...args),
}));

// F2 (#272): server-action kaller isValidActiveGameMode før insert. Mocker
// til true så happy-path-testene fortsatt slipper gjennom; egne tester for
// validerings-stien er i lib/formats/validateGameMode.test.ts.
const validateGameModeMock = vi.fn<(slug: string) => Promise<boolean>>(
  async () => true,
);
vi.mock('@/lib/formats/validateGameMode', () => ({
  isValidActiveGameMode: (slug: string) => validateGameModeMock(slug),
}));

// #2321: the wizard's e-mail invitations. The sender has its own tests; here
// only who calls it, with what, and where the organiser lands.
const sendPublishInvitesMock = vi.fn<(...args: unknown[]) => Promise<{ failed: number }>>(
  async () => ({ failed: 0 }),
);
vi.mock('@/lib/games/sendPublishInvites', () => ({
  sendPublishInvites: (...args: unknown[]) => sendPublishInvitesMock(...args),
}));

function lastRedirect(): string | undefined {
  return redirectMock.mock.calls.at(-1)?.[0];
}

/** Build a FormData with key/value pairs (and any duplicates via append). */
function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [k, v] of Object.entries(entries)) data.set(k, v);
  return data;
}

// #902: a tee-off comfortably in the future so the past-tee-off guard never
// rejects these fixtures. Computed relative to now so it can't go stale the way
// a hard-coded date did. No test asserts the persisted tee-off value.
const FUTURE_TEE_OFF = (() => {
  const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
})();

/** Build a "minimum-valid publish payload" with 8 balanced players. */
function fullPublishFormData(overrides: Record<string, string> = {}): FormData {
  const base: Record<string, string> = {
    name: 'Vinter-cup',
    course_id: 'course-1',
    tee_box_id: 'tee-1',
    hcp_allowance_pct: '100',
    scheduled_tee_off_at: FUTURE_TEE_OFF,
    side_tournament_enabled: 'false',
  };
  for (let i = 0; i < 8; i++) {
    base[`player_${i}_id`] = `u${i}`;
    base[`player_${i}_team`] = String(Math.floor(i / 2) + 1);
    base[`player_${i}_flight`] = String(Math.floor(i / 2) < 2 ? 1 : 2);
  }
  for (const [k, v] of Object.entries(overrides)) base[k] = v;
  return fd(base);
}

/** Stub `auth.getUser` to return a signed-in user with the given id/email. */
function signIn(id: string, email?: string) {
  (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
    data: { user: email ? { id, email } : { id } },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  adminMock = null;
});

describe('createGameDraft', () => {
  it('auth gate: redirects to /login when no user is authenticated', async () => {
    supabaseMock = buildSupabaseMock([]);
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: null },
    });

    const { createGameDraft } = await import('./actions');

    await expect(createGameDraft(fd({ name: 'Test' }))).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(redirectMock).toHaveBeenCalledWith('/login');
  });

  it('validation (admin): returns { error: name_required } without navigating', async () => {
    // Gate runs first (reads is_admin), THEN buildGameInsertPayload rejects the
    // empty name. #1379: the code comes back as a return value — no redirect,
    // so the wizard stays mounted with everything the organiser filled in.
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    signIn('admin-1');

    const { createGameDraft } = await import('./actions');

    const res = await createGameDraft(fd({ name: '   ' }));
    expect(res).toEqual({ error: 'name_required' });
    expect(redirectMock).not.toHaveBeenCalled();
  });

  // F2 (#272): isValidActiveGameMode gating før insert.
  it('validation (admin): returns { error: invalid_game_mode } when slug not in formats table', async () => {
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    validateGameModeMock.mockResolvedValueOnce(false);
    signIn('admin-1');

    const { createGameDraft } = await import('./actions');

    const res = await createGameDraft(
      fd({ name: 'Tester', side_tournament_enabled: 'false' }),
    );
    expect(res).toEqual({ error: 'invalid_game_mode' });
    expect(redirectMock).not.toHaveBeenCalled();
    expect(validateGameModeMock).toHaveBeenCalled();
  });

  it('happy path (admin draft): inserts game row + game_players, redirects with ?status=draft_created', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // gate: users.is_admin
      { data: { id: 'new-game-1' }, error: null }, // games.insert(...).select.single
      { data: null, error: null }, // game_players.insert
    ]);
    signIn('admin-1');

    const { createGameDraft } = await import('./actions');

    await expect(
      createGameDraft(
        fd({
          name: 'Vinter-cup-draft',
          // Draft doesn't require course/tee/full roster — minimal payload OK.
          side_tournament_enabled: 'false',
        }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/admin/games/new-game-1?status=draft_created');
  });
});

describe('createGameInternal — open to any logged-in user (#427)', () => {
  it('regular non-admin: creates draft on the request-scoped client, lands on game-home', async () => {
    // Was redirected to `/` pre-#427 (admin/trusted-only). Now allowed: the
    // write runs on the request-scoped client (creator-owned RLS covers it),
    // created_by captures the user, and they land on the player game-home.
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null }, // gate: not admin
      { data: { id: 'reg-game-1' }, error: null }, // games.insert
      { data: null, error: null }, // game_players.insert
    ]);
    signIn('reg-1', 'random@example.com');

    const { createGameDraft } = await import('./actions');

    await expect(
      createGameDraft(fd({ name: 'Kompis-cup', side_tournament_enabled: 'false' })),
    ).rejects.toBeInstanceOf(RedirectError);

    // Non-admin success → game-home, not /admin/*. A draft has no receipt
    // (#2458) and keeps the default push.
    expect(lastRedirect()).toBe('/games/reg-game-1');
    expect(lastRedirectType).toBeUndefined();

    // The write landed on the request-scoped client (no service-role bypass).
    const gamesInsert = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'insert',
    );
    expect(gamesInsert).toBeDefined();
    expect((gamesInsert!.args[0] as { created_by: string }).created_by).toBe(
      'reg-1',
    );
  });

  it('regular non-admin: validation errors come back as a code, not a navigation', async () => {
    // Pre-#1379 this asserted WHERE the error bounced (/opprett-spill vs
    // /admin/games/new). There is no bounce anymore — the same code reaches
    // both routes as a return value, so the question is now "right code, no
    // navigation".
    supabaseMock = buildSupabaseMock([{ data: { is_admin: false }, error: null }]);
    signIn('reg-1', 'random@example.com');

    const { createGameDraft } = await import('./actions');

    const res = await createGameDraft(fd({ name: '   ' }));
    expect(res).toEqual({ error: 'name_required' });
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('regular non-admin publish: a pending player does not stop the publish (#2441)', async () => {
    // The fixture would answer u1 as pending if anything asked: publish must
    // not ask. The start gate is where a missing profile stops the round.
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: false }, error: null }, // gate
        { data: { id: 'reg-game-pending' }, error: null }, // games.insert
        { data: null, error: null }, // game_players.insert
      ],
      { incomplete_profile_ids: [{ id: 'u1' }] },
    );
    signIn('reg-1', 'random@example.com');

    const { createAndPublishGame } = await import('./actions');

    await expect(
      createAndPublishGame(fullPublishFormData()),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(
      supabaseMock.__fromCalls.some((c) => c.table === 'games' && c.method === 'insert'),
    ).toBe(true);
    expect(supabaseMock.__rpcCalls.map((c) => c.name)).not.toContain('incomplete_profile_ids');
    expect(lastRedirect()).toBe('/games/reg-game-pending/klar');
  });
});

describe('createGameDraft — start_type (#2258)', () => {
  // The insert writes the wizard's «Shotgun-start»; without the field (an older
  // tab) a new round starts from the first tee.
  it.each([
    ['shotgun', 'shotgun'],
    [undefined, 'first_tee'],
  ] as const)('form start_type %j → games.insert start_type %s', async (raw, expected) => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null }, // gate: not admin
      { data: { id: 'st-game-1' }, error: null }, // games.insert
      { data: null, error: null }, // game_players.insert
    ]);
    signIn('reg-1', 'random@example.com');
    const fields: Record<string, string> = { name: 'Høstscramble', side_tournament_enabled: 'false' };
    if (raw !== undefined) fields.start_type = raw;

    const { createGameDraft } = await import('./actions');
    await expect(createGameDraft(fd(fields))).rejects.toBeInstanceOf(RedirectError);

    const gamesInsert = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'insert',
    );
    expect((gamesInsert!.args[0] as { start_type: string }).start_type).toBe(expected);
  });
});

describe('createGameDraft — «Minn gjengen på runden» (#2450)', () => {
  function reminderInsert() {
    const insert = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'insert',
    );
    return (insert!.args[0] as { evening_reminder: boolean }).evening_reminder;
  }

  it.each([
    ['on', { evening_reminder: '1' }, true],
    ['off in the wizard', { evening_reminder: '' }, false],
    ['a post without the field', {}, true],
  ] as const)('%s → evening_reminder %s in the row', async (_label, form, expected) => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null }, // gate
      { data: { id: 'er-game-1' }, error: null }, // games.insert
      { data: null, error: null }, // game_players.insert
    ]);
    signIn('reg-1', 'random@example.com');

    const { createGameDraft } = await import('./actions');
    await expect(
      createGameDraft(fd({ name: 'Lørdagsrunden', side_tournament_enabled: 'false', ...form })),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(reminderInsert()).toBe(expected);
  });
});

describe('createGameDraft — «Gjenta hver uke» (#2460)', () => {
  function repeatInsert() {
    const insert = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'insert',
    );
    return (insert!.args[0] as { repeat_weekly: boolean }).repeat_weekly;
  }

  it('writes the switch for a standalone round', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null }, // gate
      { data: { id: 'rw-game-1' }, error: null }, // games.insert
      { data: null, error: null }, // game_players.insert
    ]);
    signIn('reg-1', 'random@example.com');

    const { createGameDraft } = await import('./actions');
    await expect(
      createGameDraft(fd({ name: 'Lørdagsrunden', side_tournament_enabled: 'false', repeat_weekly: '1' })),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(repeatInsert()).toBe(true);
  });

  it('writes off for a round with tee-off «Nå», whatever the form says', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null }, // gate
      { data: { id: 'rw-game-2' }, error: null }, // games.insert
      { data: null, error: null }, // game_players.insert
    ]);
    signIn('reg-1', 'random@example.com');

    const { createGameDraft } = await import('./actions');
    await expect(
      createGameDraft(
        fd({ name: 'Rett ut', side_tournament_enabled: 'false', tee_off_now: '1', repeat_weekly: '1' }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(repeatInsert()).toBe(false);
  });

  it('writes off for a club tournament, whatever the form says', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null }, // gate
      { data: { group_id: 'club-1', groups: { valid_until: null } }, error: null }, // group_members
      { data: { id: 'rw-game-3' }, error: null }, // games.insert
      { data: null, error: null }, // game_players.insert
    ]);
    signIn('reg-1', 'random@example.com');

    const { createGameDraft } = await import('./actions');
    await expect(
      createGameDraft(
        fd({ name: 'Klubbmesterskap', side_tournament_enabled: 'false', group_id: 'club-1', repeat_weekly: '1' }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(repeatInsert()).toBe(false);
  });
});

describe('createGameDraft — hull for sideturneringen (#2283)', () => {
  const SIDE_ON = { name: 'Sidekonk', side_tournament_enabled: 'true' };

  function gamesInsert() {
    return supabaseMock.__fromCalls.find((c) => c.table === 'games' && c.method === 'insert');
  }

  function queueDraft() {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null }, // gate: not admin
      { data: { id: 'hole-game-1' }, error: null }, // games.insert
      { data: null, error: null }, // game_players.insert
    ]);
    signIn('reg-1', 'random@example.com');
  }

  it('writes the hole per slot; a slot without a hole is a null element', async () => {
    queueDraft();
    const { createGameDraft } = await import('./actions');
    await expect(
      createGameDraft(
        fd({
          ...SIDE_ON,
          side_ld_count: '1',
          side_ld_hole_1: '9',
          side_ctp_count: '2',
          side_ctp_hole_1: '',
          side_ctp_hole_2: '7',
        }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    const row = gamesInsert()!.args[0] as Record<string, unknown>;
    expect(row.side_ld_count).toBe(1);
    expect(row.side_ld_holes).toEqual([9]);
    expect(row.side_ctp_count).toBe(2);
    expect(row.side_ctp_holes).toEqual([null, 7]);
  });

  it('writes null columns when the toggle is on but no slot has a hole', async () => {
    queueDraft();
    const { createGameDraft } = await import('./actions');
    await expect(
      createGameDraft(fd({ ...SIDE_ON, side_ld_count: '1', side_ld_hole_1: '', side_ctp_count: '0' })),
    ).rejects.toBeInstanceOf(RedirectError);

    const row = gamesInsert()!.args[0] as Record<string, unknown>;
    expect(row.side_ld_holes).toBeNull();
    expect(row.side_ctp_holes).toBeNull();
  });

  it('ignores a hole field while the toggle is off', async () => {
    queueDraft();
    const { createGameDraft } = await import('./actions');
    await expect(
      createGameDraft(
        fd({
          name: 'Uten sidekonk',
          side_tournament_enabled: 'false',
          side_ld_count: '1',
          side_ld_hole_1: '9',
        }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    const row = gamesInsert()!.args[0] as Record<string, unknown>;
    expect(row.side_ld_holes).toBeNull();
    expect(row.side_ctp_holes).toBeNull();
  });

  it.each([
    ['bad_side_ld_holes', { side_ld_count: '2', side_ld_hole_1: '9', side_ld_hole_2: '9' }],
    ['bad_side_ctp_holes', { side_ctp_count: '2', side_ctp_hole_1: '4', side_ctp_hole_2: '4' }],
    ['bad_side_ld_holes', { side_ld_count: '1', side_ld_hole_1: '19' }],
  ] as const)('%s: two slots on one hole (or a hole outside 1–18) is refused before any write', async (code, fields) => {
    supabaseMock = buildSupabaseMock([{ data: { is_admin: false }, error: null }]);
    signIn('reg-1', 'random@example.com');

    const { createGameDraft } = await import('./actions');
    const res = await createGameDraft(fd({ ...SIDE_ON, ...fields }));

    expect(res).toEqual({ error: code });
    expect(gamesInsert()).toBeUndefined();
    expect(redirectMock).not.toHaveBeenCalled();
  });
});

describe('tee-off «Nå» (#2463)', () => {
  function gamesInsertTeeOff() {
    const insert = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'insert',
    );
    return (insert?.args[0] as { scheduled_tee_off_at: string | null }).scheduled_tee_off_at;
  }

  it('publish with «Nå» writes the moment of publishing, whatever the field holds', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null }, // gate
      { data: { id: 'now-game-1' }, error: null }, // games.insert
      { data: null, error: null }, // game_players.insert
    ]);
    signIn('reg-1', 'random@example.com');
    const { createAndPublishGame } = await import('./actions');

    const before = Date.now();
    // An hour-old wall clock would be refused on its own (#902); «Nå» wins.
    await expect(
      createAndPublishGame(
        fullPublishFormData({ tee_off_now: '1', scheduled_tee_off_at: '2020-01-01T09:00' }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    const at = Date.parse(gamesInsertTeeOff() ?? '');
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(Date.now());
    expect(lastRedirect()).toBe('/games/now-game-1/klar');
  });

  it('a draft with «Nå» saves no tee-off', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null }, // gate
      { data: { id: 'now-draft-1' }, error: null }, // games.insert
      { data: null, error: null }, // game_players.insert
    ]);
    signIn('reg-1', 'random@example.com');
    const { createGameDraft } = await import('./actions');

    await expect(
      createGameDraft(
        fd({ name: 'Rett ut', side_tournament_enabled: 'false', tee_off_now: '1', scheduled_tee_off_at: FUTURE_TEE_OFF }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(gamesInsertTeeOff()).toBeNull();
  });
});

describe('cup link (#2207)', () => {
  function gamesInsertPayload() {
    const insert = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'insert',
    );
    return insert?.args[0] as { tournament_id: string | null; tournament_match_label: string | null };
  }

  it('a cup the caller does not manage: the game is created without the link', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: false }, error: null }, // gate
        { data: { id: 'reg-game-cup' }, error: null }, // games.insert
        { data: null, error: null }, // game_players.insert
      ],
      { can_manage_tournament: false },
    );
    signIn('reg-1', 'random@example.test');

    const { createGameDraft } = await import('./actions');
    await expect(
      createGameDraft(
        fd({
          name: 'Kompis-cup',
          side_tournament_enabled: 'false',
          tournament_id: 'someone-elses-cup',
          tournament_match_label: 'Kamp 1',
        }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(supabaseMock.__rpcCalls).toContainEqual({
      name: 'can_manage_tournament',
      params: { p_tournament_id: 'someone-elses-cup' },
    });
    expect(gamesInsertPayload()).toMatchObject({ tournament_id: null, tournament_match_label: null });
  });

  it('the cup organiser: the game is linked to the cup', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: false }, error: null },
        { data: { id: 'org-game-cup' }, error: null },
        { data: null, error: null },
      ],
      { can_manage_tournament: true },
    );
    signIn('org-1', 'organiser@example.test');

    const { createGameDraft } = await import('./actions');
    await expect(
      createGameDraft(
        fd({
          name: 'Kamp',
          side_tournament_enabled: 'false',
          tournament_id: 'my-cup',
          tournament_match_label: 'Kamp 1',
        }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(gamesInsertPayload()).toMatchObject({ tournament_id: 'my-cup', tournament_match_label: 'Kamp 1' });
    expect(lastRedirect()).toBe('/admin/cup/my-cup?status=match_added');
  });
});

describe('createAndPublishGame', () => {
  // #2458: the receipt is for a plain publish. A cup match and a publish whose
  // e-mail invitations failed keep the redirects they had.
  it('a published cup match still goes to the cup, not the receipt', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: false }, error: null },
        { data: { id: 'org-game-cup' }, error: null },
        { data: null, error: null },
      ],
      { can_manage_tournament: true },
    );
    signIn('org-1', 'organiser@example.test');

    const { createAndPublishGame } = await import('./actions');
    await expect(
      createAndPublishGame(
        fullPublishFormData({ tournament_id: 'my-cup', tournament_match_label: 'Kamp 1' }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    const insert = supabaseMock.__fromCalls.find((c) => c.table === 'games' && c.method === 'insert');
    expect(insert!.args[0]).toMatchObject({ tournament_id: 'my-cup', status: 'scheduled' });
    expect(lastRedirect()).toBe('/admin/cup/my-cup?status=match_added');
  });

  it('an organiser whose e-mail invitations failed lands on «Styr spillere» with the banner', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false, name: 'Ola' }, error: null }, // gate
      { data: { id: 'game-inv' }, error: null }, // games.insert.select.single
      { data: null, error: null }, // game_players.insert
    ]);
    signIn('org-1', 'organiser@example.test');
    sendPublishInvitesMock.mockResolvedValueOnce({ failed: 1 });

    const { createAndPublishGame } = await import('./actions');
    const publishData = fullPublishFormData();
    publishData.append('invite_email', 'a@example.com');
    await expect(createAndPublishGame(publishData)).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/games/game-inv/spillere?error=invites_failed');
  });

  it('validation (admin): returns { error: course_required } when course is missing on publish', async () => {
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    signIn('admin-1');

    const { createAndPublishGame } = await import('./actions');

    const res = await createAndPublishGame(
      fullPublishFormData({ course_id: '' }), // drop course
    );
    expect(res).toEqual({ error: 'course_required' });
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('a roster player without a completed profile does not stop the publish (#2441)', async () => {
    // The fixture would answer u1 as pending if anything asked. Publishing
    // goes through; the round starts once the profile is done.
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // gate
        { data: { id: 'game-pending' }, error: null }, // games.insert.select.single
        { data: null, error: null }, // game_players.insert
      ],
      { incomplete_profile_ids: [{ id: 'u1' }] },
    );
    signIn('admin-1');

    const { createAndPublishGame } = await import('./actions');

    await expect(
      createAndPublishGame(fullPublishFormData()),
    ).rejects.toBeInstanceOf(RedirectError);
    const insert = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'insert',
    );
    expect((insert!.args[0] as { status: string }).status).toBe('scheduled');
    expect(supabaseMock.__rpcCalls.map((c) => c.name)).not.toContain('incomplete_profile_ids');
    expect(lastRedirect()).toBe('/games/game-pending/klar');
  });

  it('happy path (publish): inserts scheduled game, redirects to the receipt', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // gate
        { data: { id: 'new-game-2' }, error: null }, // games.insert.select.single
        { data: null, error: null }, // game_players.insert
      ],
    );
    signIn('admin-1');

    const { createAndPublishGame } = await import('./actions');

    await expect(
      createAndPublishGame(fullPublishFormData()),
    ).rejects.toBeInstanceOf(RedirectError);
    // #2458: the receipt, replacing the wizard in the history.
    expect(lastRedirect()).toBe('/games/new-game-2/klar');
    expect(lastRedirectType).toBe('replace');
  });

  it('#3105: a player\'s own tee is written; the round\'s tee and a tee off the course are null', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // gate
        { data: [{ id: 'tee-1' }, { id: 'tee-red' }], error: null }, // the course's tees
        { data: { id: 'new-game-3105' }, error: null }, // games.insert.select.single
        { data: null, error: null }, // game_players.insert
      ],
    );
    signIn('admin-1');

    const { createAndPublishGame } = await import('./actions');

    await expect(
      createAndPublishGame(
        fullPublishFormData({
          player_u1_tee_box: 'tee-red',
          player_u2_tee_box: 'tee-1',
          player_u3_tee_box: 'tee-elsewhere',
          player_u4_tee_box: '',
        }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    const teeRead = supabaseMock.__fromCalls.find(
      (c) => c.table === 'tee_boxes' && c.method === 'eq',
    );
    expect(teeRead?.args).toEqual(['course_id', 'course-1']);
    const insert = supabaseMock.__fromCalls.find(
      (c) => c.table === 'game_players' && c.method === 'insert',
    );
    const rows = insert?.args[0] as Array<{ user_id: string; tee_box_id: string | null }>;
    expect(Object.fromEntries(rows.map((r) => [r.user_id, r.tee_box_id]))).toEqual({
      u0: null,
      u1: 'tee-red',
      u2: null,
      u3: null,
      u4: null,
      u5: null,
      u6: null,
      u7: null,
    });
  });

  it('#3105: no own tee in the form → the course\'s tees are not read', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // gate
        { data: { id: 'new-game-2' }, error: null }, // games.insert.select.single
        { data: null, error: null }, // game_players.insert
      ],
    );
    signIn('admin-1');

    const { createAndPublishGame } = await import('./actions');

    await expect(createAndPublishGame(fullPublishFormData())).rejects.toBeInstanceOf(RedirectError);
    expect(supabaseMock.__fromCalls.some((c) => c.table === 'tee_boxes')).toBe(false);
  });

  it('happy path (fourball publish): persists mode_config with allowance_pct from form', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // gate
        { data: { id: 'new-game-4ball' }, error: null }, // games.insert.select.single
        { data: null, error: null }, // game_players.insert
      ],
    );
    signIn('admin-1');

    const { createAndPublishGame } = await import('./actions');

    await expect(
      createAndPublishGame(
        fd({
          name: 'Fourball 1',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          hcp_allowance_pct: '100',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          side_tournament_enabled: 'false',
          game_mode: 'fourball_matchplay',
          fourball_allowance_pct: '85',
          player_0_id: 'u0',
          player_0_team: '1',
          player_0_flight: '1',
          player_1_id: 'u1',
          player_1_team: '1',
          player_1_flight: '1',
          player_2_id: 'u2',
          player_2_team: '2',
          player_2_flight: '2',
          player_3_id: 'u3',
          player_3_team: '2',
          player_3_flight: '2',
        }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/games/new-game-4ball/klar');

    const insertCall = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'insert',
    );
    expect(insertCall).toBeDefined();
    const insertRow = insertCall!.args[0] as { game_mode: string; mode_config: unknown };
    expect(insertRow.game_mode).toBe('fourball_matchplay');
    expect(insertRow.mode_config).toEqual({
      kind: 'fourball_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 85,
      // #2997 (F15): a new four-ball match gives the share of the difference.
      match_strokes: 'difference',
      // #2941 (F17): and the higher par its extra strokes.
      par_strokes: 'difference',
    });
  });

  it('fourball publish uten allowance: returnerer { error: bad_allowance }', async () => {
    // Validator-en (`validateFourballMatchplay`) krever eksplisitt
    // `fourball_allowance_pct` ved publish. Tom/manglende verdi → bad_allowance.
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    signIn('admin-1');

    const { createAndPublishGame } = await import('./actions');

    const res = await createAndPublishGame(
      fd({
        name: 'Fourball uten allowance',
        course_id: 'course-1',
        tee_box_id: 'tee-1',
        hcp_allowance_pct: '100',
        scheduled_tee_off_at: FUTURE_TEE_OFF,
        side_tournament_enabled: 'false',
        game_mode: 'fourball_matchplay',
        // Bevisst dropper fourball_allowance_pct
        player_0_id: 'u0',
        player_0_team: '1',
        player_0_flight: '1',
        player_1_id: 'u1',
        player_1_team: '1',
        player_1_flight: '1',
        player_2_id: 'u2',
        player_2_team: '2',
        player_2_flight: '2',
        player_3_id: 'u3',
        player_3_team: '2',
        player_3_flight: '2',
      }),
    );

    expect(res).toEqual({ error: 'bad_allowance' });
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('publish med tee-off i fortid: returnerer { error: tee_off_in_past } (#902)', async () => {
    // The guard fires after the tee-off parse, before the pending-gate RPC and
    // the games.insert — so only the is_admin gate row is consumed, and no write
    // should happen.
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    signIn('admin-1');

    const { createAndPublishGame } = await import('./actions');

    const res = await createAndPublishGame(
      fullPublishFormData({ scheduled_tee_off_at: '2020-01-01T09:00' }),
    );

    expect(res).toEqual({ error: 'tee_off_in_past' });
    expect(redirectMock).not.toHaveBeenCalled();
    expect(
      supabaseMock.__fromCalls.find(
        (c) => c.table === 'games' && c.method === 'insert',
      ),
    ).toBeUndefined();
  });

  it('happy path (stableford publish): inserts solo game with mode_config={team_size:1}, no net-to-par flag (#2738), rule-book countback (#2940)', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // gate
        { data: { id: 'new-game-stbl' }, error: null }, // games.insert.select.single
        { data: null, error: null }, // game_players.insert
      ],
    );
    signIn('admin-1');

    const { createAndPublishGame } = await import('./actions');

    await expect(
      createAndPublishGame(
        fd({
          name: 'Solo Cup',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          hcp_allowance_pct: '100',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          side_tournament_enabled: 'false',
          game_mode: 'stableford',
          player_0_id: 'u1',
          player_1_id: 'u2',
        }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/games/new-game-stbl/klar');

    const insertCall = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'insert',
    );
    expect(insertCall).toBeDefined();
    const insertRow = (insertCall!.args[0] as { game_mode: string; mode_config: unknown });
    expect(insertRow.game_mode).toBe('stableford');
    // #2738: a new stableford game ranks on points only, so it gets no
    // net-to-par flag. #2940: it counts a tie back by the rule book.
    expect(insertRow.mode_config).toEqual({
      kind: 'stableford',
      team_size: 1,
      points_table: 'standard',
      countback: 'rulebook',
    });

    const playersInsertCall = supabaseMock.__fromCalls.find(
      (c) => c.table === 'game_players' && c.method === 'insert',
    );
    expect(playersInsertCall).toBeDefined();
    const rows = playersInsertCall!.args[0] as Array<{ team_number: number | null; flight_number: number | null }>;
    expect(rows.every((r) => r.team_number === null)).toBe(true);
    expect(rows.every((r) => r.flight_number === null)).toBe(true);
  });
  it('happy path (strokeplay publish): stamps net-to-par ranking on the new game (#2253)', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // gate
        { data: { id: 'new-game-sp' }, error: null }, // games.insert.select.single
        { data: null, error: null }, // game_players.insert
      ],
    );
    signIn('admin-1');

    const { createAndPublishGame } = await import('./actions');

    await expect(
      createAndPublishGame(
        fd({
          name: 'Slagspill',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          hcp_allowance_pct: '100',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          side_tournament_enabled: 'false',
          game_mode: 'solo_strokeplay',
          player_0_id: 'u1',
          player_1_id: 'u2',
        }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    const insertCall = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'insert',
    );
    const insertRow = insertCall!.args[0] as { game_mode: string; mode_config: unknown };
    expect(insertRow.game_mode).toBe('solo_strokeplay');
    expect(insertRow.mode_config).toEqual({
      kind: 'solo_strokeplay',
      team_size: 1,
      ranking: 'net_to_par',
      countback: 'rulebook',
    });
  });
});

describe('wolf rotation rule on publish (#2314)', () => {
  it('a new wolf game is stamped with the catch-up rule', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // gate
        { data: { id: 'new-game-wolf' }, error: null }, // games.insert.select.single
        { data: null, error: null }, // game_players.insert
      ],
    );
    signIn('admin-1');

    const { createAndPublishGame } = await import('./actions');

    await expect(
      createAndPublishGame(
        fd({
          name: 'Torsdags-wolf',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          hcp_allowance_pct: '100',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          side_tournament_enabled: 'false',
          game_mode: 'wolf',
          wolf_scoring: 'net',
          player_0_id: 'u1',
          player_1_id: 'u2',
          player_2_id: 'u3',
          player_3_id: 'u4',
        }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    const insertCall = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'insert',
    );
    const insertRow = insertCall!.args[0] as { game_mode: string; mode_config: unknown };
    expect(insertRow.game_mode).toBe('wolf');
    expect(insertRow.mode_config).toMatchObject({ kind: 'wolf', wolf_rotation: 'catch_up' });
  });
});

describe('invite-notify ved publisering (#182 → #2445)', () => {
  it('publish: kaller notifyRosterInvites én gang med spillet og kalleren', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null },
        { data: { id: 'game-with-notify' }, error: null },
        { data: null, error: null },
      ],
    );
    signIn('admin-1');

    const { createAndPublishGame } = await import('./actions');
    await expect(
      createAndPublishGame(fullPublishFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(notifyRosterInvitesMock).toHaveBeenCalledTimes(1);
    expect(notifyRosterInvitesMock).toHaveBeenCalledWith({
      gameId: 'game-with-notify',
      inviterUserId: 'admin-1',
    });
    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
  });

  it('utkast med spillere: ingen varsler', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: { id: 'draft-with-players' }, error: null },
      { data: null, error: null },
    ]);
    signIn('admin-1');

    const { createGameDraft } = await import('./actions');
    await expect(
      createGameDraft(fullPublishFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    const playersInsert = supabaseMock.__fromCalls.find(
      (c) => c.table === 'game_players' && c.method === 'insert',
    );
    expect(playersInsert!.args[0]).toHaveLength(8);
    expect(notifyRosterInvitesMock).not.toHaveBeenCalled();
    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
    expect(lastRedirect()).toBe('/admin/games/draft-with-players?status=draft_created');
  });

  it('publiseringen går gjennom selv om notifyRosterInvites kaster', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    notifyRosterInvitesMock.mockRejectedValueOnce(new Error('boom'));

    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null },
        { data: { id: 'game-notify-rejected' }, error: null },
        { data: null, error: null },
      ],
    );
    signIn('admin-1');

    const { createAndPublishGame } = await import('./actions');
    await expect(
      createAndPublishGame(fullPublishFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(
      supabaseMock.__fromCalls.some((c) => c.table === 'games' && c.method === 'insert'),
    ).toBe(true);
    expect(notifyRosterInvitesMock).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith(
      '[createGameInternal] roster invites failed',
      expect.objectContaining({ gameId: 'game-notify-rejected' }),
    );
    expect(lastRedirect()).toBe('/games/game-notify-rejected/klar');
    consoleError.mockRestore();
  });

  it('draft uten spillere: ingen notify-kall fyres', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: { id: 'empty-draft' }, error: null },
      { data: null, error: null },
    ]);
    signIn('admin-1');

    const { createGameDraft } = await import('./actions');
    await expect(
      createGameDraft(fd({ name: 'Tom-cup', side_tournament_enabled: 'false' })),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
    expect(notifyRosterInvitesMock).not.toHaveBeenCalled();
  });
});

/**
 * #737 chaos-injection: createGameInternal inserted `games` then `game_players`
 * with NO rollback. A failed player insert after the game row committed left an
 * orphan game with no players — the creator saw an empty, broken round in their
 * lists. The fix deletes the committed game (the creator has DELETE-RLS on own
 * games, 0071; game_players follow via FK cascade), mirroring #675.
 */
describe('createGameInternal — rollback on player-insert failure (#737)', () => {
  it('deletes the committed games row when game_players insert fails, then shows db_players', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // gate: users.is_admin
      { data: { id: 'g-orphan' }, error: null }, // games.insert(...).select.single
      { data: null, error: { message: 'boom' } }, // game_players.insert FAILS
      { data: null, error: null }, // rollback: games.delete().eq('id','g-orphan')
    ]);
    signIn('admin-1');

    const { createGameDraft } = await import('./actions');
    const res = await createGameDraft(
      fd({ name: 'Orphan-test', side_tournament_enabled: 'false' }),
    );

    // The committed game row is rolled back — no half-built game is left behind.
    const del = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'delete',
    );
    expect(del, 'games.delete issued for rollback').toBeDefined();
    const eqCall = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'eq',
    );
    expect(eqCall!.args).toEqual(['id', 'g-orphan']);
    // A localized error surfaces (never a silent orphan) — as a return value,
    // so the wizard can show it without losing what the organiser typed.
    expect(res).toEqual({ error: 'db_players' });
    expect(redirectMock).not.toHaveBeenCalled();
  });
});

describe('one press gives one round', () => {
  const ID = '22222222-2222-4222-8222-222222222222';
  const taken = { data: null, error: { code: '23505', message: 'duplicate key' } };
  const form = () => {
    const data = fullPublishFormData({ id: ID });
    data.append('invite_email', 'a@example.test');
    return data;
  };
  const writes = (client = supabaseMock) =>
    client.__fromCalls.filter((c) => ['insert', 'update', 'delete'].includes(c.method)).map((c) => `${c.method} ${c.table}`);
  /** The gate, the round that is already there, and then `rest`. */
  const secondTry = (...rest: { data: unknown; error: unknown }[]) => {
    supabaseMock = buildSupabaseMock([{ data: { is_admin: false, name: 'Ola' }, error: null }, taken, ...rest]);
    signIn('me');
  };

  it('the id of the form is the id of the round; one that is no uuid is left out', async () => {
    const { createAndPublishGame } = await import('./actions');
    for (const [id, sent] of [[ID, ID], ['tull', undefined]]) {
      supabaseMock = buildSupabaseMock([
        { data: { is_admin: false }, error: null },
        { data: { id: 'made' }, error: null },
        { data: null, error: null },
      ]);
      signIn('me');
      await expect(createAndPublishGame(fullPublishFormData({ id: id! }))).rejects.toBeInstanceOf(RedirectError);
      const insert = supabaseMock.__fromCalls.find((c) => c.method === 'insert' && c.table === 'games');
      expect((insert!.args[0] as { id?: string }).id).toBe(sent);
      expect(earlierRoundMock).not.toHaveBeenCalled();
    }
  });

  it('the round is there with everyone: nothing is written, what is not sent is sent, and you land on it', async () => {
    secondTry();
    earlierRoundMock.mockResolvedValueOnce({ kind: 'same', regular: [], guests: [] });
    const { createAndPublishGame } = await import('./actions');
    await expect(createAndPublishGame(form())).rejects.toBeInstanceOf(RedirectError);

    expect(writes()).toEqual(['insert games']);
    expect(notifyRosterInvitesMock).toHaveBeenCalledWith({ gameId: ID, inviterUserId: 'me' });
    expect(sendPublishInvitesMock).toHaveBeenCalledWith(expect.objectContaining({ gameId: ID, once: true }));
    expect(lastRedirect()).toBe(`/games/${ID}/klar`);
  });

  it('the players are missing: they are written, and a failure never deletes the round', async () => {
    const regular = [{ game_id: ID, user_id: 'u0' }];
    const { createAndPublishGame } = await import('./actions');
    secondTry({ data: null, error: null });
    earlierRoundMock.mockResolvedValue({ kind: 'same', regular, guests: [] });
    await expect(createAndPublishGame(form())).rejects.toBeInstanceOf(RedirectError);
    expect(supabaseMock.__fromCalls.find((c) => c.table === 'game_players')?.args).toEqual([regular]);

    secondTry({ data: null, error: { message: 'boom' } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await createAndPublishGame(form())).toEqual({ error: 'db_players' });
    expect(writes()).toEqual(['insert games', 'insert game_players']);
    earlierRoundMock.mockReset();
  });

  it.each([
    ['nobody is in it: it is taken away', { data: [], error: null }, true],
    ['another try has filled it: it stays', { data: [{ user_id: 'u0' }], error: null }, false],
    ['who is in it cannot be read: it stays', { data: null, error: { message: 'down' } }, false],
  ])('the players fail for the try that made the round, and %s', async (_label, roster, away) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null },
      { data: { id: ID }, error: null },
      { data: null, error: { message: 'timeout' } },
      { data: [{ id: ID }], error: null },
    ]);
    adminMock = buildSupabaseMock([roster]);
    signIn('me');
    const { createAndPublishGame } = await import('./actions');
    expect(await createAndPublishGame(form())).toEqual({ error: 'db_players' });
    expect(writes()).toEqual(['insert games', 'insert game_players', ...(away ? ['delete games'] : [])]);
  });

  it('two tries at once: players the other one wrote are no failure', async () => {
    earlierRoundMock.mockResolvedValueOnce({ kind: 'same', regular: [], guests: [] });
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null },
      { data: { id: ID }, error: null },
      taken,
    ]);
    signIn('me');
    const { createAndPublishGame } = await import('./actions');
    await expect(createAndPublishGame(form())).rejects.toBeInstanceOf(RedirectError);
    expect(writes()).toEqual(['insert games', 'insert game_players']);
  });

  describe.each([
    ['the try that made the round', () => {
      supabaseMock = buildSupabaseMock([{ data: { is_admin: false }, error: null }, { data: { id: ID }, error: null }, taken]);
      signIn('me');
    }],
    ['a second try', () => {
      secondTry(taken);
      earlierRoundMock.mockResolvedValueOnce({ kind: 'same', regular: [{ game_id: ID, user_id: 'u0' }], guests: [] });
    }],
    ['a second try that gets its own written', () => {
      secondTry({ data: null, error: null });
      earlierRoundMock.mockResolvedValueOnce({ kind: 'same', regular: [{ game_id: ID, user_id: 'u0' }], guests: [] });
    }],
  ])('another try writes the players at the same time as %s: the round is read again before anyone is told', (_label, start) => {
    it.each([
      ['differs', 'already_created'],
      ['unusable', 'no_answer'],
    ])('%s: nobody is told, and the form says %s', async (kind, error) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      start();
      earlierRoundMock.mockResolvedValueOnce({ kind });
      const { createAndPublishGame } = await import('./actions');
      expect(await createAndPublishGame(form())).toEqual({ error });
      expect(writes()).toEqual(['insert games', 'insert game_players']);
      expect(notifyRosterInvitesMock).not.toHaveBeenCalled();
      expect(sendPublishInvitesMock).not.toHaveBeenCalled();
    });
  });

  it('the round has started: nothing is written or sent, and you land on it', async () => {
    secondTry();
    earlierRoundMock.mockResolvedValueOnce({ kind: 'started' });
    const { createAndPublishGame } = await import('./actions');
    await expect(createAndPublishGame(form())).rejects.toBeInstanceOf(RedirectError);
    expect(writes()).toEqual(['insert games']);
    expect(notifyRosterInvitesMock).not.toHaveBeenCalled();
    expect(sendPublishInvitesMock).not.toHaveBeenCalled();
    expect(lastRedirect()).toBe(`/games/${ID}/klar`);
  });

  it.each([
    ['differs', 'already_created'],
    ['draft', 'saved_as_draft'],
    ['unusable', 'no_answer'],
  ])('the round that is there is %s: nothing is written or sent, and the form says %s', async (kind, error) => {
    secondTry();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    earlierRoundMock.mockResolvedValueOnce({ kind });
    const { createAndPublishGame } = await import('./actions');
    expect(await createAndPublishGame(form())).toEqual({ error });
    expect(writes()).toEqual(['insert games']);
    expect(notifyRosterInvitesMock).not.toHaveBeenCalled();
    expect(sendPublishInvitesMock).not.toHaveBeenCalled();
  });
});

describe('e-mail invitations at publish (#2321)', () => {
  it('publish sends them once with the game id and the request client; a failure adds invites_failed; a draft sends none', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true, name: 'Ola' }, error: null }, // gate
        { data: { id: 'game-inv' }, error: null }, // games.insert.select.single
        { data: null, error: null }, // game_players.insert
      ],
    );
    signIn('admin-1');
    sendPublishInvitesMock.mockResolvedValueOnce({ failed: 1 });

    const { createAndPublishGame, createGameDraft } = await import('./actions');
    const publishData = fullPublishFormData();
    publishData.append('invite_email', 'a@example.com');
    publishData.append('invite_email', 'b@example.com');

    await expect(createAndPublishGame(publishData)).rejects.toBeInstanceOf(RedirectError);

    expect(sendPublishInvitesMock).toHaveBeenCalledTimes(1);
    const [call] = sendPublishInvitesMock.mock.calls[0] as [Record<string, unknown>];
    expect(call).toMatchObject({
      gameId: 'game-inv',
      inviterUserId: 'admin-1',
      inviterName: 'Ola',
      isAdmin: true,
      emails: ['a@example.com', 'b@example.com'],
    });
    expect(call.client).toBe(supabaseMock);
    expect('viewer' in call).toBe(false);
    expect(lastRedirect()).toBe('/admin/games/game-inv?status=scheduled&error=invites_failed');

    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true, name: 'Ola' }, error: null },
      { data: { id: 'draft-inv' }, error: null },
      { data: null, error: null },
    ]);
    signIn('admin-1');
    sendPublishInvitesMock.mockClear();
    const draftData = fd({ name: 'Utkast', side_tournament_enabled: 'false' });
    draftData.append('invite_email', 'a@example.com');

    await expect(createGameDraft(draftData)).rejects.toBeInstanceOf(RedirectError);
    expect(sendPublishInvitesMock).not.toHaveBeenCalled();
  });
});

describe('klubb-turnering uten spillere (#2433)', () => {
  // Members sign up to a club tournament themselves, so with a club the caller
  // is a member of (and no cup) the roster is optional at publish. The club
  // signal is the DB-checked membership, never the raw form value.
  function clubPublishFormData(overrides: Record<string, string> = {}): FormData {
    return fd({
      name: 'Klubbmesterskap',
      course_id: 'course-1',
      tee_box_id: 'tee-1',
      hcp_allowance_pct: '100',
      scheduled_tee_off_at: FUTURE_TEE_OFF,
      side_tournament_enabled: 'false',
      game_mode: 'stableford',
      registration_mode: 'invite_only',
      registration_type: 'solo',
      group_id: 'club-1',
      ...overrides,
    });
  }
  const membership = { data: { group_id: 'club-1', groups: { valid_until: null } }, error: null };

  it('a valid club and 0 players: the game is published with the club and no roster', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // gate
      membership, // group_members
      { data: { id: 'club-game' }, error: null }, // games.insert
      { data: null, error: null }, // game_players.insert (empty)
    ]);
    signIn('admin-1');

    const { createAndPublishGame } = await import('./actions');
    await expect(createAndPublishGame(clubPublishFormData())).rejects.toBeInstanceOf(RedirectError);

    const insert = supabaseMock.__fromCalls.find((c) => c.table === 'games' && c.method === 'insert');
    expect(insert!.args[0]).toMatchObject({
      group_id: 'club-1',
      status: 'scheduled',
      registration_mode: 'invite_only',
    });
    expect(notifyRosterInvitesMock).toHaveBeenCalledTimes(1);
    expect(lastRedirect()).toBe('/games/club-game/klar');
  });

  it('(vakt) a group_id the caller is not a member of never unlocks an empty roster', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null }, // gate
      { data: null, error: null }, // group_members: no row
    ]);
    signIn('reg-1');

    const { createAndPublishGame } = await import('./actions');
    const res = await createAndPublishGame(clubPublishFormData({ group_id: 'someone-elses-club' }));

    expect(res).toEqual({ error: 'min_players_for_mode' });
    expect(supabaseMock.__fromCalls.some((c) => c.table === 'games' && c.method === 'insert')).toBe(false);
  });

  it('(vakt) a valid club with a cup id in the form still needs the roster', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // gate
        membership, // group_members
      ],
      { can_manage_tournament: true },
    );
    signIn('admin-1');

    const { createAndPublishGame } = await import('./actions');
    const res = await createAndPublishGame(clubPublishFormData({ tournament_id: 'cup-1' }));

    expect(res).toEqual({ error: 'min_players_for_mode' });
    expect(supabaseMock.__fromCalls.some((c) => c.table === 'games' && c.method === 'insert')).toBe(false);
  });
});

// #2570: a published round with only guests has nobody who can log in and
// enter scores. The action reads the same rule as the wizard (guestOnlyRoster)
// from the stored guest flag (findGuestIds).
// Audit 20.11 (0251): guest rows are written with the service role, past the
// database guard, so the action asks whose guest it is before anything is
// written.
describe('another organiser\'s guest on the roster (0251)', () => {
  async function guestsAre(ids: Set<string>) {
    const { findGuestIds } = await import('@/lib/games/createGuestPlayer');
    vi.mocked(findGuestIds).mockResolvedValueOnce(ids);
  }

  function writes() {
    return supabaseMock.__fromCalls.filter((c) =>
      ['insert', 'update', 'delete', 'upsert'].includes(c.method),
    );
  }

  it('a non-admin with a guest that is not theirs gets db_players, nothing is written', async () => {
    supabaseMock = buildSupabaseMock([{ data: { is_admin: false }, error: null }]);
    signIn('org-1');
    await guestsAre(new Set(['u3']));
    const { findForeignGuestIds } = await import('@/lib/games/guestOwnership');
    vi.mocked(findForeignGuestIds).mockResolvedValueOnce(new Set(['u3']));

    const { createAndPublishGame } = await import('./actions');
    await expect(createAndPublishGame(fullPublishFormData())).resolves.toEqual({
      error: 'db_players',
    });
    expect(findForeignGuestIds).toHaveBeenLastCalledWith('org-1', ['u3']);
    expect(writes()).toEqual([]);
  });

  it('a failed lookup refuses too', async () => {
    supabaseMock = buildSupabaseMock([{ data: { is_admin: false }, error: null }]);
    signIn('org-1');
    await guestsAre(new Set(['u3']));
    const { findForeignGuestIds } = await import('@/lib/games/guestOwnership');
    vi.mocked(findForeignGuestIds).mockRejectedValueOnce(new Error('boom'));

    const { createAndPublishGame } = await import('./actions');
    await expect(createAndPublishGame(fullPublishFormData())).resolves.toEqual({
      error: 'db_players',
    });
    expect(writes()).toEqual([]);
  });

  it('an admin is not asked', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: { id: 'g-admin' }, error: null },
      { data: null, error: null },
      { data: null, error: null },
    ]);
    signIn('admin-1');
    await guestsAre(new Set(['u3']));
    const { findForeignGuestIds } = await import('@/lib/games/guestOwnership');
    vi.mocked(findForeignGuestIds).mockClear();

    const { createAndPublishGame } = await import('./actions');
    await expect(createAndPublishGame(fullPublishFormData())).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(findForeignGuestIds).not.toHaveBeenCalled();
  });
});

describe('bare gjester ved publisering (#2570)', () => {
  const ALL_EIGHT = new Set(['u0', 'u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7']);

  async function guestsAre(ids: Set<string>) {
    const { findGuestIds } = await import('@/lib/games/createGuestPlayer');
    vi.mocked(findGuestIds).mockResolvedValueOnce(ids);
  }

  function insertedGame() {
    return supabaseMock.__fromCalls.find((c) => c.table === 'games' && c.method === 'insert');
  }

  it('bare inviterte og bare gjester: only_guests, ingenting skrives', async () => {
    supabaseMock = buildSupabaseMock([{ data: { is_admin: false }, error: null }]);
    signIn('org-1');
    await guestsAre(ALL_EIGHT);

    const { createAndPublishGame } = await import('./actions');
    await expect(createAndPublishGame(fullPublishFormData())).resolves.toEqual({
      error: 'only_guests',
    });
    expect(insertedGame()).toBeUndefined();
  });

  // The owner's choice C: open signup stops too.
  it('åpen påmelding og bare gjester: også only_guests', async () => {
    supabaseMock = buildSupabaseMock([{ data: { is_admin: false }, error: null }]);
    signIn('org-1');
    await guestsAre(ALL_EIGHT);

    const { createAndPublishGame } = await import('./actions');
    await expect(
      createAndPublishGame(fullPublishFormData({ registration_mode: 'open' })),
    ).resolves.toEqual({ error: 'only_guests' });
    expect(insertedGame()).toBeUndefined();
  });

  it.each<[string, Record<string, string>]>([
    ['én spiller med konto blant gjestene', {}],
  ])('%s: publiseres', async (label, overrides) => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // gate
      { data: { id: 'g-ok' }, error: null }, // games.insert.select.single
      { data: null, error: null }, // game_players.insert
    ]);
    signIn('admin-1');
    await guestsAre(
      label.startsWith('én') ? new Set(['u0', 'u1', 'u2', 'u3', 'u4', 'u5', 'u6']) : ALL_EIGHT,
    );

    const { createAndPublishGame } = await import('./actions');
    await expect(createAndPublishGame(fullPublishFormData(overrides))).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect((insertedGame()!.args[0] as { status: string }).status).toBe('scheduled');
  });

  it('en e-postinvitasjon teller som en spiller med konto', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: { id: 'g-mail' }, error: null },
      { data: null, error: null },
      { data: null, error: null },
    ]);
    signIn('admin-1');
    await guestsAre(ALL_EIGHT);

    const form = fullPublishFormData();
    form.append('invite_email', 'venn@example.com');
    const { createAndPublishGame } = await import('./actions');
    await expect(createAndPublishGame(form)).rejects.toBeInstanceOf(RedirectError);
    expect(insertedGame()).toBeDefined();
  });

  it('et utkast med bare gjester lagres', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: { id: 'g-draft' }, error: null },
      { data: null, error: null },
      { data: null, error: null },
    ]);
    signIn('admin-1');
    await guestsAre(ALL_EIGHT);

    const { createGameDraft } = await import('./actions');
    await expect(createGameDraft(fullPublishFormData())).rejects.toBeInstanceOf(RedirectError);
    expect((insertedGame()!.args[0] as { status: string }).status).toBe('draft');
  });
});

describe('createGameDraft — holes (#3198)', () => {
  function queueDraft() {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null }, // gate: not admin
      { data: { id: 'nine-game-1' }, error: null }, // games.insert
      { data: null, error: null }, // game_players.insert
    ]);
    signIn('reg-1', 'random@example.com');
  }

  it('writes the chosen nine, all three columns', async () => {
    queueDraft();
    const { createGameDraft } = await import('./actions');
    await expect(
      createGameDraft(fd({ name: 'Matchen', game_mode: 'singles_matchplay', hole_choice: 'back9' })),
    ).rejects.toBeInstanceOf(RedirectError);
    const insert = supabaseMock.__fromCalls.find((c) => c.table === 'games' && c.method === 'insert');
    expect(insert!.args[0]).toMatchObject({ hole_from: 10, hole_to: 18, hole_segment: 'back9' });
  });

  it('the back nine posted for a nine-hole course is stored as all 18', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null }, // gate: not admin
      { data: { nine_holes: true }, error: null }, // courses.select
      { data: { id: 'nine-game-1' }, error: null }, // games.insert
      { data: null, error: null }, // game_players.insert
    ]);
    signIn('reg-1', 'random@example.com');
    const { createGameDraft } = await import('./actions');
    await expect(
      createGameDraft(
        fd({ name: 'Matchen', game_mode: 'singles_matchplay', course_id: 'course-nine', hole_choice: 'back9' }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);
    const insert = supabaseMock.__fromCalls.find((c) => c.table === 'games' && c.method === 'insert');
    expect(insert!.args[0]).toMatchObject({ hole_from: 1, hole_to: 18, hole_segment: 'full' });
  });

  it('a failed course read refuses instead of guessing', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null }, // gate: not admin
      { data: null, error: { message: 'timeout' } }, // courses.select
    ]);
    signIn('reg-1', 'random@example.com');
    const { createGameDraft } = await import('./actions');
    await expect(
      createGameDraft(
        fd({ name: 'Matchen', game_mode: 'singles_matchplay', course_id: 'course-nine', hole_choice: 'back9' }),
      ),
    ).resolves.toEqual({ error: 'db_game' });
    expect(supabaseMock.__fromCalls.some((c) => c.table === 'games')).toBe(false);
  });

  it('refuses a side hole the match does not play', async () => {
    queueDraft();
    const { createGameDraft } = await import('./actions');
    await expect(
      createGameDraft(
        fd({
          name: 'Matchen',
          game_mode: 'singles_matchplay',
          hole_choice: 'front9',
          side_tournament_enabled: 'true',
          side_ld_count: '1',
          side_ld_hole_1: '14',
          side_ctp_count: '0',
        }),
      ),
    ).resolves.toEqual({ error: 'bad_side_ld_holes' });
  });
});

// #3199: a deadline that has gone out closes the signup the second the round is published.
describe('a signup deadline in the past', () => {
  const form = () => fullPublishFormData({ registration_mode: 'open', signup_deadline: '2020-01-01T09:00' });
  const inserted = () => supabaseMock.__fromCalls.some((c) => c.table === 'games' && c.method === 'insert');

  it('stops the publish before anything is written', async () => {
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    signIn('admin-1');
    const { createAndPublishGame } = await import('./actions');
    expect(await createAndPublishGame(form())).toEqual({ error: 'signup_deadline_passed' });
    expect(inserted()).toBe(false);
  });

  it('does not stop a draft: the deadline is checked when it is published', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: { id: 'draft-1' }, error: null },
      { data: null, error: null },
    ]);
    signIn('admin-1');
    const { createGameDraft } = await import('./actions');
    await expect(createGameDraft(form())).rejects.toBeInstanceOf(RedirectError);
    expect(inserted()).toBe(true);
  });
});
