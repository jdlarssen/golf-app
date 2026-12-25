import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildSupabaseMock,
  makeLocaleRedirectMock,
  makeRedirectMock,
  RedirectError,
} from '@/tests/serverActionMocks';

/**
 * Unit-tester for approve/reject server-actions på /admin/games/[id]/signups
 * (#199). Verifiserer:
 *  - Auth i kjernen: admin eller spillets arrangør (#2440).
 *  - Status gate: kun pending-requests kan avgjøres.
 *  - Game-lock gate: active/finished blokkerer.
 *  - Cascade for kaptein-rader (alle team-children oppdateres samme status).
 *  - notify() fyrer for hver påvirket bruker med rett payload + kind.
 *  - revalidateTag invalidates spillet etter mutasjon.
 *  - Honeypot-felt på reject-formen silent-rejecter.
 */

const redirectMock = makeLocaleRedirectMock();
// #2209: the shared double (lib/games/__mocks__) — the real helper would eat
// this file's queued Supabase answers with its two reads.
vi.mock('@/lib/games/joinTeeGenders');
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string } | string) =>
    redirectMock(arg),
}));
vi.mock('next-intl/server', () => ({
  getLocale: async () => 'no',
}));
// The locale-free redirect to `/` for someone who may not answer (#2440).
const rootRedirectMock = makeRedirectMock();
vi.mock('next/navigation', () => ({
  redirect: (url: string) => rootRedirectMock(url),
}));

const revalidateTagMock = vi.fn();
vi.mock('next/cache', () => ({
  revalidateTag: (...args: unknown[]) => revalidateTagMock(...args),
}));

const notifyMock = vi.fn<
  (...args: unknown[]) => Promise<{ shouldAlsoSendMail: boolean }>
>(async () => ({ shouldAlsoSendMail: false }));
vi.mock('@/lib/notifications/notify', () => ({
  notify: (...args: unknown[]) => notifyMock(...args),
}));

// `getAdminClient()` returnerer en separat mock-instans fra serverClient. Vi
// reuserer buildSupabaseMock for begge — adminMock har egen kø av results.
let serverMock: ReturnType<typeof buildSupabaseMock>;
let adminMock: ReturnType<typeof buildSupabaseMock>;

vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => serverMock,
}));

vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => adminMock,
}));

const ADMIN_ID = '11111111-1111-1111-1111-111111111111';
const SOLO_USER_ID = '22222222-2222-2222-2222-222222222222';
const CAPTAIN_USER_ID = '33333333-3333-3333-3333-333333333333';
const MATE_USER_ID = '44444444-4444-4444-4444-444444444444';
const GAME_ID = '55555555-5555-5555-5555-555555555555';
const SOLO_REQUEST_ID = '66666666-6666-6666-6666-666666666666';
const CAPTAIN_REQUEST_ID = '77777777-7777-7777-7777-777777777777';
const MATE_REQUEST_ID = '88888888-8888-8888-8888-888888888888';

function authedAsAdmin(): void {
  (serverMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
    data: { user: { id: ADMIN_ID, email: 'admin@tornygolf.no' } },
  });
}

function lastRedirect(): string | undefined {
  const arg = redirectMock.mock.calls.at(-1)?.[0];
  if (!arg) return undefined;
  return typeof arg === 'string' ? arg : arg.href;
}

function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [k, v] of Object.entries(entries)) data.set(k, v);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
});

/**
 * #1445: loadDecisionContext folded a failed query into the same
 * request_not_found / game_not_found redirect as a genuinely missing row.
 * Both lookups now throw to the route's error boundary (retryable) on a real
 * failure, and keep their redirect for a true 0-row result.
 */
describe('loadDecisionContext — feil vs. fravær (#1445)', () => {
  const DB_ERR = { message: 'AbortError: This operation was aborted', code: '' };

  function adminOk() {
    serverMock = buildSupabaseMock([
      {
        data: { is_admin: true, email: 'admin@tornygolf.no', name: 'Jørgen' },
        error: null,
      },
    ]);
  }

  it('request-oppslaget feiler → kaster (ikke ?error=request_not_found)', async () => {
    adminOk();
    adminMock = buildSupabaseMock([{ data: null, error: DB_ERR }]);
    authedAsAdmin();

    const { approveRequest } = await import('./actions');
    await expect(approveRequest(SOLO_REQUEST_ID)).rejects.toMatchObject({
      message: expect.stringContaining('AbortError'),
    });
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('ekte 0-rad på request beholder ?error=request_not_found', async () => {
    adminOk();
    adminMock = buildSupabaseMock([{ data: null, error: null }], {}, { strictSingle: true });
    authedAsAdmin();

    const { approveRequest } = await import('./actions');
    await expect(approveRequest(SOLO_REQUEST_ID)).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(lastRedirect()).toBe('/admin/games?error=request_not_found');
  });

  it('game-oppslaget feiler → kaster (ikke ?error=game_not_found)', async () => {
    adminOk();
    adminMock = buildSupabaseMock([
      {
        data: {
          id: SOLO_REQUEST_ID,
          game_id: GAME_ID,
          user_id: SOLO_USER_ID,
          status: 'pending',
          is_team_captain: false,
          team_name: null,
          team_request_id: null,
        },
        error: null,
      },
      { data: null, error: DB_ERR },
    ]);
    authedAsAdmin();

    const { approveRequest } = await import('./actions');
    await expect(approveRequest(SOLO_REQUEST_ID)).rejects.toMatchObject({
      message: expect.stringContaining('AbortError'),
    });
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('ekte 0-rad på game beholder ?error=game_not_found', async () => {
    adminOk();
    adminMock = buildSupabaseMock([
      {
        data: {
          id: SOLO_REQUEST_ID,
          game_id: GAME_ID,
          user_id: SOLO_USER_ID,
          status: 'pending',
          is_team_captain: false,
          team_name: null,
          team_request_id: null,
        },
        error: null,
      },
      { data: null, error: null },
    ], {}, { strictSingle: true });
    authedAsAdmin();

    const { approveRequest } = await import('./actions');
    await expect(approveRequest(SOLO_REQUEST_ID)).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(lastRedirect()).toBe('/admin/games?error=game_not_found');
  });
});

describe('approveRequest', () => {
  it('approve-er en pending solo-request: oppdaterer status, insertes i game_players, notify fyrer', async () => {
    serverMock = buildSupabaseMock([
      // requireAdmin: users.select.single
      {
        data: { is_admin: true, email: 'admin@tornygolf.no', name: 'Jørgen' },
        error: null,
      },
    ]);
    adminMock = buildSupabaseMock([
      // load request
      {
        data: {
          id: SOLO_REQUEST_ID,
          game_id: GAME_ID,
          user_id: SOLO_USER_ID,
          status: 'pending',
          is_team_captain: false,
          team_name: null,
          team_request_id: null,
        },
        error: null,
      },
      // load game
      {
        data: {
          id: GAME_ID,
          name: 'Vinter-cup',
          status: 'scheduled',
          created_by: ADMIN_ID,
        },
        error: null,
      },
      // UPDATE game_registration_requests — #712: .select() returns affected rows
      { data: [{ id: SOLO_REQUEST_ID }], error: null },
      // UPSERT game_players
      { data: null, error: null },
    ]);
    authedAsAdmin();

    const { approveRequest } = await import('./actions');
    await expect(approveRequest(SOLO_REQUEST_ID)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(notifyMock).toHaveBeenCalledTimes(1);
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: SOLO_USER_ID,
        kind: 'registration_approved',
        payload: expect.objectContaining({
          game_id: GAME_ID,
          game_name: 'Vinter-cup',
        }),
      }),
    );
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
    expect(lastRedirect()).toBe(
      `/admin/games/${GAME_ID}/signups?status=approved`,
    );

    // Verify rekkefølge: UPDATE før UPSERT (status før game_players-insert)
    const calls = adminMock.__fromCalls;
    const updateIdx = calls.findIndex((c) => c.method === 'update');
    const upsertIdx = calls.findIndex((c) => c.method === 'upsert');
    expect(updateIdx).toBeGreaterThanOrEqual(0);
    expect(upsertIdx).toBeGreaterThan(updateIdx);
  });

  it('cascade approve: kaptein + medspillere oppdateres samtidig, notify fyrer for hver', async () => {
    serverMock = buildSupabaseMock([
      {
        data: { is_admin: true, email: 'admin@tornygolf.no', name: 'Jørgen' },
        error: null,
      },
    ]);
    adminMock = buildSupabaseMock([
      // load request (kaptein)
      {
        data: {
          id: CAPTAIN_REQUEST_ID,
          game_id: GAME_ID,
          user_id: CAPTAIN_USER_ID,
          status: 'pending',
          is_team_captain: true,
          team_name: 'Albatross',
          team_request_id: null,
        },
        error: null,
      },
      // load game
      {
        data: {
          id: GAME_ID,
          name: 'Scramble-runde',
          status: 'scheduled',
          created_by: ADMIN_ID,
        },
        error: null,
      },
      // load team children
      {
        data: [{ id: MATE_REQUEST_ID, user_id: MATE_USER_ID, status: 'pending' }],
        error: null,
      },
      // existing teams (none taken → slot 1)
      { data: [], error: null },
      // UPDATE status (kaptein + medspiller) — #712: .select() returns affected rows
      { data: [{ id: CAPTAIN_REQUEST_ID }, { id: MATE_REQUEST_ID }], error: null },
      // UPSERT game_players (kaptein + medspiller)
      { data: null, error: null },
    ]);
    authedAsAdmin();

    const { approveRequest } = await import('./actions');
    await expect(approveRequest(CAPTAIN_REQUEST_ID)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(notifyMock).toHaveBeenCalledTimes(2);
    const notifiedUsers = notifyMock.mock.calls.map(
      (c) => (c[0] as { userId: string }).userId,
    );
    expect(notifiedUsers).toContain(CAPTAIN_USER_ID);
    expect(notifiedUsers).toContain(MATE_USER_ID);
  });

  it('#662: kaptein godkjent når slot 1–4 tatt → tildeles slot 5', async () => {
    // Regression-guard: approvePath used `slot <= 4` which blocked approval
    // when slots 1–4 were occupied. Fixed to `slot <= 50` (same as teamActions).
    serverMock = buildSupabaseMock([
      {
        data: { is_admin: true, email: 'admin@tornygolf.no', name: 'Jørgen' },
        error: null,
      },
    ]);
    adminMock = buildSupabaseMock([
      // load request (kaptein)
      {
        data: {
          id: CAPTAIN_REQUEST_ID,
          game_id: GAME_ID,
          user_id: CAPTAIN_USER_ID,
          status: 'pending',
          is_team_captain: true,
          team_name: 'Lag Fem',
          team_request_id: null,
        },
        error: null,
      },
      // load game
      {
        data: {
          id: GAME_ID,
          name: 'Best Ball-turnering',
          status: 'scheduled',
          created_by: ADMIN_ID,
        },
        error: null,
      },
      // no team children (solo captain for simplicity)
      { data: [], error: null },
      // existing teams: slots 1–4 taken
      {
        data: [
          { team_number: 1 },
          { team_number: 2 },
          { team_number: 3 },
          { team_number: 4 },
        ],
        error: null,
      },
      // UPDATE status — #712: .select() returns affected rows
      { data: [{ id: CAPTAIN_REQUEST_ID }], error: null },
      // UPSERT game_players
      { data: null, error: null },
    ]);
    authedAsAdmin();

    const { approveRequest } = await import('./actions');
    await expect(approveRequest(CAPTAIN_REQUEST_ID)).rejects.toBeInstanceOf(
      RedirectError,
    );

    // Must succeed (not redirect to ?error=no_team_slot)
    expect(lastRedirect()).toBe(
      `/admin/games/${GAME_ID}/signups?status=approved`,
    );

    // Verify team_number=5 was assigned in the upsert payload
    const upsertCall = adminMock.__fromCalls.find(
      (c) => c.table === 'game_players' && c.method === 'upsert',
    );
    expect(upsertCall).toBeDefined();
    const rows = upsertCall!.args[0] as Array<{ team_number: number }>;
    expect(rows[0]?.team_number).toBe(5);
  });

  it('avviser når status er allerede approved (not_pending)', async () => {
    serverMock = buildSupabaseMock([
      {
        data: { is_admin: true, email: 'admin@tornygolf.no', name: 'Jørgen' },
        error: null,
      },
    ]);
    adminMock = buildSupabaseMock([
      {
        data: {
          id: SOLO_REQUEST_ID,
          game_id: GAME_ID,
          user_id: SOLO_USER_ID,
          status: 'approved',
          is_team_captain: false,
          team_name: null,
          team_request_id: null,
        },
        error: null,
      },
      {
        data: {
          id: GAME_ID,
          name: 'Vinter-cup',
          status: 'scheduled',
          created_by: ADMIN_ID,
        },
        error: null,
      },
    ]);
    authedAsAdmin();

    const { approveRequest } = await import('./actions');
    await expect(approveRequest(SOLO_REQUEST_ID)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(notifyMock).not.toHaveBeenCalled();
    expect(lastRedirect()).toBe(
      `/admin/games/${GAME_ID}/signups?error=not_pending`,
    );
  });

  it('#712: 0-row UPDATE (alle requests allerede behandlet) → error redirect, ingen notify', async () => {
    // Race: to admin-faner forsøker å godkjenne samme forespørsel. Andre tab
    // vinner — vår UPDATE matcher 0 pending-rader. expectAffected kaster
    // NoRowsAffectedError, vi redirecter til ?error=not_pending uten notify.
    serverMock = buildSupabaseMock([
      {
        data: { is_admin: true, email: 'admin@tornygolf.no', name: 'Jørgen' },
        error: null,
      },
    ]);
    adminMock = buildSupabaseMock([
      {
        data: {
          id: SOLO_REQUEST_ID,
          game_id: GAME_ID,
          user_id: SOLO_USER_ID,
          status: 'pending',
          is_team_captain: false,
          team_name: null,
          team_request_id: null,
        },
        error: null,
      },
      {
        data: {
          id: GAME_ID,
          name: 'Vinter-cup',
          status: 'scheduled',
          created_by: ADMIN_ID,
        },
        error: null,
      },
      // UPDATE returns 0 rows (all requests already decided by another actor)
      { data: [], error: null },
    ]);
    authedAsAdmin();

    const { approveRequest } = await import('./actions');
    await expect(approveRequest(SOLO_REQUEST_ID)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(lastRedirect()).toBe(
      `/admin/games/${GAME_ID}/signups?error=not_pending`,
    );
    // Critical: no notification sent when write was a no-op
    expect(notifyMock).not.toHaveBeenCalled();
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it('avviser når spillet er active (game-lock)', async () => {
    serverMock = buildSupabaseMock([
      {
        data: { is_admin: true, email: 'admin@tornygolf.no', name: 'Jørgen' },
        error: null,
      },
    ]);
    adminMock = buildSupabaseMock([
      {
        data: {
          id: SOLO_REQUEST_ID,
          game_id: GAME_ID,
          user_id: SOLO_USER_ID,
          status: 'pending',
          is_team_captain: false,
          team_name: null,
          team_request_id: null,
        },
        error: null,
      },
      {
        data: {
          id: GAME_ID,
          name: 'Vinter-cup',
          status: 'active',
          created_by: ADMIN_ID,
        },
        error: null,
      },
    ]);
    authedAsAdmin();

    const { approveRequest } = await import('./actions');
    await expect(approveRequest(SOLO_REQUEST_ID)).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(notifyMock).not.toHaveBeenCalled();
    expect(lastRedirect()).toBe(
      `/admin/games/${GAME_ID}/signups?error=game_locked`,
    );
  });
});

/**
 * #2440: the organiser without the admin role answers requests to their own
 * game here; anyone else who is not admin is sent to `/` with nothing
 * written. The rule lives in registrationDecisionCore — this proves the page's
 * actions follow it and redirect where the caller can land.
 */
describe('#2440: arrangøren uten admin-rolle', () => {
  const ORGANISER_ID = '99999999-9999-9999-9999-999999999999';
  const STRANGER_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const soloRequest = {
    data: {
      id: SOLO_REQUEST_ID,
      game_id: GAME_ID,
      user_id: SOLO_USER_ID,
      status: 'pending',
      is_team_captain: false,
      team_name: null,
      team_request_id: null,
    },
    error: null,
  };
  const organisersGame = (status = 'scheduled') => ({
    data: { id: GAME_ID, name: 'Vinter-cup', status, created_by: ORGANISER_ID },
    error: null,
  });

  function authedAs(userId: string): void {
    serverMock = buildSupabaseMock([{ data: { is_admin: false, name: 'Ola' }, error: null }]);
    (serverMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: { id: userId, email: 'ola@example.test' } },
    });
  }

  const wrote = () =>
    adminMock.__fromCalls.some((c) => ['update', 'upsert', 'insert', 'delete'].includes(c.method));

  it('arrangøren godkjenner på sitt eget spill → ?status=approved, avgjort av arrangøren', async () => {
    authedAs(ORGANISER_ID);
    adminMock = buildSupabaseMock([
      soloRequest,
      organisersGame(),
      { data: [{ id: SOLO_REQUEST_ID }], error: null },
      { data: [{ user_id: SOLO_USER_ID }], error: null },
    ]);

    const { approveRequest } = await import('./actions');
    await expect(approveRequest(SOLO_REQUEST_ID)).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}/signups?status=approved`);
    const update = adminMock.__fromCalls.find((c) => c.method === 'update');
    expect(update?.args[0]).toMatchObject({ status: 'approved', decided_by_user_id: ORGANISER_ID });
  });

  it('arrangøren avviser på sitt eget spill → ?status=rejected', async () => {
    authedAs(ORGANISER_ID);
    adminMock = buildSupabaseMock([
      soloRequest,
      organisersGame(),
      { data: [{ id: SOLO_REQUEST_ID }], error: null },
    ]);

    const { rejectRequest } = await import('./actions');
    await expect(rejectRequest(SOLO_REQUEST_ID, fd({ reason: '' }))).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}/signups?status=rejected`);
  });

  it.each(['approve', 'reject'] as const)(
    'fiendtlig kall (%s): verken admin eller arrangør → `/`, ingenting skrevet',
    async (decision) => {
      authedAs(STRANGER_ID);
      adminMock = buildSupabaseMock([soloRequest, organisersGame()]);

      const { approveRequest, rejectRequest } = await import('./actions');
      const call =
        decision === 'approve'
          ? approveRequest(SOLO_REQUEST_ID)
          : rejectRequest(SOLO_REQUEST_ID, fd({ reason: '' }));
      await expect(call).rejects.toBeInstanceOf(RedirectError);

      expect(rootRedirectMock).toHaveBeenCalledWith('/');
      expect(redirectMock).not.toHaveBeenCalled();
      expect(wrote()).toBe(false);
      expect(notifyMock).not.toHaveBeenCalled();
    },
  );

  it('forespørselen er borte → `/`, ikke den admin-lukkede /admin/games', async () => {
    authedAs(ORGANISER_ID);
    adminMock = buildSupabaseMock([{ data: null, error: null }], {}, { strictSingle: true });

    const { approveRequest } = await import('./actions');
    await expect(approveRequest(SOLO_REQUEST_ID)).rejects.toBeInstanceOf(RedirectError);
    expect(rootRedirectMock).toHaveBeenCalledWith('/');
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('spillet er startet → arrangøren får feilen på påmeldingssiden', async () => {
    authedAs(ORGANISER_ID);
    adminMock = buildSupabaseMock([soloRequest, organisersGame('active')]);

    const { approveRequest } = await import('./actions');
    await expect(approveRequest(SOLO_REQUEST_ID)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}/signups?error=game_locked`);
    expect(wrote()).toBe(false);
  });
});

describe('rejectRequest', () => {
  it('reject-er med reason: oppdaterer status + rejection_reason, notify inkluderer reason', async () => {
    serverMock = buildSupabaseMock([
      {
        data: { is_admin: true, email: 'admin@tornygolf.no', name: 'Jørgen' },
        error: null,
      },
    ]);
    adminMock = buildSupabaseMock([
      {
        data: {
          id: SOLO_REQUEST_ID,
          game_id: GAME_ID,
          user_id: SOLO_USER_ID,
          status: 'pending',
          is_team_captain: false,
          team_name: null,
          team_request_id: null,
        },
        error: null,
      },
      {
        data: {
          id: GAME_ID,
          name: 'Vinter-cup',
          status: 'scheduled',
          created_by: ADMIN_ID,
        },
        error: null,
      },
      // UPDATE — #712: .select() returns affected rows
      { data: [{ id: SOLO_REQUEST_ID }], error: null },
    ]);
    authedAsAdmin();

    const { rejectRequest } = await import('./actions');
    await expect(
      rejectRequest(SOLO_REQUEST_ID, fd({ reason: 'Fullt allerede' })),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(notifyMock).toHaveBeenCalledTimes(1);
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: SOLO_USER_ID,
        kind: 'registration_rejected',
        payload: expect.objectContaining({
          game_id: GAME_ID,
          game_name: 'Vinter-cup',
          reason: 'Fullt allerede',
        }),
      }),
    );
    expect(lastRedirect()).toBe(
      `/admin/games/${GAME_ID}/signups?status=rejected`,
    );
  });

  it('cascade reject: kaptein + medspillere oppdateres, notify fyrer for hver', async () => {
    serverMock = buildSupabaseMock([
      {
        data: { is_admin: true, email: 'admin@tornygolf.no', name: 'Jørgen' },
        error: null,
      },
    ]);
    adminMock = buildSupabaseMock([
      {
        data: {
          id: CAPTAIN_REQUEST_ID,
          game_id: GAME_ID,
          user_id: CAPTAIN_USER_ID,
          status: 'pending',
          is_team_captain: true,
          team_name: 'Albatross',
          team_request_id: null,
        },
        error: null,
      },
      {
        data: {
          id: GAME_ID,
          name: 'Scramble-runde',
          status: 'scheduled',
          created_by: ADMIN_ID,
        },
        error: null,
      },
      // children
      {
        data: [{ id: MATE_REQUEST_ID, user_id: MATE_USER_ID, status: 'pending' }],
        error: null,
      },
      // UPDATE — #712: .select() returns affected rows
      { data: [{ id: CAPTAIN_REQUEST_ID }, { id: MATE_REQUEST_ID }], error: null },
    ]);
    authedAsAdmin();

    const { rejectRequest } = await import('./actions');
    await expect(
      rejectRequest(CAPTAIN_REQUEST_ID, fd({})),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(notifyMock).toHaveBeenCalledTimes(2);
  });

  it('honeypot-felt populated → silent reject uten DB-mutasjon', async () => {
    serverMock = buildSupabaseMock([
      {
        data: { is_admin: true, email: 'admin@tornygolf.no', name: 'Jørgen' },
        error: null,
      },
    ]);
    adminMock = buildSupabaseMock([
      {
        data: {
          id: SOLO_REQUEST_ID,
          game_id: GAME_ID,
          user_id: SOLO_USER_ID,
          status: 'pending',
          is_team_captain: false,
          team_name: null,
          team_request_id: null,
        },
        error: null,
      },
      {
        data: {
          id: GAME_ID,
          name: 'Vinter-cup',
          status: 'scheduled',
          created_by: ADMIN_ID,
        },
        error: null,
      },
    ]);
    authedAsAdmin();

    const { rejectRequest } = await import('./actions');
    await expect(
      rejectRequest(
        SOLO_REQUEST_ID,
        fd({ website: 'https://spam.example' }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    // Bot ser samme suksess-redirect som ekte avvisning.
    expect(lastRedirect()).toBe(
      `/admin/games/${GAME_ID}/signups?status=rejected`,
    );
    // Critical: ingen notify, ingen revalidate.
    expect(notifyMock).not.toHaveBeenCalled();
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it('reason for lang (>200 tegn) → error redirect', async () => {
    serverMock = buildSupabaseMock([
      {
        data: { is_admin: true, email: 'admin@tornygolf.no', name: 'Jørgen' },
        error: null,
      },
    ]);
    adminMock = buildSupabaseMock([
      {
        data: {
          id: SOLO_REQUEST_ID,
          game_id: GAME_ID,
          user_id: SOLO_USER_ID,
          status: 'pending',
          is_team_captain: false,
          team_name: null,
          team_request_id: null,
        },
        error: null,
      },
      {
        data: {
          id: GAME_ID,
          name: 'Vinter-cup',
          status: 'scheduled',
          created_by: ADMIN_ID,
        },
        error: null,
      },
    ]);
    authedAsAdmin();

    const { rejectRequest } = await import('./actions');
    await expect(
      rejectRequest(SOLO_REQUEST_ID, fd({ reason: 'x'.repeat(201) })),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(notifyMock).not.toHaveBeenCalled();
    expect(lastRedirect()).toBe(
      `/admin/games/${GAME_ID}/signups?error=reason_too_long`,
    );
  });
});

/**
 * #2061: a teammate who accepted before the organiser approved the captain has
 * status 'approved' but no game_players row. Approving the captain must place
 * those teammates on the same team as the rest, give a captain already on the
 * roster without a team the team's number, and rejecting the captain must not
 * leave an early-accepted teammate standing as approved.
 */
describe('#2061: hele laget på samme lag', () => {
  const EARLY_MATE_USER_ID = '99999999-9999-9999-9999-999999999999';
  const EARLY_MATE_REQUEST_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

  const captainRequest = {
    data: {
      id: CAPTAIN_REQUEST_ID,
      game_id: GAME_ID,
      user_id: CAPTAIN_USER_ID,
      status: 'pending',
      is_team_captain: true,
      team_name: 'Albatross',
      team_request_id: null,
    },
    error: null,
  };
  const scheduledGame = {
    data: { id: GAME_ID, name: 'Scramble-runde', status: 'scheduled', created_by: ADMIN_ID },
    error: null,
  };

  beforeEach(() => {
    serverMock = buildSupabaseMock([
      { data: { is_admin: true, email: 'arrangor@example.test', name: 'Arrangør' }, error: null },
    ]);
    authedAsAdmin();
  });

  function calls(table: string, method: string) {
    return adminMock.__fromCalls.filter((c) => c.table === table && c.method === method);
  }

  /** The filter calls chained after the n-th call matching table+method. */
  function chainAfter(table: string, method: string, n = 0) {
    const all = adminMock.__fromCalls;
    const start = all.indexOf(calls(table, method)[n]!);
    const rest = all.slice(start + 1);
    const end = rest.findIndex((c) =>
      ['update', 'insert', 'upsert', 'delete'].includes(c.method) ||
      (c.method === 'select' && c.table !== table),
    );
    return end === -1 ? rest : rest.slice(0, end);
  }

  it('godkjenn kaptein med én ventende og én tidlig godtatt medspiller → alle tre på samme lag', async () => {
    adminMock = buildSupabaseMock([
      captainRequest,
      scheduledGame,
      // team children: pending and early-accepted
      {
        data: [
          { id: MATE_REQUEST_ID, user_id: MATE_USER_ID, status: 'pending' },
          { id: EARLY_MATE_REQUEST_ID, user_id: EARLY_MATE_USER_ID, status: 'approved' },
        ],
        error: null,
      },
      { data: [{ team_number: 1 }], error: null }, // taken team numbers → 2
      { data: [{ id: CAPTAIN_REQUEST_ID }, { id: MATE_REQUEST_ID }], error: null }, // status update
      {
        data: [{ id: CAPTAIN_REQUEST_ID }, { id: MATE_REQUEST_ID }, { id: EARLY_MATE_REQUEST_ID }],
        error: null,
      }, // #3192: approved now, the early yes included
      {
        data: [
          { user_id: CAPTAIN_USER_ID },
          { user_id: MATE_USER_ID },
          { user_id: EARLY_MATE_USER_ID },
        ],
        error: null,
      }, // game_players upsert .select
      { data: [], error: null }, // null-team update .select
    ]);

    const { approveRequest } = await import('./actions');
    await expect(approveRequest(CAPTAIN_REQUEST_ID)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}/signups?status=approved`);

    // The children lookup includes teammates who already accepted.
    expect(
      chainAfter('game_registration_requests', 'select', 1).find(
        (c) => c.method === 'in' && c.args[0] === 'status',
      )?.args[1],
    ).toEqual(['pending', 'approved']);

    // The status update touches only the pending rows.
    const statusChain = chainAfter('game_registration_requests', 'update');
    expect(statusChain.find((c) => c.method === 'in' && c.args[0] === 'id')?.args[1]).toEqual([
      CAPTAIN_REQUEST_ID,
      MATE_REQUEST_ID,
    ]);

    const upserts = calls('game_players', 'upsert');
    expect(upserts).toHaveLength(1);
    const rows = upserts[0]!.args[0] as Array<{
      user_id: string;
      team_number: number;
      flight_number: number;
    }>;
    expect(rows.map((r) => r.user_id).sort()).toEqual(
      [CAPTAIN_USER_ID, MATE_USER_ID, EARLY_MATE_USER_ID].sort(),
    );
    for (const row of rows) {
      expect(row.team_number).toBe(2);
      expect(row.flight_number).toBe(2);
    }

    // Each member hears it once, the early-accepted teammate included.
    const notified = notifyMock.mock.calls.map((c) => (c[0] as { userId: string }).userId);
    expect(notified.sort()).toEqual(
      [CAPTAIN_USER_ID, MATE_USER_ID, EARLY_MATE_USER_ID].sort(),
    );
  });

  it('kaptein som alt står på lista uten lag → raden får lagets nummer', async () => {
    adminMock = buildSupabaseMock([
      captainRequest,
      scheduledGame,
      { data: [], error: null }, // no children
      { data: [], error: null }, // no taken numbers → 1
      { data: [{ id: CAPTAIN_REQUEST_ID }], error: null }, // status update
      { data: [], error: null }, // upsert ignored the existing row
      { data: [{ user_id: CAPTAIN_USER_ID }], error: null }, // null-team update
    ]);

    const { approveRequest } = await import('./actions');
    await expect(approveRequest(CAPTAIN_REQUEST_ID)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}/signups?status=approved`);

    const updates = calls('game_players', 'update');
    expect(updates).toHaveLength(1);
    expect(updates[0]!.args[0]).toEqual({ team_number: 1, flight_number: 1 });
    const chain = chainAfter('game_players', 'update');
    expect(chain).toContainEqual(
      expect.objectContaining({ method: 'is', args: ['team_number', null] }),
    );
    expect(chain).toContainEqual(
      expect.objectContaining({ method: 'eq', args: ['game_id', GAME_ID] }),
    );
    expect(chain.find((c) => c.method === 'in' && c.args[0] === 'user_id')?.args[1]).toEqual([
      CAPTAIN_USER_ID,
    ]);
    expect(notifyMock).toHaveBeenCalledTimes(1);
  });

  it('null-lag-oppdateringen feiler → ?error=db_players', async () => {
    adminMock = buildSupabaseMock([
      captainRequest,
      scheduledGame,
      { data: [], error: null },
      { data: [], error: null },
      { data: [{ id: CAPTAIN_REQUEST_ID }], error: null },
      { data: [], error: null },
      { data: null, error: { message: 'boom', code: '' } },
    ]);

    const { approveRequest } = await import('./actions');
    await expect(approveRequest(CAPTAIN_REQUEST_ID)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}/signups?error=db_players`);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('avvis kaptein med en tidlig godtatt medspiller → medspilleren blir rejected', async () => {
    adminMock = buildSupabaseMock([
      captainRequest,
      scheduledGame,
      {
        data: [
          { id: MATE_REQUEST_ID, user_id: MATE_USER_ID, status: 'pending' },
          { id: EARLY_MATE_REQUEST_ID, user_id: EARLY_MATE_USER_ID, status: 'approved' },
        ],
        error: null,
      },
      { data: [{ id: CAPTAIN_REQUEST_ID }, { id: MATE_REQUEST_ID }], error: null }, // pending rows
      { data: [{ id: EARLY_MATE_REQUEST_ID }], error: null }, // early-accepted rows
    ]);

    const { rejectRequest } = await import('./actions');
    await expect(rejectRequest(CAPTAIN_REQUEST_ID, fd({}))).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}/signups?status=rejected`);

    expect(
      chainAfter('game_registration_requests', 'select', 1).find(
        (c) => c.method === 'in' && c.args[0] === 'status',
      )?.args[1],
    ).toEqual(['pending', 'approved']);

    const updates = calls('game_registration_requests', 'update');
    expect(updates).toHaveLength(2);
    const earlyChain = chainAfter('game_registration_requests', 'update', 1);
    expect(updates[1]!.args[0]).toMatchObject({ status: 'rejected' });
    // Every teammate, so one who accepts after the children read is caught too.
    expect(earlyChain.find((c) => c.method === 'in' && c.args[0] === 'id')?.args[1]).toEqual([
      MATE_REQUEST_ID,
      EARLY_MATE_REQUEST_ID,
    ]);
    expect(earlyChain).toContainEqual(
      expect.objectContaining({ method: 'eq', args: ['status', 'approved'] }),
    );
    // The pending update never matches an approved row (race with an approval).
    expect(chainAfter('game_registration_requests', 'update', 0)).toContainEqual(
      expect.objectContaining({ method: 'eq', args: ['status', 'pending'] }),
    );

    expect(notifyMock).toHaveBeenCalledTimes(3);
  });
});

/**
 * #2358: arrangøren utpeker ny kaptein blant dem som står på laget (eierens
 * svar 3). Regelen bor i `transfer_team_captaincy` (0194); her bevises porten
 * (arrangør eller admin, den ekte kalleren som aktør) og landingen.
 */
describe('#2358: transferTeamCaptaincy', () => {
  beforeEach(() => {
    serverMock = buildSupabaseMock([
      { data: { is_admin: true, name: 'Jørgen' }, error: null },
    ]);
    authedAsAdmin();
  });

  it('sender arrangøren som aktør og lander på godkjent-fanen med kvittering', async () => {
    adminMock = buildSupabaseMock([], { transfer_team_captaincy: { outcome: 'ok' } });
    const { transferTeamCaptaincy } = await import('./actions');

    await expect(transferTeamCaptaincy(GAME_ID, MATE_REQUEST_ID)).rejects.toBeInstanceOf(RedirectError);
    expect(adminMock.__rpcCalls).toEqual([
      {
        name: 'transfer_team_captaincy',
        params: {
          p_game_id: GAME_ID,
          p_actor_user_id: ADMIN_ID,
          p_new_captain_request_id: MATE_REQUEST_ID,
        },
      },
    ]);
    expect(lastRedirect()).toBe(
      `/admin/games/${GAME_ID}/signups?tab=approved&status=captain_transferred`,
    );
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
  });

  it.each([
    ['not_approved', 'transfer_not_approved'],
    // #2607: a guest can never take the captaincy (0228).
    ['new_captain_is_guest', 'transfer_guest'],
    ['game_locked', 'game_locked'],
    ['not_a_teammate', 'transfer_failed'],
    ['not_allowed', 'transfer_failed'],
  ])('utfallet %s → ?error=%s', async (outcome, code) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    adminMock = buildSupabaseMock([], { transfer_team_captaincy: { outcome } });
    const { transferTeamCaptaincy } = await import('./actions');

    await expect(transferTeamCaptaincy(GAME_ID, MATE_REQUEST_ID)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}/signups?tab=approved&error=${code}`);
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });
});
