import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { sendMock, privateFields } = vi.hoisted(() => ({
  sendMock: vi.fn(async (..._args: unknown[]) => ({ data: { id: 'mail-id' }, error: null })),
  privateFields: vi.fn(async (ids: readonly string[]) =>
    new Map(ids.map((id) => [id, { email: `${id}@example.com`, friendCode: 'X' }])),
  ),
}));

vi.mock('resend', () => ({
  Resend: class {
    emails = { send: sendMock };
  },
}));
vi.mock('@/lib/users/privateUserFields', () => ({ getPrivateUserFields: privateFields }));
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => {
    throw new Error('tests pass their own client');
  },
}));

import {
  notifyAdminsWithoutContent,
  receiveContactMessage,
  type ReceiveContactDeps,
} from './receiveContactMessage';
import type { ReceivedEmail } from './inboundMessage';

// Type A with fakes: the steps of receiving one «Kontakt oss» e-mail
// (#3074, acceptance 1, 3, 4, 5 and 6). Invented senders on example.com.

const EMAIL: ReceivedEmail = {
  id: 'email-1',
  from: 'Ola Nordmann <ola.nordmann@example.com>',
  subject: 'Hemmelig emne om sletting',
  text: 'Hemmelig tekst: slett kontoen min',
  html: null,
  headers: null,
  message_id: '<m1@example.com>',
  created_at: '2026-12-04T10:00:00.000Z',
  attachments: [],
};
const SECRETS = ['Ola Nordmann', 'ola.nordmann@example.com', 'Hemmelig emne', 'Hemmelig tekst'];

type Fake = {
  countInLastDay: number;
  countError?: { code: string } | null;
  insertedId: string | null;
  insertError?: { code: string } | null;
  updateRows?: number;
  admins?: { id: string; name: string | null; locale: string | null }[];
};

function fakeSupabase(f: Fake) {
  const calls = { since: '' as string, upserts: [] as unknown[], upsertOptions: [] as unknown[], updates: [] as unknown[] };
  const client = {
    from(table: string) {
      if (table === 'users') {
        return {
          select: () => ({
            eq: () => ({
              returns: async () => ({ data: f.admins ?? [], error: null }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          gte: async (_col: string, since: string) => {
            calls.since = since;
            return { count: f.countInLastDay, error: f.countError ?? null };
          },
        }),
        upsert: (row: unknown, options: unknown) => {
          calls.upserts.push(row);
          calls.upsertOptions.push(options);
          return {
            select: async () => ({
              data: f.insertError ? null : f.insertedId ? [{ id: f.insertedId }] : [],
              error: f.insertError ?? null,
            }),
          };
        },
        update: (patch: unknown) => {
          calls.updates.push(patch);
          return {
            eq: () => ({
              select: async () => ({
                data: Array.from({ length: f.updateRows ?? 1 }, () => ({ id: f.insertedId })),
                error: null,
              }),
            }),
          };
        },
      };
    },
  };
  // The cast stays: the fake answers only the four query shapes the module
  // uses, not the whole generated PostgREST client type.
  return { client: client as unknown as NonNullable<ReceiveContactDeps['supabase']>, calls };
}

function deps(f: Fake, over: Partial<ReceiveContactDeps> = {}) {
  const { client, calls } = fakeSupabase(f);
  const get = vi.fn(async () => ({ data: EMAIL, error: null }));
  const createIssue = vi.fn(async () => ({ ok: true as const, number: 900 }));
  const notifyAdmins = vi.fn(async () => {});
  return {
    deps: {
      receiving: { get },
      supabase: client,
      createIssue,
      notifyAdmins,
      now: () => new Date('2026-12-04T12:00:00.000Z'),
      ...over,
    } satisfies ReceiveContactDeps,
    calls,
    get,
    createIssue,
    notifyAdmins,
  };
}

let logSpies: ReturnType<typeof vi.spyOn>[] = [];
beforeEach(() => {
  vi.clearAllMocks();
  process.env.RESEND_API_KEY = 'test-key';
  logSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation(() => {}),
  );
});
afterEach(() => {
  // Acceptance 6: whatever path ran, no console line carries the sender, the
  // name, the subject or the text.
  const logged = JSON.stringify(logSpies.flatMap((s) => s.mock.calls));
  for (const secret of SECRETS) expect(logged).not.toContain(secret);
  vi.restoreAllMocks();
});

describe('receiveContactMessage', () => {
  it('stores a new e-mail, makes the issue and saves its number on the row', async () => {
    const t = deps({ countInLastDay: 0, insertedId: 'row-1' });
    expect(await receiveContactMessage('email-1', t.deps)).toEqual({ status: 'stored', id: 'row-1', alert: 'issue' });
    expect(t.calls.since).toBe('2026-12-03T12:00:00.000Z');
    expect(t.calls.upsertOptions).toEqual([{ onConflict: 'resend_email_id', ignoreDuplicates: true }]);
    expect(t.calls.upserts[0]).toMatchObject({ resend_email_id: 'email-1', from_address: 'ola.nordmann@example.com' });
    expect(t.createIssue).toHaveBeenCalledWith();
    expect(t.calls.updates).toEqual([{ github_issue_number: 900 }]);
    expect(t.notifyAdmins).not.toHaveBeenCalled();
  });

  it('the same webhook again: no second row, no second issue', async () => {
    const t = deps({ countInLastDay: 1, insertedId: null });
    expect(await receiveContactMessage('email-1', t.deps)).toEqual({ status: 'duplicate' });
    expect(t.createIssue).not.toHaveBeenCalled();
    expect(t.notifyAdmins).not.toHaveBeenCalled();
  });

  it('no issue (no token or GitHub failed): one mail round to the admins instead', async () => {
    const t = deps(
      { countInLastDay: 0, insertedId: 'row-2' },
      { createIssue: vi.fn(async () => ({ ok: false as const, reason: 'no-token' as const })) },
    );
    expect(await receiveContactMessage('email-1', t.deps)).toEqual({ status: 'stored', id: 'row-2', alert: 'mail' });
    expect(t.notifyAdmins).toHaveBeenCalledTimes(1);
    expect(t.calls.updates).toEqual([]);
  });

  it('e-mail no. 5 in 24 hours still alerts; no. 6 is stored without an issue or a mail', async () => {
    const fifth = deps({ countInLastDay: 4, insertedId: 'row-5' });
    expect((await receiveContactMessage('email-1', fifth.deps)).status).toBe('stored');
    expect(fifth.createIssue).toHaveBeenCalledTimes(1);

    const sixth = deps({ countInLastDay: 5, insertedId: 'row-6' });
    expect(await receiveContactMessage('email-1', sixth.deps)).toEqual({ status: 'stored', id: 'row-6', alert: 'none' });
    expect(sixth.createIssue).not.toHaveBeenCalled();
    expect(sixth.notifyAdmins).not.toHaveBeenCalled();
  });

  it('e-mail no. 51 in 24 hours is not stored and Resend is never asked', async () => {
    const t = deps({ countInLastDay: 50, insertedId: 'row-51' });
    expect(await receiveContactMessage('email-1', t.deps)).toEqual({ status: 'over_cap' });
    expect(t.get).not.toHaveBeenCalled();
    expect(t.calls.upserts).toEqual([]);
  });

  it('a failed count or insert is store_failed (the route answers 500, Resend retries)', async () => {
    expect(
      await receiveContactMessage('email-1', deps({ countInLastDay: 0, countError: { code: '42P01' }, insertedId: null }).deps),
    ).toEqual({ status: 'store_failed' });
    expect(
      await receiveContactMessage('email-1', deps({ countInLastDay: 0, insertedId: null, insertError: { code: '23514' } }).deps),
    ).toEqual({ status: 'store_failed' });
  });

  it('a failed fetch from Resend stores nothing', async () => {
    const t = deps(
      { countInLastDay: 0, insertedId: 'row-x' },
      { receiving: { get: vi.fn(async () => ({ data: null, error: { name: 'not_found' } })) } },
    );
    expect(await receiveContactMessage('email-1', t.deps)).toEqual({ status: 'fetch_failed' });
    expect(t.calls.upserts).toEqual([]);
  });

  it('the issue number not saved is logged, and the row still counts as stored', async () => {
    const t = deps({ countInLastDay: 0, insertedId: 'row-7', updateRows: 0 });
    expect(await receiveContactMessage('email-1', t.deps)).toEqual({ status: 'stored', id: 'row-7', alert: 'issue' });
  });
});

describe('notifyAdminsWithoutContent', () => {
  it('mails every admin with an address, and the mail holds nothing from the e-mail', async () => {
    const { client } = fakeSupabase({
      countInLastDay: 0,
      insertedId: null,
      admins: [
        { id: 'admin-a', name: 'Kari Admin', locale: 'no' },
        { id: 'admin-b', name: null, locale: 'en' },
      ],
    });
    await notifyAdminsWithoutContent(client);
    expect(sendMock).toHaveBeenCalledTimes(2);
    const payloads = sendMock.mock.calls.map((c) => c[0] as { to: string; subject: string; text: string; html: string });
    expect(payloads.map((p) => p.to).sort()).toEqual(['admin-a@example.com', 'admin-b@example.com']);
    // Acceptance 4: the mail is the fixed «Ny henvendelse» mail.
    const all = JSON.stringify(payloads);
    for (const secret of SECRETS) expect(all).not.toContain(secret);
    expect(payloads.find((p) => p.to === 'admin-a@example.com')!.subject).toBe('Ny henvendelse til Kontakt oss');
  });

  it('never throws when the admin lookup fails', async () => {
    privateFields.mockRejectedValueOnce(new Error('db down'));
    const { client } = fakeSupabase({ countInLastDay: 0, insertedId: null, admins: [{ id: 'a', name: null, locale: null }] });
    await expect(notifyAdminsWithoutContent(client)).resolves.toBeUndefined();
    expect(sendMock).not.toHaveBeenCalled();
  });
});
