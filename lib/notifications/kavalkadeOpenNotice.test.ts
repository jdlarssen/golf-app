// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  createAdminClientMock,
  type QueryOp,
  type QueryResponse,
} from '@/lib/supabase/testing/adminClientMock';

/**
 * Type A (#3043 Del 4): «Kavalkaden er klar». Who gets it, that it goes once
 * per player also over two runs, that a row which did not land is counted and
 * tried again, and who gets the mail.
 *
 * Not re-asserted here: when it is due (`isKavalkadeNoticeDue`,
 * `lib/kavalkade/release.test.ts`), the rule for «has a Kavalkade»
 * (`listKavalkadePlayerIds`, `lib/kavalkade/hasKavalkadeRound.test.ts`), the
 * text (`cardContent.test.ts`) and the mail itself
 * (`lib/mail/kavalkadeOpenNotification.test.ts`).
 *
 * The database is a small stateful fake: `notify` (mocked) writes into
 * `db.told`, and the next run reads it back, as the real table would.
 */

const YEAR = 2026;
const DEVICE_TABLES = ['push_subscriptions', 'apns_tokens', 'fcm_tokens'] as const;

type Account = { id: string; is_guest?: boolean; deleted_at?: string | null; email?: string | null; name?: string | null };

type Db = {
  /** user_id → the effective dates of their finished rounds in the read window. */
  rounds: Record<string, string[]>;
  accounts: Account[];
  /** Users who have the year's row. */
  told: Set<string>;
  /** Users with a device to push to. */
  devices: string[];
  roundsReadError: boolean;
};
let db: Db;

const inIds = (op: QueryOp, column: string) =>
  (op.filters.find((f) => f.op === 'in' && f.column === column)?.value ?? []) as string[];

function respond(op: QueryOp): QueryResponse {
  if (op.table === 'game_players') {
    if (db.roundsReadError) return { error: { message: 'connection reset' } };
    return {
      data: Object.entries(db.rounds).flatMap(([user_id, dates]) =>
        dates.map((at) => ({ user_id, games: { scheduled_tee_off_at: at, ended_at: at } })),
      ),
    };
  }
  if (op.table === 'users' && op.columns === 'id') {
    const ids = inIds(op, 'id');
    return {
      data: db.accounts
        .filter((a) => ids.includes(a.id) && !a.is_guest && !a.deleted_at)
        .map((a) => ({ id: a.id })),
    };
  }
  if (op.table === 'users') {
    const ids = inIds(op, 'id');
    return {
      data: db.accounts
        .filter((a) => ids.includes(a.id))
        .map((a) => ({ id: a.id, email: a.email ?? `${a.id}@example.test`, name: a.name ?? null, locale: 'no' })),
    };
  }
  if (op.table === 'notifications') {
    return { data: [...db.told].map((user_id, i) => ({ id: `n${i}`, user_id })) };
  }
  if ((DEVICE_TABLES as readonly string[]).includes(op.table)) {
    const ids = inIds(op, 'user_id');
    return { data: db.devices.filter((id) => ids.includes(id)).map((user_id) => ({ user_id })) };
  }
  throw new Error(`unexpected query: ${op.kind} ${op.table}`);
}

const fake = createAdminClientMock({ respond: (op) => respond(op) });

/** How `notify` answers per user; the default lands the row, the player away. */
type NotifyOutcome = 'landed' | 'here' | 'lost-race' | 'refused' | 'throws';
let outcome: Record<string, NotifyOutcome>;

const notifyMock = vi.fn(async ({ userId }: { userId: string; kind: string; payload: unknown }) => {
  const how = outcome[userId] ?? 'landed';
  if (how === 'throws') throw new Error('push exploded');
  if (how === 'refused') return { shouldAlsoSendMail: false, inserted: false };
  if (how === 'lost-race') {
    // Another run wrote the row a moment earlier; this insert met the index.
    db.told.add(userId);
    return { shouldAlsoSendMail: false, inserted: false };
  }
  db.told.add(userId);
  return { shouldAlsoSendMail: how === 'landed', inserted: true };
});
const mailMock = vi.fn(async (_params: unknown) => {});

vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));
vi.mock('./notify', () => ({ notify: (opts: never) => notifyMock(opts) }));
vi.mock('@/lib/mail/kavalkadeOpenNotification', () => ({
  sendKavalkadeOpenNotification: (params: unknown) => mailMock(params),
}));

import { KAVALKADE_MAIL_CAP, runKavalkadeOpenNotices } from './kavalkadeOpenNotice';

const run = () => runKavalkadeOpenNotices(fake.client as never, YEAR);
const notified = () => notifyMock.mock.calls.map(([opts]) => opts.userId);

beforeEach(() => {
  vi.clearAllMocks();
  fake.reset();
  outcome = {};
  vi.spyOn(console, 'error').mockImplementation(() => {});
  db = {
    rounds: {
      kari: ['2026-06-01T08:00:00Z', '2026-07-01T08:00:00Z'],
      ola: ['2026-08-01T08:00:00Z'],
    },
    accounts: [{ id: 'kari', name: 'Kari Nordmann' }, { id: 'ola' }, { id: 'per' }],
    told: new Set(),
    devices: [],
    roundsReadError: false,
  };
});

describe('runKavalkadeOpenNotices (#3043)', () => {
  it('tells each player with a round in the year once, with the year and nothing else', async () => {
    await expect(run()).resolves.toEqual({ sent: 2, skipped: 0, mailed: 2, failed: 0 });
    expect(notifyMock.mock.calls.map(([opts]) => opts)).toEqual([
      { userId: 'kari', kind: 'kavalkade_open', payload: { year: 2026 } },
      { userId: 'ola', kind: 'kavalkade_open', payload: { year: 2026 } },
    ]);
    // Who has the row is read for this kind and this year only.
    expect(fake.ops.find((op) => op.table === 'notifications')?.filters).toEqual([
      { op: 'eq', column: 'kind', value: 'kavalkade_open' },
      { op: 'eq', column: 'payload->>year', value: '2026' },
    ]);
  });

  // The owner, 01.12: «såfremt de har spilt en runde». Per has an account and no round.
  it('a player without a round in the year gets no varsel and no mail', async () => {
    await run();
    expect(notified()).not.toContain('per');
    expect(mailMock.mock.calls.map(([p]) => (p as { to: string }).to)).not.toContain('per@example.test');
  });

  it('a round in the year before, pulled in by the new-year slack, does not count', async () => {
    db.rounds = { kari: ['2025-12-28T09:00:00Z'], ola: ['2026-08-01T08:00:00Z'] };
    await run();
    expect(notified()).toEqual(['ola']);
  });

  it('guests and deleted accounts are left out before anything is sent', async () => {
    db.rounds.gjest = ['2026-05-01T08:00:00Z'];
    db.rounds.borte = ['2026-05-01T08:00:00Z'];
    db.accounts.push({ id: 'gjest', is_guest: true }, { id: 'borte', deleted_at: '2026-10-01T00:00:00Z' });
    await run();
    expect(notified()).toEqual(['kari', 'ola']);
  });

  it('the second run sends nothing: everyone has the row', async () => {
    await run();
    notifyMock.mockClear();
    mailMock.mockClear();
    await expect(run()).resolves.toEqual({ sent: 0, skipped: 0, mailed: 0, failed: 0 });
    expect(notifyMock).not.toHaveBeenCalled();
    expect(mailMock).not.toHaveBeenCalled();
  });

  it('a row that did not land is counted as failed, and the next run tries that player again', async () => {
    outcome = { ola: 'refused' };
    await expect(run()).resolves.toEqual({ sent: 1, skipped: 0, mailed: 1, failed: 1 });

    outcome = {};
    notifyMock.mockClear();
    await expect(run()).resolves.toEqual({ sent: 1, skipped: 0, mailed: 1, failed: 0 });
    expect(notified()).toEqual(['ola']);
  });

  it('a run that loses the race to another run counts it as skipped, not as failed', async () => {
    outcome = { kari: 'lost-race' };
    await expect(run()).resolves.toEqual({ sent: 1, skipped: 1, mailed: 1, failed: 0 });
  });

  it('one send that throws costs nobody else the varsel', async () => {
    outcome = { kari: 'throws' };
    await expect(run()).resolves.toEqual({ sent: 1, skipped: 0, mailed: 1, failed: 1 });
    expect(notified()).toEqual(['kari', 'ola']);
  });

  it('the mail goes only to a player who is away and has no device to push to', async () => {
    db.rounds.lise = ['2026-05-01T08:00:00Z'];
    db.accounts.push({ id: 'lise' });
    db.devices = ['ola'];
    outcome = { lise: 'here' };
    await expect(run()).resolves.toEqual({ sent: 3, skipped: 0, mailed: 1, failed: 0 });
    expect(mailMock.mock.calls).toEqual([
      [{ to: 'kari@example.test', name: 'Kari', locale: 'no', year: 2026 }],
    ]);
  });

  // Resend's free plan sends 100 mails a day, and the login codes go the same
  // way. The run leaves room for them: the players over the cap keep the inbox
  // row and the link on Hjem.
  it(`mails at most ${KAVALKADE_MAIL_CAP} players, so the login codes still go that day`, async () => {
    const many = Array.from({ length: KAVALKADE_MAIL_CAP + 5 }, (_, i) => `spiller-${i}`);
    db.rounds = Object.fromEntries(many.map((id) => [id, ['2026-05-01T08:00:00Z']]));
    db.accounts = many.map((id) => ({ id }));
    await expect(run()).resolves.toEqual({ sent: many.length, skipped: 0, mailed: KAVALKADE_MAIL_CAP, failed: 0 });
    expect(mailMock).toHaveBeenCalledTimes(KAVALKADE_MAIL_CAP);
  });

  it('a mail that fails is logged and the run still answers', async () => {
    mailMock.mockRejectedValueOnce(new Error('resend down'));
    await expect(run()).resolves.toEqual({ sent: 2, skipped: 0, mailed: 1, failed: 0 });
  });

  it('a failed read of the players throws, so the route answers 500 and nothing is sent', async () => {
    db.roundsReadError = true;
    await expect(run()).rejects.toThrow(/connection reset/);
    expect(notifyMock).not.toHaveBeenCalled();
  });
});
