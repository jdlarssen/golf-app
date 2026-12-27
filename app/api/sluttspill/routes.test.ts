// @vitest-environment node
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeKnockoutDb } from '@/lib/knockout/testing/fakeKnockoutDb';

// The door in front of the knockout (#3199): who is asking, what they sent, and
// which answer each refusal gives. The rules have their own suites in lib/knockout.

const ME = '11111111-1111-4111-8111-111111111111';
const BOSS = '22222222-2222-4222-8222-222222222222';
const K = '33333333-3333-4333-8333-333333333333';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const db = createFakeKnockoutDb({ tokens: { me: ME, boss: BOSS } });
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db.client }));
const canView = vi.fn();
vi.mock('@/lib/api/appAuth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/appAuth')>()),
  callerScopedClient: () => callerClient.value,
}));
const callerClient = vi.hoisted(() => ({ value: null as unknown }));
const cores = vi.hoisted(() => ({
  createKnockout: vi.fn(),
  setUpRound2: vi.fn(),
  awardMatch: vi.fn(),
  readKnockout: vi.fn(),
  readMyKnockouts: vi.fn(),
}));
vi.mock('@/lib/knockout/createKnockout', () => ({ createKnockout: cores.createKnockout }));
vi.mock('@/lib/knockout/setUpRound2', () => ({ setUpRound2: cores.setUpRound2 }));
vi.mock('@/lib/knockout/awardMatch', () => ({ awardMatch: cores.awardMatch }));
vi.mock('@/lib/knockout/readKnockout', () => ({ readKnockout: cores.readKnockout }));
vi.mock('@/lib/knockout/readMyKnockouts', () => ({ readMyKnockouts: cores.readMyKnockouts }));
vi.mock('@/lib/knockout/allowedSizes', () => ({ allowedKnockoutSizes: () => [8] }));

import * as collection from './route';
import * as one from './[id]/route';
import * as nextRound from './[id]/next-round/route';
import * as award from './[id]/award/route';

const plan = {
  balls: [[1, 2, 3, 4].map(id), [5, 6, 7, 8].map(id)],
  courseId: id(50), teeBoxId: id(51), firstTeeOffAt: '2099-05-01T08:00:00.000Z', intervalMinutes: 10, timezone: 'Europe/Oslo',
};
const knockout = { ...plan, id: K, name: 'Vårcupen', tie: 'last_hole_won', draw: 'random', round2For: 'all', allowancePct: 100, eveningReminder: true };
const choice = { gameId: id(60), matchId: 'final', winnerUserId: id(1), shownWinnerUserId: null };

const request = (token: string | null, body?: unknown) =>
  new NextRequest('http://localhost/api/sluttspill', {
    method: body === undefined ? 'GET' : 'POST',
    headers: token ? { authorization: `Bearer ${token}` } : {},
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const ctx = (knockoutId = K) => ({ params: Promise.resolve({ id: knockoutId }) });
const answer = async (response: Response) => [response.status, await response.json()];

const CALLER = { rpc: (name: string, args: unknown) => canView(name, args) };

const ROUTES = {
  list: (token: string | null) => collection.GET(request(token)),
  create: (token: string | null, body: unknown = knockout) => collection.POST(request(token, body)),
  read: (token: string | null, _body?: unknown, knockoutId?: string) => one.GET(request(token), ctx(knockoutId)),
  nextRound: (token: string | null, body: unknown = plan, knockoutId?: string) => nextRound.POST(request(token, body), ctx(knockoutId)),
  award: (token: string | null, body: unknown = choice, knockoutId?: string) => award.POST(request(token, body), ctx(knockoutId)),
};

beforeEach(() => {
  vi.clearAllMocks();
  db.reset();
  db.rows('users').push({ id: ME, is_admin: false }, { id: BOSS, is_admin: true });
  canView.mockResolvedValue({ data: true, error: null });
  callerClient.value = CALLER;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('every route', () => {
  it.each(Object.entries(ROUTES))('%s: nobody without a login, and nothing is asked for', async (_name, call) => {
    expect(await answer(await call(null))).toEqual([401, { error: 'unauthorized' }]);
    for (const core of Object.values(cores)) expect(core).not.toHaveBeenCalled();
  });

  it.each([
    ['list', ROUTES.list, cores.readMyKnockouts, 'load_failed'],
    ['create', ROUTES.create, cores.createKnockout, 'save_failed'],
    ['read', ROUTES.read, cores.readKnockout, 'load_failed'],
    ['nextRound', ROUTES.nextRound, cores.setUpRound2, 'save_failed'],
    ['award', ROUTES.award, cores.awardMatch, 'save_failed'],
  ] as const)('%s: an error inside is one fixed word', async (_name, call, core, word) => {
    core.mockRejectedValue(new Error('relation "knockouts" does not exist'));
    expect(await answer(await call('me'))).toEqual([500, { error: word }]);
  });

  it.each(['create', 'nextRound', 'award'] as const)('%s: whether the caller is an admin cannot be read, so nothing is done', async (name) => {
    db.failNext('select users');
    expect(await answer(await ROUTES[name]('me'))).toEqual([500, { error: 'save_failed' }]);
    for (const core of Object.values(cores)) expect(core).not.toHaveBeenCalled();
  });

  it.each(['create', 'read', 'nextRound'] as const)('%s: nobody can ask with the caller’s own login, so nothing is done', async (name) => {
    callerClient.value = null;
    expect((await ROUTES[name]('me')).status).toBe(500);
    for (const core of Object.values(cores)) expect(core).not.toHaveBeenCalled();
  });

  it.each(['read', 'nextRound', 'award'] as const)('%s: an id that is not one', async (name) => {
    expect(await answer(await ROUTES[name]('me', undefined, 'x'))).toEqual([404, { error: 'not_found' }]);
  });

  it.each(['create', 'nextRound', 'award'] as const)('%s: a body the app never sends', async (name) => {
    expect(await answer(await ROUTES[name]('me', { nothing: 1 }))).toEqual([400, { error: 'invalid_request' }]);
  });
});

describe('the list', () => {
  it('my knockouts, and the sizes the server allows', async () => {
    cores.readMyKnockouts.mockResolvedValue([{ id: K }]);
    expect(await answer(await ROUTES.list('me'))).toEqual([200, { knockouts: [{ id: K }], sizes: [8] }]);
    expect(cores.readMyKnockouts).toHaveBeenCalledWith(ME);
  });
});

describe('one knockout', () => {
  it('for those who may see it, asked with their own login', async () => {
    cores.readKnockout.mockResolvedValue({ id: K, createdBy: ME });
    expect(await answer(await ROUTES.read('me'))).toEqual([200, { knockout: { id: K, createdBy: ME }, canManage: true }]);
    expect(canView).toHaveBeenCalledWith('can_view_knockout', { p_knockout_id: K });
    cores.readKnockout.mockResolvedValue({ id: K, createdBy: BOSS });
    expect(await answer(await ROUTES.read('me'))).toMatchObject([200, { canManage: false }]);
    cores.readKnockout.mockResolvedValue({ id: K, createdBy: ME });
    expect(await answer(await ROUTES.read('boss'))).toMatchObject([200, { canManage: true }]);
  });

  it('the answer is the same for one that does not exist and one they may not see', async () => {
    canView.mockResolvedValue({ data: false, error: null });
    expect(await answer(await ROUTES.read('me'))).toEqual([404, { error: 'not_found' }]);
    expect(cores.readKnockout).not.toHaveBeenCalled();
    canView.mockResolvedValue({ data: true, error: null });
    cores.readKnockout.mockResolvedValue(null);
    expect(await answer(await ROUTES.read('me'))).toEqual([404, { error: 'not_found' }]);
  });

  it('the question fails: an error, never «not found»', async () => {
    canView.mockResolvedValue({ data: null, error: { message: 'down' } });
    expect(await answer(await ROUTES.read('me'))).toEqual([500, { error: 'load_failed' }]);
  });
});

describe('writing', () => {
  it('the caller comes from the login and never from the body', async () => {
    cores.createKnockout.mockResolvedValue({ ok: true, id: K });
    expect(await answer(await ROUTES.create('me', { ...knockout, actorId: BOSS, isAdmin: true }))).toEqual([200, { id: K }]);
    expect(cores.createKnockout).toHaveBeenCalledWith({ actorId: ME, isAdmin: false, caller: CALLER, allowedSizes: [8], request: { ...knockout, size: 8 } });

    cores.setUpRound2.mockResolvedValue({ ok: true, guestOnlyBalls: [2] });
    expect(await answer(await ROUTES.nextRound('boss'))).toEqual([200, { guestOnlyBalls: [2] }]);
    expect(cores.setUpRound2).toHaveBeenCalledWith({ actorId: BOSS, isAdmin: true, caller: CALLER, knockoutId: K, plan });

    cores.awardMatch.mockResolvedValue({ ok: true, resultUpdated: false });
    expect(await answer(await ROUTES.award('me'))).toEqual([200, { resultUpdated: false }]);
    expect(cores.awardMatch).toHaveBeenCalledWith({ actorId: ME, isAdmin: false, knockoutId: K, ...choice });
  });

  it('the ids in a choice are written the same way', async () => {
    cores.awardMatch.mockResolvedValue({ ok: true, resultUpdated: true });
    const mixed = 'abcdef00-0000-4000-8000-000000000001';
    const upper = mixed.toUpperCase();
    await ROUTES.award('me', { gameId: upper, matchId: 'sf1', winnerUserId: upper, shownWinnerUserId: upper });
    expect(cores.awardMatch).toHaveBeenCalledWith(expect.objectContaining({ gameId: mixed, winnerUserId: mixed, shownWinnerUserId: mixed }));
  });

  it.each([
    ['no word about what was shown', { shownWinnerUserId: undefined }],
    ['a winner that is not an id', { winnerUserId: 'anna' }],
    ['a match that is not text', { matchId: 1 }],
  ])('a choice with %s is not taken', async (_name, wrong) => {
    expect(await answer(await ROUTES.award('me', { ...choice, ...wrong }))).toEqual([400, { error: 'invalid_request' }]);
  });

  it.each([
    ['not_organiser', 403],
    ['not_found', 404],
    ['changed', 409],
    ['write_failed', 500],
  ])('%s is answered with %i', async (reason, status) => {
    cores.setUpRound2.mockResolvedValue({ ok: false, reason });
    expect(await answer(await ROUTES.nextRound('me'))).toEqual([status, { error: reason }]);
  });

  it('a refusal says which players and which balls', async () => {
    cores.createKnockout.mockResolvedValue({ ok: false, reason: 'player_not_allowed', userIds: [id(3)] });
    expect(await answer(await ROUTES.create('me'))).toEqual([409, { error: 'player_not_allowed', userIds: [id(3)] }]);
    cores.setUpRound2.mockResolvedValue({ ok: false, reason: 'round1_not_done', balls: [2] });
    expect(await answer(await ROUTES.nextRound('me'))).toEqual([409, { error: 'round1_not_done', balls: [2] }]);
  });
});
