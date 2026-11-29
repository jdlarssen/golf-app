// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Type A (#3030): `POST /api/reports` with `targetGameShortId` answers by what
 * the lookup of the round says: the round exists (200), it does not (400), the
 * read failed (500, `db_error`). A failed read used to look like «not found»
 * and answered 400. The lookup (`gameIdByShortId.test.ts`) and the core
 * (`submitReport.test.ts`) have their own suites; here stands the gate.
 */

const ME = '11111111-1111-4111-8111-111111111111';
const GAME = '22222222-2222-4222-8222-222222222222';

vi.mock('@/lib/api/appAuth', () => ({
  authenticatedUserId: async () => ME,
  callerScopedClient: () => ({}),
}));

const getGameIdByShortId = vi.fn();
vi.mock('@/lib/moderation/gameIdByShortId', () => ({
  getGameIdByShortId: (...args: unknown[]) => getGameIdByShortId(...args),
}));

const submitReportCore = vi.fn();
vi.mock('@/lib/moderation/submitReport', () => ({
  submitReportCore: (...args: unknown[]) => submitReportCore(...args),
}));

import { NextRequest } from 'next/server';
import { POST } from './route';

const post = (payload: unknown) =>
  POST(
    new NextRequest('http://localhost/api/reports', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer token-meg' },
      body: JSON.stringify(payload),
    }),
  );

const byLink = { targetGameShortId: 'abcd1234', reason: 'offensive' };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  submitReportCore.mockResolvedValue({ ok: true });
});

describe('POST /api/reports — the round behind a signup link', () => {
  it('finnes: 200, and the report is written against the round id', async () => {
    getGameIdByShortId.mockResolvedValue(GAME);

    const res = await post(byLink);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(getGameIdByShortId).toHaveBeenCalledWith('abcd1234');
    expect(submitReportCore).toHaveBeenCalledTimes(1);
    expect(submitReportCore.mock.calls[0][2]).toEqual({
      targetUserId: null,
      targetGameId: GAME,
      reason: 'offensive',
      note: null,
    });
  });

  it('finnes ikke: 400 invalid, and nothing is written', async () => {
    getGameIdByShortId.mockResolvedValue(null);

    const res = await post(byLink);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid' });
    expect(submitReportCore).not.toHaveBeenCalled();
  });

  it('databasefeil: 500 db_error, never taken for «not found», and nothing is written', async () => {
    getGameIdByShortId.mockRejectedValue(new Error('getGameIdByShortId: connection reset'));

    const res = await post(byLink);

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'db_error' });
    expect(submitReportCore).not.toHaveBeenCalled();
  });
});
