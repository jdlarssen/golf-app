// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';
import { KAVALKADE_CUTOFF } from '@/lib/kavalkade/release';

/**
 * Type A (#3043 Del 4): the sweep's orchestration. Closed before the opening
 * and 48 hours after it, the year it sends for, and what the answer says.
 *
 * Not re-asserted here: who gets the varsel, once per player, the count of
 * rows that did not land and the mail (`kavalkadeOpenNotice.test.ts`), the
 * window's edges (`lib/kavalkade/release.test.ts`), and the cron gate's
 * refusals (`lib/cron/auth.test.ts`). The gate and the window are NOT mocked,
 * so the wiring is proven.
 */

const fake = createAdminClientMock({
  respond: (op) => {
    throw new Error(`unexpected query: ${op.kind} ${op.table}`);
  },
});

vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));
const runMock = vi.fn(async (..._args: unknown[]) => ({ sent: 2, skipped: 0, mailed: 1, failed: 0 }));
vi.mock('@/lib/notifications/kavalkadeOpenNotice', () => ({
  runKavalkadeOpenNotices: (...args: unknown[]) => runMock(...args),
}));

import { NextRequest } from 'next/server';
import { POST } from './route';

function cronRequest(headers: Record<string, string> = { authorization: 'Bearer test-secret' }) {
  return new NextRequest('http://localhost/api/cron/kavalkade-open', { method: 'POST', headers });
}

const HOUR = 60 * 60 * 1000;
/** 24 December 2026, 09:00 Oslo: the first run of the job. */
const FIRST_RUN = new Date(KAVALKADE_CUTOFF.getTime() + 9 * HOUR);
const NOTHING = { ok: true, due: false, sent: 0, skipped: 0, mailed: 0, failed: 0 };

beforeEach(() => {
  vi.clearAllMocks();
  fake.reset();
  process.env.CRON_SECRET = 'test-secret';
  delete process.env.KAVALKADE_OPEN_AT;
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.useFakeTimers();
  vi.setSystemTime(FIRST_RUN);
});

afterEach(() => {
  vi.useRealTimers();
  delete process.env.CRON_SECRET;
});

describe('POST /api/cron/kavalkade-open', () => {
  it('wrong Authorization: 401 before anything is read or sent', async () => {
    const res = await POST(cronRequest({ authorization: 'Bearer wrong' }));
    expect(res.status).toBe(401);
    expect(runMock).not.toHaveBeenCalled();
  });

  it('on the morning it opens: sends for the Kavalkade year, answers and logs the counts', async () => {
    const res = await POST(cronRequest());
    await expect(res.json()).resolves.toEqual({ ok: true, due: true, sent: 2, skipped: 0, mailed: 1, failed: 0 });
    expect(runMock).toHaveBeenCalledWith(fake.client, 2026);
    expect(console.info).toHaveBeenCalledWith('[kavalkadeOpen] run done', {
      sent: 2,
      skipped: 0,
      mailed: 1,
      failed: 0,
    });
  });

  it('before the opening nothing is sent', async () => {
    vi.setSystemTime(new Date(KAVALKADE_CUTOFF.getTime() - 1));
    const res = await POST(cronRequest());
    await expect(res.json()).resolves.toEqual(NOTHING);
    expect(runMock).not.toHaveBeenCalled();
  });

  // The job still fires on 24 December 2027.
  it('48 hours after the opening, and a year later, nothing is sent', async () => {
    vi.setSystemTime(new Date(KAVALKADE_CUTOFF.getTime() + 48 * HOUR));
    await expect((await POST(cronRequest())).json()).resolves.toEqual(NOTHING);
    vi.setSystemTime(new Date(FIRST_RUN.getTime() + 365 * 24 * HOUR));
    await expect((await POST(cronRequest())).json()).resolves.toEqual(NOTHING);
    expect(runMock).not.toHaveBeenCalled();
  });

  it('a run that throws answers 500, so the next run starts over', async () => {
    runMock.mockRejectedValueOnce(new Error('players: connection reset'));
    const res = await POST(cronRequest());
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ ok: false, error: 'kavalkade open run failed' });
  });
});
