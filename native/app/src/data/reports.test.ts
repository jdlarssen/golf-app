// native/app/src/data/reports.test.ts
// #3019, type A: hva appen sender til `POST /api/reports`, og hvordan svaret leses.
import { sendReport } from './reports';
import { callWebRoute } from './webApi';

jest.mock('./webApi', () => ({ callWebRoute: jest.fn() }));

const callMock = callWebRoute as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  callMock.mockResolvedValue({ ok: true, status: 200, body: { ok: true } });
});

describe('sendReport', () => {
  it.each([
    [{ kind: 'user', userId: 'u1' }, { targetUserId: 'u1' }],
    [{ kind: 'game', gameId: 'g1' }, { targetGameId: 'g1' }],
    [{ kind: 'game_link', shortId: 'ab12cd34' }, { targetGameShortId: 'ab12cd34' }],
  ] as const)('målet %j sendes som %j', async (target, body) => {
    await expect(sendReport({ target, reason: 'offensive', note: '' })).resolves.toEqual({ ok: true });
    expect(callMock).toHaveBeenCalledWith('/api/reports', 'POST', { ...body, reason: 'offensive' });
  });

  it('teksten trimmes, og bare mellomrom sendes som ingen tekst', async () => {
    await sendReport({ target: { kind: 'user', userId: 'u1' }, reason: 'other', note: '  stygt navn  ' });
    await sendReport({ target: { kind: 'user', userId: 'u1' }, reason: 'other', note: '   ' });

    expect(callMock.mock.calls[0][2]).toEqual({ targetUserId: 'u1', reason: 'other', note: 'stygt navn' });
    expect(callMock.mock.calls[1][2]).toEqual({ targetUserId: 'u1', reason: 'other' });
  });

  it.each([
    [{ ok: false, reason: 'offline' }, 'offline'],
    [{ ok: true, status: 400, body: { error: 'invalid' } }, 'invalid'],
    [{ ok: true, status: 401, body: {} }, 'unauthorized'],
    [{ ok: true, status: 429, body: { error: 'rate_limited' } }, 'rate_limited'],
    [{ ok: true, status: 500, body: { error: 'db_error' } }, 'db_error'],
  ])('%j gir %s', async (call, reason) => {
    callMock.mockResolvedValue(call);

    await expect(
      sendReport({ target: { kind: 'game', gameId: 'g1' }, reason: 'harassment', note: '' }),
    ).resolves.toEqual({ ok: false, reason });
  });
});
