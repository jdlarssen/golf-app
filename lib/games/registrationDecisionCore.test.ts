import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

/**
 * The answer to a registration request without redirects (#2263): the inbox
 * gets a result it can turn into a status line, the signup page wraps it in
 * its old redirects (its own test, signups/actions.test.ts, stays green).
 */

vi.mock('@/lib/games/joinTeeGenders');

const nextRedirectMock = vi.fn();
vi.mock('next/navigation', () => ({
  redirect: (...args: unknown[]) => nextRedirectMock(...args),
}));

const revalidateTagMock = vi.fn();
vi.mock('next/cache', () => ({
  revalidateTag: (...args: unknown[]) => revalidateTagMock(...args),
}));

const notifyMock = vi.fn<(...args: unknown[]) => Promise<{ shouldAlsoSendMail: boolean }>>(
  async () => ({ shouldAlsoSendMail: false }),
);
vi.mock('@/lib/notifications/notify', () => ({
  notify: (...args: unknown[]) => notifyMock(...args),
}));

// #3174: the rule has its own test (`formerGuests.test.ts`).
const releaseFormerGuests = vi.fn<(gameId: string) => Promise<void>>(async () => {});
vi.mock('@/lib/games/formerGuests', () => ({
  releaseFormerGuests: (gameId: string) => releaseFormerGuests(gameId),
}));

let adminMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => adminMock,
}));

const ADMIN_ID = '11111111-1111-1111-1111-111111111111';
const SOLO_USER = '22222222-2222-2222-2222-222222222222';
const CAPTAIN_USER = '33333333-3333-3333-3333-333333333333';
const MATE_USER = '44444444-4444-4444-4444-444444444444';
const GAME_ID = '55555555-5555-5555-5555-555555555555';
const SOLO_REQ = '66666666-6666-6666-6666-666666666666';
const CAPTAIN_REQ = '77777777-7777-7777-7777-777777777777';
const MATE_REQ = '88888888-8888-8888-8888-888888888888';
// #2440: an organiser without the admin role, and someone who is neither.
const ORGANISER_ID = '99999999-9999-9999-9999-999999999999';
const STRANGER_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

/** Every write the decision makes goes through the admin client (no RLS behind). */
const WRITE_METHODS = new Set(['update', 'upsert', 'insert', 'delete']);

function server(isAdmin: boolean, userId = ADMIN_ID) {
  const mock = buildSupabaseMock([
    { data: { is_admin: isAdmin, name: 'Jørgen' }, error: null },
  ]);
  (mock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
    data: { user: { id: userId, email: 'caller@example.test' } },
  });
  return mock as never;
}

const soloRequest = (status = 'pending') => ({
  data: {
    id: SOLO_REQ,
    game_id: GAME_ID,
    user_id: SOLO_USER,
    status,
    is_team_captain: false,
    team_name: null,
    team_request_id: null,
  },
  error: null,
});
const captainRequest = {
  data: {
    id: CAPTAIN_REQ,
    game_id: GAME_ID,
    user_id: CAPTAIN_USER,
    status: 'pending',
    is_team_captain: true,
    team_name: 'Bogeybros',
    team_request_id: null,
  },
  error: null,
};
const game = (status = 'scheduled', createdBy: string | null = ADMIN_ID) => ({
  data: { id: GAME_ID, name: 'Onsdagsgolfen', status, created_by: createdBy },
  error: null,
});

beforeEach(() => {
  vi.clearAllMocks();
});

async function load(isAdmin = true) {
  const { loadRegistrationDecision } = await import('./registrationDecisionCore');
  return loadRegistrationDecision(server(isAdmin), SOLO_REQ);
}

describe('loadRegistrationDecision', () => {
  it('#2440: someone who is neither admin nor organiser gets forbidden — no redirect, no write', async () => {
    adminMock = buildSupabaseMock([soloRequest(), game('scheduled', ORGANISER_ID)]);
    const { loadRegistrationDecision } = await import('./registrationDecisionCore');
    expect(await loadRegistrationDecision(server(false, STRANGER_ID), SOLO_REQ)).toEqual({
      ok: false,
      reason: 'forbidden',
      gameId: null,
      isAdmin: false,
    });
    expect(nextRedirectMock).not.toHaveBeenCalled();
    expect(adminMock.__fromCalls.some((c) => WRITE_METHODS.has(c.method))).toBe(false);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('#2440: a stranger learns nothing about the game — forbidden before game_locked', async () => {
    adminMock = buildSupabaseMock([soloRequest(), game('active', ORGANISER_ID)]);
    const { loadRegistrationDecision } = await import('./registrationDecisionCore');
    expect(await loadRegistrationDecision(server(false, STRANGER_ID), SOLO_REQ)).toMatchObject({
      ok: false,
      reason: 'forbidden',
      gameId: null,
    });
  });

  it('#2440: a game without an organiser (created_by null) is admin-only', async () => {
    adminMock = buildSupabaseMock([soloRequest(), game('scheduled', null)]);
    const { loadRegistrationDecision } = await import('./registrationDecisionCore');
    expect(await loadRegistrationDecision(server(false, STRANGER_ID), SOLO_REQ)).toMatchObject({
      ok: false,
      reason: 'forbidden',
    });
  });

  it('#2440: the organiser without the admin role may answer; the actor is the organiser', async () => {
    adminMock = buildSupabaseMock([soloRequest(), game('scheduled', ORGANISER_ID)]);
    const { loadRegistrationDecision } = await import('./registrationDecisionCore');
    const loaded = await loadRegistrationDecision(server(false, ORGANISER_ID), SOLO_REQ);
    expect(loaded).toMatchObject({ ok: true, ctx: { actorId: ORGANISER_ID } });
  });

  it('an admin may answer on a game someone else made', async () => {
    adminMock = buildSupabaseMock([soloRequest(), game('scheduled', ORGANISER_ID)]);
    expect(await load(true)).toMatchObject({ ok: true, ctx: { actorId: ADMIN_ID } });
  });

  it('a request that is gone → request_not_found', async () => {
    adminMock = buildSupabaseMock([{ data: null, error: null }]);
    expect(await load()).toEqual({
      ok: false,
      reason: 'request_not_found',
      gameId: null,
      isAdmin: true,
    });
  });

  it('a started game → game_locked', async () => {
    adminMock = buildSupabaseMock([soloRequest(), game('active')]);
    expect(await load()).toEqual({ ok: false, reason: 'game_locked', gameId: GAME_ID, isAdmin: true });
  });

  it('a read error throws (#1445)', async () => {
    adminMock = buildSupabaseMock([{ data: null, error: { message: 'AbortError' } }]);
    await expect(load()).rejects.toMatchObject({ message: 'AbortError' });
  });
});

describe('a guest who has got an account (#3174)', () => {
  const brought = (isGuest: boolean) => ({
    data: { ...soloRequest().data, brought_by_user_id: CAPTAIN_USER, users: { is_guest: isGuest } },
    error: null,
  });
  /** What the request writes looked like when the guest was let go. */
  let writesBefore: number;
  const requestWrites = () =>
    adminMock.__fromCalls.filter((c) => c.table === 'game_registration_requests' && c.method === 'update');

  beforeEach(() => {
    writesBefore = -1;
    releaseFormerGuests.mockImplementation(async () => {
      writesBefore = requestWrites().length;
    });
  });

  it('approve: an ordinary player first, then the answer, and the player confirms', async () => {
    adminMock = buildSupabaseMock([
      brought(false),
      game(),
      { data: [{ id: SOLO_REQ }], error: null },
      { data: [{ user_id: SOLO_USER }], error: null },
    ]);
    const loaded = await load();
    if (!loaded.ok) throw new Error('load failed');
    const { approveRegistrationCore } = await import('./registrationDecisionCore');
    expect(await approveRegistrationCore(loaded.ctx)).toMatchObject({ ok: true, outcome: 'approved' });
    expect(releaseFormerGuests.mock.calls).toEqual([[GAME_ID]]);
    expect(writesBefore).toBe(0);
    const seat = adminMock.__fromCalls.find((c) => c.table === 'game_players' && c.method === 'upsert');
    expect(seat!.args[0]).toEqual([expect.objectContaining({ user_id: SOLO_USER, accepted_at: null })]);
  });

  it('reject: an ordinary player first, then the answer', async () => {
    adminMock = buildSupabaseMock([brought(false), game(), { data: [{ id: SOLO_REQ }], error: null }]);
    const loaded = await load();
    if (!loaded.ok) throw new Error('load failed');
    const { rejectRegistrationCore } = await import('./registrationDecisionCore');
    expect(await rejectRegistrationCore(loaded.ctx, '')).toMatchObject({ ok: true, outcome: 'rejected' });
    expect(releaseFormerGuests.mock.calls).toEqual([[GAME_ID]]);
    expect(writesBefore).toBe(0);
  });

  it.each([
    ['still a guest', brought(true), game()],
    ['nobody brought them', soloRequest(), game()],
    ['the round has started', brought(false), game('active')],
  ])('%s: nothing to let go', async (_what, request, round) => {
    adminMock = buildSupabaseMock([request, round]);
    await load();
    expect(releaseFormerGuests).not.toHaveBeenCalled();
  });
});

describe('approveRegistrationCore', () => {
  it('approves a solo request: status, game_players, varsel, cache', async () => {
    adminMock = buildSupabaseMock([
      soloRequest(),
      game(),
      { data: [{ id: SOLO_REQ }], error: null },
      { data: [{ user_id: SOLO_USER }], error: null },
    ]);
    const loaded = await load();
    if (!loaded.ok) throw new Error('load failed');
    const { approveRegistrationCore } = await import('./registrationDecisionCore');

    expect(await approveRegistrationCore(loaded.ctx)).toEqual({
      ok: true,
      outcome: 'approved',
      gameId: GAME_ID,
      gameName: 'Onsdagsgolfen',
      teamName: null,
    });
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({ userId: SOLO_USER, kind: 'registration_approved' }),
    );
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
    expect(nextRedirectMock).not.toHaveBeenCalled();
  });

  it.each([
    ['a guest (brought by a player, #2607) is seated confirmed', true],
    ['a player with an account confirms on their own (#463)', false],
  ])('%s', async (_label, isGuest) => {
    const request = soloRequest();
    adminMock = buildSupabaseMock([
      { ...request, data: { ...request.data, users: { is_guest: isGuest } } },
      game(),
      { data: [{ id: SOLO_REQ }], error: null },
      { data: [{ user_id: SOLO_USER }], error: null },
    ]);
    const loaded = await load();
    if (!loaded.ok) throw new Error('load failed');
    const { approveRegistrationCore } = await import('./registrationDecisionCore');

    expect(await approveRegistrationCore(loaded.ctx)).toMatchObject({ ok: true, outcome: 'approved' });
    const upsert = adminMock.__fromCalls.find((c) => c.method === 'upsert');
    const [row] = upsert!.args[0] as { user_id: string; accepted_at: string | null }[];
    expect(row!.user_id).toBe(SOLO_USER);
    if (isGuest) expect(row!.accepted_at).toEqual(expect.any(String));
    else expect(row!.accepted_at).toBeNull();
    // The guest flag rides on the request read; no extra lookup.
    expect(adminMock.__fromCalls.find((c) => c.method === 'select')!.args[0]).toContain(
      'users!game_registration_requests_user_id_fkey(is_guest)',
    );
  });

  it('a captain takes the whole team in and reports the team name', async () => {
    adminMock = buildSupabaseMock([
      captainRequest,
      game(),
      { data: [{ id: MATE_REQ, user_id: MATE_USER, status: 'pending' }], error: null },
      { data: [], error: null },
      { data: [{ id: CAPTAIN_REQ }, { id: MATE_REQ }], error: null },
      { data: [{ user_id: CAPTAIN_USER }, { user_id: MATE_USER }], error: null },
      { data: [], error: null },
    ]);
    const { loadRegistrationDecision, approveRegistrationCore } = await import('./registrationDecisionCore');
    const loaded = await loadRegistrationDecision(server(true), CAPTAIN_REQ);
    if (!loaded.ok) throw new Error('load failed');

    const result = await approveRegistrationCore(loaded.ctx);
    expect(result).toMatchObject({ ok: true, outcome: 'approved', teamName: 'Bogeybros' });
    const notified = notifyMock.mock.calls.map((c) => (c[0] as { userId: string }).userId);
    expect(notified.sort()).toEqual([CAPTAIN_USER, MATE_USER].sort());
  });

  // #2479: the team's name from the signup comes with it into the game.
  const captainApproval = (rpcResults: Record<string, unknown>, opts?: { rpcErrors?: Record<string, unknown> }) =>
    buildSupabaseMock(
      [
        captainRequest,
        game(),
        { data: [{ id: MATE_REQ, user_id: MATE_USER, status: 'pending' }], error: null },
        { data: [{ team_number: 1 }, { team_number: 3 }], error: null },
        { data: [{ id: CAPTAIN_REQ }, { id: MATE_REQ }], error: null },
        { data: [{ user_id: CAPTAIN_USER }, { user_id: MATE_USER }], error: null },
        { data: [], error: null },
      ],
      rpcResults,
      opts,
    );

  it('#2479: the approved team gets its signup name on its new team number', async () => {
    adminMock = captainApproval({ set_game_team_name: 1 });
    const { loadRegistrationDecision, approveRegistrationCore } = await import('./registrationDecisionCore');
    const loaded = await loadRegistrationDecision(server(true), CAPTAIN_REQ);
    if (!loaded.ok) throw new Error('load failed');

    expect(await approveRegistrationCore(loaded.ctx)).toMatchObject({ ok: true, outcome: 'approved' });
    expect(adminMock.__rpcCalls).toEqual([
      {
        name: 'set_game_team_name',
        params: { p_game_id: GAME_ID, p_team_number: 2, p_name: 'Bogeybros' },
      },
    ]);
  });

  it('#2479: a name that is not written leaves the approval standing', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    adminMock = captainApproval({}, { rpcErrors: { set_game_team_name: { message: 'blocked_word' } } });
    const { loadRegistrationDecision, approveRegistrationCore } = await import('./registrationDecisionCore');
    const loaded = await loadRegistrationDecision(server(true), CAPTAIN_REQ);
    if (!loaded.ok) throw new Error('load failed');

    expect(await approveRegistrationCore(loaded.ctx)).toMatchObject({ ok: true, outcome: 'approved' });
    expect(notifyMock).toHaveBeenCalledTimes(2);
    expect(errorSpy).toHaveBeenCalledWith('[approveRequest] team name not written', expect.anything());
  });

  it('#2479: a solo approval writes no team name', async () => {
    adminMock = buildSupabaseMock([soloRequest(), game(), { data: [{ id: SOLO_REQ }], error: null }, { data: [{ user_id: SOLO_USER }], error: null }]);
    const loaded = await load();
    if (!loaded.ok) throw new Error('load failed');
    const { approveRegistrationCore } = await import('./registrationDecisionCore');
    await approveRegistrationCore(loaded.ctx);
    expect(adminMock.__rpcCalls).toEqual([]);
  });

  it('no free team slot → no_team_slot, nothing written', async () => {
    adminMock = buildSupabaseMock([
      captainRequest,
      game(),
      { data: [], error: null },
      { data: Array.from({ length: 50 }, (_, i) => ({ team_number: i + 1 })), error: null },
    ]);
    const { loadRegistrationDecision, approveRegistrationCore } = await import('./registrationDecisionCore');
    const loaded = await loadRegistrationDecision(server(true), CAPTAIN_REQ);
    if (!loaded.ok) throw new Error('load failed');

    expect(await approveRegistrationCore(loaded.ctx)).toEqual({
      ok: false,
      reason: 'no_team_slot',
      gameId: GAME_ID,
    });
    expect(adminMock.__fromCalls.some((c) => c.method === 'update')).toBe(false);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('already decided → not_pending', async () => {
    adminMock = buildSupabaseMock([soloRequest('approved'), game()]);
    const loaded = await load();
    if (!loaded.ok) throw new Error('load failed');
    const { approveRegistrationCore } = await import('./registrationDecisionCore');
    expect(await approveRegistrationCore(loaded.ctx)).toMatchObject({ ok: false, reason: 'not_pending' });
  });

  it('the matches on the round cannot be read → a code, and nothing written (#3174)', async () => {
    const inCup = { ...game(), data: { ...game().data, tournament_id: 'cup' } };
    adminMock = buildSupabaseMock([soloRequest(), inCup, { data: null, error: { message: 'timeout' } }]);
    const loaded = await load();
    if (!loaded.ok) throw new Error('load failed');
    const { approveRegistrationCore } = await import('./registrationDecisionCore');
    expect(await approveRegistrationCore(loaded.ctx)).toMatchObject({ ok: false, reason: 'db_update' });
    expect(adminMock.__fromCalls.some((c) => c.method === 'update' || c.method === 'insert')).toBe(false);
  });

  // #3174: Kari has asked to join a cup round, and Per answers.
  it.each([
    ['a scorecard', { tournament_id: 'cup', is_round_card: true }, []],
    ['a round matches read', { tournament_id: 'cup' }, [{ data: [{ id: 'match' }], error: null }]],
    ['a match in a deleted cup', { tournament_id: null, source_game_id: 'card' }, []],
  ])('%s: approving is refused with nothing written, and declining goes through', async (_what, links, readBy) => {
    const inCup = { ...game(), data: { ...game().data, ...links } };
    adminMock = buildSupabaseMock([soloRequest(), inCup, ...readBy]);
    let loaded = await load();
    if (!loaded.ok) throw new Error('load failed');
    const { approveRegistrationCore, rejectRegistrationCore } = await import('./registrationDecisionCore');
    expect(await approveRegistrationCore(loaded.ctx)).toEqual({ ok: false, reason: 'cup_roster_locked', gameId: GAME_ID });
    expect(adminMock.__fromCalls.some((c) => WRITE_METHODS.has(c.method))).toBe(false);
    expect(notifyMock).not.toHaveBeenCalled();
    expect(adminMock.__fromCalls.filter((c) => c.method === 'select')[1]!.args[0]).toMatch(/tournament_id, is_round_card, source_game_id/);

    adminMock = buildSupabaseMock([soloRequest(), inCup, { data: [{ id: SOLO_REQ }], error: null }]);
    loaded = await load();
    if (!loaded.ok) throw new Error('load failed');
    expect(await rejectRegistrationCore(loaded.ctx, '')).toMatchObject({ ok: true, outcome: 'rejected' });
  });

  it('a cup match nobody reads: the organiser still seats the player', async () => {
    adminMock = buildSupabaseMock([
      soloRequest(),
      { ...game(), data: { ...game().data, tournament_id: 'cup' } },
      { data: [], error: null },
      { data: [{ id: SOLO_REQ }], error: null },
      { data: [{ user_id: SOLO_USER }], error: null },
    ]);
    const loaded = await load();
    if (!loaded.ok) throw new Error('load failed');
    const { approveRegistrationCore } = await import('./registrationDecisionCore');
    expect(await approveRegistrationCore(loaded.ctx)).toMatchObject({ ok: true, outcome: 'approved' });
  });

  it('#712, #3192: the request was decided in the meantime (0 rows) → not_pending, no seat, no varsel', async () => {
    adminMock = buildSupabaseMock([soloRequest(), game(), { data: [], error: null }]);
    const loaded = await load();
    if (!loaded.ok) throw new Error('load failed');
    const { approveRegistrationCore } = await import('./registrationDecisionCore');
    expect(await approveRegistrationCore(loaded.ctx)).toMatchObject({ ok: false, reason: 'not_pending' });
    expect(adminMock.__fromCalls.some((c) => c.method === 'upsert')).toBe(false);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('the status update fails → db_update, no seat, no varsel', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    adminMock = buildSupabaseMock([soloRequest(), game(), { data: null, error: { message: 'AbortError' } }]);
    const loaded = await load();
    if (!loaded.ok) throw new Error('load failed');
    const { approveRegistrationCore } = await import('./registrationDecisionCore');
    expect(await approveRegistrationCore(loaded.ctx)).toMatchObject({ ok: false, reason: 'db_update' });
    expect(adminMock.__fromCalls.some((c) => c.method === 'upsert')).toBe(false);
    expect(notifyMock).not.toHaveBeenCalled();
  });
});

/**
 * #3192: the answer applies to the requests it changed, not to the ones read
 * before it. A request closed between the read and the write gets no seat.
 */
describe('a team where a request closes between the read and the write', () => {
  const LATE_USER = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const LATE_REQ = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  const team = (mateStatus = 'pending') => ({
    data: [
      { id: MATE_REQ, user_id: MATE_USER, status: mateStatus },
      { id: LATE_REQ, user_id: LATE_USER, status: 'pending' },
    ],
    error: null,
  });
  const ids = (...list: string[]) => ({ data: list.map((id) => ({ id })), error: null });
  const players = (...list: string[]) => ({ data: list.map((user_id) => ({ user_id })), error: null });

  async function decide(kind: 'approve' | 'reject') {
    const core = await import('./registrationDecisionCore');
    const loaded = await core.loadRegistrationDecision(server(true), CAPTAIN_REQ);
    if (!loaded.ok) throw new Error('load failed');
    return kind === 'approve'
      ? core.approveRegistrationCore(loaded.ctx)
      : core.rejectRegistrationCore(loaded.ctx, '');
  }
  const seated = () =>
    adminMock.__fromCalls
      .filter((c) => c.method === 'upsert')
      .flatMap((c) => (c.args[0] as { user_id: string }[]).map((r) => r.user_id));
  const notified = () => notifyMock.mock.calls.map((c) => (c[0] as { userId: string }).userId);

  it('approve: the closed teammate gets no seat and no varsel; the rest of the team goes in', async () => {
    adminMock = buildSupabaseMock([
      captainRequest,
      game(),
      team(),
      { data: [], error: null }, // taken team numbers
      ids(CAPTAIN_REQ, MATE_REQ), // the update: LATE_REQ was closed
      ids(CAPTAIN_REQ, MATE_REQ), // approved now
      players(CAPTAIN_USER, MATE_USER),
      { data: [], error: null },
    ]);
    expect(await decide('approve')).toMatchObject({ ok: true, outcome: 'approved' });
    expect(seated()).toEqual([CAPTAIN_USER, MATE_USER]);
    expect(notified()).toEqual([CAPTAIN_USER, MATE_USER]);
    const numbered = adminMock.__fromCalls.filter((c) => c.method === 'in' && c.args[0] === 'user_id');
    expect(numbered.map((c) => c.args[1])).toEqual([[CAPTAIN_USER, MATE_USER]]);
    // Only waiting requests are written, and only approved ones are seated.
    const team3 = ['id', [CAPTAIN_REQ, MATE_REQ, LATE_REQ]];
    const update = adminMock.__fromCalls.findIndex((c) => c.method === 'update');
    expect(adminMock.__fromCalls.slice(update + 1, update + 3).map((c) => c.args)).toEqual([team3, ['status', 'pending']]);
    const read = adminMock.__fromCalls.findIndex((c, i) => i > update + 3 && c.method === 'select');
    expect(adminMock.__fromCalls.slice(read, read + 3).map((c) => c.args)).toEqual([['id'], team3, ['status', 'approved']]);
  });

  it('approve: a teammate who said yes keeps their seat, also when the yes came after the read', async () => {
    adminMock = buildSupabaseMock([
      captainRequest,
      game(),
      team('approved'),
      { data: [], error: null },
      ids(CAPTAIN_REQ), // LATE_REQ said yes on their own just now
      ids(CAPTAIN_REQ, MATE_REQ, LATE_REQ),
      players(CAPTAIN_USER, MATE_USER, LATE_USER),
      { data: [], error: null },
    ]);
    expect(await decide('approve')).toMatchObject({ ok: true, outcome: 'approved' });
    expect(seated()).toEqual([CAPTAIN_USER, MATE_USER, LATE_USER]);
  });

  it("approve: the captain's own request closed → not_pending, teammates back to pending, nobody seated", async () => {
    adminMock = buildSupabaseMock([
      captainRequest,
      game(),
      team(),
      { data: [], error: null },
      ids(MATE_REQ, LATE_REQ),
      ids(MATE_REQ, LATE_REQ), // the compensation
    ]);
    expect(await decide('approve')).toMatchObject({ ok: false, reason: 'not_pending' });
    expect(seated()).toEqual([]);
    expect(notified()).toEqual([]);
    const updates = adminMock.__fromCalls.filter((c) => c.method === 'update');
    expect(updates.at(-1)!.args[0]).toEqual({ status: 'pending', decided_at: null, decided_by_user_id: null });
    expect(adminMock.__fromCalls.filter((c) => c.method === 'in').at(-1)!.args).toEqual(['id', [MATE_REQ, LATE_REQ]]);
  });

  it('approve: who is approved cannot be read → db_cascade, back to pending, nobody seated', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    adminMock = buildSupabaseMock([
      captainRequest,
      game(),
      team(),
      { data: [], error: null },
      ids(CAPTAIN_REQ, MATE_REQ),
      { data: null, error: { message: 'AbortError' } },
      ids(CAPTAIN_REQ, MATE_REQ),
    ]);
    expect(await decide('approve')).toMatchObject({ ok: false, reason: 'db_cascade' });
    expect(seated()).toEqual([]);
    expect(adminMock.__fromCalls.filter((c) => c.method === 'update').at(-1)!.args[0]).toMatchObject({ status: 'pending' });
  });

  it('reject: only the requests that were turned down get the varsel', async () => {
    adminMock = buildSupabaseMock([
      captainRequest,
      game(),
      team('approved'),
      ids(CAPTAIN_REQ), // LATE_REQ was closed
      ids(MATE_REQ), // the teammate who had said yes
    ]);
    expect(await decide('reject')).toMatchObject({ ok: true, outcome: 'rejected' });
    expect(notified()).toEqual([CAPTAIN_USER, MATE_USER]);
    expect(
      adminMock.__fromCalls.flatMap((c, i, all) => (c.method === 'update' ? [all[i + 2]!.args] : [])),
    ).toEqual([['status', 'pending'], ['status', 'approved']]);
  });

  it("reject: the captain's own request closed → not_pending, teammates back to pending, no varsel", async () => {
    adminMock = buildSupabaseMock([
      captainRequest,
      game(),
      team(),
      ids(MATE_REQ, LATE_REQ),
      ids(MATE_REQ, LATE_REQ),
    ]);
    expect(await decide('reject')).toMatchObject({ ok: false, reason: 'not_pending' });
    expect(notified()).toEqual([]);
    expect(adminMock.__fromCalls.filter((c) => c.method === 'update').at(-1)!.args[0]).toMatchObject({ status: 'pending' });
  });
});

describe('rejectRegistrationCore', () => {
  it('rejects without a reason (the inbox sends none)', async () => {
    adminMock = buildSupabaseMock([soloRequest(), game(), { data: [{ id: SOLO_REQ }], error: null }]);
    const loaded = await load();
    if (!loaded.ok) throw new Error('load failed');
    const { rejectRegistrationCore } = await import('./registrationDecisionCore');

    expect(await rejectRegistrationCore(loaded.ctx, '')).toMatchObject({ ok: true, outcome: 'rejected' });
    const update = adminMock.__fromCalls.find((c) => c.method === 'update');
    expect(update?.args[0]).toMatchObject({ status: 'rejected', rejection_reason: null });
    expect(notifyMock).toHaveBeenCalledWith({
      userId: SOLO_USER,
      kind: 'registration_rejected',
      payload: { game_id: GAME_ID, game_name: 'Onsdagsgolfen' },
    });
  });

  it('a captain: the team goes down with it, early-accepted teammates too', async () => {
    adminMock = buildSupabaseMock([
      captainRequest,
      game(),
      { data: [{ id: MATE_REQ, user_id: MATE_USER, status: 'approved' }], error: null },
      { data: [{ id: CAPTAIN_REQ }], error: null },
      { data: [{ id: MATE_REQ }], error: null },
    ]);
    const { loadRegistrationDecision, rejectRegistrationCore } = await import('./registrationDecisionCore');
    const loaded = await loadRegistrationDecision(server(true), CAPTAIN_REQ);
    if (!loaded.ok) throw new Error('load failed');

    expect(await rejectRegistrationCore(loaded.ctx, '')).toMatchObject({
      ok: true,
      outcome: 'rejected',
      teamName: 'Bogeybros',
    });
    const updates = adminMock.__fromCalls.filter((c) => c.method === 'update');
    expect(updates).toHaveLength(2);
    expect(notifyMock).toHaveBeenCalledTimes(2);
  });

  it('a reason over the limit → reason_too_long', async () => {
    adminMock = buildSupabaseMock([soloRequest(), game()]);
    const loaded = await load();
    if (!loaded.ok) throw new Error('load failed');
    const { rejectRegistrationCore } = await import('./registrationDecisionCore');
    expect(await rejectRegistrationCore(loaded.ctx, 'x'.repeat(201))).toMatchObject({
      ok: false,
      reason: 'reason_too_long',
    });
  });
});

/**
 * #2440: the organiser without the admin role answers requests to their own
 * game, from the signup page and from the inbox — the same core, the same
 * writes, with the organiser as the one who decided.
 */
describe('the organiser (not admin) answers on their own game', () => {
  it('approves a captain: the whole team goes in, decided by the organiser', async () => {
    adminMock = buildSupabaseMock([
      captainRequest,
      game('scheduled', ORGANISER_ID),
      { data: [{ id: MATE_REQ, user_id: MATE_USER, status: 'pending' }], error: null },
      { data: [], error: null },
      { data: [{ id: CAPTAIN_REQ }, { id: MATE_REQ }], error: null },
      { data: [{ user_id: CAPTAIN_USER }, { user_id: MATE_USER }], error: null },
      { data: [], error: null },
    ]);
    const { loadRegistrationDecision, approveRegistrationCore } = await import('./registrationDecisionCore');
    const loaded = await loadRegistrationDecision(server(false, ORGANISER_ID), CAPTAIN_REQ);
    if (!loaded.ok) throw new Error('load failed');

    expect(await approveRegistrationCore(loaded.ctx)).toMatchObject({
      ok: true,
      outcome: 'approved',
      teamName: 'Bogeybros',
    });
    const update = adminMock.__fromCalls.find((c) => c.method === 'update');
    expect(update?.args[0]).toMatchObject({ status: 'approved', decided_by_user_id: ORGANISER_ID });
    const notified = notifyMock.mock.calls.map((c) => (c[0] as { userId: string }).userId);
    expect(notified.sort()).toEqual([CAPTAIN_USER, MATE_USER].sort());
  });

  it('rejects a solo request, decided by the organiser', async () => {
    adminMock = buildSupabaseMock([
      soloRequest(),
      game('scheduled', ORGANISER_ID),
      { data: [{ id: SOLO_REQ }], error: null },
    ]);
    const { loadRegistrationDecision, rejectRegistrationCore } = await import('./registrationDecisionCore');
    const loaded = await loadRegistrationDecision(server(false, ORGANISER_ID), SOLO_REQ);
    if (!loaded.ok) throw new Error('load failed');

    expect(await rejectRegistrationCore(loaded.ctx, '')).toMatchObject({ ok: true, outcome: 'rejected' });
    const update = adminMock.__fromCalls.find((c) => c.method === 'update');
    expect(update?.args[0]).toMatchObject({ status: 'rejected', decided_by_user_id: ORGANISER_ID });
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({ userId: SOLO_USER, kind: 'registration_rejected' }),
    );
  });
});

/**
 * #2440: a captain's decision takes only the team rows in the captain's own
 * game. The database guard on `team_request_id` (0280) lets the service role
 * pass, so the cascade read carries the game filter itself.
 */
describe('the team cascade stays inside the captain\'s game', () => {
  /** The filters on the cascade read (the select that filters on team_request_id). */
  function cascadeFilters() {
    const calls = adminMock.__fromCalls;
    const at = calls.findIndex((c) => c.method === 'eq' && c.args[0] === 'team_request_id');
    expect(at).toBeGreaterThan(-1);
    const start = calls.slice(0, at).map((c) => c.method).lastIndexOf('select');
    const end = calls.findIndex((c, i) => i > at && c.method === 'returns');
    return calls
      .slice(start, end + 1)
      .filter((c) => c.method === 'eq' || c.method === 'in')
      .map((c) => c.args);
  }

  it('approve: the cascade reads only rows in the captain\'s game', async () => {
    adminMock = buildSupabaseMock([
      captainRequest,
      game(),
      { data: [], error: null },
      { data: [], error: null },
      { data: [{ id: CAPTAIN_REQ }], error: null },
      { data: [{ user_id: CAPTAIN_USER }], error: null },
      { data: [], error: null },
    ]);
    const { loadRegistrationDecision, approveRegistrationCore } = await import('./registrationDecisionCore');
    const loaded = await loadRegistrationDecision(server(true), CAPTAIN_REQ);
    if (!loaded.ok) throw new Error('load failed');
    await approveRegistrationCore(loaded.ctx);

    expect(cascadeFilters()).toContainEqual(['game_id', GAME_ID]);
  });

  it('reject: the cascade reads only rows in the captain\'s game', async () => {
    adminMock = buildSupabaseMock([
      captainRequest,
      game(),
      { data: [], error: null },
      { data: [{ id: CAPTAIN_REQ }], error: null },
    ]);
    const { loadRegistrationDecision, rejectRegistrationCore } = await import('./registrationDecisionCore');
    const loaded = await loadRegistrationDecision(server(true), CAPTAIN_REQ);
    if (!loaded.ok) throw new Error('load failed');
    await rejectRegistrationCore(loaded.ctx, '');

    expect(cascadeFilters()).toContainEqual(['game_id', GAME_ID]);
  });
});

/**
 * #2263 follow-up (trap 5, atomic-or-compensated): the status update commits
 * before the roster writes. When a later step fails, the rows this attempt
 * decided go back to 'pending' (and rows it inserted are removed), so a retry
 * works instead of finding the request «already decided» with nobody on the
 * roster and no varsel sent.
 */
describe('compensation when a later step fails', () => {
  const ERR = { message: 'AbortError' };

  it('approve: the game_players upsert fails → the request is pending again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    adminMock = buildSupabaseMock([
      soloRequest(),
      game(),
      { data: [{ id: SOLO_REQ }], error: null },
      { data: null, error: ERR },
      { data: [{ id: SOLO_REQ }], error: null },
    ]);
    const loaded = await load();
    if (!loaded.ok) throw new Error('load failed');
    const { approveRegistrationCore } = await import('./registrationDecisionCore');

    expect(await approveRegistrationCore(loaded.ctx)).toMatchObject({ ok: false, reason: 'db_players' });
    const updates = adminMock.__fromCalls.filter((c) => c.method === 'update');
    expect(updates).toHaveLength(2);
    expect(updates[1]!.args[0]).toEqual({ status: 'pending', decided_at: null, decided_by_user_id: null });
    const revertFilters = adminMock.__fromCalls.slice(adminMock.__fromCalls.indexOf(updates[1]!));
    expect(revertFilters).toContainEqual(expect.objectContaining({ method: 'in', args: ['id', [SOLO_REQ]] }));
    expect(revertFilters).toContainEqual(expect.objectContaining({ method: 'eq', args: ['status', 'approved'] }));
    expect(notifyMock).not.toHaveBeenCalled();
  });

  const expired = { userId: SOLO_USER, kind: 'registration_expired', payload: { game_id: GAME_ID, game_name: 'Onsdagsgolfen' } };
  it.each([
    ['closed as at the start, and the player is told', [{ id: SOLO_REQ }], [[expired]], false],
    ['the notification fails: the same answer', [{ id: SOLO_REQ }], [[expired]], true],
    ['somebody else closed it meanwhile: no notification', [], [], false],
  ])('approve: the minicup started meanwhile → %s, never pending again (#3199)', async (_what, closed, told, fails) => {
    if (fails) notifyMock.mockRejectedValueOnce(new Error('connection reset'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    adminMock = buildSupabaseMock([
      soloRequest(),
      game(),
      { data: [{ id: SOLO_REQ }], error: null },
      { data: null, error: { message: 'mini_cup_roster_locked' } },
      { data: closed, error: null },
    ]);
    const loaded = await load();
    if (!loaded.ok) throw new Error('load failed');
    const { approveRegistrationCore } = await import('./registrationDecisionCore');

    expect(await approveRegistrationCore(loaded.ctx)).toMatchObject({ ok: false, reason: 'game_locked' });
    const updates = adminMock.__fromCalls.filter((c) => c.method === 'update');
    expect(updates[1]!.args[0]).toEqual({ status: 'rejected', decided_at: expect.any(String), decided_by_user_id: null });
    expect(notifyMock.mock.calls).toEqual(told);
  });

  it('approve: the player is in another ball of the knockout → its own reason, and the request waits as before (#3192)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    adminMock = buildSupabaseMock([
      soloRequest(),
      game(),
      { data: [{ id: SOLO_REQ }], error: null },
      { data: null, error: { code: 'P0001', message: 'knockout_player_twice' } },
      { data: [{ id: SOLO_REQ }], error: null },
    ]);
    const loaded = await load();
    if (!loaded.ok) throw new Error('load failed');
    const { approveRegistrationCore } = await import('./registrationDecisionCore');

    expect(await approveRegistrationCore(loaded.ctx)).toMatchObject({ ok: false, reason: 'knockout_player_twice' });
    const updates = adminMock.__fromCalls.filter((c) => c.method === 'update');
    expect(updates[1]!.args[0]).toMatchObject({ status: 'pending', decided_by_user_id: null });
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('approve a captain: the team-number update fails → inserted players removed, requests pending again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    adminMock = buildSupabaseMock([
      captainRequest,
      game(),
      { data: [{ id: MATE_REQ, user_id: MATE_USER, status: 'pending' }], error: null },
      { data: [], error: null },
      { data: [{ id: CAPTAIN_REQ }, { id: MATE_REQ }], error: null },
      { data: [{ user_id: CAPTAIN_USER }, { user_id: MATE_USER }], error: null },
      { data: null, error: ERR },
      { data: [{ user_id: CAPTAIN_USER }, { user_id: MATE_USER }], error: null },
      { data: [{ id: CAPTAIN_REQ }, { id: MATE_REQ }], error: null },
    ]);
    const { loadRegistrationDecision, approveRegistrationCore } = await import('./registrationDecisionCore');
    const loaded = await loadRegistrationDecision(server(true), CAPTAIN_REQ);
    if (!loaded.ok) throw new Error('load failed');

    expect(await approveRegistrationCore(loaded.ctx)).toMatchObject({ ok: false, reason: 'db_players' });
    const calls = adminMock.__fromCalls;
    const del = calls.findIndex((c) => c.method === 'delete');
    expect(del).toBeGreaterThan(-1);
    expect(calls.slice(del)).toContainEqual(
      expect.objectContaining({ method: 'in', args: ['user_id', [CAPTAIN_USER, MATE_USER]] }),
    );
    const updates = calls.filter((c) => c.method === 'update');
    expect(updates.at(-1)!.args[0]).toEqual({ status: 'pending', decided_at: null, decided_by_user_id: null });
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('reject a captain: the teammates update fails → the requests are pending again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    adminMock = buildSupabaseMock([
      captainRequest,
      game(),
      { data: [{ id: MATE_REQ, user_id: MATE_USER, status: 'approved' }], error: null },
      { data: [{ id: CAPTAIN_REQ }], error: null },
      { data: null, error: ERR },
      { data: [{ id: CAPTAIN_REQ }], error: null },
    ]);
    const { loadRegistrationDecision, rejectRegistrationCore } = await import('./registrationDecisionCore');
    const loaded = await loadRegistrationDecision(server(true), CAPTAIN_REQ);
    if (!loaded.ok) throw new Error('load failed');

    expect(await rejectRegistrationCore(loaded.ctx, '')).toMatchObject({ ok: false, reason: 'db_update' });
    const updates = adminMock.__fromCalls.filter((c) => c.method === 'update');
    expect(updates).toHaveLength(3);
    expect(updates[2]!.args[0]).toEqual({
      status: 'pending',
      decided_at: null,
      decided_by_user_id: null,
      rejection_reason: null,
    });
    expect(notifyMock).not.toHaveBeenCalled();
  });
});
