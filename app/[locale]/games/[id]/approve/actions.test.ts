import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  buildSupabaseMock,
  makeLocaleRedirectMock,
  RedirectError,
} from '@/tests/serverActionMocks';
import { NO_REJECTION_REASON } from '@/lib/games/rejectionReason';

/**
 * Unit tests for `approveScorecard`.
 *
 * The action runs `loadAndAuthorize` first, which does:
 *   1. auth.getUser
 *   2. games.select(status, game_mode).single
 *   3. users.select(is_admin).single
 *   4. (if not admin) game_players.select(user_id, flight_number, withdrawn_at)
 *      for entire game (canApproveScorecardFor — #543)
 *
 * Then on the action itself:
 *   5. game_players.update(...).eq.eq.not.is.select  (resolves to affected rows)
 *
 * Since #704 the UPDATE ends in `.select('user_id')` so the action can detect a
 * 0-row write (RLS-blocked peer-approval → Supabase returns error == null on a
 * 0-row UPDATE). A successful write resolves to `{ data: [{ user_id }] }`; a
 * blocked write resolves to `{ data: [] }`, after which approveScorecard does a
 * follow-up read of `approved_at` to tell "already approved" (idempotent) from
 * "write rejected" (the bug) apart.
 *
 * Tests configure the queue to match this sequence per case.
 */

const redirectMock = makeLocaleRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string } | string) =>
    redirectMock(arg),
}));
vi.mock('next-intl/server', () => ({
  getLocale: async () => 'nb',
}));

const revalidatePathMock = vi.fn();
const revalidateTagMock = vi.fn();
vi.mock('next/cache', () => ({
  revalidatePath: (...args: unknown[]) => revalidatePathMock(...args),
  revalidateTag: (...args: unknown[]) => revalidateTagMock(...args),
}));

let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => supabaseMock,
}));

// #2213: a rejected team card reopens the whole team through the service role
// (the mirror of the #1453 delivery cascade). Defaults to an empty queue, and
// the per-player modes below never touch it.
let adminSupabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => adminSupabaseMock,
}));
// #2661: an ordinary game unless a test says so (lib/league/__mocks__).
vi.mock('@/lib/league/leagueFlight');
const markerReviewAccessMock = vi.fn();
vi.mock('@/lib/league/markerReviewAccess', () => ({
  markerReviewAccess: (...args: unknown[]) => markerReviewAccessMock(...args),
}));
// The simulator flight's own finish has its own suite.
vi.mock('@/lib/league/finishSimulatorFlight', () => ({
  finishSimulatorFlightIfApproved: async () => 'not_simulator',
}));

const notifyMock = vi.fn<
  (...args: unknown[]) => Promise<{ shouldAlsoSendMail: boolean }>
>(async () => ({ shouldAlsoSendMail: false }));
vi.mock('@/lib/notifications/notify', () => ({
  notify: (...args: unknown[]) => notifyMock(...args),
}));

function lastRedirect(): string | undefined {
  const arg = redirectMock.mock.calls.at(-1)?.[0];
  if (!arg) return undefined;
  return typeof arg === 'string' ? arg : (arg as { href: string }).href;
}

beforeEach(() => {
  vi.clearAllMocks();
  adminSupabaseMock = buildSupabaseMock([]);
});

describe('approveScorecard', () => {
  it('redirects to /login when no user is authenticated (auth gate)', async () => {
    supabaseMock = buildSupabaseMock([]);
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: null },
    });

    const { approveScorecard } = await import('./actions');

    await expect(approveScorecard('game-1', 'player-2')).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(redirectMock).toHaveBeenCalledWith(
      expect.objectContaining({ href: '/login' }),
    );
  });

  it('redirects to /approve?error=not_active when game is finished (validation)', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { status: 'finished' }, error: null }, // games lookup
    ]);
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: { id: 'user-1' } },
    });

    const { approveScorecard } = await import('./actions');

    await expect(approveScorecard('game-1', 'player-2')).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(lastRedirect()).toBe('/games/game-1/approve?error=not_active');
  });

  it('happy path (admin): updates approved_at and redirects with ?status=approved', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { status: 'active', game_mode: 'singles_matchplay' }, error: null }, // games
      { data: { is_admin: true }, error: null }, // users.is_admin
      { data: [{ user_id: 'player-2' }], error: null }, // game_players.update → 1 row affected
    ]);
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: { id: 'admin-1' } },
    });

    const { approveScorecard } = await import('./actions');

    await expect(approveScorecard('game-1', 'player-2')).rejects.toBeInstanceOf(
      RedirectError,
    );

    expect(revalidateTagMock).toHaveBeenCalledWith('game-game-1', { expire: 0 });
    expect(revalidatePathMock).toHaveBeenCalledWith('/games/game-1');
    expect(revalidatePathMock).toHaveBeenCalledWith('/games/game-1/approve');
    expect(lastRedirect()).toBe('/games/game-1/approve?status=approved');
  });

  describe('#2661: a simulator-league card', () => {
    const SIM = {
      gameId: 'game-1',
      roundId: 'r1',
      roundLabel: 'Runde 1',
      leagueId: 'l1',
      leagueName: 'Vinterliga',
      isSimulator: true,
      leagueCreatorId: 'org',
    };
    beforeEach(async () => {
      const { readSimulatorLeagueFlight } = await import('@/lib/league/leagueFlight');
      vi.mocked(readSimulatorLeagueFlight).mockResolvedValue(SIM);
    });
    afterEach(async () => {
      const { readSimulatorLeagueFlight } = await import('@/lib/league/leagueFlight');
      vi.mocked(readSimulatorLeagueFlight).mockResolvedValue(null);
    });

    it.each([
      ['a flightmate (the marker answers, not the flight)', false, { ok: true, role: 'marker' }],
      ['an admin the marker rule refuses (own or delivered card)', true, { ok: false, reason: 'forbidden' }],
    ])('%s is sent home, nothing written', async (_label, isAdmin, review) => {
      markerReviewAccessMock.mockResolvedValue(review);
      supabaseMock = buildSupabaseMock([
        { data: { status: 'active', game_mode: 'stableford' }, error: null }, // games
        { data: { is_admin: isAdmin }, error: null }, // users.is_admin
      ]);
      (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
        data: { user: { id: 'user-1' } },
      });
      const { approveScorecard } = await import('./actions');
      await expect(approveScorecard('game-1', 'player-2')).rejects.toBeInstanceOf(RedirectError);
      expect({
        redirect: lastRedirect(),
        wrote: supabaseMock.__fromCalls.some((c) => c.method === 'update'),
      }).toEqual({ redirect: '/', wrote: false });
    });

    it('an admin in the marker’s stead approves', async () => {
      markerReviewAccessMock.mockResolvedValue({ ok: true, role: 'organizer' });
      supabaseMock = buildSupabaseMock([
        { data: { status: 'active', game_mode: 'stableford' }, error: null }, // games
        { data: { is_admin: true }, error: null }, // users.is_admin
        { data: [{ user_id: 'player-2' }], error: null }, // game_players.update → 1 row
      ]);
      (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
        data: { user: { id: 'admin-1' } },
      });
      const { approveScorecard } = await import('./actions');
      await expect(approveScorecard('game-1', 'player-2')).rejects.toBeInstanceOf(RedirectError);
      expect(lastRedirect()).toBe('/games/game-1/approve?status=approved');
      expect(markerReviewAccessMock).toHaveBeenCalledWith('admin-1', 'game-1', 'player-2');
    });
  });

  it('#2200: the deliverer filter rides on a peer\'s write, and an admin is exempt as in the guard', async () => {
    // Under RLS the 0191 guard refuses the deliverer too; the filter in the
    // write is the same rule, and the app route (service role) relies on it.
    // Admin passes the guard (is_admin), so the filter must not refuse them.
    const orCalls = () =>
      supabaseMock.__fromCalls.filter((c) => c.table === 'game_players' && c.method === 'or');

    supabaseMock = buildSupabaseMock([
      { data: { status: 'active', game_mode: 'singles_matchplay' }, error: null }, // games
      { data: { is_admin: true }, error: null }, // users.is_admin
      { data: [{ user_id: 'player-2' }], error: null }, // game_players.update → 1 row
    ]);
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: { id: 'admin-1' } },
    });
    const { approveScorecard } = await import('./actions');
    await expect(approveScorecard('game-1', 'player-2')).rejects.toBeInstanceOf(RedirectError);
    expect(orCalls()).toEqual([]);

    supabaseMock = buildSupabaseMock([
      { data: { status: 'active', game_mode: 'singles_matchplay' }, error: null }, // games
      { data: { is_admin: false }, error: null }, // users.is_admin — a plain peer
      {
        data: [
          { user_id: 'side1', flight_number: 1, withdrawn_at: null },
          { user_id: 'side2', flight_number: 2, withdrawn_at: null },
        ],
        error: null,
      }, // game_players (canApproveScorecardFor)
      { data: [{ user_id: 'side1' }], error: null }, // game_players.update → 1 row
    ]);
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: { id: 'side2' } },
    });
    await expect(approveScorecard('game-1', 'side1')).rejects.toBeInstanceOf(RedirectError);
    expect(orCalls().map((c) => c.args)).toEqual([
      ['submitted_by_user_id.is.null,submitted_by_user_id.neq.side2'],
    ]);
  });

  it('#1598: the approval payload carries approver_role «peer» so a nameless approver stays «En spiller»', async () => {
    // Denne stien er alltid en medspiller — arrangøren godkjenner via
    // adminApproveScorecard. Rollen følger med så kortet velger riktig
    // fallback når godkjenneren mangler profilnavn.
    supabaseMock = buildSupabaseMock([
      { data: { status: 'active', game_mode: 'singles_matchplay' }, error: null }, // games
      { data: { is_admin: false }, error: null }, // users.is_admin — a plain peer
      {
        data: [
          { user_id: 'side1', flight_number: 1, withdrawn_at: null },
          { user_id: 'side2', flight_number: 2, withdrawn_at: null },
        ],
        error: null,
      }, // game_players (canApproveScorecardFor)
      { data: [{ user_id: 'side1' }], error: null }, // game_players.update → 1 row
      { data: { name: 'Sommercup' }, error: null }, // games.name (notify block)
      { data: { name: null }, error: null }, // users.name — approver has no profile name
    ]);
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: { id: 'side2' } },
    });

    const { approveScorecard } = await import('./actions');

    await expect(approveScorecard('game-1', 'side1')).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(notifyMock).toHaveBeenCalledWith({
      userId: 'side1',
      kind: 'scorecard_approved',
      payload: {
        game_id: 'game-1',
        game_name: 'Sommercup',
        approver_name: null,
        approver_role: 'peer',
      },
    });
  });

  it('#704: 0-row write (RLS-blocked peer) → ?error=db, no success, no notification', async () => {
    // The bug: a same-flight peer who is not creator/admin matches no UPDATE
    // policy → 0 rows, error == null. Without the rows-affected guard this would
    // falsely redirect ?status=approved and send the approval notification.
    supabaseMock = buildSupabaseMock([
      { data: { status: 'active', game_mode: 'singles_matchplay' }, error: null }, // games
      { data: { is_admin: false }, error: null }, // users.is_admin
      {
        data: [
          { user_id: 'side1', flight_number: 1, withdrawn_at: null },
          { user_id: 'side2', flight_number: 2, withdrawn_at: null },
        ],
        error: null,
      }, // game_players for attestant-regelen
      { data: [], error: null }, // game_players.update → 0 rows (RLS blocked)
      { data: { approved_at: null }, error: null }, // follow-up read: still not approved
    ]);
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: { id: 'side2' } },
    });

    const { approveScorecard } = await import('./actions');

    await expect(approveScorecard('game-1', 'side1')).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(lastRedirect()).toBe('/games/game-1/approve?error=db');
    // Critical: no success-revalidation, so no notification was sent.
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it('#704: 0-row write but already approved → idempotent ?status=approved, no re-notification', async () => {
    // An already-approved card legitimately matches 0 rows (the `.is(approved_at,
    // null)` filter). The follow-up read finds approved_at set → idempotent
    // success, but the notification is NOT re-sent.
    supabaseMock = buildSupabaseMock([
      { data: { status: 'active', game_mode: 'singles_matchplay' }, error: null }, // games
      { data: { is_admin: false }, error: null }, // users.is_admin
      {
        data: [
          { user_id: 'side1', flight_number: 1, withdrawn_at: null },
          { user_id: 'side2', flight_number: 2, withdrawn_at: null },
        ],
        error: null,
      }, // game_players for attestant-regelen
      { data: [], error: null }, // game_players.update → 0 rows (already approved)
      { data: { approved_at: '2026-06-17T10:00:00Z' }, error: null }, // follow-up read: already approved
    ]);
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: { id: 'side2' } },
    });

    const { approveScorecard } = await import('./actions');

    await expect(approveScorecard('game-1', 'side1')).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(lastRedirect()).toBe('/games/game-1/approve?status=approved');
    // Idempotent success still revalidates so stale "pending" UI clears.
    expect(revalidateTagMock).toHaveBeenCalledWith('game-game-1', { expire: 0 });
  });

  it('edge case (authorization): non-admin in a different flight (>4 spill) redirects to /', async () => {
    // Defence-in-depth: >4-spill med assigned flights — ulik flight = avvist.
    // 6 spillere: user-1 flight 1, player-2 flight 2 → ikke lov.
    supabaseMock = buildSupabaseMock([
      { data: { status: 'active', game_mode: 'skins' }, error: null }, // games
      { data: { is_admin: false }, error: null }, // users.is_admin (not admin)
      // game_players: 6 spillere, user-1 i flight 1, player-2 i flight 2
      {
        data: [
          { user_id: 'user-1', flight_number: 1, withdrawn_at: null },
          { user_id: 'user-a', flight_number: 1, withdrawn_at: null },
          { user_id: 'user-b', flight_number: 1, withdrawn_at: null },
          { user_id: 'user-c', flight_number: 1, withdrawn_at: null },
          { user_id: 'player-2', flight_number: 2, withdrawn_at: null },
          { user_id: 'user-d', flight_number: 2, withdrawn_at: null },
        ],
        error: null,
      },
      // No UPDATE queued — we expect the action to short-circuit before it.
    ]);
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: { id: 'user-1' } },
    });

    const { approveScorecard } = await import('./actions');

    await expect(approveScorecard('game-1', 'player-2')).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(lastRedirect()).toBe('/');
    // No revalidation when authz fails.
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it('#543: singles matchplay (2 spillere, singleFlight) — motstander kan attestere', async () => {
    // Én-flight-regel: 2 aktive spillere → singleFlight. Motstanderens side
    // (flight 2) er lovlig attestant for side 1-spillerens scorekort.
    supabaseMock = buildSupabaseMock([
      { data: { status: 'active', game_mode: 'singles_matchplay' }, error: null }, // games
      { data: { is_admin: false }, error: null }, // users.is_admin
      // game_players: 2 spillere, ulik flight
      {
        data: [
          { user_id: 'side1', flight_number: 1, withdrawn_at: null },
          { user_id: 'side2', flight_number: 2, withdrawn_at: null },
        ],
        error: null,
      },
      { data: [{ user_id: 'side1' }], error: null }, // game_players.update (approve) → 1 row
    ]);
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: { id: 'side2' } }, // motstander godkjenner
    });

    const { approveScorecard } = await import('./actions');

    // Skal gå gjennom — side2 er peer for side1 i singleFlight.
    await expect(approveScorecard('game-1', 'side1')).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(lastRedirect()).toBe('/games/game-1/approve?status=approved');
    expect(revalidateTagMock).toHaveBeenCalledWith('game-game-1', { expire: 0 });
  });
});

describe('rejectScorecard', () => {
  function makeFormData(playerUserId: string, reason = 'Feil sum') {
    const fd = new FormData();
    fd.set('player_user_id', playerUserId);
    fd.set('reason', reason);
    return fd;
  }

  it('happy path (admin): clears submitted_at and redirects with ?status=rejected', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { status: 'active', game_mode: 'singles_matchplay' }, error: null }, // games
      { data: { is_admin: true }, error: null }, // users.is_admin
      { data: { submitted_by_user_id: null }, error: null }, // #2200: who delivered, read before the reject
      { data: [{ user_id: 'player-2' }], error: null }, // game_players.update → 1 row
    ]);
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: { id: 'admin-1' } },
    });

    const { rejectScorecard } = await import('./actions');

    await expect(
      rejectScorecard('game-1', makeFormData('player-2')),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/games/game-1/approve?status=rejected');
    expect(revalidateTagMock).toHaveBeenCalledWith('game-game-1', { expire: 0 });
  });

  it('#704: 0-row reject (RLS-blocked peer) → ?error=db, no success redirect', async () => {
    // Same trap as approveScorecard: a 0-row UPDATE returns error == null. Since
    // #1395 the action follows up with a read to tell "already rejected" from
    // "access denied" apart — an invisible row means denied.
    supabaseMock = buildSupabaseMock([
      { data: { status: 'active', game_mode: 'singles_matchplay' }, error: null }, // games
      { data: { is_admin: false }, error: null }, // users.is_admin
      {
        data: [
          { user_id: 'side1', flight_number: 1, withdrawn_at: null },
          { user_id: 'side2', flight_number: 2, withdrawn_at: null },
        ],
        error: null,
      }, // game_players for attestant-regelen
      { data: { submitted_by_user_id: null }, error: null }, // #2200: who delivered, read before the reject
      { data: [], error: null }, // game_players.update → 0 rows (RLS blocked)
      { data: null, error: null }, // follow-up read: row not visible → denied
    ]);
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: { id: 'side2' } },
    });

    const { rejectScorecard } = await import('./actions');

    await expect(
      rejectScorecard('game-1', makeFormData('side1')),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/games/game-1/approve?error=db');
    expect(revalidateTagMock).not.toHaveBeenCalled();
    // I3: a 0-row write must not announce something that never happened.
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('#1395: already rejected → idempotent ?status=rejected, no second notification', async () => {
    // Double-tapping «Avvis» used to hit 1 row again (the UPDATE was unfiltered)
    // and fire a second scorecard_rejected notification + push. With the
    // `submitted_at is not null` filter the second write matches 0 rows, and the
    // follow-up read shows the card is already un-submitted → idempotent success.
    supabaseMock = buildSupabaseMock([
      { data: { status: 'active', game_mode: 'singles_matchplay' }, error: null }, // games
      { data: { is_admin: true }, error: null }, // users.is_admin
      { data: { submitted_by_user_id: null }, error: null }, // #2200: who delivered, read before the reject
      { data: [], error: null }, // game_players.update → 0 rows (already rejected)
      { data: { submitted_at: null }, error: null }, // follow-up read: card is not submitted
    ]);
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: { id: 'admin-1' } },
    });

    const { rejectScorecard } = await import('./actions');

    await expect(
      rejectScorecard('game-1', makeFormData('player-2')),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/games/game-1/approve?status=rejected');
    // The whole point of #1395: the player gets one notification, not two.
    expect(notifyMock).not.toHaveBeenCalled();
    // Idempotent success still revalidates so stale "waiting" UI clears.
    expect(revalidateTagMock).toHaveBeenCalledWith('game-game-1', { expire: 0 });
  });

  it('#1358: notifies the player with scorecard_rejected when the card is rejected', async () => {
    // The /approve banner promises «Spilleren blir varslet», but the action
    // only cleared submitted_at — the player found out next time they opened
    // the game, if ever.
    supabaseMock = buildSupabaseMock([
      { data: { status: 'active', game_mode: 'singles_matchplay' }, error: null }, // games (loadAndAuthorize)
      { data: { is_admin: true }, error: null }, // users.is_admin
      { data: { submitted_by_user_id: null }, error: null }, // #2200: who delivered, read before the reject
      { data: [{ user_id: 'player-2' }], error: null }, // game_players.update → 1 row
      { data: { name: 'Sommercup' }, error: null }, // games.name (notify block)
      { data: { name: 'Kari' }, error: null }, // users.name (the rejecter)
    ]);
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: { id: 'admin-1' } },
    });

    const { rejectScorecard } = await import('./actions');

    await expect(
      rejectScorecard('game-1', makeFormData('player-2')),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(notifyMock).toHaveBeenCalledWith({
      userId: 'player-2',
      kind: 'scorecard_rejected',
      payload: {
        game_id: 'game-1',
        game_name: 'Sommercup',
        rejecter_name: 'Kari',
        reason: 'Feil sum',
      },
    });
  });

  it('#1358: omits reason from the payload when the rejecter wrote nothing', async () => {
    // The DB row stores the machine sentinel (#1364), and the notification
    // leaves `reason` out entirely — both sides render a localised default in
    // the reader's locale instead of a hardcoded Norwegian string.
    supabaseMock = buildSupabaseMock([
      { data: { status: 'active', game_mode: 'singles_matchplay' }, error: null }, // games
      { data: { is_admin: true }, error: null }, // users.is_admin
      { data: { submitted_by_user_id: null }, error: null }, // #2200: who delivered, read before the reject
      { data: [{ user_id: 'player-2' }], error: null }, // game_players.update → 1 row
      { data: { name: 'Sommercup' }, error: null }, // games.name
      { data: { name: null }, error: null }, // users.name — rejecter has no name
    ]);
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: { id: 'admin-1' } },
    });

    const { rejectScorecard } = await import('./actions');

    await expect(
      rejectScorecard('game-1', makeFormData('player-2', '   ')),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(notifyMock).toHaveBeenCalledWith({
      userId: 'player-2',
      kind: 'scorecard_rejected',
      payload: {
        game_id: 'game-1',
        game_name: 'Sommercup',
        rejecter_name: null,
      },
    });

    const updateCall = supabaseMock.__fromCalls.find(
      (c) => c.table === 'game_players' && c.method === 'update',
    );
    expect(
      (updateCall?.args[0] as { rejection_reason: string }).rejection_reason,
    ).toBe(NO_REJECTION_REASON);
  });

  it('#2213: a team card reopens every active team member via the service role', async () => {
    // Texas scramble: the captain (lex-min) owns every shared row. Rejecting
    // one card used to clear only that row, so the captain's row stayed
    // submitted — the hole page kept the team card locked and RLS refused the
    // correction. Now the whole active team reopens in one service-role UPDATE.
    // The rejecter plays on the team here: their card reopens too (shared
    // card), but they are not notified about their own action.
    const CAPTAIN = 'a-captain';
    const REJECTER = 'm-admin';
    const MATE = 'u-mate';
    supabaseMock = buildSupabaseMock([
      { data: { status: 'active', game_mode: 'texas_scramble' }, error: null }, // games (loadAndAuthorize)
      { data: { is_admin: true }, error: null }, // users.is_admin
      { data: { name: 'Sommercup' }, error: null }, // games.name (notify block)
      { data: { name: 'Kari' }, error: null }, // users.name (the rejecter)
    ]);
    adminSupabaseMock = buildSupabaseMock([
      {
        data: [
          { user_id: CAPTAIN, team_number: 1, withdrawn_at: null },
          { user_id: REJECTER, team_number: 1, withdrawn_at: null },
          { user_id: MATE, team_number: 1, withdrawn_at: null },
          { user_id: 'c-other', team_number: 2, withdrawn_at: null },
        ],
        error: null,
      }, // admin roster
      {
        data: [{ user_id: CAPTAIN }, { user_id: REJECTER }, { user_id: MATE }],
        error: null,
      }, // admin game_players.update → the whole team
    ]);
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: { id: REJECTER } },
    });

    const { rejectScorecard } = await import('./actions');

    await expect(
      rejectScorecard('game-1', makeFormData(MATE)),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/games/game-1/approve?status=rejected');

    const admin = adminSupabaseMock.__fromCalls;
    expect(
      admin.some((c) => c.table === 'game_players' && c.method === 'update'),
    ).toBe(true);
    expect(admin).toContainEqual({
      table: 'game_players',
      method: 'in',
      args: ['user_id', [CAPTAIN, REJECTER, MATE]],
    });
    expect(admin).toContainEqual({
      table: 'game_players',
      method: 'not',
      args: ['submitted_at', 'is', null],
    });
    // The request-scoped (RLS) client writes nothing on the team path.
    expect(
      supabaseMock.__fromCalls.some((c) => c.method === 'update'),
    ).toBe(false);

    const payload = {
      game_id: 'game-1',
      game_name: 'Sommercup',
      rejecter_name: 'Kari',
      reason: 'Feil sum',
    };
    expect(notifyMock).toHaveBeenCalledWith({
      userId: CAPTAIN,
      kind: 'scorecard_rejected',
      payload,
    });
    expect(notifyMock).toHaveBeenCalledWith({
      userId: MATE,
      kind: 'scorecard_rejected',
      payload,
    });
    expect(notifyMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ userId: REJECTER }),
    );
    expect(revalidateTagMock).toHaveBeenCalledWith('game-game-1', { expire: 0 });
  });

  it('#3174: a round card with team ball reopens both teammates', async () => {
    // The team's strokes sit on the captain's row, so a reject of the teammate
    // alone would leave the captain's row locked.
    supabaseMock = buildSupabaseMock([
      {
        data: {
          status: 'active',
          game_mode: 'solo_strokeplay',
          mode_config: {
            kind: 'solo_strokeplay',
            team_size: 1,
            team_ball: [{ from: 1, to: 9, format: 'greensome_matchplay' }],
          },
        },
        error: null,
      }, // games (loadAndAuthorize)
      { data: { is_admin: true }, error: null }, // users.is_admin
      { data: { name: 'Gruppe 1' }, error: null }, // games.name (notify block)
      { data: { name: 'Kari' }, error: null }, // users.name (the rejecter)
    ]);
    adminSupabaseMock = buildSupabaseMock([
      {
        data: [
          { user_id: 'a-captain', team_number: 1, withdrawn_at: null },
          { user_id: 'u-mate', team_number: 1, withdrawn_at: null },
          { user_id: 'c-other', team_number: 2, withdrawn_at: null },
        ],
        error: null,
      }, // admin roster
      { data: [{ user_id: 'a-captain' }, { user_id: 'u-mate' }], error: null }, // admin update
    ]);
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: { id: 'z-admin' } },
    });

    const { rejectScorecard } = await import('./actions');

    await expect(rejectScorecard('game-1', makeFormData('u-mate'))).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/games/game-1/approve?status=rejected');
    expect(adminSupabaseMock.__fromCalls).toContainEqual({
      table: 'game_players',
      method: 'in',
      args: ['user_id', ['a-captain', 'u-mate']],
    });
  });
});

describe('a read that fails is not a «no» (#3199)', () => {
  const DOWN = { data: null, error: { message: 'nede' } };
  const GAME = { data: { status: 'active', game_mode: 'stableford' }, error: null };
  const PEER = { data: { is_admin: false }, error: null };
  const TWO_FLIGHTS = {
    data: ['me', 'mate', 'a', 'b', 'c'].map((user_id, i) => ({ user_id, flight_number: i < 2 ? 1 : 2, withdrawn_at: null })),
    error: null,
  };

  async function press(button: 'approve' | 'reject', queue: Parameters<typeof buildSupabaseMock>[0], card = 'mate') {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    supabaseMock = buildSupabaseMock(queue, {}, { strictSingle: true });
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({ data: { user: { id: 'me' } } });
    const { approveScorecard, rejectScorecard } = await import('./actions');
    const fd = new FormData();
    fd.set('player_user_id', card);
    fd.set('reason', 'Feil sum');
    await expect(
      button === 'approve' ? approveScorecard('game-1', card) : rejectScorecard('game-1', fd),
    ).rejects.toBeInstanceOf(RedirectError);
    return { to: lastRedirect(), wrote: supabaseMock.__fromCalls.some((c) => c.method === 'update') };
  }

  const TRY_AGAIN = { to: '/games/game-1/approve?error=db', wrote: false };

  describe.each(['approve', 'reject'] as const)('%s', (button) => {
    it('the round cannot be read → «prøv igjen»', async () => {
      expect(await press(button, [DOWN])).toEqual(TRY_AGAIN);
    });
    it('the round is gone → not_active', async () => {
      expect(await press(button, [{ data: null, error: null }])).toEqual({
        to: '/games/game-1/approve?error=not_active',
        wrote: false,
      });
    });
    it('the players cannot be read → «prøv igjen», not sent home', async () => {
      expect(await press(button, [GAME, PEER, DOWN])).toEqual(TRY_AGAIN);
    });
    it('the admin answer cannot be read, and the flight gives no right to the card → «prøv igjen»', async () => {
      expect(await press(button, [GAME, DOWN, TWO_FLIGHTS], 'b')).toEqual(TRY_AGAIN);
    });
    it('someone in another flight is still sent home', async () => {
      expect(await press(button, [GAME, PEER, TWO_FLIGHTS], 'b')).toEqual({ to: '/', wrote: false });
    });
  });

  it('a flightmate approves also when the admin answer cannot be read', async () => {
    expect(await press('approve', [GAME, DOWN, TWO_FLIGHTS, { data: [{ user_id: 'mate' }], error: null }])).toEqual({
      to: '/games/game-1/approve?status=approved',
      wrote: true,
    });
  });
});
