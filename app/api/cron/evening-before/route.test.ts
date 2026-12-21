// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createAdminClientMock,
  type QueryOp,
  type QueryResponse,
} from '@/lib/supabase/testing/adminClientMock';

/**
 * Type A (#2483, #2450): the evening sweep's orchestration: closed before
 * 18:00 Oslo, the players' pass closed before 20:00, the candidate filter each
 * pass gives the database, the caps, and what one round's outcome does to the
 * others.
 *
 * Not re-asserted here: when a varsel is due
 * (`lib/games/eveningBeforeRules.test.ts`), the claim and the send per round
 * (`lib/notifications/eveningStatusNotice.test.ts`,
 * `lib/notifications/playerEveningReminder.test.ts`), and the cron gate's
 * refusals (`lib/cron/auth.test.ts`). The gate is NOT mocked, so the wiring is
 * proven.
 */

let pending: { data?: unknown; error?: { message: string } | null };
let pendingPlayers: { data?: unknown; error?: { message: string } | null };

// The players' pass is the second read of games; it is told apart by its
// switch filter.
function respond(op: QueryOp): QueryResponse {
  if (op.table === 'games') {
    return op.filters.some((f) => f.column === 'evening_reminder') ? pendingPlayers : pending;
  }
  throw new Error(`unexpected query: ${op.kind} ${op.table}`);
}

const fake = createAdminClientMock({ respond: (op) => respond(op) });

vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));
const runMock = vi.fn(async (..._args: unknown[]) => ({ notified: true }));
vi.mock('@/lib/notifications/eveningStatusNotice', () => ({
  runEveningNoticeForGame: (...args: unknown[]) => runMock(...args),
}));
const playersMock = vi.fn(async (..._args: unknown[]) => ({ notified: 3 }));
vi.mock('@/lib/notifications/playerEveningReminder', () => ({
  runPlayerReminderForGame: (...args: unknown[]) => playersMock(...args),
}));

import { NextRequest } from 'next/server';
import { POST } from './route';

function cronRequest(headers: Record<string, string> = { authorization: 'Bearer test-secret' }) {
  return new NextRequest('http://localhost/api/cron/evening-before', { method: 'POST', headers });
}

function game(id: string) {
  return { id, name: `Runde ${id}`, created_by: 'arrangor' };
}

// Friday 20 November 2026: 19:00 Oslo is 18:00Z (winter).
const EVENING = new Date('2026-11-20T18:00:00.000Z');

beforeEach(() => {
  vi.clearAllMocks();
  fake.reset();
  process.env.CRON_SECRET = 'test-secret';
  pending = { data: [] };
  pendingPlayers = { data: [] };
  runMock.mockResolvedValue({ notified: true });
  playersMock.mockResolvedValue({ notified: 3 });
  vi.useFakeTimers();
  vi.setSystemTime(EVENING);
});

afterEach(() => {
  vi.useRealTimers();
  delete process.env.CRON_SECRET;
});

describe('POST /api/cron/evening-before — the gate', () => {
  it('wrong Authorization: 401 before anything is read', async () => {
    const res = await POST(cronRequest({ authorization: 'Bearer wrong' }));
    expect(res.status).toBe(401);
    expect(fake.ops).toEqual([]);
  });

  it('before 18:00 Oslo the sweep reads nothing', async () => {
    vi.setSystemTime(new Date('2026-11-20T16:59:00.000Z'));
    const res = await POST(cronRequest());
    await expect(res.json()).resolves.toEqual({
      ok: true,
      checked: 0,
      notified: 0,
      playersChecked: 0,
      reminded: 0,
      failed: [],
    });
    expect(fake.ops).toEqual([]);
  });
});

describe('POST /api/cron/evening-before — the candidates', () => {
  it('asks for the rounds the rule can say yes to tonight, capped', async () => {
    await POST(cronRequest());

    const [read, ...extra] = fake.ops;
    expect(extra).toEqual([]);
    expect(read.table).toBe('games');
    // The same predicates as 0242's EXISTS gate and `isEveningNoticeDue`.
    expect(read.filters).toEqual([
      { op: 'eq', column: 'status', value: 'scheduled' },
      { op: 'is', column: 'tournament_id', value: null },
      { op: 'is', column: 'source_game_id', value: null },
      { op: 'is', column: 'league_round_id', value: null },
      { op: 'not', column: 'created_by', value: null },
      { op: 'is', column: 'organizer_evening_notice_sent_at', value: null },
      { op: 'gt', column: 'scheduled_tee_off_at', value: '2026-11-20T18:00:00.000Z' },
      { op: 'lt', column: 'scheduled_tee_off_at', value: '2026-11-22T18:00:00.000Z' },
      { op: 'lt', column: 'created_at', value: '2026-11-20T17:00:00.000Z' },
    ]);
    expect(read.range).toEqual([0, 49]);
  });

  it('runs exactly the rounds the database gave, at one `now`, and counts the varsler', async () => {
    pending = { data: [game('a'), game('b'), game('c')] };
    runMock.mockResolvedValueOnce({ notified: true });
    runMock.mockResolvedValueOnce({ notified: false });

    const res = await POST(cronRequest());

    expect(runMock.mock.calls.map((c) => (c[1] as { id: string }).id)).toEqual(['a', 'b', 'c']);
    expect(new Set(runMock.mock.calls.map((c) => c[2]))).toEqual(new Set([EVENING.getTime()]));
    await expect(res.json()).resolves.toEqual({
      ok: true,
      checked: 3,
      notified: 2,
      playersChecked: 0,
      reminded: 0,
      failed: [],
    });
  });

  it('one round that throws does not stop the others', async () => {
    pending = { data: [game('a'), game('b')] };
    runMock.mockRejectedValueOnce(new Error('connection reset'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await POST(cronRequest());

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      ok: true,
      checked: 2,
      notified: 1,
      playersChecked: 0,
      reminded: 0,
      failed: [{ id: 'a', error: 'connection reset' }],
    });
    errorSpy.mockRestore();
  });

  it('the candidate query fails: 500, no round is run', async () => {
    pending = { error: { message: 'boom' } };
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await POST(cronRequest());

    expect(res.status).toBe(500);
    expect(runMock).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});

// Friday 20 November 2026: 21:00 Oslo is 20:00Z (winter).
const LATER = new Date('2026-11-20T20:00:00.000Z');

describe('POST /api/cron/evening-before — the players\' pass (#2450)', () => {
  it('at 19:00 Oslo only the organiser\'s candidates are read', async () => {
    await POST(cronRequest());
    expect(fake.ops).toHaveLength(1);
    expect(playersMock).not.toHaveBeenCalled();
  });

  it('from 20:00 Oslo it asks for the rounds the players\' rule can say yes to, capped, after the organiser\'s', async () => {
    vi.setSystemTime(LATER);
    await POST(cronRequest());

    const [organiser, read, ...extra] = fake.ops;
    expect(extra).toEqual([]);
    expect(organiser.filters.some((f) => f.column === 'organizer_evening_notice_sent_at')).toBe(true);
    expect(read.table).toBe('games');
    // The same predicates as 0272's EXISTS gate and `isPlayerReminderDue`;
    // the tee-off is tomorrow's Oslo date with two hours on each side.
    expect(read.filters).toEqual([
      { op: 'eq', column: 'status', value: 'scheduled' },
      { op: 'eq', column: 'evening_reminder', value: true },
      { op: 'is', column: 'tournament_id', value: null },
      { op: 'is', column: 'source_game_id', value: null },
      { op: 'is', column: 'league_round_id', value: null },
      { op: 'is', column: 'player_evening_reminder_sent_at', value: null },
      { op: 'gt', column: 'scheduled_tee_off_at', value: '2026-11-20T21:00:00.000Z' },
      { op: 'lt', column: 'scheduled_tee_off_at', value: '2026-11-22T01:00:00.000Z' },
    ]);
    expect(read.range).toEqual([0, 19]);
  });

  it('runs exactly the rounds the database gave, at one `now`, and counts the players reminded', async () => {
    vi.setSystemTime(LATER);
    pendingPlayers = { data: [game('a'), game('b'), game('c')] };
    playersMock.mockResolvedValueOnce({ notified: 3 });
    playersMock.mockResolvedValueOnce({ notified: 0 });
    playersMock.mockResolvedValueOnce({ notified: 7 });

    const res = await POST(cronRequest());

    expect(playersMock.mock.calls.map((c) => (c[1] as { id: string }).id)).toEqual(['a', 'b', 'c']);
    expect(new Set(playersMock.mock.calls.map((c) => c[2]))).toEqual(new Set([LATER.getTime()]));
    await expect(res.json()).resolves.toEqual({
      ok: true,
      checked: 0,
      notified: 0,
      playersChecked: 3,
      reminded: 10,
      failed: [],
    });
  });

  it('starts no new round after 30 seconds; the rest waits for the next run', async () => {
    vi.setSystemTime(LATER);
    pendingPlayers = { data: [game('a'), game('b'), game('c')] };
    playersMock.mockImplementationOnce(async () => {
      vi.setSystemTime(LATER.getTime() + 31_000);
      return { notified: 150 };
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const res = await POST(cronRequest());

    expect(playersMock.mock.calls.map((c) => (c[1] as { id: string }).id)).toEqual(['a']);
    await expect(res.json()).resolves.toMatchObject({ playersChecked: 1, reminded: 150, failed: [] });
    warnSpy.mockRestore();
  });

  it('one round that throws does not stop the others', async () => {
    vi.setSystemTime(LATER);
    pendingPlayers = { data: [game('a'), game('b')] };
    playersMock.mockRejectedValueOnce(new Error('connection reset'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await POST(cronRequest());

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      playersChecked: 2,
      reminded: 3,
      failed: [{ id: 'a', error: 'connection reset' }],
    });
    errorSpy.mockRestore();
  });

  it('the players\' candidate query fails: 500 after the organiser\'s pass ran, no player round is run', async () => {
    vi.setSystemTime(LATER);
    pending = { data: [game('o')] };
    pendingPlayers = { error: { message: 'boom' } };
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await POST(cronRequest());

    expect(res.status).toBe(500);
    expect(runMock).toHaveBeenCalledTimes(1);
    expect(playersMock).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});
