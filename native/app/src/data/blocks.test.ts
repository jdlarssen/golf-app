// native/app/src/data/blocks.test.ts
// #3019, type A: blokkeringens skrivinger og lista.
//  - Blokker: raden er deg → personen, lest tilbake. Finnes den alt, er det lagret.
//  - Opphev: null rader er `not_found`, aldri en stille suksess (felle 2).
//  - Uten nett svarer begge straks, uten kall.
//  - Lista: bare gyldige rader, og en 500 er `load_failed`.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikkene heises over importene og må bruke require */
import { blockUser, fetchBlocks, unblockUser } from './blocks';
import { callWebRoute } from './webApi';

jest.mock('../supabase', () => require('../test/supabaseMock'));

const mockNetwork = { online: true };
jest.mock('./syncTriggers', () => ({ isDeviceOnline: () => mockNetwork.online }));
jest.mock('./webApi', () => ({ callWebRoute: jest.fn() }));

const { queryStub, routeFrom, stepArgs } =
  require('../test/supabaseMock') as typeof import('../test/supabaseMock');

const callMock = callWebRoute as jest.Mock;
const ME = 'me';
const THEM = 'them';

beforeEach(() => {
  jest.clearAllMocks();
  mockNetwork.online = true;
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('blockUser', () => {
  it('setter inn deg → personen og leser raden tilbake', async () => {
    const insert = queryStub({ data: [{ blocked_id: THEM }], error: null });
    routeFrom({ user_blocks: [insert] });

    await expect(blockUser(ME, THEM)).resolves.toEqual({ ok: true });
    expect(stepArgs(insert, 'insert')).toEqual([[{ blocker_id: ME, blocked_id: THEM }]]);
    expect(stepArgs(insert, 'select')).toEqual([['blocked_id']]);
  });

  it('en blokkering som finnes fra før, er lagret', async () => {
    routeFrom({ user_blocks: [queryStub({ data: null, error: { code: '23505', message: 'dup' } })] });

    await expect(blockUser(ME, THEM)).resolves.toEqual({ ok: true });
  });

  it('null rader tilbake er ikke lagret', async () => {
    routeFrom({ user_blocks: [queryStub({ data: [], error: null })] });

    await expect(blockUser(ME, THEM)).resolves.toEqual({ ok: false, reason: 'not_found' });
  });

  it('en databasefeil er db_error, aldri Postgres-teksten', async () => {
    routeFrom({ user_blocks: [queryStub({ data: null, error: { code: '42501', message: 'rls' } })] });

    await expect(blockUser(ME, THEM)).resolves.toEqual({ ok: false, reason: 'db_error' });
  });

  it('uten nett svarer den straks', async () => {
    mockNetwork.online = false;
    routeFrom({ user_blocks: [] });

    await expect(blockUser(ME, THEM)).resolves.toEqual({ ok: false, reason: 'offline' });
  });
});

describe('unblockUser', () => {
  it('sletter bare din rad for personen', async () => {
    const del = queryStub({ data: [{ blocked_id: THEM }], error: null });
    routeFrom({ user_blocks: [del] });

    await expect(unblockUser(ME, THEM)).resolves.toEqual({ ok: true });
    expect(stepArgs(del, 'eq')).toEqual([
      ['blocker_id', ME],
      ['blocked_id', THEM],
    ]);
  });

  it('null rader er not_found, ikke en stille suksess', async () => {
    routeFrom({ user_blocks: [queryStub({ data: [], error: null })] });

    await expect(unblockUser(ME, THEM)).resolves.toEqual({ ok: false, reason: 'not_found' });
  });

  it('en databasefeil er db_error', async () => {
    routeFrom({ user_blocks: [queryStub({ data: null, error: { message: 'nede' } })] });

    await expect(unblockUser(ME, THEM)).resolves.toEqual({ ok: false, reason: 'db_error' });
  });

  it('uten nett svarer den straks', async () => {
    mockNetwork.online = false;
    routeFrom({ user_blocks: [] });

    await expect(unblockUser(ME, THEM)).resolves.toEqual({ ok: false, reason: 'offline' });
  });
});

describe('fetchBlocks', () => {
  it('leser lista og hopper over rader med feil form', async () => {
    callMock.mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        blocks: [
          { userId: 'a', name: 'Kristian Holm', blockedAt: '2026-11-28T10:00:00Z' },
          { userId: 'b', name: null, blockedAt: '2026-11-03T10:00:00Z' },
          { userId: '', name: 'Uten id', blockedAt: '2026-11-03T10:00:00Z' },
          'tull',
        ],
      },
    });

    await expect(fetchBlocks()).resolves.toEqual({
      ok: true,
      blocks: [
        { userId: 'a', name: 'Kristian Holm', blockedAt: '2026-11-28T10:00:00Z' },
        { userId: 'b', name: null, blockedAt: '2026-11-03T10:00:00Z' },
      ],
    });
    expect(callMock).toHaveBeenCalledWith('/api/blocks', 'GET');
  });

  it.each([
    [{ ok: false, reason: 'offline' }, 'offline'],
    [{ ok: true, status: 401, body: {} }, 'unauthorized'],
    [{ ok: true, status: 500, body: { error: 'load_failed' } }, 'load_failed'],
    [{ ok: true, status: 200, body: {} }, 'load_failed'],
  ])('%j gir %s', async (call, reason) => {
    callMock.mockResolvedValue(call);

    await expect(fetchBlocks()).resolves.toEqual({ ok: false, reason });
  });
});
