import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { sideCategoriesOff } from '@/lib/games/sideCategories';
import {
  buildSupabaseMock,
  makeRedirectMock,
  RedirectError,
} from '@/tests/serverActionMocks';
import { buildKnockoutBallConfig, buildMiniCupConfig } from '@/lib/games/miniCup';
import { MIXED_ROUND_SETUP } from '@/lib/games/__fixtures__/mixedRound';
import { stampNewGameModeConfig } from '@/lib/games/modeConfigEdit';

/**
 * Unit tests for the edit-game server actions.
 *
 * Mode-lock (#41): updateGameInternal must reject game_mode changes once the
 * game has left 'draft'. #428: the actions are now gated on
 * requireAdminOrCreator — admins keep their Sekretariat redirects, a game's
 * creator gets /games/[id]/rediger + /games/[id]. #2441: a player who has
 * not finished their profile no longer stops publish or update_scheduled;
 * the start gate (startScheduledGameCore) is the one place that waits.
 *
 * Query-sekvens (publish/update_scheduled):
 *   1. auth.getUser                        // loadRole
 *   2. users.select(is_admin,name)         // loadRole
 *   3. games.select(created_by)            // requireAdminOrCreator — ONLY when not admin
 *   4. games.select(status, game_mode, mode_config, tournament_id, group_id)
 *      // #2433: read BEFORE the payload (its club makes the roster optional),
 *      // so every test queues it, also the ones that return early (payload
 *      // error, tee_off_required, tee_off_in_past, side-tournament errors).
 *      // Then mode-lock + cup lock.
 *   4b. group_members.select               // ONLY when the wizard posts a NEW group_id
 *      // (resolveGameClubId, #2433); an unchanged, empty or absent field reads nothing.
 *   5. game_players.select('*')            // prior roster, read BEFORE games.update (#2210)
 *   6. games.update                        // optimistic-lock på status
 *   7. game_players.update × n             // plan.updates, each .select('user_id')
 *   8. game_players.insert                 // plan.inserts, .select('user_id')
 *   9. game_players.delete                 // plan.deletes, .select('*')
 *  10. (publish) notifyRosterInvites + sendHeldGameInvites (#2445);
 *      (update_scheduled) notify new rows
 *  11. revalidateTag + redirect
 *
 * On a failed roster write the compensation runs via the (mocked) admin
 * client, on the rows steps 7–9 answered with: game_players.update × n (those of
 * team_number, flight_number, tee_gender and tee_box_id the patch had),
 * game_players.delete (the added rows), and then game_players.upsert (the removed
 * rows, whole). After a changed course also tee_boxes.select + game_players.update
 * of tee_box_id on every row with a tee from the old course. A write whose answer
 * was lost is not taken back.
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
// lib/admin/auth.ts (shared auth gate, out of i18n scope) still redirects via
// next/navigation — route it to the same spy so auth-gate assertions hold.
vi.mock('next/navigation', () => ({
  redirect: (url: string) => redirectMock(url),
}));
vi.mock('next-intl/server', () => ({
  getLocale: async () => 'no',
}));

const revalidateTagMock = vi.fn();
vi.mock('next/cache', () => ({
  revalidateTag: (...args: unknown[]) => revalidateTagMock(...args),
}));

const notifyInvitedToGameMock = vi.fn<
  (...args: unknown[]) => Promise<void>
>(async () => undefined);
vi.mock('@/lib/notifications/notifyInvitedToGame', () => ({
  notifyInvitedToGame: (...args: unknown[]) =>
    notifyInvitedToGameMock(...args),
}));

// #2445: publishing a draft notifies the roster through notifyRosterInvites
// (who gets the notice is tested there); here only when the action calls it.
const notifyRosterInvitesMock = vi.fn<
  (...args: unknown[]) => Promise<{ ok: true; invited: number } | { ok: false; reason: string }>
>(async () => ({ ok: true, invited: 0 }));
vi.mock('@/lib/games/notifyRosterInvites', () => ({
  notifyRosterInvites: (...args: unknown[]) => notifyRosterInvitesMock(...args),
}));

// #2480: a scheduled round with a new tee-off tells the group. Who is told
// lives in notifyGameMoved (its own suite); here only when the save calls it.
const notifyGameMovedMock = vi.fn<(...args: unknown[]) => Promise<{ notified: unknown[] }>>(
  async () => ({ notified: [] }),
);
vi.mock('@/lib/notifications/notifyGameMoved', () => ({
  notifyGameMoved: (...args: unknown[]) => notifyGameMovedMock(...args),
}));
// #2451: the start-time varsel has its own suite; here only when the save
// reads the round before it and hands the reading on.
const TEE_TIMES_BEFORE = { name: 'snapshot' };
const readTeeTimeSnapshotMock = vi.fn(async (..._args: unknown[]) => TEE_TIMES_BEFORE);
const notifyTeeTimeChangedMock = vi.fn(async (..._args: unknown[]) => ({ notified: [] }));
vi.mock('@/lib/notifications/notifyTeeTimeChanged', () => ({
  readTeeTimeSnapshot: (...args: unknown[]) => readTeeTimeSnapshotMock(...args),
  notifyTeeTimeChanged: (...args: unknown[]) => notifyTeeTimeChangedMock(...args),
}));

let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => supabaseMock,
}));

// #1009: edit-stien slår opp gjeste-ids (service-role) for å rute gjeste-
// rader forbi 0115-guarden. Ingen gjester i disse fixturene → tomt sett, så
// hele rosteret går request-klient-veien som før.
vi.mock('@/lib/games/createGuestPlayer', () => ({
  findGuestIds: vi.fn(async () => new Set<string>()),
}));

// 0251: whose guest it is. No fixture has another organiser's guest unless
// the test says so.
vi.mock('@/lib/games/guestOwnership', () => ({
  findForeignGuestIds: vi.fn(async () => new Set<string>()),
}));

// #1009: tilbakerullingen går via service-role (en fjernet rad kan være en gjest,
// som 0115-guarden ville avvist på request-klienten). Testene deler mock-klient,
// så skrivingene fortsatt telles i __fromCalls.
// #2321: a test can swap in a separate service client to prove the request
// client is the one handed on.
let adminClientOverride: unknown = null;
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => adminClientOverride ?? supabaseMock,
}));

// #2321: the wizard's e-mail invitations. The sender has its own tests; here
// only who calls it, with what, and where the organiser lands.
const sendPublishInvitesMock = vi.fn<(...args: unknown[]) => Promise<{ failed: number }>>(
  async () => ({ failed: 0 }),
);
vi.mock('@/lib/games/sendPublishInvites', () => ({
  sendPublishInvites: (...args: unknown[]) => sendPublishInvitesMock(...args),
}));

// #2445: the e-mail invitations a draft held go out on publish. The sender has
// its own tests; here only who calls it, with what, and that it never stops
// the publish.
const sendHeldGameInvitesMock = vi.fn<
  (...args: unknown[]) => Promise<{ sent: number; failed: number }>
>(async () => ({ sent: 0, failed: 0 }));
vi.mock('@/lib/games/sendHeldGameInvites', () => ({
  sendHeldGameInvites: (...args: unknown[]) => sendHeldGameInvitesMock(...args),
}));

// Audit 20.11 (p11): the logo cleanup has its own suite; here only that it
// runs after games.update stored the prizes, with the stored and saved ones.
const removeReplacedSponsorLogosMock = vi.fn(async (..._args: unknown[]) => undefined);
vi.mock('@/lib/games/sponsorLogoCleanup', () => ({
  removeReplacedSponsorLogos: (...args: unknown[]) => removeReplacedSponsorLogosMock(...args),
}));

// #3199: which formats are on. The lookup has its own suite; here every format
// is on unless the test says otherwise.
const isValidActiveGameModeMock = vi.fn(async (_slug: string) => true);
vi.mock('@/lib/formats/validateGameMode', () => ({
  isValidActiveGameMode: (slug: string) => isValidActiveGameModeMock(slug),
}));

/**
 * What a save came to: its answer when it was refused, nothing when it went to another page.
 * A refusal is an answer because a redirect starts the form over and loses what was typed.
 */
async function settle<T>(save: Promise<T>): Promise<T | undefined> {
  return save.catch((e: unknown) => {
    expect(e).toBeInstanceOf(RedirectError);
    return undefined;
  });
}

function lastRedirect(): string | undefined {
  return redirectMock.mock.calls.at(-1)?.[0];
}

/** Stub `auth.getUser` to return a signed-in user with the given id. */
function signIn(id: string, email?: string) {
  (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
    data: { user: { id, ...(email ? { email } : {}) } },
  });
}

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

/** Full best-ball publish-payload med 8 balanserte spillere. */
function fullBestBallFormData(
  overrides: Record<string, string> = {},
): FormData {
  const base: Record<string, string> = {
    name: 'Vinter-cup',
    course_id: 'course-1',
    tee_box_id: 'tee-1',
    hcp_allowance_pct: '100',
    scheduled_tee_off_at: FUTURE_TEE_OFF,
    side_tournament_enabled: 'false',
    game_mode: 'best_ball',
  };
  for (let i = 0; i < 8; i++) {
    base[`player_${i}_id`] = `u${i}`;
    base[`player_${i}_team`] = String(Math.floor(i / 2) + 1);
    base[`player_${i}_flight`] = String(Math.floor(i / 2) < 2 ? 1 : 2);
  }
  for (const [k, v] of Object.entries(overrides)) base[k] = v;
  return fd(base);
}

/** Full greensome-payload: 4 spillere, 2-2 på sidene (2v2-validatoren krever det). */
function fullGreensomeFormData(
  overrides: Record<string, string> = {},
): FormData {
  const base: Record<string, string> = {
    name: 'Cup-kamp',
    course_id: 'course-1',
    tee_box_id: 'tee-1',
    hcp_allowance_pct: '100',
    greensome_allowance_pct: '100',
    scheduled_tee_off_at: FUTURE_TEE_OFF,
    side_tournament_enabled: 'false',
    game_mode: 'greensome_matchplay',
  };
  for (let i = 0; i < 4; i++) {
    base[`player_${i}_id`] = `u${i}`;
    base[`player_${i}_team`] = String((i % 2) + 1);
  }
  for (const [k, v] of Object.entries(overrides)) base[k] = v;
  return fd(base);
}

/**
 * #2210: a full stored game_players row matching slot i of
 * fullBestBallFormData (same team and flight), so the roster plan sees no
 * change for it.
 */
function storedBestBallRow(i: number, extra: Record<string, unknown> = {}) {
  return {
    game_id: 'game-1',
    user_id: `u${i}`,
    team_number: Math.floor(i / 2) + 1,
    flight_number: Math.floor(i / 2) < 2 ? 1 : 2,
    tee_gender: 'mens',
    course_handicap: null,
    accepted_at: '2026-09-01T10:00:00Z',
    paid_at: i < 3 ? '2026-09-02T10:00:00Z' : null,
    withdrawn_at: null,
    withdrawn_by_user_id: null,
    signup_source: i === 5 ? 'public_page' : null,
    approved_at: null,
    approved_by_user_id: null,
    submitted_at: null,
    ...extra,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

/**
 * #1445: two lookups in updateGameInternal folded a failed query into the same
 * `?error=not_editable` bounce as a genuine miss. The second one was the worse
 * of the pair — it used `.single()`, so an optimistic-lock miss (0 rows because
 * the status flipped in another tab) arrived as a PGRST116 *error*, which is
 * exactly the shape a real outage takes. `.maybeSingle()` separates them: a
 * lock miss is 0 rows and keeps the bounce, a failure throws.
 */
describe('updateGameInternal — feil vs. fravær (#1445)', () => {
  const DB_ERR = { message: 'AbortError: This operation was aborted', code: '' };

  it('mode-lock-oppslaget feiler → kaster (ikke ?error=not_editable)', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // loadRole
        { data: null, error: DB_ERR }, // mode-lock fetch
      ],
    );
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-1', fullBestBallFormData()),
    ).rejects.toMatchObject({
      message: expect.stringContaining('AbortError'),
    });
    expect(redirectMock).not.toHaveBeenCalled();
    expect(
      supabaseMock.__fromCalls.filter((c) =>
        ['update', 'insert', 'delete'].includes(c.method),
      ),
    ).toHaveLength(0);
  });

  it('ekte 0-rad på mode-lock-oppslaget beholder ?error=not_editable', async () => {
    // strictSingle (#1693): låser .maybeSingle()-byttet på mode-lock-fetchen.
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null },
        { data: null, error: null }, // mode-lock fetch: spillet finnes ikke
      ],
      {},
      { strictSingle: true },
    );
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/admin/games/game-1?error=not_editable');
  });

  it('selve update-en feiler → kaster (ikke ?error=not_editable)', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null },
        { data: { status: 'scheduled', game_mode: 'best_ball' }, error: null },
        { data: [], error: null }, // prior roster
        { data: null, error: DB_ERR }, // games.update
      ],
    );
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-1', fullBestBallFormData()),
    ).rejects.toMatchObject({
      message: expect.stringContaining('AbortError'),
    });
    expect(redirectMock).not.toHaveBeenCalled();
    // Rosteret ble ikke rørt — vi stoppet før delete/insert.
    expect(
      supabaseMock.__fromCalls.filter((c) =>
        ['insert', 'delete'].includes(c.method),
      ),
    ).toHaveLength(0);
  });

  it('optimistic-lock-miss (0 rader, ingen feil) beholder ?error=not_editable', async () => {
    // strictSingle (#1693): låser .maybeSingle()-byttet på update-terminatoren.
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null },
        { data: { status: 'scheduled', game_mode: 'best_ball' }, error: null },
        { data: [], error: null }, // prior roster
        // games.update traff ingen rad: status flippet i en annen fane.
        { data: null, error: null },
      ],
      {},
      { strictSingle: true },
    );
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/admin/games/game-1?error=not_editable');
    expect(
      supabaseMock.__fromCalls.filter((c) =>
        ['insert', 'delete'].includes(c.method),
      ),
    ).toHaveLength(0);
  });
});

describe('updateScheduledAction — mode-lock', () => {
  it('blocks mode-bytte når spillet er scheduled (mode_locked_after_publish)', async () => {
    // Admin har publisert en best-ball-runde og prøver nå å sende en
    // stableford-payload via edit-flyten. Mode-lock-guarden må returnere
    // den eksplisitte feilen i stedet for å tillate skriving.
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // loadRole: users.select
        // games.select(status, game_mode).single — mode-lock-fetch
        {
          data: { status: 'scheduled', game_mode: 'best_ball' },
          error: null,
        },
      ],
    );
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');

    // Payload har 1 spiller + game_mode='stableford'. Builderen aksepterer
    // dette (min 1 for stableford), så guarden er det som må stoppe det.
    await expect(
      updateScheduledAction(
        'game-1',
        fd({
          name: 'Switched mode',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          hcp_allowance_pct: '100',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          side_tournament_enabled: 'false',
          game_mode: 'stableford',
          player_0_id: 'u1',
        }),
      ),
    ).resolves.toEqual({ error: 'mode_locked_after_publish' });

    // Sanity: ingen update / delete / insert ble dispatchet.
    const writeMethods = supabaseMock.__fromCalls.filter((c) =>
      ['update', 'insert', 'delete'].includes(c.method),
    );
    expect(writeMethods).toHaveLength(0);
  });

  it('update_scheduled med tee-off i fortid: svarer tee_off_in_past (#902)', async () => {
    // Guarden fyrer etter tee-off-parsingen, før prior roster og enhver
    // skriving. #2433: existing-raden leses før payloaden, så den står i køen.
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole: users.select
      { data: { status: 'scheduled', game_mode: 'best_ball' }, error: null }, // existing
    ]);
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');

    await expect(
      updateScheduledAction(
        'game-1',
        fullBestBallFormData({ scheduled_tee_off_at: '2020-01-01T09:00' }),
      ),
    ).resolves.toEqual({ error: 'tee_off_in_past' });

    const writes = supabaseMock.__fromCalls.filter((c) =>
      ['update', 'insert', 'delete'].includes(c.method),
    );
    expect(writes).toHaveLength(0);
  });

  it('tillater oppdatering når payload-mode matcher eksisterende game_mode', async () => {
    // Samme mode på begge sider: guarden passerer, og updaten skjer
    // som vanlig. Vi bryr oss bare om at den ikke blir avvist.
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // loadRole
        {
          data: { status: 'scheduled', game_mode: 'best_ball' },
          error: null,
        }, // games.select
        { data: [], error: null }, // game_players.select (prior roster)
        { data: { id: 'game-1' }, error: null }, // games.update
        { data: Array.from({ length: 8 }, (_, i) => ({ user_id: `u${i}` })), error: null }, // game_players.insert (all 8 new)
      ],
    );
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');

    await expect(
      updateScheduledAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/admin/games/game-1?status=updated');
    expect(revalidateTagMock).toHaveBeenCalledWith('game-game-1', { expire: 0 });
  });
});

/**
 * Audit 20.11 (p11): a replaced sponsor logo used to be deleted by the form the
 * moment it was replaced. Now the action hands the stored and the saved prizes
 * to the cleanup, and only once games.update has stored the new ones.
 */
describe('updateScheduledAction — sponsor logo after the save (audit 20.11, p11)', () => {
  const STORED_PRIZES = [
    {
      category: 'placement',
      position: 1,
      description: 'Gavekort',
      sponsor: 'Puben',
      sponsorLogoPath: 'u/old.webp',
    },
  ];
  const formWithNewLogo = () =>
    fullBestBallFormData({
      prize_placement_1_desc: 'Gavekort',
      prize_placement_1_sponsor: 'Puben',
      prize_placement_1_logo: 'u/new.webp',
    });

  it('hands the stored and the saved prizes to the cleanup after games.update', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      {
        data: {
          status: 'scheduled',
          game_mode: 'best_ball',
          prizes: STORED_PRIZES,
          created_by: 'creator-9',
        },
        error: null,
      }, // games.select
      { data: [], error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
      { data: Array.from({ length: 8 }, (_, i) => ({ user_id: `u${i}` })), error: null }, // insert
    ]);
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(updateScheduledAction('game-1', formWithNewLogo())).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(removeReplacedSponsorLogosMock).toHaveBeenCalledTimes(1);
    const arg = removeReplacedSponsorLogosMock.mock.calls[0]![0] as {
      gameId: string;
      before: unknown;
      after: { sponsorLogoPath: string | null }[];
    };
    expect(arg.gameId).toBe('game-1');
    // Re-review: only the game's own folders (creator, and the one saving).
    expect((arg as unknown as { ownerIds: string[] }).ownerIds).toEqual(['creator-9', 'admin-1']);
    expect(arg.before).toEqual(STORED_PRIZES);
    expect(arg.after.map((p) => p.sponsorLogoPath)).toEqual(['u/new.webp']);
    expect(lastRedirect()).toBe('/admin/games/game-1?status=updated');
  });

  it('leaves every logo alone when games.update matched no row', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      {
        data: { status: 'scheduled', game_mode: 'best_ball', prizes: STORED_PRIZES },
        error: null,
      }, // games.select
      { data: [], error: null }, // prior roster
      { data: null, error: null }, // games.update: status flipped in another tab
    ]);
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(updateScheduledAction('game-1', formWithNewLogo())).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(lastRedirect()).toBe('/admin/games/game-1?error=not_editable');
    expect(removeReplacedSponsorLogosMock).not.toHaveBeenCalled();
  });
});

/**
 * #2322: a save from one part of «Rediger spill» (`edit_section`) lands back on
 * the overview, and a refused save keeps the part open. A missing or unknown
 * value gives the redirects from before.
 */
describe('updateScheduledAction — edit_section (#2322)', () => {
  function savedQueue(isAdmin: boolean) {
    return [
      { data: { is_admin: isAdmin }, error: null }, // loadRole
      ...(isAdmin ? [] : [{ data: { created_by: 'creator-1' }, error: null }]), // gate
      { data: { status: 'scheduled', game_mode: 'best_ball' }, error: null }, // existing
      { data: [], error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
      { data: Array.from({ length: 8 }, (_, i) => ({ user_id: `u${i}` })), error: null }, // insert
    ];
  }

  it('admin: edit_section=bane lands on the overview with status=updated', async () => {
    supabaseMock = buildSupabaseMock(savedQueue(true));
    signIn('admin-1');
    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-1', fullBestBallFormData({ edit_section: 'bane' })),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/admin/games/game-1/edit?status=updated');
  });

  it('organiser: edit_section=bane lands on /games/[id]/rediger with status=updated', async () => {
    supabaseMock = buildSupabaseMock(savedQueue(false));
    signIn('creator-1');
    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-1', fullBestBallFormData({ edit_section: 'bane' })),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/games/game-1/rediger?status=updated');
  });

  it('a past tee-off is an answer, so the part stays open with what was typed, and nothing is written', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: { status: 'scheduled', game_mode: 'best_ball' }, error: null },
    ]);
    signIn('admin-1');
    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction(
        'game-1',
        fullBestBallFormData({ scheduled_tee_off_at: '2020-01-01T09:00', edit_section: 'bane' }),
      ),
    ).resolves.toEqual({ error: 'tee_off_in_past' });
    const writes = supabaseMock.__fromCalls.filter((c) =>
      ['update', 'insert', 'delete'].includes(c.method),
    );
    expect(writes).toHaveLength(0);
  });

  it.each([['../x'], ['BANE'], ['']])('an unknown edit_section %j gives the redirects from before', async (value) => {
    supabaseMock = buildSupabaseMock(savedQueue(true));
    signIn('admin-1');
    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-1', fullBestBallFormData({ edit_section: value })),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/admin/games/game-1?status=updated');
  });
});

describe('updateScheduledAction — start_type (#2258)', () => {
  // The edit form posts the «Shotgun-start» mirror; the update writes it, and
  // a form without it (an older tab) writes the first-tee default.
  it.each([
    ['shotgun', 'shotgun'],
    [undefined, 'first_tee'],
  ] as const)('form start_type %j → games.update start_type %s', async (raw, expected) => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // loadRole
        { data: { status: 'scheduled', game_mode: 'best_ball' }, error: null }, // games.select
        { data: [], error: null }, // game_players.select (prior roster)
        { data: { id: 'game-1' }, error: null }, // games.update
        { data: Array.from({ length: 8 }, (_, i) => ({ user_id: `u${i}` })), error: null }, // game_players.insert
      ],
    );
    signIn('admin-1');
    const form = fullBestBallFormData();
    if (raw !== undefined) form.set('start_type', raw);

    const { updateScheduledAction } = await import('./actions');
    await expect(updateScheduledAction('game-1', form)).rejects.toBeInstanceOf(RedirectError);

    const gameUpdate = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'update',
    );
    expect((gameUpdate?.args[0] as { start_type: unknown }).start_type).toBe(expected);
  });
});

describe('updateScheduledAction — «Gjenta hver uke» (#2460)', () => {
  // GameForm's switch posts `repeat_weekly=1` when on and nothing when off;
  // the update writes it, and a cup match or league round always writes off.
  it.each([
    ['on, standalone', '1', {}, true],
    ['off (not posted), standalone', undefined, {}, false],
    ['on, cup match', '1', { tournament_id: 'cup-1' }, false],
    ['on, league round', '1', { league_round_id: 'lr-1' }, false],
  ] as const)('%s → games.update repeat_weekly %s', async (_label, raw, links, expected) => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // loadRole
        { data: { status: 'scheduled', game_mode: 'best_ball', ...links }, error: null }, // games.select
        { data: [], error: null }, // game_players.select (prior roster)
        ...('tournament_id' in links ? [{ data: [], error: null }] : []), // no match reads this one (#3174)
        { data: { id: 'game-1' }, error: null }, // games.update
        { data: Array.from({ length: 8 }, (_, i) => ({ user_id: `u${i}` })), error: null }, // game_players.insert
      ],
    );
    signIn('admin-1');
    const form = fullBestBallFormData();
    if (raw !== undefined) form.set('repeat_weekly', raw);

    const { updateScheduledAction } = await import('./actions');
    await expect(updateScheduledAction('game-1', form)).rejects.toBeInstanceOf(RedirectError);

    const gameUpdate = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'update',
    );
    expect((gameUpdate?.args[0] as { repeat_weekly: unknown }).repeat_weekly).toBe(expected);
  });
});

describe('updateScheduledAction — hull for sideturneringen (#2283)', () => {
  // The edit form posts side_ld_hole_N/side_ctp_hole_N; the update writes them
  // as the columns hold them (one element per slot, null = no hole) and the
  // shared parser refuses two slots of one category on the same hole.
  function queueUpdate() {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      { data: { status: 'scheduled', game_mode: 'best_ball', hole_from: 1, hole_to: 18 }, error: null }, // games.select
      { data: [], error: null }, // game_players.select (prior roster)
      { data: { id: 'game-1' }, error: null }, // games.update
      { data: Array.from({ length: 8 }, (_, i) => ({ user_id: `u${i}` })), error: null }, // game_players.insert
    ]);
    signIn('admin-1');
  }
  const gameUpdate = () =>
    supabaseMock.__fromCalls.find((c) => c.table === 'games' && c.method === 'update');

  it('writes the hole per slot', async () => {
    queueUpdate();
    const form = fullBestBallFormData({
      side_tournament_enabled: 'true',
      side_ld_count: '1',
      side_ld_hole_1: '9',
      side_ctp_count: '2',
      side_ctp_hole_1: '',
      side_ctp_hole_2: '7',
    });

    const { updateScheduledAction } = await import('./actions');
    await expect(updateScheduledAction('game-1', form)).rejects.toBeInstanceOf(RedirectError);

    const row = gameUpdate()!.args[0] as Record<string, unknown>;
    expect(row.side_ld_holes).toEqual([9]);
    expect(row.side_ctp_holes).toEqual([null, 7]);
  });

  it('turning the side tournament off clears both columns', async () => {
    queueUpdate();
    const form = fullBestBallFormData({
      side_tournament_enabled: 'false',
      side_ld_count: '1',
      side_ld_hole_1: '9',
    });

    const { updateScheduledAction } = await import('./actions');
    await expect(updateScheduledAction('game-1', form)).rejects.toBeInstanceOf(RedirectError);

    const row = gameUpdate()!.args[0] as Record<string, unknown>;
    expect(row.side_ld_holes).toBeNull();
    expect(row.side_ctp_holes).toBeNull();
  });

  it.each([
    ['bad_side_ld_holes', { side_ld_count: '2', side_ld_hole_1: '5', side_ld_hole_2: '5' }],
    ['bad_side_ctp_holes', { side_ctp_count: '2', side_ctp_hole_1: '12', side_ctp_hole_2: '12' }],
  ] as const)('%s: a duplicate hole is refused before any write', async (code, fields) => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      { data: { status: 'scheduled', game_mode: 'best_ball' }, error: null }, // games.select
    ]);
    signIn('admin-1');
    const form = fullBestBallFormData({ side_tournament_enabled: 'true', ...fields });

    const { updateScheduledAction } = await import('./actions');
    await expect(updateScheduledAction('game-1', form)).resolves.toEqual({ error: code });

    expect(gameUpdate()).toBeUndefined();
  });
});

describe('updateScheduledAction — mode_config-nøkler skjemaet ikke eier (#1677)', () => {
  it('beholder team_strokes_override på en planlagt cup-greensome', async () => {
    // Cup-generatoren har skrevet arrangørens manuelle lag-slag inn i
    // mode_config. Edit-skjemaet har ikke noe felt for dem, så validator-
    // outputen mangler nøkkelen — før #1677 slettet enhver lagring den.
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // loadRole
        {
          data: {
            status: 'scheduled',
            game_mode: 'greensome_matchplay',
            mode_config: {
              kind: 'greensome_matchplay',
              team_size: 2,
              teams_count: 2,
              allowance_pct: 100,
              team_strokes_override: { team1: 8, team2: 3 },
            },
          },
          error: null,
        }, // mode-lock-fetch (leser nå også mode_config)
        { data: [], error: null }, // prior roster
        { data: { id: 'game-cup' }, error: null }, // games.update
        {
          data: Array.from({ length: 4 }, (_, i) => ({ user_id: `u${i}` })),
          error: null,
        }, // insert (all 4 new)
      ],
    );
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-cup', fullGreensomeFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/admin/games/game-cup?status=updated');

    const gameUpdate = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'update',
    );
    expect(
      (gameUpdate?.args[0] as { mode_config: unknown }).mode_config,
    ).toEqual({
      kind: 'greensome_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 100,
      team_strokes_override: { team1: 8, team2: 3 },
    });
  });
});

describe('mode_config ranking on edit (#2625)', () => {
  const updatedModeConfig = () =>
    (
      supabaseMock.__fromCalls.find((c) => c.table === 'games' && c.method === 'update')?.args[0] as {
        mode_config: Record<string, unknown>;
      }
    ).mode_config;

  it('a draft that switches from stableford to texas is stamped as the new game it is', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      {
        data: {
          status: 'draft',
          game_mode: 'stableford',
          mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' },
        },
        error: null,
      }, // games.select
      { data: [], error: null }, // game_players.select (prior roster)
      { data: { id: 'draft-1' }, error: null }, // games.update
    ]);
    signIn('admin-1');

    const { saveDraftAction } = await import('./actions');
    await expect(
      saveDraftAction(
        'draft-1',
        fd({ name: 'Byttet til Texas', side_tournament_enabled: 'false', game_mode: 'texas_scramble', texas_team_size: '2', texas_team_handicap_pct: '25' }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(updatedModeConfig()).toMatchObject({ kind: 'texas_scramble', ranking: 'net_to_par' });
  });

  it.each<{ kind: string; fields: Record<string, string>; stamped: boolean }>([
    // #2738: a points game ranks on points only and is never stamped.
    { kind: 'stableford', fields: { game_mode: 'stableford', stableford_team_size: '1' }, stamped: false },
    { kind: 'nassau', fields: { game_mode: 'nassau', nassau_scoring: 'net' }, stamped: true },
  ])('a draft that switches from texas to $kind: stamped $stamped (#2625 part 2, #2738)', async ({ kind, fields, stamped }) => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      {
        data: {
          status: 'draft',
          game_mode: 'texas_scramble',
          mode_config: { kind: 'texas_scramble', team_size: 2, teams_count: 2, team_handicap_pct: 25 },
        },
        error: null,
      }, // games.select
      { data: [], error: null }, // game_players.select (prior roster)
      { data: { id: 'draft-1' }, error: null }, // games.update
    ]);
    signIn('admin-1');

    const { saveDraftAction } = await import('./actions');
    await expect(
      saveDraftAction('draft-1', fd({ name: 'Byttet format', side_tournament_enabled: 'false', ...fields })),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(updatedModeConfig()).toMatchObject({ kind });
    expect(updatedModeConfig().ranking).toBe(stamped ? 'net_to_par' : undefined);
  });

  it('a scheduled team strokeplay game without the flag never gets it on edit', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      {
        data: {
          status: 'scheduled',
          game_mode: 'best_ball',
          mode_config: { kind: 'best_ball', team_size: 2, teams_count: 4 },
        },
        error: null,
      }, // mode-lock-fetch
      { data: [], error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
      { data: Array.from({ length: 8 }, (_, i) => ({ user_id: `u${i}` })), error: null }, // insert (all 8 new)
    ]);
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(updateScheduledAction('game-1', fullBestBallFormData())).rejects.toBeInstanceOf(RedirectError);

    expect(updatedModeConfig()).toMatchObject({ kind: 'best_ball' });
    expect(updatedModeConfig()).not.toHaveProperty('ranking');
  });
});

describe('mode_config wolf rotation on edit (#2314)', () => {
  const updatedModeConfig = () =>
    (
      supabaseMock.__fromCalls.find((c) => c.table === 'games' && c.method === 'update')?.args[0] as {
        mode_config: Record<string, unknown>;
      }
    ).mode_config;

  const wolfDraftFields = {
    name: 'Torsdags-wolf',
    side_tournament_enabled: 'false',
    game_mode: 'wolf',
    wolf_scoring: 'net',
  };

  function wolfDraftMock(modeConfig: Record<string, unknown>) {
    return buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      { data: { status: 'draft', game_mode: 'wolf', mode_config: modeConfig }, error: null }, // games.select
      { data: [], error: null }, // game_players.select (prior roster)
      { data: { id: 'draft-1' }, error: null }, // games.update
    ]);
  }

  it('an edit of a wolf game without the flag never adds it', async () => {
    supabaseMock = wolfDraftMock({ kind: 'wolf', team_size: 1, teams_count: 4, wolf_scoring: 'net' });
    signIn('admin-1');

    const { saveDraftAction } = await import('./actions');
    await expect(saveDraftAction('draft-1', fd(wolfDraftFields))).rejects.toBeInstanceOf(RedirectError);

    expect(updatedModeConfig()).toMatchObject({ kind: 'wolf' });
    expect(updatedModeConfig()).not.toHaveProperty('wolf_rotation');
  });

  it('an edit of a wolf game with the flag keeps it', async () => {
    supabaseMock = wolfDraftMock({
      kind: 'wolf',
      team_size: 1,
      teams_count: 4,
      wolf_scoring: 'net',
      wolf_rotation: 'catch_up',
    });
    signIn('admin-1');

    const { saveDraftAction } = await import('./actions');
    await expect(saveDraftAction('draft-1', fd(wolfDraftFields))).rejects.toBeInstanceOf(RedirectError);

    expect(updatedModeConfig()).toMatchObject({ kind: 'wolf', wolf_rotation: 'catch_up' });
  });
});

describe('backfill invite-notify (#182) — edit-flyten', () => {
  it('diff-add: notify fyres kun for nye spillere, ikke for eksisterende', async () => {
    // Eksisterende roster har u0, u1, u2, u3. Edit-en sender u0-u7 — så
    // u4, u5, u6, u7 er nye og skal varsles. u0-u3 var med fra før og
    // skal IKKE få ny notifikasjon (de ble varslet ved første add).
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // loadRole
        {
          data: { status: 'scheduled', game_mode: 'best_ball' },
          error: null,
        },
        // game_players.select (prior roster) — u0..u3 var med fra før
        { data: [0, 1, 2, 3].map((i) => storedBestBallRow(i)), error: null },
        { data: { id: 'game-diff' }, error: null }, // games.update
        {
          data: [4, 5, 6, 7].map((i) => ({ user_id: `u${i}` })),
          error: null,
        }, // insert (u4..u7)
      ],
    );
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-diff', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(notifyInvitedToGameMock).toHaveBeenCalledTimes(4);
    const calledIds = notifyInvitedToGameMock.mock.calls.map(
      (c) => (c[0] as { recipientUserId: string }).recipientUserId,
    );
    expect(calledIds.sort()).toEqual(['u4', 'u5', 'u6', 'u7']);
    // #2445: a scheduled game notifies only the new rows, never the roster.
    expect(notifyRosterInvitesMock).not.toHaveBeenCalled();
  });

  it('roster uendret: ingen notify fyres', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // loadRole
        {
          data: { status: 'scheduled', game_mode: 'best_ball' },
          error: null,
        },
        // prior roster identisk med payload → ingen skriving på game_players
        {
          data: Array.from({ length: 8 }, (_, i) => storedBestBallRow(i)),
          error: null,
        },
        { data: { id: 'game-same' }, error: null }, // games.update
      ],
    );
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-same', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
  });

  it('skipper inviter-self når admin legger seg selv til som ny spiller', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // loadRole
        {
          data: { status: 'scheduled', game_mode: 'best_ball' },
          error: null,
        },
        // prior roster: u1..u7, admin-1 er ny i diff-en
        {
          data: Array.from({ length: 7 }, (_, i) => storedBestBallRow(i + 1)),
          error: null,
        },
        { data: { id: 'game-self' }, error: null }, // games.update
        { data: [{ user_id: 'admin-1' }], error: null }, // insert (admin-1)
      ],
    );
    signIn('admin-1', 'admin@tornygolf.no');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction(
        'game-self',
        fullBestBallFormData({ player_0_id: 'admin-1' }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
  });
});

describe('«Si fra til gjengen» when tee-off moves in «Rediger» (#2480)', () => {
  // The stored tee-off is the form's FUTURE_TEE_OFF read in Oslo, so a save
  // without a new time keeps the same instant; a day later is a move.
  async function save(opts: {
    storedTeeOff: string | null;
    form?: Record<string, string>;
    priorRoster?: number[];
    inserted?: string[];
    storedCourse?: string;
    /** The roster insert fails and the compensation runs. */
    insertFails?: boolean;
  }) {
    const { parseOsloDateTimeLocal } = await import('@/lib/games/gamePayload');
    const stored = opts.storedTeeOff === 'same' ? parseOsloDateTimeLocal(FUTURE_TEE_OFF) : opts.storedTeeOff;
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      {
        data: {
          status: 'scheduled',
          game_mode: 'best_ball',
          scheduled_tee_off_at: stored,
          course_id: opts.storedCourse ?? 'course-1',
          tee_box_id: 'tee-1',
        },
        error: null,
      },
      { data: (opts.priorRoster ?? [0, 1, 2, 3, 4, 5, 6, 7]).map((i) => storedBestBallRow(i)), error: null },
      { data: { id: 'game-1' }, error: null }, // games.update
      ...(opts.inserted ? [{ data: opts.inserted.map((user_id) => ({ user_id })), error: null }] : []),
      ...(opts.insertFails
        ? [
            { data: null, error: { message: 'insert boom' } },
            { data: null, error: null }, // compensation delete
            { data: null, error: null }, // compensation re-insert
          ]
        : []),
    ]);
    signIn('admin-1');
    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-1', fullBestBallFormData(opts.form)),
    ).rejects.toBeInstanceOf(RedirectError);
    return stored;
  }
  // A day before the form's tee-off: the save moves the round.
  const dayBefore = () => new Date(Date.now() + 6 * 86_400_000).toISOString();

  it('a new tee-off with the switch on tells the group, without the players added in the same save', async () => {
    await save({
      storedTeeOff: dayBefore(),
      form: { notify_moved: '1' },
      priorRoster: [0, 1, 2, 3, 4, 5],
      inserted: ['u6', 'u7'],
    });

    const { parseOsloDateTimeLocal } = await import('@/lib/games/gamePayload');
    expect(notifyGameMovedMock).toHaveBeenCalledWith({
      gameId: 'game-1',
      actorUserId: 'admin-1',
      teeOffAt: parseOsloDateTimeLocal(FUTURE_TEE_OFF),
      courseChanged: false,
      excludeUserIds: ['u6', 'u7'],
    });
    expect(notifyInvitedToGameMock).toHaveBeenCalledTimes(2);
  });

  it('says the course changed when the save changes it too', async () => {
    await save({ storedTeeOff: dayBefore(), form: { notify_moved: '1' }, storedCourse: 'course-0' });
    expect((notifyGameMovedMock.mock.calls[0]?.[0] as { courseChanged: boolean }).courseChanged).toBe(true);
  });

  it('a scheduled game given its first tee-off tells nobody: there was no old time', async () => {
    await save({ storedTeeOff: null, form: { notify_moved: '1' } });
    expect(notifyGameMovedMock).not.toHaveBeenCalled();
  });

  it('the group is told even when the roster write fails: the new time is already stored', async () => {
    await save({ storedTeeOff: dayBefore(), form: { notify_moved: '1' }, priorRoster: [0, 1], insertFails: true });
    expect(lastRedirect()).toContain('error=db_players');
    expect(notifyGameMovedMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the same tee-off', 'same', { notify_moved: '1' }],
    ['the switch off', 'moved', { notify_moved: '0' }],
    ['an older tab without the field', 'moved', {}],
  ] as const)('%s tells nobody', async (_label, stored, form) => {
    await save({ storedTeeOff: stored === 'same' ? 'same' : dayBefore(), form });
    expect(notifyGameMovedMock).not.toHaveBeenCalled();
  });

  // #2451: a save that keeps the tee-off reads the round before it and tells
  // the players whose own start time moved; a moved round never adds a
  // tee_time_changed on top of game_moved (or of the organiser's «no»).
  it('the same tee-off: the round is read before the save and handed to the start-time varsel', async () => {
    await save({ storedTeeOff: 'same' });
    expect(readTeeTimeSnapshotMock).toHaveBeenCalledWith('game-1');
    expect(notifyTeeTimeChangedMock).toHaveBeenCalledWith({
      gameId: 'game-1',
      actorUserId: 'admin-1',
      before: TEE_TIMES_BEFORE,
    });
  });

  it.each([
    ['switch on', { notify_moved: '1' }],
    ['switch off', { notify_moved: '0' }],
  ] as const)('a moved tee-off (%s) sends no start-time varsel', async (_label, form) => {
    await save({ storedTeeOff: dayBefore(), form });
    expect(readTeeTimeSnapshotMock).not.toHaveBeenCalled();
    expect(notifyTeeTimeChangedMock).toHaveBeenCalledWith({
      gameId: 'game-1',
      actorUserId: 'admin-1',
      before: null,
    });
  });

  // #2483: the organiser's evening status comes again the evening before the
  // new day. The stamp is cleared in the same write as the new time, also with
  // the switch off; a save that keeps the time leaves it. #2450: the players'
  // reminder stamp follows the same rule.
  const gameUpdate = () =>
    supabaseMock.__fromCalls.find((c) => c.method === 'update')?.args[0] as Record<string, unknown>;

  it.each([
    ['a moved tee-off, switch on', 'moved', { notify_moved: '1' }, true],
    ['a moved tee-off, switch off', 'moved', { notify_moved: '0' }, true],
    ['the same tee-off', 'same', { notify_moved: '1' }, false],
    ['a first tee-off', null, {}, false],
  ] as const)('%s → clears the evening stamp: %s', async (_label, stored, form, clears) => {
    await save({ storedTeeOff: stored === 'moved' ? dayBefore() : stored, form });
    const update = gameUpdate();
    expect(['organizer_evening_notice_sent_at' in update, update.organizer_evening_notice_sent_at ?? null]).toEqual([
      clears,
      null,
    ]);
    expect(['player_evening_reminder_sent_at' in update, update.player_evening_reminder_sent_at ?? null]).toEqual([
      clears,
      null,
    ]);
  });

  // #2450: «Minn gjengen på runden» is saved as posted, and a post without the
  // field (an older client) keeps the reminder on.
  it.each([
    ['on', { evening_reminder: '1' }, true],
    ['off', { evening_reminder: '' }, false],
    ['no field', {}, true],
  ] as const)('the reminder switch %s → evening_reminder %s', async (_label, form, expected) => {
    await save({ storedTeeOff: 'same', form });
    expect(gameUpdate().evening_reminder).toBe(expected);
  });
});

type MockReply = { data: unknown; error: unknown };

/**
 * A best-ball draft with u0..u3 on the roster, after the gate: the stored row,
 * the prior roster and games.update, then `extra`. Admin passes the loadRole
 * reply; a creator (#2269) passes loadRole + the gate's owner-check.
 */
function draftPublishMock(gate: MockReply[], extra: MockReply[] = []) {
  return buildSupabaseMock([
    ...gate,
    { data: { status: 'draft', game_mode: 'best_ball', tournament_id: null }, error: null },
    { data: [0, 1, 2, 3].map((i) => storedBestBallRow(i)), error: null }, // prior roster
    { data: { id: 'game-1' }, error: null }, // games.update
    ...extra,
  ]);
}

describe('invite-notify når et utkast publiseres (#2445)', () => {
  // A draft notified nobody when it was saved, so publishing sends the whole
  // roster its notice once — including the players who stood on the draft.
  function draftFixture(extra: MockReply[] = []) {
    return draftPublishMock([{ data: { is_admin: true }, error: null }], extra); // loadRole
  }
  const insertU4toU7 = {
    data: [4, 5, 6, 7].map((i) => ({ user_id: `u${i}` })),
    error: null,
  };

  it('publish kaller notifyRosterInvites én gang, og notifyInvitedToGame aldri', async () => {
    supabaseMock = draftFixture([insertU4toU7]);
    signIn('admin-1');

    const { publishFromDraftAction } = await import('./actions');
    await expect(
      publishFromDraftAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(notifyRosterInvitesMock).toHaveBeenCalledTimes(1);
    expect(notifyRosterInvitesMock).toHaveBeenCalledWith({
      gameId: 'game-1',
      inviterUserId: 'admin-1',
    });
    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
    // #2458: the receipt, replacing the wizard in the history.
    expect(lastRedirect()).toBe('/games/game-1/klar');
    expect(lastRedirectType).toBe('replace');
  });

  it('et cup-koblet utkast som publiseres, beholder dagens redirect (#2458)', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      { data: { status: 'draft', game_mode: 'best_ball', tournament_id: 'cup-1' }, error: null },
      { data: [0, 1, 2, 3].map((i) => storedBestBallRow(i)), error: null }, // prior roster
      { data: [], error: null }, // no match reads this one (#3174)
      { data: { id: 'game-1' }, error: null }, // games.update
      insertU4toU7,
    ]);
    signIn('admin-1');

    const { publishFromDraftAction } = await import('./actions');
    await expect(
      publishFromDraftAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/admin/games/game-1?status=scheduled');
    expect(lastRedirectType).toBeUndefined();
  });

  it('save_draft med nye spillere varsler ingen', async () => {
    supabaseMock = draftFixture([insertU4toU7]);
    signIn('admin-1');

    const { saveDraftAction } = await import('./actions');
    await expect(
      saveDraftAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(
      supabaseMock.__fromCalls.some(
        (c) => c.table === 'game_players' && c.method === 'insert',
      ),
    ).toBe(true);
    expect(notifyRosterInvitesMock).not.toHaveBeenCalled();
    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
    expect(lastRedirect()).toBe('/admin/games/game-1?status=updated');
  });

  it('publish der rosterskrivingen feiler: varslene går likevel, så db_players', async () => {
    // games.update (draft → scheduled) has committed. The next save runs as
    // update_scheduled and notifies only its own inserts, so this is the
    // last chance for the draft's players to hear about the game.
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    supabaseMock = draftFixture([
      { data: null, error: { message: 'insert boom' } }, // insert u4..u7 FAILS
      { data: null, error: null }, // compensation delete
    ]);
    signIn('admin-1');

    const { publishFromDraftAction } = await import('./actions');
    await expect(
      publishFromDraftAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(notifyRosterInvitesMock).toHaveBeenCalledTimes(1);
    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
    expect(lastRedirect()).toBe('/admin/games/game-1/edit?error=db_players&step=5');
    consoleError.mockRestore();
  });

  it('notifyRosterInvites som kaster stopper ikke publiseringen', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    notifyRosterInvitesMock.mockRejectedValueOnce(new Error('boom'));
    supabaseMock = draftFixture([insertU4toU7]);
    signIn('admin-1');

    const { publishFromDraftAction } = await import('./actions');
    await expect(
      publishFromDraftAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(notifyRosterInvitesMock).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith(
      '[updateGameInternal] roster invites failed',
      expect.objectContaining({ gameId: 'game-1' }),
    );
    expect(lastRedirect()).toBe('/games/game-1/klar');
    consoleError.mockRestore();
  });
});

describe('tee-off «Nå» (#2463)', () => {
  const insertU4toU7 = {
    data: [4, 5, 6, 7].map((i) => ({ user_id: `u${i}` })),
    error: null,
  };
  function gamesUpdateTeeOff() {
    const update = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'update',
    );
    return (update?.args[0] as { scheduled_tee_off_at: string | null }).scheduled_tee_off_at;
  }

  it('publishing a draft with «Nå» writes the moment of publishing', async () => {
    supabaseMock = draftPublishMock([{ data: { is_admin: true }, error: null }], [insertU4toU7]);
    signIn('admin-1');

    const { publishFromDraftAction } = await import('./actions');
    const before = Date.now();
    await expect(
      publishFromDraftAction(
        'game-1',
        fullBestBallFormData({ tee_off_now: '1', scheduled_tee_off_at: '' }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    const at = Date.parse(gamesUpdateTeeOff() ?? '');
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(Date.now());
    expect(lastRedirect()).toBe('/games/game-1/klar');
  });

  it('saving a draft with «Nå» keeps no tee-off', async () => {
    supabaseMock = draftPublishMock([{ data: { is_admin: true }, error: null }], [insertU4toU7]);
    signIn('admin-1');

    const { saveDraftAction } = await import('./actions');
    await expect(
      saveDraftAction('game-1', fullBestBallFormData({ tee_off_now: '1' })),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(gamesUpdateTeeOff()).toBeNull();
  });

  it('a posted «Nå» on a scheduled game is refused before anything is written', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole: users.select
      { data: { status: 'scheduled', game_mode: 'best_ball' }, error: null }, // existing
    ]);
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-1', fullBestBallFormData({ tee_off_now: '1' })),
    ).resolves.toEqual({ error: 'tee_off_required' });

    const writes = supabaseMock.__fromCalls.filter((c) =>
      ['update', 'insert', 'delete'].includes(c.method),
    );
    expect(writes).toHaveLength(0);
  });
});

describe('saveDraftAction — mode-lock', () => {
  it('tillater mode-bytte når spillet fortsatt er draft', async () => {
    // Drafts er fortsatt under bygging — admin må fritt kunne veksle modus
    // før spillet publiseres. Mode-lock-guarden skal kun aktiveres når
    // status !== 'draft'. save_draft kjører ingen pending-gate (ingen RPC).
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      { data: { status: 'draft', game_mode: 'best_ball' }, error: null }, // games.select
      { data: [], error: null }, // game_players.select (prior roster)
      { data: { id: 'draft-1' }, error: null }, // games.update
      // Ingen skriving på game_players: tomt roster før og etter.
    ]);
    signIn('admin-1');

    const { saveDraftAction } = await import('./actions');

    await expect(
      saveDraftAction(
        'draft-1',
        fd({
          name: 'Switched mid-draft',
          side_tournament_enabled: 'false',
          game_mode: 'stableford',
        }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/admin/games/draft-1?status=updated');
  });
});

describe('the cap against the players in the round (#2482 U12, #3199)', () => {
  /** Four confirmed players in two pairs; the seats are one per player. */
  const PAIRS = ['ola', 'kari', 'nora', 'jon'].map((user_id, i) =>
    storedBestBallRow(0, { user_id, team_number: Math.floor(i / 2) + 1, flight_number: Math.floor(i / 2) + 1 }),
  );
  /** Saves pair stableford with these players, opened with the four in PAIRS unless `over` says otherwise. */
  const saveCap = async (
    storedCap: number | null,
    cap: number,
    players: [id: string, team: number][],
    over: { prior?: ReturnType<typeof storedBestBallRow>[]; held?: number; fields?: Record<string, string> } = {},
  ) => {
    const prior = over.prior ?? PAIRS;
    const game_mode = over.fields?.game_mode ?? 'stableford';
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // loadRole
        {
          data: { status: 'scheduled', game_mode, mode_config: null, registration_cap: storedCap },
          error: null,
        }, // games.select
        { data: prior, error: null }, // prior roster
        { data: { id: 'game-1' }, error: null }, // games.update
      ],
      { registration_seats_held: [{ game_id: 'game-1', seats: over.held ?? prior.length }] },
    );
    signIn('admin-1');
    const { updateScheduledAction } = await import('./actions');
    const roster = players.flatMap(([id, team], i) => [
      [`player_${i}_id`, id],
      [`player_${i}_team`, String(team)],
      [`player_${i}_flight`, String(team)],
    ]);
    const answer = await settle(
      updateScheduledAction(
        'game-1',
        fd({
          name: 'Parrunden',
          course_id: 'c1',
          tee_box_id: 't1',
          scheduled_tee_off_at: '2099-06-01T10:00',
          side_tournament_enabled: 'false',
          game_mode: 'stableford',
          stableford_team_size: '2',
          registration_mode: 'open',
          registration_cap: String(cap),
          roster_loaded_ids: prior.map((r) => r.user_id).join(','),
          ...Object.fromEntries(roster),
          ...over.fields,
        }),
      ),
    );
    const capSaved = supabaseMock.__fromCalls.some((c) => c.table === 'games' && c.method === 'update');
    return { answer, capSaved };
  };
  const REFUSED = { answer: { error: 'registration_cap_below_held', held: 4 }, capSaved: false };

  it('a removed partner gives the seat back, so the cap can follow down', async () => {
    const saved = await saveCap(4, 3, [['ola', 1], ['kari', 1], ['nora', 2]]);
    expect(saved).toEqual({ answer: undefined, capSaved: true });
    expect(supabaseMock.__rpcCalls.find((c) => c.name === 'registration_seats_held')?.params).toEqual({
      p_game_ids: ['game-1'],
      p_seat_team_sizes: [1],
    });
  });

  it.each([
    ['lowered', 4],
    ['set for the first time', null],
  ])('a cap %s in the same save counts the player who comes in for the one removed', async (_label, storedCap) => {
    expect(await saveCap(storedCap, 3, [['ola', 1], ['kari', 1], ['nora', 2], ['ida', 2]])).toEqual(REFUSED);
  });

  // The teams hold 4 either way: the new player fills the seat beside Nora.
  it.each([
    ['joins a team that holds the seat', [1, 1, 2], 4],
    ['comes in as solo signups are put in teams', [null, null, null], 3],
  ])('a team format counts no added player: one who %s', async (_label, teams, held) => {
    const signups = ['ola', 'kari', 'nora'].map((user_id, i) =>
      storedBestBallRow(0, { user_id, team_number: teams[i], flight_number: teams[i] }),
    );
    const saved = await saveCap(null, 4, [['ola', 1], ['kari', 1], ['nora', 2], ['ida', 2]], {
      prior: signups,
      held,
      fields: { game_mode: 'best_ball' },
    });
    expect(saved).toEqual({ answer: undefined, capSaved: true });
    expect(supabaseMock.__rpcCalls.find((c) => c.name === 'registration_seats_held')?.params).toMatchObject({
      p_seat_team_sizes: [2],
    });
  });

  it('a cap left as it is does not stop the organiser from adding players past it (U3)', async () => {
    const saved = await saveCap(4, 4, [['ola', 1], ['kari', 1], ['nora', 2], ['jon', 2], ['ida', 3], ['per', 3]]);
    expect(saved).toEqual({ answer: undefined, capSaved: true });
  });
});

describe('a format that is off (#3199)', () => {
  const MINI_CUP = stampNewGameModeConfig(buildMiniCupConfig({ pairing: '13-24' }));
  const saveMiniCup = async (
    existing: Record<string, unknown>,
    fields: Record<string, string> = {},
    refused: { code: string; message: string } | null = null,
  ) => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      { data: { status: 'draft', ...existing }, error: null }, // games.select
      { data: [], error: null }, // game_players.select (prior roster)
      { data: refused ? null : { id: 'draft-1' }, error: refused }, // games.update
    ]);
    signIn('admin-1');
    const { saveDraftAction } = await import('./actions');
    return settle(
      saveDraftAction(
        'draft-1',
        fd({ name: 'Minicupen', side_tournament_enabled: 'false', game_mode: 'mini_cup', ...fields }),
      ),
    );
  };
  const writes = () =>
    supabaseMock.__fromCalls.filter((c) => ['update', 'insert', 'delete'].includes(c.method));

  beforeEach(() => {
    isValidActiveGameModeMock.mockReset().mockImplementation(async (slug) => slug !== 'mini_cup');
  });
  afterEach(() => {
    isValidActiveGameModeMock.mockReset().mockResolvedValue(true);
  });

  it('a draft cannot be switched to it, and nothing is written', async () => {
    expect(await saveMiniCup({ game_mode: 'best_ball' })).toEqual({ error: 'invalid_game_mode' });
    expect(writes()).toEqual([]);
  });

  it('a game that already has it can still be saved', async () => {
    await saveMiniCup({ game_mode: 'mini_cup', mode_config: MINI_CUP });
    expect(lastRedirect()).toBe('/admin/games/draft-1?status=updated');
    expect(writes()).toHaveLength(1);
  });

  it.each([
    { size: 16, round: 1, ball: 3 },
    { size: 8, round: 2, ball: 1 },
  ] as const)('a ball in a knockout keeps its setup, and never repeats every week: %o', async (bracket) => {
    const stored = stampNewGameModeConfig(buildKnockoutBallConfig({ bracket, tie: 'fewest_strokes' }));
    await saveMiniCup({ game_mode: 'mini_cup', mode_config: stored }, { repeat_weekly: '1' });
    expect(lastRedirect()).toBe('/admin/games/draft-1?status=updated');
    expect(writes()[0].args[0]).toMatchObject({ mode_config: stored, repeat_weekly: false });
  });

  /** Saves a scheduled minicup where Kari has seat 3, Jon seat 1, and the other two none. */
  const saveRoster = async (prior: ReturnType<typeof storedBestBallRow>[], ...after: { data: unknown; error: null }[]) => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      { data: { status: 'scheduled', game_mode: 'mini_cup', mode_config: MINI_CUP }, error: null }, // games.select
      { data: prior, error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
      ...after,
    ]);
    signIn('admin-1');
    const { updateScheduledAction } = await import('./actions');
    const roster = [['ola', ''], ['kari', '3'], ['nora', ''], ['jon', '1']].flatMap(([id, seat], i) => [
      [`player_${i}_id`, id],
      [`player_${i}_team`, seat],
    ]);
    await expect(
      updateScheduledAction(
        'game-1',
        fd({
          name: 'Minicupen',
          course_id: 'c1',
          tee_box_id: 't1',
          scheduled_tee_off_at: '2099-06-01T10:00',
          side_tournament_enabled: 'false',
          game_mode: 'mini_cup',
          ...Object.fromEntries(roster),
        }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toContain('status=updated');
  };

  it('an edit saves the seats that were drawn, and leaves the free ones for the start', async () => {
    await saveRoster([], { data: ['ola', 'kari', 'nora', 'jon'].map((user_id) => ({ user_id })), error: null });
    const inserted = supabaseMock.__fromCalls
      .filter((c) => c.table === 'game_players' && c.method === 'insert')
      .flatMap((c) => c.args[0] as { user_id: string; team_number: number | null; flight_number: number | null }[]);
    expect(inserted.map((r) => [r.user_id, r.team_number, r.flight_number])).toEqual([
      ['ola', null, null],
      ['kari', 3, 1],
      ['nora', null, null],
      ['jon', 1, 1],
    ]);
  });

  it('players already in the round keep the seat they have, and those without one still have none', async () => {
    const stored = (user_id: string, seat: number | null) =>
      storedBestBallRow(0, { user_id, team_number: seat, flight_number: seat === null ? null : 1 });
    await saveRoster([stored('nora', null), stored('jon', 1), stored('ola', null), stored('kari', 3)]);
    expect(writes().filter((c) => c.table === 'game_players')).toEqual([]);
  });

  it('a stored setup this build cannot read is never saved over', async () => {
    expect(
      await saveMiniCup({ game_mode: 'mini_cup', mode_config: { ...MINI_CUP, advance: 'sudden_death' } }),
    ).toEqual({ error: 'mini_cup_setup_unreadable' });
    expect(writes()).toEqual([]);
  });

  it.each(['knockout_allowance_locked', 'knockout_setup_locked'])(
    'the database says %s: the form gets it as an answer and stays, and no player is written',
    async (message) => {
      expect(
        await saveMiniCup({ game_mode: 'mini_cup', mode_config: MINI_CUP }, {}, { code: 'P0001', message }),
      ).toEqual({ error: 'knockout_setup_locked' });
      expect(redirectMock).not.toHaveBeenCalled();
      expect(writes().filter((c) => c.table === 'game_players')).toEqual([]);
    },
  );

  it('an unreadable minicup can still be switched to another format', async () => {
    await saveMiniCup(
      { game_mode: 'mini_cup', mode_config: { kind: 'mini_cup' } },
      { game_mode: 'stableford' },
    );
    expect(lastRedirect()).toBe('/admin/games/draft-1?status=updated');
  });
});

describe('a round with new teams along the way (#3209)', () => {
  const ROSTER = [['ola', ''], ['kari', '3'], ['nina', ''], ['jon', '1']];
  const saveMixed = async (mode_config: unknown, fields: Record<string, string> = {}) => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      { data: { status: 'scheduled', game_mode: 'mixed_round', mode_config }, error: null }, // games.select
      { data: [], error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
      { data: ROSTER.map(([user_id]) => ({ user_id })), error: null }, // roster insert
    ]);
    signIn('admin-1');
    const { updateScheduledAction } = await import('./actions');
    return settle(
      updateScheduledAction(
        'game-1',
        fd({
          name: 'Kompisrunden',
          course_id: 'c1',
          tee_box_id: 't1',
          scheduled_tee_off_at: '2099-06-01T10:00',
          side_tournament_enabled: 'false',
          game_mode: 'mixed_round',
          mixed_round_setup: JSON.stringify(MIXED_ROUND_SETUP),
          ...Object.fromEntries(
            ROSTER.flatMap(([id, seat], i) => [
              [`player_${i}_id`, id],
              [`player_${i}_team`, seat],
            ]),
          ),
          ...fields,
        }),
      ),
    );
  };
  const writes = (method: string) => supabaseMock.__fromCalls.filter((c) => c.method === method);

  it('an edit leaves the setup and the drawn seats as they are, and the free seats free', async () => {
    await saveMixed(MIXED_ROUND_SETUP);
    expect(lastRedirect()).toContain('status=updated');
    expect(writes('update')[0].args[0]).toMatchObject({ mode_config: MIXED_ROUND_SETUP });
    const inserted = writes('insert').flatMap(
      (c) => c.args[0] as { user_id: string; team_number: number | null; flight_number: number | null }[],
    );
    expect(inserted.map((r) => [r.user_id, r.team_number, r.flight_number])).toEqual([
      ['ola', null, null],
      ['kari', 3, 1],
      ['nina', null, null],
      ['jon', 1, 1],
    ]);
  });

  it.each([
    ['the form has no setup, since the page could not read it', { mixed_round_setup: '' }],
    ['the form has one all the same', {}],
  ])('a stored setup this build cannot read is never saved over: %s', async (_label, fields) => {
    expect(await saveMixed({ ...MIXED_ROUND_SETUP, bonus: 1 }, fields)).toEqual({ error: 'mixed_round_setup_unreadable' });
    expect([...writes('update'), ...writes('insert'), ...writes('delete')]).toEqual([]);
  });
});

describe('requireAdminOrCreator gate (#428) — creator-flaten', () => {
  it('oppretter (ikke-admin, eier spillet) lander på /games/[id] etter update_scheduled', async () => {
    // loadRole gir is_admin:false → requireAdminOrCreator leser games.created_by
    // og matcher userId. Writes går på request-scoped klient (creator-RLS 0071),
    // og redirect-basen forgrenes til /games/* i stedet for /admin/games/*.
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: false }, error: null }, // loadRole: not admin
        { data: { created_by: 'creator-1' }, error: null }, // gate owner-check ✓
        {
          data: { status: 'scheduled', game_mode: 'best_ball' },
          error: null,
        }, // mode-lock
        { data: [], error: null }, // prior roster
        { data: { id: 'game-1' }, error: null }, // games.update
        {
          data: Array.from({ length: 8 }, (_, i) => ({ user_id: `u${i}` })),
          error: null,
        }, // insert (all 8 new)
      ],
    );
    signIn('creator-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/games/game-1?status=updated');
    expect(revalidateTagMock).toHaveBeenCalledWith('game-game-1', { expire: 0 });
  });

  it('oppretter publiserer med en spiller uten fullført profil (#2441)', async () => {
    // The fixture would answer u1 as pending if anything asked: publish must
    // not ask. The start gate is where a missing profile stops the round.
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: false }, error: null }, // loadRole
        { data: { created_by: 'creator-1' }, error: null }, // gate owner-check ✓
        { data: { status: 'draft', game_mode: 'best_ball' }, error: null }, // mode-lock
        { data: [], error: null }, // prior roster
        { data: { id: 'game-1' }, error: null }, // games.update
        {
          data: Array.from({ length: 8 }, (_, i) => ({ user_id: `u${i}` })),
          error: null,
        }, // insert (all 8 new)
      ],
      { incomplete_profile_ids: [{ id: 'u1' }] },
    );
    signIn('creator-1');

    const { publishFromDraftAction } = await import('./actions');
    await expect(
      publishFromDraftAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/games/game-1/klar');
    expect(supabaseMock.__rpcCalls.map((c) => c.name)).not.toContain('incomplete_profile_ids');
  });

  it('admin publiserer med spillere uten fullført profil: ingen pending= eller error= (#2441)', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // loadRole
        { data: { status: 'draft', game_mode: 'best_ball' }, error: null }, // mode-lock
        { data: [], error: null }, // prior roster
        { data: { id: 'game-1' }, error: null }, // games.update
        {
          data: Array.from({ length: 8 }, (_, i) => ({ user_id: `u${i}` })),
          error: null,
        }, // insert (all 8 new)
      ],
      { incomplete_profile_ids: [{ id: 'u1' }, { id: 'u2' }] },
    );
    signIn('admin-1');

    const { publishFromDraftAction } = await import('./actions');
    await expect(
      publishFromDraftAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/games/game-1/klar');
    expect(lastRedirect()).not.toMatch(/pending=|error=/);
    expect(supabaseMock.__rpcCalls.map((c) => c.name)).not.toContain('incomplete_profile_ids');
  });

  it('update_scheduled med en spiller uten fullført profil lagres (#2441)', async () => {
    // A game published with a pending friend must stay editable: moving the
    // tee-off cannot wait for the friend's profile.
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: false }, error: null }, // loadRole
        { data: { created_by: 'creator-1' }, error: null }, // gate owner-check ✓
        { data: { status: 'scheduled', game_mode: 'best_ball' }, error: null }, // mode-lock
        { data: Array.from({ length: 8 }, (_, i) => storedBestBallRow(i)), error: null }, // prior roster
        { data: { id: 'game-1' }, error: null }, // games.update
      ],
      { incomplete_profile_ids: [{ id: 'u1' }] },
    );
    signIn('creator-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/games/game-1?status=updated');
    expect(
      supabaseMock.__fromCalls.some((c) => c.table === 'games' && c.method === 'update'),
    ).toBe(true);
    expect(supabaseMock.__rpcCalls.map((c) => c.name)).not.toContain('incomplete_profile_ids');
  });

  it('oppretters utkast-feil lander på «Klar?» (step=5), som admin sin (#2269)', async () => {
    // The organiser's draft resumes in the wizard too (owner's answer 05.10,
    // PR #2537), so the error banner belongs on step 5 for them as well.
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    supabaseMock = draftPublishMock(
      [
        { data: { is_admin: false }, error: null }, // loadRole
        { data: { created_by: 'creator-1' }, error: null }, // gate owner-check ✓
      ],
      [
        { data: null, error: { message: 'insert boom' } }, // insert u4..u7 FAILS
        { data: null, error: null }, // compensation delete
      ],
    );
    signIn('creator-1');

    const { publishFromDraftAction } = await import('./actions');
    await expect(
      publishFromDraftAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/games/game-1/rediger?error=db_players&step=5');
    consoleError.mockRestore();
  });

  it('ikke-eier ikke-admin → redirect /', async () => {
    // requireAdminOrCreator: loadRole gir is_admin:false, og games.created_by
    // matcher ikke userId → redirect('/'). Ingen skriv.
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null }, // loadRole
      { data: { created_by: 'someone-else' }, error: null }, // gate owner-check ✗
    ]);
    signIn('creator-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/');
    const writeMethods = supabaseMock.__fromCalls.filter((c) =>
      ['update', 'insert', 'delete'].includes(c.method),
    );
    expect(writeMethods).toHaveLength(0);
  });
});

describe('updateScheduledAction — roster-kompensasjon (#907 → #2210)', () => {
  // games.update has committed. A roster write then fails: what the database
  // says this save wrote is taken back (trap 5), and nothing else, so the
  // roster is never left half-written and nobody else's change is undone.
  //
  // Prior: u0 (lag 1) and u1 on lag 2 with a ladies tee. The form moves u1 to
  // lag 1 (one update) and adds u2..u7 (inserts). The insert fails.
  const priorRows = [
    storedBestBallRow(0),
    storedBestBallRow(1, {
      team_number: 2,
      flight_number: 1,
      tee_gender: 'ladies',
      paid_at: '2026-09-02T10:00:00Z',
    }),
  ];

  it('en minicup som startet i mellomtiden → not_editable på spillsiden (0282)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      { data: { status: 'scheduled', game_mode: 'best_ball' }, error: null }, // existing
      { data: priorRows, error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
      { data: [{ user_id: 'u1' }], error: null }, // update u1 (ok)
      { data: null, error: { code: 'P0001', message: 'mini_cup_roster_locked' } }, // insert refused
    ]);
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/admin/games/game-1?error=not_editable');
  });

  it('a player who is in another ball of the knockout: the game is saved, so the part starts over and says so', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      { data: { status: 'scheduled', game_mode: 'best_ball' }, error: null }, // existing
      { data: priorRows, error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
      { data: [{ user_id: 'u1' }], error: null }, // update u1 (ok)
      { data: null, error: { code: 'P0001', message: 'knockout_player_twice' } }, // insert
      { data: null, error: null }, // compensation: u1 gets its columns back (ok)
    ]);
    signIn('admin-1');
    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-1', fullBestBallFormData({ edit_section: 'spillere' })),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/admin/games/game-1/edit?error=knockout_player_twice&del=spillere');
  });

  it('en feilet spillerskriving gir før-tilstanden tilbake og redirect db_players', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // loadRole
        { data: { status: 'scheduled', game_mode: 'best_ball' }, error: null }, // existing
        { data: priorRows, error: null }, // prior roster
        { data: { id: 'game-1' }, error: null }, // games.update
        { data: [{ user_id: 'u1' }], error: null }, // update u1 (ok)
        // insert u2..u7 FAILS: u2 signed up after the roster was read
        { data: null, error: { code: '23505', message: 'duplicate key value' } },
        { data: null, error: null }, // compensation: u1 gets its columns back (ok)
      ],
    );
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    const deletes = supabaseMock.__fromCalls.filter(
      (c) => c.table === 'game_players' && c.method === 'delete',
    );
    // This save added nobody, so the rollback deletes nobody: u2 keeps the seat
    // they signed up for (#3199)…
    expect(deletes).toEqual([]);
    // …and gives the one that existed the columns this save changed back, in
    // place. #2607: never a delete + re-insert of an existing row, which would
    // fire the trigger in 0229 and take a captain's guests along.
    const updates = supabaseMock.__fromCalls.filter(
      (c) => c.table === 'game_players' && c.method === 'update',
    );
    expect(updates.map((c) => c.args[0])).toEqual([
      { team_number: 1 },
      { team_number: 2 },
    ]);
    expect(
      supabaseMock.__fromCalls.some((c) => c.table === 'game_players' && c.method === 'upsert'),
    ).toBe(false);
    const inserts = supabaseMock.__fromCalls.filter(
      (c) => c.table === 'game_players' && c.method === 'insert',
    );
    expect(inserts).toHaveLength(1); // the failed save's own insert, nothing more
    expect(lastRedirect()).toBe('/admin/games/game-1/edit?error=db_players');
    // Notify never fires — the failure path redirects before it.
    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
    // Audit 20.11 (p11): games.update committed, so the cached game expires.
    expect(revalidateTagMock).toHaveBeenCalledWith('game-game-1', { expire: 0 });
  });

  /** The tees of the course the round has left (`course-old`). */
  const OLD_TEES = () => [{ data: [{ id: 'tee-old' }, { id: 'tee-old-red' }], error: null }];
  const EIGHT = Array.from({ length: 8 }, (_, i) => `u${i}`);

  type QueryAnswer = { data: unknown; error: { message: string } | null };
  const DB_DOWN: QueryAnswer = { data: null, error: { message: 'connection lost' } };

  /**
   * The start lands while the save is being written. What it worked out (the
   * handicaps, from the rows as they stood) must survive the rollback.
   */
  const COURSE_TEES = { data: [{ id: 'tee-1' }, { id: 'tee-red' }], error: null };
  const rosterCalls = () => {
    const calls = supabaseMock.__fromCalls;
    // One entry per statement: the write and the filters that follow it.
    return calls.flatMap((c, i) => {
      if (c.table !== 'game_players' || !['update', 'insert', 'delete', 'upsert'].includes(c.method)) return [];
      const rest = calls.slice(i + 1);
      const end = rest.findIndex((r) => ['from', 'update', 'insert', 'delete', 'upsert'].includes(r.method) || r.table !== c.table);
      const filters = (end === -1 ? rest : rest.slice(0, end)).filter((r) => ['eq', 'is', 'in'].includes(r.method));
      return [{ method: c.method, args: c.args, filters: filters.map((f) => f.args) }];
    });
  };

  it('minicup: starten lander mellom Ninas nye tee og plass og Jon inn for Kari → teen går tilbake, banehandicapet røres ikke (#3199)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const MINI_CUP = stampNewGameModeConfig(buildMiniCupConfig({ pairing: '13-24' }));
    const seated = ['per', 'kari', 'ola', 'nina'].map((user_id, i) =>
      storedBestBallRow(0, { user_id, team_number: i + 1, flight_number: 1 }),
    );
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      {
        data: { status: 'scheduled', game_mode: 'mini_cup', mode_config: MINI_CUP, course_id: 'course-1', tee_box_id: 'tee-1' },
        error: null,
      }, // existing
      { data: seated, error: null }, // prior roster
      COURSE_TEES,
      { data: { id: 'game-1' }, error: null }, // games.update
      { data: [{ user_id: 'nina' }], error: null }, // Nina's tee and seat, before the start
      { data: [{ user_id: 'ola' }], error: null }, // Ola's seat
      { data: null, error: { code: 'P0001', message: 'mini_cup_roster_locked' } }, // Jon is refused
    ]);
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    const roster = [['per', '1'], ['jon', '2'], ['nina', '3'], ['ola', '4']].flatMap(([id, seat], i) => [
      [`player_${i}_id`, id],
      [`player_${i}_team`, seat],
    ]);
    await expect(
      updateScheduledAction(
        'game-1',
        fd({
          name: 'Minicupen',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          side_tournament_enabled: 'false',
          game_mode: 'mini_cup',
          roster_loaded_ids: 'per,kari,nina,ola',
          player_nina_tee_box: 'tee-red',
          ...Object.fromEntries(roster),
        }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/admin/games/game-1?error=not_editable');
    const [, , , ...undo] = rosterCalls();
    expect(undo).toEqual([
      // The seat alone: 0282 refuses it now, and takes nothing else down with it.
      { method: 'update', args: [{ team_number: 4 }], filters: [['game_id', 'game-1'], ['user_id', 'nina']] },
      // The tee the start counted from, and not the handicap it worked out.
      { method: 'update', args: [{ tee_box_id: null }], filters: [['game_id', 'game-1'], ['user_id', 'nina']] },
      { method: 'update', args: [{ team_number: 3 }], filters: [['game_id', 'game-1'], ['user_id', 'ola']] },
      // Jon was refused, so there is nobody to take out again.
    ]);
  });

  it('starten lander midt i lagringen: banehandicapene står, og ingen rad skrives hel (#3199)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const prior = Array.from({ length: 8 }, (_, i) => storedBestBallRow(i, i === 0 ? { user_id: 'u9' } : {}));
    prior[1]!.team_number = 2; // the form moves u1 to lag 1 and to another tee
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null }, // loadRole
      { data: { created_by: 'creator-1' }, error: null }, // gate owner-check ✓
      {
        data: { status: 'scheduled', game_mode: 'best_ball', course_id: 'course-1', tee_box_id: 'tee-1' },
        error: null,
      }, // existing
      { data: prior, error: null }, // prior roster
      COURSE_TEES,
      { data: { id: 'game-1' }, error: null }, // games.update
      { data: [{ user_id: 'u1' }], error: null }, // u1's seat and tee
      { data: [{ user_id: 'u0' }], error: null }, // u0 in
      { data: [], error: null }, // u9 out: RLS lets no organiser remove a player now
      { data: null, error: null }, // compensation: u1's seat
      { data: null, error: null }, // compensation: u1's tee
      { data: null, error: null }, // compensation: u0
      { data: { status: 'active' }, error: null }, // the status, read again
    ]);
    signIn('creator-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction(
        'game-1',
        fullBestBallFormData({ player_u1_tee_box: 'tee-red', roster_loaded_ids: prior.map((r) => r.user_id).join(',') }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/games/game-1?error=not_editable');
    const [, , , ...undo] = rosterCalls();
    expect(undo).toEqual([
      // The seat and the tee go back apart: one refused does not hold the other.
      { method: 'update', args: [{ team_number: 2 }], filters: [['game_id', 'game-1'], ['user_id', 'u1']] },
      {
        method: 'update',
        args: [{ tee_box_id: null }],
        filters: [['game_id', 'game-1'], ['user_id', 'u1']],
      },
      { method: 'delete', args: [], filters: [['game_id', 'game-1'], ['user_id', ['u0']]] },
      // Nobody was removed, so nobody is put back.
    ]);
  });

  it('gjesten sto der alt: bare spillerne lagringen la til, tas ut igjen (#3199)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { findGuestIds } = await import('@/lib/games/createGuestPlayer');
    vi.mocked(findGuestIds).mockResolvedValueOnce(new Set(['u7']));
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      { data: { status: 'scheduled', game_mode: 'best_ball' }, error: null }, // existing
      { data: priorRows, error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
      { data: [{ user_id: 'u1' }], error: null }, // update u1 (ok)
      { data: ['u2', 'u3', 'u4', 'u5', 'u6'].map((user_id) => ({ user_id })), error: null }, // the players (ok)
      { data: null, error: { code: '23505', message: 'duplicate key value' } }, // the guest
      { data: null, error: null }, // compensation: u1
      { data: null, error: null }, // compensation: u2..u6
    ]);
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(rosterCalls().filter((c) => c.method === 'delete')).toEqual([
      { method: 'delete', args: [], filters: [['game_id', 'game-1'], ['user_id', ['u2', 'u3', 'u4', 'u5', 'u6']]] },
    ]);
  });

  it.each([
    ['u9 trakk seg selv imens: bare u8 kommer tilbake', false, 'course-1', 'tee-red', {}, 'scheduled'],
    ['og runden startet: u8 kommer tilbake med banehandicapet starten ga', true, 'course-1', 'tee-red', { course_handicap: 14 }, 'active'],
    ['og banen byttes: u8 kommer tilbake uten teen fra den gamle banen (0266)', false, 'course-old', null, {}, 'scheduled'],
  ])('to fjernes, én rad slettes. %s (#3199)', async (_label, isAdmin, storedCourse, teeBack, sinceRead, status) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const staying = Array.from({ length: 8 }, (_, i) => storedBestBallRow(i));
    const u8 = storedBestBallRow(8, { team_number: 5, flight_number: 3, tee_box_id: 'tee-red' });
    const u9 = storedBestBallRow(9, { team_number: 5, flight_number: 3 });
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: isAdmin }, error: null }, // loadRole
      ...(isAdmin ? [] : [{ data: { created_by: 'creator-1' }, error: null }]), // gate owner-check ✓
      { data: { status: 'scheduled', game_mode: 'best_ball', course_id: storedCourse, tee_box_id: 'tee-1' }, error: null }, // existing
      { data: [...staying, u8, u9], error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
      { data: [{ ...u8, ...sinceRead }], error: null }, // u8 out; u9 was gone already
      { data: null, error: null }, // compensation: u8
      { data: { status }, error: null }, // the status, read again
    ], {}, { byTable: { tee_boxes: OLD_TEES() } });
    signIn('creator-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction(
        'game-1',
        fullBestBallFormData({ roster_loaded_ids: [...staying, u8, u9].map((r) => r.user_id).join(',') }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    const [removal, ...undo] = rosterCalls().filter((c) => c.method !== 'update');
    expect(removal).toMatchObject({ method: 'delete', filters: [['game_id', 'game-1'], ['user_id', ['u8', 'u9']]] });
    expect(undo).toEqual([
      {
        method: 'upsert',
        args: [[{ ...u8, ...sinceRead, tee_box_id: teeBack }], { onConflict: 'game_id,user_id', ignoreDuplicates: true }],
        filters: [],
      },
    ]);
  });

  // #3105: the new course is saved before the roster.
  it.each<[string, { tee?: string; missing?: string }, QueryAnswer[]]>([
    ['slettingen av u8 feiler', {}, [DB_DOWN]],
    ['teen til u1 kan ikke oppdateres', { tee: 'u1' }, [DB_DOWN]],
    ['u7 kan ikke legges til, og slettingen er ikke prøvd', { missing: 'u7' }, [DB_DOWN]],
  ])('ny bane, men %s: ingen blir stående på en tee fra den gamle (#3199)', async (_label, { tee, missing }, answers) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const prior = [
      ...EIGHT.filter((id) => id !== missing).map((id) =>
        storedBestBallRow(Number(id.slice(1)), id === tee ? { tee_box_id: 'tee-old-red' } : {}),
      ),
      storedBestBallRow(8, { team_number: 5, flight_number: 3, tee_box_id: 'tee-old-red' }),
    ];
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // loadRole
        { data: { status: 'scheduled', game_mode: 'best_ball', course_id: 'course-old', tee_box_id: 'tee-old' }, error: null }, // existing
        { data: prior, error: null }, // prior roster
        { data: { id: 'game-1' }, error: null }, // games.update
        ...answers,
      ],
      {},
      { byTable: { tee_boxes: OLD_TEES() } },
    );
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-1', fullBestBallFormData({ roster_loaded_ids: prior.map((r) => r.user_id).join(',') })),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(rosterCalls().at(-1)).toEqual({
      method: 'update',
      args: [{ tee_box_id: null }],
      filters: [['game_id', 'game-1'], ['tee_box_id', ['tee-old', 'tee-old-red']]],
    });
    expect(supabaseMock.__fromCalls.filter((c) => c.table === 'tee_boxes' && c.method === 'eq').map((c) => c.args)).toEqual([
      ['course_id', 'course-old'],
    ]);
  });

  it('bare radene databasen svarte med, rulles tilbake: én av to oppdateringer, og fem av seks nye (#3199)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { updateScheduledAction } = await import('./actions');
    const save = async (prior: ReturnType<typeof storedBestBallRow>[], answers: QueryAnswer[]) => {
      supabaseMock = buildSupabaseMock([
        { data: { is_admin: true }, error: null }, // loadRole
        { data: { status: 'scheduled', game_mode: 'best_ball', course_id: 'course-1', tee_box_id: 'tee-1' }, error: null }, // existing
        { data: prior, error: null }, // prior roster
        { data: { id: 'game-1' }, error: null }, // games.update
        ...answers,
      ]);
      signIn('admin-1');
      await expect(updateScheduledAction('game-1', fullBestBallFormData())).rejects.toBeInstanceOf(RedirectError);
    };

    // u0 has withdrawn since the roster was read, so only u1 was moved.
    const moved = [0, 1].map((i) => storedBestBallRow(i, { team_number: 2 }));
    await save(moved, [{ data: [], error: null }, { data: [{ user_id: 'u1' }], error: null }]);
    expect(rosterCalls().slice(2)).toEqual([
      { method: 'update', args: [{ team_number: 2 }], filters: [['game_id', 'game-1'], ['user_id', 'u1']] },
    ]);

    await save([0, 1].map((i) => storedBestBallRow(i)), [
      { data: ['u2', 'u3', 'u4', 'u5', 'u6'].map((user_id) => ({ user_id })), error: null },
    ]);
    expect(rosterCalls().slice(1)).toEqual([
      { method: 'delete', args: [], filters: [['game_id', 'game-1'], ['user_id', ['u2', 'u3', 'u4', 'u5', 'u6']]] },
    ]);
  });

  it('de nye er ute før en fjernet spiller legges tilbake: runden kan være full (#3199)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const u8 = storedBestBallRow(8, { team_number: 5, flight_number: 3 });
    const u9 = storedBestBallRow(9, { team_number: 5, flight_number: 3 });
    const prior = [...EIGHT.slice(0, 7).map((_, i) => storedBestBallRow(i)), u8, u9];
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      { data: { status: 'scheduled', game_mode: 'best_ball', course_id: 'course-1', tee_box_id: 'tee-1' }, error: null }, // existing
      { data: prior, error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
      { data: [{ user_id: 'u7' }], error: null }, // u7 in
      { data: [u8], error: null }, // u8 out; u9 was gone already
    ]);
    signIn('admin-1');
    // A service client that answers a little later, and keeps the order.
    const log: string[] = [];
    const send = (name: string) => {
      log.push(`${name} sent`);
      const answer = new Promise((resolve) =>
        setTimeout(() => {
          log.push(`${name} answered`);
          resolve({ data: null, error: null });
        }),
      );
      const chain = Object.assign(answer, { eq: () => chain, in: () => chain });
      return chain;
    };
    adminClientOverride = { from: () => ({ delete: () => send('delete'), upsert: () => send('upsert') }) };

    try {
      const { updateScheduledAction } = await import('./actions');
      await expect(
        updateScheduledAction('game-1', fullBestBallFormData({ roster_loaded_ids: prior.map((r) => r.user_id).join(',') })),
      ).rejects.toBeInstanceOf(RedirectError);
    } finally {
      adminClientOverride = null;
    }
    expect(log).toEqual(['delete sent', 'delete answered', 'upsert sent', 'upsert answered']);
  });

  it('kompensasjon som også feiler logges, og redirecten er fortsatt db_players', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // loadRole
        { data: { status: 'scheduled', game_mode: 'best_ball' }, error: null }, // existing
        { data: priorRows, error: null }, // prior roster
        { data: { id: 'game-1' }, error: null }, // games.update
        { data: [{ user_id: 'u1' }], error: null }, // update u1 (ok)
        { data: null, error: { message: 'insert boom' } }, // insert FAILS
        { data: null, error: { message: 'rollback boom' } }, // and u1's columns FAIL too
      ],
    );
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(consoleError).toHaveBeenCalledWith(
      '[updateGameInternal] roster rollback failed',
      { message: 'rollback boom' },
    );
    expect(lastRedirect()).toBe('/admin/games/game-1/edit?error=db_players');
    consoleError.mockRestore();
  });
});

/**
 * #2210: the roster is saved as a diff. A save that only moves the tee-off
 * writes nothing on game_players, so paid/accepted/withdrawn/signup survive —
 * and a non-admin organiser cannot change who plays in a cup match here.
 */
describe('updateGameInternal — lagrer bare endringene i rosteret (#2210)', () => {
  const BEST_BALL_IDS = Array.from({ length: 8 }, (_, i) => `u${i}`);
  const writes = () =>
    supabaseMock.__fromCalls.filter((c) => ['update', 'insert', 'delete', 'upsert'].includes(c.method));

  function rosterWrites() {
    return supabaseMock.__fromCalls.filter(
      (c) =>
        c.table === 'game_players' &&
        ['update', 'insert', 'delete', 'upsert'].includes(c.method),
    );
  }

  it('ny tee-off på et planlagt spill gjør ingen delete eller insert på game_players', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // loadRole
        {
          data: { status: 'scheduled', game_mode: 'best_ball', tournament_id: null },
          error: null,
        }, // existing
        { data: BEST_BALL_IDS.map((_, i) => storedBestBallRow(i)), error: null }, // prior roster
        { data: { id: 'game-1' }, error: null }, // games.update
      ],
    );
    signIn('admin-1');

    const form = fullBestBallFormData();
    form.set('roster_loaded_ids', BEST_BALL_IDS.join(','));

    const { updateScheduledAction } = await import('./actions');
    await expect(updateScheduledAction('game-1', form)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(lastRedirect()).toBe('/admin/games/game-1?status=updated');
    expect(
      supabaseMock.__fromCalls.some(
        (c) => c.table === 'games' && c.method === 'update',
      ),
    ).toBe(true);
    expect(rosterWrites()).toEqual([]);
  });

  it('#3105: en egen tee i skjemaet lagres som én patch på spillerens rad', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // loadRole
        {
          data: { status: 'scheduled', game_mode: 'best_ball', tournament_id: null, course_id: 'course-1', tee_box_id: 'tee-1' },
          error: null,
        }, // existing
        { data: BEST_BALL_IDS.map((_, i) => storedBestBallRow(i)), error: null }, // prior roster
        { data: [{ id: 'tee-1' }, { id: 'tee-red' }], error: null }, // the course's tees
        { data: { id: 'game-1' }, error: null }, // games.update
        { data: [{ user_id: 'u1' }], error: null }, // game_players.update u1
      ],
    );
    signIn('admin-1');

    const form = fullBestBallFormData({ player_u1_tee_box: 'tee-red', player_u2_tee_box: '' });
    form.set('roster_loaded_ids', BEST_BALL_IDS.join(','));

    const { updateScheduledAction } = await import('./actions');
    await expect(updateScheduledAction('game-1', form)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(lastRedirect()).toBe('/admin/games/game-1?status=updated');
    expect(rosterWrites().map((c) => c.args[0])).toEqual([{ tee_box_id: 'tee-red' }]);
  });

  it('#3105: bytte av bane sender lagrede tee-er tilbake til rundens tee', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true }, error: null }, // loadRole
        {
          data: { status: 'scheduled', game_mode: 'best_ball', tournament_id: null, course_id: 'course-old', tee_box_id: 'tee-old' },
          error: null,
        }, // existing
        {
          data: BEST_BALL_IDS.map((_, i) =>
            storedBestBallRow(i, i === 1 ? { tee_box_id: 'tee-old-red' } : {}),
          ),
          error: null,
        }, // prior roster
        { data: { id: 'game-1' }, error: null }, // games.update
        { data: [{ user_id: 'u1' }], error: null }, // game_players.update u1
      ],
    );
    signIn('admin-1');

    const form = fullBestBallFormData();
    form.set('roster_loaded_ids', BEST_BALL_IDS.join(','));

    const { updateScheduledAction } = await import('./actions');
    await expect(updateScheduledAction('game-1', form)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(lastRedirect()).toBe('/admin/games/game-1?status=updated');
    expect(rosterWrites().map((c) => c.args[0])).toEqual([{ tee_box_id: null }]);
  });

  // The form clears the teams and knows nothing of the matches that read the
  // card. The save refuses on its own: the pages can be passed by.
  it.each([
    ['a global admin', 'admin-1', [{ data: { is_admin: true }, error: null }], '/admin/games/game-1'],
    [
      'the organiser',
      'creator-1',
      [{ data: { is_admin: false }, error: null }, { data: { created_by: 'creator-1' }, error: null }],
      '/games/game-1',
    ],
  ] as const)('#3174: refuses to save a round card and a match on it, also for %s', async (_name, user, gate, detail) => {
    for (const [links, code] of [
      [{ is_round_card: true }, 'round_card_locked'],
      [{ is_round_card: false, source_game_id: 'card-1' }, 'derived_match_locked'],
    ] as const) {
      supabaseMock = buildSupabaseMock([
        ...gate,
        { data: { status: 'scheduled', game_mode: 'solo_strokeplay', tournament_id: 'cup-1', ...links }, error: null },
      ]);
      signIn(user);

      const { updateScheduledAction } = await import('./actions');
      await expect(updateScheduledAction('game-1', fullBestBallFormData())).rejects.toBeInstanceOf(RedirectError);

      expect(lastRedirect()).toBe(`${detail}?error=${code}`);
      const read = supabaseMock.__fromCalls.find((c) => c.table === 'games' && String(c.args[0]).includes('mode_config'))?.args[0];
      expect(read).toContain('is_round_card');
      expect(read).toContain('source_game_id');
      expect(writes()).toEqual([]);
    }
  });

  // «Splittet cup-dag»: the back nine reads the strokes of the front nine. A
  // new time, course, tee or player on the front nine alone splits the two.
  describe('#3174: a round other matches read', () => {
    async function save({ rows = {}, ...stored }: { rows?: Record<number, object> } & Record<string, unknown>, matches: { id: string }[] | null, form: Record<string, string> = {}, roster = BEST_BALL_IDS) {
      const { parseOsloDateTimeLocal } = await import('@/lib/games/gamePayload');
      supabaseMock = buildSupabaseMock([
        { data: { is_admin: true }, error: null }, // loadRole
        {
          data: {
            status: 'scheduled', game_mode: 'best_ball', tournament_id: 'cup-1', is_round_card: false, source_game_id: null,
            course_id: 'course-1', tee_box_id: 'tee-1', scheduled_tee_off_at: parseOsloDateTimeLocal(FUTURE_TEE_OFF),
            hole_from: 1, hole_to: 18, ...stored,
          },
          error: null,
        },
        { data: roster.map((_, i) => ({ ...storedBestBallRow(i), ...rows[i] })), error: null },
        ...(matches === null ? [{ data: null, error: { message: 'timeout' } }] : []),
        ...(matches && (matches.length > 0 || 'expectRead' in stored) ? [{ data: matches, error: null }] : []),
        { data: { id: 'game-1' }, error: null },
      ]);
      signIn('admin-1');
      const { updateScheduledAction } = await import('./actions');
      return settle(updateScheduledAction('game-1', fullBestBallFormData(form)));
    }

    it.each([
      ['the time', { scheduled_tee_off_at: new Date(Date.now() + 6 * 86_400_000).toISOString() }, BEST_BALL_IDS],
      ['the first time', { scheduled_tee_off_at: null }, BEST_BALL_IDS],
      ['the course', { course_id: 'course-0' }, BEST_BALL_IDS],
      ['the tee', { tee_box_id: 'tee-0' }, BEST_BALL_IDS],
      ['a player', {}, BEST_BALL_IDS.slice(0, 7)],
      ["a player's flight", { rows: { 0: { flight_number: 2 } } }, BEST_BALL_IDS],
      ["a player's tee category", {}, BEST_BALL_IDS, { player_u0_gender: 'D' }],
      ["a player's tee", { rows: { 0: { tee_box_id: 'tee-red' } } }, BEST_BALL_IDS, { player_u0_tee_box: '' }],
    ] as [string, Parameters<typeof save>[0], string[], Record<string, string>?][])('refuses to change %s for that round alone', async (_what, stored, roster, form) => {
      expect(await save(stored, [{ id: 'back-9' }], form, roster)).toEqual({ error: 'bundle_host_locked' });
      expect(redirectMock).not.toHaveBeenCalled();
      expect(supabaseMock.__fromCalls.filter((c) => c.method === 'eq').map((c) => c.args)).toContainEqual(['source_game_id', 'game-1']);
      expect(writes()).toEqual([]);
    });

    it('whether matches read it can not be read: says so, and writes nothing', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      expect(await save({ scheduled_tee_off_at: null }, null)).toEqual({ error: 'db_game' });
      expect(writes()).toEqual([]);
    });

    // A bundle without a time gets it from «Flytt runden», never from here.
    it('without a stored time: saves the name when the field is empty, and never clears a stored time', async () => {
      await save({ scheduled_tee_off_at: null }, [], { scheduled_tee_off_at: '' });
      expect(lastRedirect()).toBe('/admin/games/game-1?status=updated');
      const update = supabaseMock.__fromCalls.find((c) => c.table === 'games' && c.method === 'update');
      expect(update?.args[0]).toMatchObject({ scheduled_tee_off_at: null });

      expect(await save({}, [], { scheduled_tee_off_at: '' })).toEqual({ error: 'tee_off_required' });
      expect(writes()).toEqual([]);
    });

    it('in a finished cup the time stays, also for a match nobody else reads; the name can change', async () => {
      const cup = { tournaments: { status: 'finished' } };
      expect(await save({ ...cup, scheduled_tee_off_at: new Date(Date.now() + 6 * 86_400_000).toISOString() }, [])).toEqual({
        error: 'finished_cup_time',
      });
      expect(writes()).toEqual([]);
      await save(cup, []);
      expect(lastRedirect()).toBe('/admin/games/game-1?status=updated');
    });

    it.each(['no', 'en'])('both refusals say the same in the form as on the page of the round (%s)', async (locale) => {
      const { wizard, admin } = (await import(`@/messages/${locale}.json`)).default;
      for (const code of ['bundle_host_locked', 'finished_cup_time']) {
        expect(wizard.errors[code]).toBeTruthy();
        expect(wizard.errors[code]).toBe(admin.game.errors[code]);
      }
    });

    // u7's partner is gone, so the format's own player rule says no.
    it.each([
      ['a round that matches read', { tournament_id: 'cup-1' }, [{ id: 'back-9' }], null],
      // #3198: the second build keeps the round's own stretch too.
      ['a round over hole 10 to 18 that matches read', { tournament_id: 'cup-1', hole_from: 10, hole_to: 18 }, [{ id: 'match' }], null],
      ['an ordinary game', { tournament_id: null }, [], 'team_balance'],
      ['a round whose matches can not be read', { tournament_id: 'cup-1' }, null, 'db_game'],
    ])('with a player short, %s: the name is judged without the players only when they are locked', async (_what, stored, matches, error) => {
      const { parseOsloDateTimeLocal } = await import('@/lib/games/gamePayload');
      supabaseMock = buildSupabaseMock([
        { data: { is_admin: true }, error: null },
        {
          data: {
            status: 'scheduled', game_mode: 'best_ball', is_round_card: false, source_game_id: null, course_id: 'course-1',
            tee_box_id: 'tee-1', scheduled_tee_off_at: parseOsloDateTimeLocal(FUTURE_TEE_OFF),
            hole_from: 1, hole_to: 18, ...stored,
          },
          error: null,
        },
        { data: matches, error: matches ? null : { message: 'timeout' } },
        { data: BEST_BALL_IDS.slice(0, 7).map((_, i) => storedBestBallRow(i)), error: null },
        { data: { id: 'game-1' }, error: null },
      ]);
      signIn('admin-1');
      const { updateScheduledAction } = await import('./actions');
      const form = fullBestBallFormData({ name: 'Nytt navn', player_7_id: '' });
      const saved = updateScheduledAction('game-1', form);
      if (error) await expect(saved).resolves.toEqual({ error });
      else {
        await expect(saved).rejects.toBeInstanceOf(RedirectError);
        expect(lastRedirect()).toBe('/admin/games/game-1?status=updated');
      }
      if ('hole_from' in stored) {
        const update = supabaseMock.__fromCalls.find((c) => c.table === 'games' && c.method === 'update');
        expect(update?.args[0]).toMatchObject({ hole_from: 10, hole_to: 18, hole_segment: 'back9' });
      }
      expect(supabaseMock.__fromCalls.filter((c) => c.table === 'game_players' && c.method !== 'select' && ['update', 'insert', 'delete'].includes(c.method))).toEqual([]);
    });

    it('saves a new name, and a new time when no match reads the round', async () => {
      await save({}, []);
      expect(lastRedirect()).toBe('/admin/games/game-1?status=updated');
      await save({ scheduled_tee_off_at: new Date(Date.now() + 6 * 86_400_000).toISOString(), expectRead: true }, []);
      expect(lastRedirect()).toBe('/admin/games/game-1?status=updated');
    });
  });

  it('arrangør (ikke admin) som fjerner en spiller i en cupkamp får cup_roster_locked før games.update', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: false }, error: null }, // loadRole
        { data: { created_by: 'creator-1' }, error: null }, // gate owner-check
        {
          data: { status: 'scheduled', game_mode: 'best_ball', tournament_id: 'cup-1' },
          error: null,
        }, // existing
        { data: BEST_BALL_IDS.map((_, i) => storedBestBallRow(i)), error: null }, // prior roster
      ],
    );
    signIn('creator-1');

    // The organiser dropped team 4 (u6 + u7) from the form.
    const form = fullBestBallFormData();
    for (const i of [6, 7]) {
      form.delete(`player_${i}_id`);
      form.delete(`player_${i}_team`);
      form.delete(`player_${i}_flight`);
    }
    form.set('roster_loaded_ids', BEST_BALL_IDS.join(','));

    const { updateScheduledAction } = await import('./actions');
    await expect(updateScheduledAction('game-1', form)).resolves.toEqual({ error: 'cup_roster_locked' });

    expect(
      supabaseMock.__fromCalls.filter((c) =>
        ['update', 'insert', 'delete'].includes(c.method),
      ),
    ).toEqual([]);
  });

  it('arrangør (ikke admin) som legger til en annen arrangørs gjest får db_players før noe skrives (0251)', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: false }, error: null }, // loadRole
        { data: { created_by: 'creator-1' }, error: null }, // gate owner-check
        {
          data: { status: 'scheduled', game_mode: 'best_ball', tournament_id: null },
          error: null,
        }, // existing
        // u7 is not on the roster yet: the form adds them.
        { data: BEST_BALL_IDS.slice(0, 7).map((_, i) => storedBestBallRow(i)), error: null },
      ],
    );
    signIn('creator-1');
    const { findGuestIds } = await import('@/lib/games/createGuestPlayer');
    vi.mocked(findGuestIds).mockResolvedValueOnce(new Set(['u7']));
    const { findForeignGuestIds } = await import('@/lib/games/guestOwnership');
    vi.mocked(findForeignGuestIds).mockResolvedValueOnce(new Set(['u7']));

    const form = fullBestBallFormData();
    form.set('roster_loaded_ids', BEST_BALL_IDS.slice(0, 7).join(','));

    const { updateScheduledAction } = await import('./actions');
    await expect(updateScheduledAction('game-1', form)).resolves.toEqual({ error: 'db_players' });

    expect(findForeignGuestIds).toHaveBeenLastCalledWith('creator-1', ['u7']);
    expect(
      supabaseMock.__fromCalls.filter((c) =>
        ['update', 'insert', 'delete'].includes(c.method),
      ),
    ).toEqual([]);
  });

  it('arrangør (ikke admin) som bare flytter tee-off på en planlagt cupsingles lagrer uten å røre rosteret', async () => {
    // The cup draw put both sides in flight 1; the singles validator sends
    // flight = side (1 and 2). The stored flight must stand.
    const priorRows = [
      { ...storedBestBallRow(0), team_number: 1, flight_number: 1 },
      { ...storedBestBallRow(1), team_number: 2, flight_number: 1 },
    ];
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: false }, error: null }, // loadRole
        { data: { created_by: 'creator-1' }, error: null }, // gate owner-check
        {
          data: {
            status: 'scheduled',
            game_mode: 'singles_matchplay',
            tournament_id: 'cup-1',
          },
          error: null,
        }, // existing
        { data: priorRows, error: null }, // prior roster
        { data: [], error: null }, // no match reads this one (#3174)
        { data: { id: 'game-1' }, error: null }, // games.update
      ],
    );
    signIn('creator-1');

    const form = fd({
      name: 'Cup: runde 1',
      course_id: 'course-1',
      tee_box_id: 'tee-1',
      hcp_allowance_pct: '100',
      scheduled_tee_off_at: FUTURE_TEE_OFF,
      side_tournament_enabled: 'false',
      game_mode: 'singles_matchplay',
      player_0_id: 'u0',
      player_0_team: '1',
      player_0_flight: '1',
      player_1_id: 'u1',
      player_1_team: '2',
      player_1_flight: '2',
      roster_loaded_ids: 'u0,u1',
    });

    const { updateScheduledAction } = await import('./actions');
    await expect(updateScheduledAction('game-1', form)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(lastRedirect()).toBe('/games/game-1?status=updated');
    expect(
      supabaseMock.__fromCalls.some(
        (c) => c.table === 'games' && c.method === 'update',
      ),
    ).toBe(true);
    expect(rosterWrites()).toEqual([]);
  });
});

describe('e-mail invitations when a draft is published (#2321)', () => {
  it('publish sends them once with the game id and the request client; a failure adds invites_failed; a draft save sends none', async () => {
    supabaseMock = buildSupabaseMock(
      [
        { data: { is_admin: true, name: 'Ola' }, error: null }, // loadRole
        { data: { status: 'draft', game_mode: 'best_ball', tournament_id: null }, error: null },
        // prior roster identical to the payload → no game_players writes
        { data: Array.from({ length: 8 }, (_, i) => storedBestBallRow(i)), error: null },
        { data: { id: 'game-inv' }, error: null }, // games.update
      ],
    );
    signIn('admin-1');
    sendPublishInvitesMock.mockResolvedValueOnce({ failed: 2 });
    // The service client is a different object here, so handing it on by
    // mistake fails the client assert below.
    adminClientOverride = buildSupabaseMock([]);

    const { publishFromDraftAction, saveDraftAction } = await import('./actions');
    const publishData = fullBestBallFormData();
    publishData.append('invite_email', 'a@example.com');

    await expect(publishFromDraftAction('game-inv', publishData)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(sendPublishInvitesMock).toHaveBeenCalledTimes(1);
    const [call] = sendPublishInvitesMock.mock.calls[0] as [Record<string, unknown>];
    expect(call).toMatchObject({
      gameId: 'game-inv',
      inviterUserId: 'admin-1',
      isAdmin: true,
      emails: ['a@example.com'],
    });
    expect(call.client).toBe(supabaseMock);
    expect('viewer' in call).toBe(false);
    expect(call.client).not.toBe(adminClientOverride);
    expect(lastRedirect()).toBe('/admin/games/game-inv?status=scheduled&error=invites_failed');
    adminClientOverride = null;

    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true, name: 'Ola' }, error: null },
      { data: { status: 'draft', game_mode: 'best_ball', tournament_id: null }, error: null },
      { data: [], error: null },
      { data: { id: 'draft-inv' }, error: null },
    ]);
    signIn('admin-1');
    sendPublishInvitesMock.mockClear();
    const draftData = fd({ name: 'Utkast', side_tournament_enabled: 'false', game_mode: 'best_ball' });
    draftData.append('invite_email', 'a@example.com');

    await expect(saveDraftAction('draft-inv', draftData)).rejects.toBeInstanceOf(RedirectError);
    expect(sendPublishInvitesMock).not.toHaveBeenCalled();
  });
});

/** #2433: a Stableford club tournament with individual signup, as a form posts it. */
function clubFormData(overrides: Record<string, string> = {}): FormData {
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
    ...overrides,
  });
}

/** #2433: the stored row updateGameInternal reads before the payload (a club tournament by default). */
function existingRow(status: 'draft' | 'scheduled', extra: Record<string, unknown> = {}) {
  return {
    data: {
      status,
      game_mode: 'stableford',
      mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' },
      tournament_id: null,
      group_id: 'club-1',
      ...extra,
    },
    error: null,
  };
}

/** #2433: what games.update wrote, or undefined when the save never got there. */
function gamesUpdateArgs() {
  const call = supabaseMock.__fromCalls.find((c) => c.table === 'games' && c.method === 'update');
  return call?.args[0] as { group_id?: string | null; status?: string } | undefined;
}

describe('klubb-turnering uten spillere (#2433)', () => {
  // A club tournament (group_id, no cup) with individual signup saves with an
  // empty roster: the members sign up themselves. The club signal is the
  // stored group_id read in the same call, never a form field.

  it('updateScheduledAction med klubb og 0 spillere lagrer', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      existingRow('scheduled'),
      { data: [], error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
    ]);
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(updateScheduledAction('game-1', clubFormData())).rejects.toBeInstanceOf(RedirectError);

    expect(gamesUpdateArgs()).toBeDefined();
    expect(lastRedirect()).toBe('/admin/games/game-1?status=updated');
  });

  it('publishFromDraftAction med klubb og 0 spillere publiserer og varsler lista én gang', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      existingRow('draft'),
      { data: [], error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
    ]);
    signIn('admin-1');

    const { publishFromDraftAction } = await import('./actions');
    await expect(publishFromDraftAction('game-1', clubFormData())).rejects.toBeInstanceOf(RedirectError);

    expect(gamesUpdateArgs()?.status).toBe('scheduled');
    expect(notifyRosterInvitesMock).toHaveBeenCalledTimes(1);
    expect(lastRedirect()).toBe('/games/game-1/klar');
  });

  it('(vakt) uten klubb krever invite_only fortsatt spillere', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      existingRow('scheduled', { group_id: null }),
    ]);
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(updateScheduledAction('game-1', clubFormData())).resolves.toEqual({ error: 'min_players_for_mode' });

    expect(gamesUpdateArgs()).toBeUndefined();
  });

  it('(vakt) en match i en klubb-cup (group_id og tournament_id) krever full liste, også for admin', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      existingRow('scheduled', {
        game_mode: 'singles_matchplay',
        mode_config: { kind: 'singles_matchplay', team_size: 1, teams_count: 2, allowance_pct: 100 },
        tournament_id: 'cup-1',
      }),
    ]);
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction(
        'game-1',
        clubFormData({ game_mode: 'singles_matchplay', player_0_id: 'u0', player_0_team: '1' }),
      ),
    ).resolves.toEqual({ error: 'min_players_for_mode' });

    expect(gamesUpdateArgs()).toBeUndefined();
  });
});

describe('klubbvalget på et gjenopptatt utkast lagres (#2433, søsken-funn fra #2439)', () => {
  // Only the wizard renders <input name="group_id">, always (also empty), so
  // the field's presence is the signal. A new club is checked like at create;
  // an unchanged one is kept without a new check (a global admin may resume
  // another club's draft); an empty field clears it. GameForm never posts the
  // field and keeps the stored club.
  const groupMemberCalls = () => supabaseMock.__fromCalls.filter((c) => c.table === 'group_members');

  it('veiviseren, ny klubb du er medlem av → lagres', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      existingRow('draft', { group_id: null }),
      { data: { group_id: 'club-2', groups: { valid_until: null } }, error: null }, // group_members
      { data: [], error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
    ]);
    signIn('admin-1');

    const { saveDraftAction } = await import('./actions');
    await expect(saveDraftAction('game-1', clubFormData({ group_id: 'club-2' }))).rejects.toBeInstanceOf(RedirectError);

    expect(gamesUpdateArgs()?.group_id).toBe('club-2');
    expect(lastRedirect()).toBe('/admin/games/game-1?status=updated');
  });

  it('(vakt) veiviseren, ny klubb du ikke er medlem av → group_id null', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      existingRow('draft', { group_id: null }),
      { data: null, error: null }, // group_members: no row
      { data: [], error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
    ]);
    signIn('admin-1');

    const { saveDraftAction } = await import('./actions');
    await expect(saveDraftAction('game-1', clubFormData({ group_id: 'someone-elses-club' }))).rejects.toBeInstanceOf(RedirectError);

    expect(gamesUpdateArgs()?.group_id).toBeNull();
  });

  it('veiviseren, uendret klubb uten medlemskap (global admin) og 0 spillere → publiseres med samme klubb', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      existingRow('draft', { group_id: 'club-1' }),
      { data: [], error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
    ]);
    signIn('admin-1');

    const { publishFromDraftAction } = await import('./actions');
    await expect(
      publishFromDraftAction(
        'game-1',
        clubFormData({ group_id: 'club-1' }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(groupMemberCalls()).toHaveLength(0);
    expect(gamesUpdateArgs()).toMatchObject({ group_id: 'club-1', status: 'scheduled' });
  });

  it('veiviseren, tomt felt (byttet bort fra Klubb-turnering) → group_id null', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      existingRow('draft', { group_id: 'club-1' }),
      { data: [], error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
    ]);
    signIn('admin-1');

    const { saveDraftAction } = await import('./actions');
    await expect(saveDraftAction('game-1', clubFormData({ group_id: '' }))).rejects.toBeInstanceOf(RedirectError);

    expect(groupMemberCalls()).toHaveLength(0);
    expect(gamesUpdateArgs()?.group_id).toBeNull();
  });

  it('(vakt) GameForm (uten feltet) beholder lagret klubb uten nytt medlemskapsoppslag', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      existingRow('draft', { group_id: 'club-1' }),
      { data: [], error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
    ]);
    signIn('admin-1');

    const { saveDraftAction } = await import('./actions');
    await expect(saveDraftAction('game-1', clubFormData())).rejects.toBeInstanceOf(RedirectError);

    expect(groupMemberCalls()).toHaveLength(0);
    expect(gamesUpdateArgs()?.group_id).toBe('club-1');
  });
});

describe('held e-mail invitations when a draft is published (#2445)', () => {
  // Orchestrator's decision 03.10: a draft holds the e-mail invitations made
  // on it, and publishing sends them once.
  function draftFixture(extra: { data: unknown; error: unknown }[] = []) {
    return buildSupabaseMock([
      { data: { is_admin: true, name: 'Ola' }, error: null }, // loadRole
      { data: { status: 'draft', game_mode: 'best_ball', tournament_id: null }, error: null },
      { data: [0, 1, 2, 3].map((i) => storedBestBallRow(i)), error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
      ...extra,
    ]);
  }
  const insertU4toU7 = {
    data: [4, 5, 6, 7].map((i) => ({ user_id: `u${i}` })),
    error: null,
  };

  it("publish calls it once, skipping the wizard's own addresses", async () => {
    supabaseMock = draftFixture([insertU4toU7]);
    signIn('admin-1');
    const publishData = fullBestBallFormData();
    publishData.append('invite_email', ' A@Example.com ');
    publishData.append('invite_email', 'b@example.com');

    const { publishFromDraftAction } = await import('./actions');
    await expect(publishFromDraftAction('game-1', publishData)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(sendHeldGameInvitesMock).toHaveBeenCalledTimes(1);
    expect(sendHeldGameInvitesMock).toHaveBeenCalledWith({
      gameId: 'game-1',
      skipEmails: ['a@example.com', 'b@example.com'],
    });
    expect(lastRedirect()).toBe('/games/game-1/klar');
  });

  it('save_draft and update_scheduled never call it', async () => {
    supabaseMock = draftFixture([insertU4toU7]);
    signIn('admin-1');
    const { saveDraftAction, updateScheduledAction } = await import('./actions');
    await expect(saveDraftAction('game-1', fullBestBallFormData())).rejects.toBeInstanceOf(
      RedirectError,
    );

    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: { status: 'scheduled', game_mode: 'best_ball' }, error: null },
      { data: [0, 1, 2, 3].map((i) => storedBestBallRow(i)), error: null },
      { data: { id: 'game-1' }, error: null },
      insertU4toU7,
    ]);
    signIn('admin-1');
    await expect(
      updateScheduledAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(sendHeldGameInvitesMock).not.toHaveBeenCalled();
  });

  it('a throw does not stop the publish: same redirect as before', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    sendHeldGameInvitesMock.mockRejectedValueOnce(new Error('boom'));
    supabaseMock = draftFixture([insertU4toU7]);
    signIn('admin-1');

    const { publishFromDraftAction } = await import('./actions');
    await expect(
      publishFromDraftAction('game-1', fullBestBallFormData()),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(sendHeldGameInvitesMock).toHaveBeenCalledTimes(1);
    expect(lastRedirect()).toBe('/games/game-1/klar');
    consoleError.mockRestore();
  });

  it('a failed roster write still sends them, with no skip list', async () => {
    // games.update has made the game scheduled, and the next save runs as
    // update_scheduled, which never sends them. sendPublishInvites does not
    // run after db_players, so nothing is mailed twice.
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    supabaseMock = draftFixture([
      { data: null, error: { message: 'insert boom' } }, // insert u4..u7 FAILS
      { data: null, error: null }, // compensation delete
    ]);
    signIn('admin-1');
    const publishData = fullBestBallFormData();
    publishData.append('invite_email', 'a@example.com');

    const { publishFromDraftAction } = await import('./actions');
    await expect(publishFromDraftAction('game-1', publishData)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(sendHeldGameInvitesMock).toHaveBeenCalledWith({ gameId: 'game-1', skipEmails: [] });
    expect(sendPublishInvitesMock).not.toHaveBeenCalled();
    expect(lastRedirect()).toBe('/admin/games/game-1/edit?error=db_players&step=5');
    consoleError.mockRestore();
  });
});

// #2570: publishing a draft whose players are all guests is refused with the
// same rule as the wizard (guestOnlyRoster). Saving the draft still works.
describe('bare gjester når et utkast publiseres (#2570)', () => {
  const ALL_EIGHT = new Set(['u0', 'u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7']);

  it('publish med bare gjester: tilbake til skjemaet med only_guests, ingen games.update', async () => {
    supabaseMock = draftPublishMock([{ data: { is_admin: true }, error: null }]);
    signIn('admin-1');
    const { findGuestIds } = await import('@/lib/games/createGuestPlayer');
    vi.mocked(findGuestIds).mockResolvedValueOnce(ALL_EIGHT);

    const { publishFromDraftAction } = await import('./actions');
    await expect(
      publishFromDraftAction('game-1', fullBestBallFormData()),
    ).resolves.toEqual({ error: 'only_guests' });

    expect(
      supabaseMock.__fromCalls.some((c) => c.table === 'games' && c.method === 'update'),
    ).toBe(false);
  });
});

describe('updateScheduledAction — holes (#3198)', () => {
  // An UPDATE gets no help from the trigger in 0274, so all three columns are
  // written. The stored links decide, never the form.
  it.each([
    ['a match of its own takes the posted choice', null, 'front9', { hole_from: 1, hole_to: 9, hole_segment: 'front9' }],
    ['a cup match keeps its stretch', 'cup-1', 'full', { hole_from: 10, hole_to: 18, hole_segment: 'back9' }],
  ] as const)('%s', async (_name, tournamentId, posted, expected) => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      {
        data: {
          status: 'scheduled',
          game_mode: 'greensome_matchplay',
          tournament_id: tournamentId,
          hole_from: 10,
          hole_to: 18,
        },
        error: null,
      }, // games.select
      { data: [], error: null }, // prior roster
      // #3174: a cup match is asked whether other matches read its strokes.
      ...(tournamentId ? [{ data: [], error: null }] : []),
      { data: { id: 'game-1' }, error: null }, // games.update
      { data: Array.from({ length: 4 }, (_, i) => ({ user_id: `u${i}` })), error: null }, // insert
    ]);
    signIn('admin-1');
    const form = fullGreensomeFormData();
    form.set('hole_choice', posted);

    const { updateScheduledAction } = await import('./actions');
    await expect(updateScheduledAction('game-1', form)).rejects.toBeInstanceOf(RedirectError);

    const gameUpdate = supabaseMock.__fromCalls.find((c) => c.table === 'games' && c.method === 'update');
    expect(gameUpdate?.args[0]).toMatchObject(expected);
  });

  it('18 holes cut to nine stores the side categories that do not count as off', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      {
        data: { status: 'scheduled', game_mode: 'greensome_matchplay', tournament_id: null, hole_from: 1, hole_to: 18 },
        error: null,
      }, // games.select
      { data: [], error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
      { data: Array.from({ length: 4 }, (_, i) => ({ user_id: `u${i}` })), error: null }, // insert
    ]);
    signIn('admin-1');
    const form = fullGreensomeFormData({ side_tournament_enabled: 'true', side_ld_count: '1', side_ctp_count: '0' });
    form.set('hole_choice', 'front9');

    const { updateScheduledAction } = await import('./actions');
    await expect(updateScheduledAction('game-1', form)).rejects.toBeInstanceOf(RedirectError);

    const saved = supabaseMock.__fromCalls.find((c) => c.table === 'games' && c.method === 'update')
      ?.args[0] as { side_disabled_categories: string[] };
    expect(saved).toMatchObject({ hole_from: 1, hole_to: 9, side_tournament_enabled: true, side_ld_count: 1 });
    expect(saved.side_disabled_categories).toEqual(sideCategoriesOff([], { from: 1, to: 9 }));
    expect(saved.side_disabled_categories).toContain('best_netto_18');
  });

  it('a cup match over a short stretch keeps a side tournament without a hole contest', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      {
        data: { status: 'scheduled', game_mode: 'greensome_matchplay', tournament_id: 'cup-1', hole_from: 1, hole_to: 9 },
        error: null,
      }, // games.select
      { data: [], error: null }, // prior roster
      { data: [], error: null }, // matches that read its strokes
      { data: { id: 'game-1' }, error: null }, // games.update
      { data: Array.from({ length: 4 }, (_, i) => ({ user_id: `u${i}` })), error: null }, // insert
    ]);
    signIn('admin-1');

    const { updateScheduledAction } = await import('./actions');
    await expect(
      updateScheduledAction(
        'game-1',
        fullGreensomeFormData({ side_tournament_enabled: 'true', side_ld_count: '0', side_ctp_count: '0' }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    const gameUpdate = supabaseMock.__fromCalls.find((c) => c.table === 'games' && c.method === 'update');
    expect(gameUpdate?.args[0]).toMatchObject({
      hole_from: 1,
      hole_to: 9,
      side_tournament_enabled: true,
      side_ld_count: 0,
      side_ctp_count: 0,
      side_disabled_categories: [],
    });
  });

  it('a match over the back nine moved to a nine-hole course is all 18', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      {
        data: { status: 'scheduled', game_mode: 'greensome_matchplay', tournament_id: null, hole_from: 10, hole_to: 18 },
        error: null,
      }, // games.select
      { data: { nine_holes: true }, error: null }, // courses.select
      { data: [], error: null }, // prior roster
      { data: { id: 'game-1' }, error: null }, // games.update
      { data: Array.from({ length: 4 }, (_, i) => ({ user_id: `u${i}` })), error: null }, // insert
    ]);
    signIn('admin-1');
    const form = fullGreensomeFormData();
    form.set('hole_choice', 'back9');

    const { updateScheduledAction } = await import('./actions');
    await expect(updateScheduledAction('game-1', form)).rejects.toBeInstanceOf(RedirectError);

    const gameUpdate = supabaseMock.__fromCalls.find((c) => c.table === 'games' && c.method === 'update');
    expect(gameUpdate?.args[0]).toMatchObject({ hole_from: 1, hole_to: 18, hole_segment: 'full' });
  });
});

// #3199: an old round whose signup closed on its deadline can still be edited.
describe('a signup deadline in the past', () => {
  const PASSED = '2026-10-02T18:00';
  const stored = (status: string, signup_deadline: string | null) => [
    { data: { is_admin: true }, error: null }, // loadRole
    { data: { status, game_mode: 'best_ball', tournament_id: null, signup_deadline }, error: null }, // games.select
    { data: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => storedBestBallRow(i)), error: null }, // prior roster
    { data: { id: 'game-1' }, error: null }, // games.update
  ];
  const form = (signup_deadline: string) => fullBestBallFormData({ registration_mode: 'open', signup_deadline });
  const saved = () => supabaseMock.__fromCalls.some((c) => c.table === 'games' && c.method === 'update');
  const REFUSED = { error: 'signup_deadline_passed' };

  // Seconds in the stored value are not a change: the form has none.
  it('left as it is, a planned round is saved', async () => {
    supabaseMock = buildSupabaseMock(stored('scheduled', '2026-10-02T16:00:30.000Z'));
    signIn('admin-1');
    const { updateScheduledAction } = await import('./actions');
    expect(await settle(updateScheduledAction('game-1', form(PASSED)))).toBeUndefined();
    expect(saved()).toBe(true);
  });

  it.each([
    ['moved to another time in the past', '2026-10-01T16:00:00.000Z'],
    ['set for the first time', null],
  ])('%s, it stops the save', async (_label, was) => {
    supabaseMock = buildSupabaseMock(stored('scheduled', was));
    signIn('admin-1');
    const { updateScheduledAction } = await import('./actions');
    expect(await settle(updateScheduledAction('game-1', form(PASSED)))).toEqual(REFUSED);
    expect(saved()).toBe(false);
  });

  it('a draft is stopped when it is published, also with the deadline as it was', async () => {
    supabaseMock = buildSupabaseMock(stored('draft', '2026-10-02T16:00:00.000Z'));
    signIn('admin-1');
    const { publishFromDraftAction } = await import('./actions');
    expect(await settle(publishFromDraftAction('game-1', form(PASSED)))).toEqual(REFUSED);
    expect(saved()).toBe(false);
  });

  it('a draft saved as a draft is left alone', async () => {
    supabaseMock = buildSupabaseMock(stored('draft', null));
    signIn('admin-1');
    const { saveDraftAction } = await import('./actions');
    expect(await settle(saveDraftAction('game-1', form(PASSED)))).toBeUndefined();
    expect(saved()).toBe(true);
  });
});
