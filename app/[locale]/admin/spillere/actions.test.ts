import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildSupabaseMock,
  makeRedirectMock,
  RedirectError,
} from '@/tests/serverActionMocks';
import { GAME_INVITE_TTL_DAYS, INVITE_TTL_DAYS } from '@/lib/auth/inviteExpiry';
import { consumeAdminInviteRateLimit } from '@/lib/admin/rateLimit';

/**
 * Unit tests for the admin invitation server-actions: the honeypot
 * silent-reject on `sendInvitation`, the shared dedup RPC, and the
 * deadline-extension `resendInvitation` performs (#1381).
 *
 * Honeypot semantics: when the hidden `website` field is populated, the
 * action MUST NOT touch `invitations` (no insert) nor send a Resend mail.
 * It still redirects with the success status so a bot can't probe the
 * difference.
 */

const TTL_MS = INVITE_TTL_DAYS * 24 * 60 * 60 * 1000;
const GAME_TTL_MS = GAME_INVITE_TTL_DAYS * 24 * 60 * 60 * 1000;

const redirectMock = makeRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string } | string) =>
    redirectMock(typeof arg === 'string' ? arg : arg.href),
}));
// lib/admin/auth.ts (shared auth gate) still redirects via next/navigation —
// route it to the same spy so auth-gate assertions hold.
vi.mock('next/navigation', () => ({
  redirect: (url: string) => redirectMock(url),
}));
vi.mock('next-intl/server', () => ({
  getLocale: async () => 'no',
}));

let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => supabaseMock,
}));

const sendInviteNotificationMock = vi.fn();
vi.mock('@/lib/mail/inviteNotification', () => ({
  sendInviteNotification: (...args: unknown[]) =>
    sendInviteNotificationMock(...args),
}));

const adminClientMock = vi.fn();
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => adminClientMock(),
}));

const lookupUserByEmailMock = vi.fn();
vi.mock('@/lib/users/lookupByEmail', () => ({
  lookupUserByEmail: (...args: unknown[]) => lookupUserByEmailMock(...args),
}));

vi.mock('@/lib/admin/rateLimit', () => ({
  consumeAdminInviteRateLimit: vi.fn(async () => true),
  getClientIp: vi.fn(async () => '127.0.0.1'),
}));

vi.mock('@/lib/admin/auth', () => ({
  requireAdmin: vi.fn(async () => ({ userId: 'admin-1', name: 'Admin' })),
}));

function lastRedirect(): string | undefined {
  return redirectMock.mock.calls.at(-1)?.[0];
}

function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [k, v] of Object.entries(entries)) data.set(k, v);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  supabaseMock = buildSupabaseMock([]);
});

describe('sendInvitation — honeypot', () => {
  it('silent-rejects when the website field is populated: no invitations.insert, no Resend mail', async () => {
    const { sendInvitation } = await import('./actions');

    await expect(
      sendInvitation(
        null,
        fd({
          email: 'bot@example.com',
          website: 'https://spam.example.com', // bot tripped the trap
        }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    // Bot sees a "sent" status — same shape as the happy path.
    expect(lastRedirect()).toBe(
      '/admin/spillere?status=sent',
    );

    // Critical: no DB write, no mail, no auth lookup.
    expect(supabaseMock.from).not.toHaveBeenCalled();
    expect(supabaseMock.auth.getUser).not.toHaveBeenCalled();
    expect(sendInviteNotificationMock).not.toHaveBeenCalled();
    expect(adminClientMock).not.toHaveBeenCalled();
  });
});

describe('sendInvitation — a saved invitation', () => {
  // The waiting list under the receipt shows the address, also when the mail failed.
  it.each([
    ['the mail went out: the same receipt as the honeypot gives', null, '/admin/spillere?status=sent'],
    ['the mail failed: the row stays, and the list has «Send på nytt»', new Error('Resend 500'), '/admin/spillere?error=mail_failed'],
  ])('%s', async (_what, mailError, target) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    if (mailError) sendInviteNotificationMock.mockRejectedValueOnce(mailError);
    supabaseMock = buildSupabaseMock([{ error: null }], { email_is_invited: false });
    const { sendInvitation } = await import('./actions');

    await expect(sendInvitation(null, fd({ email: 'Ny@Example.com' }))).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe(target);
    const inserts = supabaseMock.__fromCalls.filter((c) => c.method === 'insert');
    expect(inserts).toHaveLength(1);
    expect(sendInviteNotificationMock).toHaveBeenCalledWith(expect.objectContaining({ to: 'ny@example.com' }));
  });
});

describe('sendInvitation — shared dedup (#348)', () => {
  it('refuses already_invited via the email_is_invited RPC: no insert, no mail', async () => {
    // The cross-door dedup must use the shared SECURITY DEFINER RPC, not a
    // direct invitations query — so it sees a friend-invite created by
    // another user too (RLS 0020 would hide that row from a table query).
    supabaseMock = buildSupabaseMock([], { email_is_invited: true });
    const { sendInvitation } = await import('./actions');

    // #3199: an answer to the form, with the address as it was typed.
    await expect(sendInvitation(null, fd({ email: 'Taken@Example.com' }))).resolves.toEqual({
      reason: 'already_invited',
      email: 'Taken@Example.com',
    });
    expect(redirectMock).not.toHaveBeenCalled();
    // RPC called with the normalized (lowercased) email.
    expect(supabaseMock.rpc).toHaveBeenCalledWith('email_is_invited', {
      check_email: 'taken@example.com',
    });
    // No second invitation row, no second mail.
    const insertCalls = supabaseMock.__fromCalls.filter(
      (c) => c.method === 'insert',
    );
    expect(insertCalls).toHaveLength(0);
    expect(sendInviteNotificationMock).not.toHaveBeenCalled();
  });
});

describe('sendInvitation — a refusal is an answer to the form (#3199)', () => {
  it('an empty field', async () => {
    const { sendInvitation } = await import('./actions');
    await expect(sendInvitation(null, fd({ email: ' ' }))).resolves.toEqual({ reason: 'email_required', email: ' ' });
  });

  it('too many in a short time', async () => {
    vi.mocked(consumeAdminInviteRateLimit).mockResolvedValueOnce(false);
    const { sendInvitation } = await import('./actions');
    await expect(sendInvitation(null, fd({ email: 'kari@example.test' }))).resolves.toEqual({
      reason: 'rate_limited',
      email: 'kari@example.test',
    });
  });

  it('the invitation could not be saved: no mail goes out', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    supabaseMock = buildSupabaseMock([{ data: null, error: { message: 'timeout' } }], { email_is_invited: false });
    const { sendInvitation } = await import('./actions');
    await expect(sendInvitation(null, fd({ email: 'kari@example.test' }))).resolves.toEqual({
      reason: 'not_saved',
      email: 'kari@example.test',
    });
    expect(sendInviteNotificationMock).not.toHaveBeenCalled();
  });
});

describe('resendInvitation — the deadline follows the mail (#1381)', () => {
  const pendingRow = {
    data: {
      email: 'sen@example.com',
      accepted_at: null,
      token: 'tok-1',
      game_id: null,
      invited_by: 'admin-1',
    },
    error: null,
  };

  it('pushes expires_at a full TTL out and mails that new deadline', async () => {
    supabaseMock = buildSupabaseMock([
      pendingRow,
      { data: [{ id: 'inv-1' }], error: null }, // UPDATE ... .select('id')
    ]);
    const { resendInvitation } = await import('./actions');

    const before = Date.now();
    await expect(
      resendInvitation(fd({ id: 'inv-1' })),
    ).rejects.toBeInstanceOf(RedirectError);
    const after = Date.now();

    const update = supabaseMock.__fromCalls.find((c) => c.method === 'update');
    expect(update?.table).toBe('invitations');
    const patch = (update?.args[0] ?? {}) as { expires_at?: string };
    const stamped = Date.parse(patch.expires_at ?? '');
    // A fresh 7-day window from now — not the row's old (possibly passed) stamp.
    expect(stamped).toBeGreaterThanOrEqual(before + TTL_MS);
    expect(stamped).toBeLessThanOrEqual(after + TTL_MS);

    // Scoped to this row AND still-unaccepted (race-safe).
    expect(supabaseMock.__fromCalls).toContainEqual(
      expect.objectContaining({ method: 'eq', args: ['id', 'inv-1'] }),
    );
    expect(supabaseMock.__fromCalls).toContainEqual(
      expect.objectContaining({ method: 'is', args: ['accepted_at', null] }),
    );

    // The mail must carry the NEW deadline, or its date line lies.
    expect(sendInviteNotificationMock).toHaveBeenCalledWith({
      to: 'sen@example.com',
      invitedByName: 'Admin',
      inviteToken: 'tok-1',
      expiresAt: patch.expires_at,
    });
    expect(lastRedirect()).toBe(
      '/admin/spillere?status=resent',
    );
  });

  it('0-row UPDATE redirects resend_failed and sends no mail', async () => {
    // Row deleted (or accepted) between the read and the write: PostgREST
    // reports no error, so only the affected-row assertion catches it.
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    supabaseMock = buildSupabaseMock([pendingRow, { data: [], error: null }]);
    const { resendInvitation } = await import('./actions');

    await expect(
      resendInvitation(fd({ id: 'inv-1' })),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/admin/spillere?error=resend_failed');
    expect(sendInviteNotificationMock).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('an accepted invitation is refused before any write', async () => {
    supabaseMock = buildSupabaseMock([
      {
        data: {
          email: 'joined@example.com',
          accepted_at: '2026-08-01T10:00:00.000Z',
          token: 'tok-2',
        },
        error: null,
      },
    ]);
    const { resendInvitation } = await import('./actions');

    await expect(
      resendInvitation(fd({ id: 'inv-2' })),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/admin/spillere?error=resend_failed');
    expect(
      supabaseMock.__fromCalls.filter((c) => c.method === 'update'),
    ).toHaveLength(0);
    expect(sendInviteNotificationMock).not.toHaveBeenCalled();
  });
});

describe('resendInvitation — a game invitation keeps the game terms (#2212)', () => {
  const gameInviteRow = {
    data: {
      email: 'spiller@example.com',
      accepted_at: null,
      token: 'tok-g',
      game_id: 'game-9',
      invited_by: 'organiser-1',
    },
    error: null,
  };

  it('scheduled round: 14-day deadline, the game mail and the original inviter', async () => {
    supabaseMock = buildSupabaseMock([
      gameInviteRow,
      {
        data: {
          name: 'E2E Fredagsrunden',
          game_mode: 'stableford',
          status: 'scheduled',
        },
        error: null,
      },
      { data: { name: 'Kari' }, error: null },
      { data: [{ id: 'inv-g' }], error: null }, // UPDATE ... .select('id')
    ]);
    const { resendInvitation } = await import('./actions');

    const before = Date.now();
    await expect(
      resendInvitation(fd({ id: 'inv-g' })),
    ).rejects.toBeInstanceOf(RedirectError);
    const after = Date.now();

    const update = supabaseMock.__fromCalls.find((c) => c.method === 'update');
    expect(update?.table).toBe('invitations');
    const patch = (update?.args[0] ?? {}) as { expires_at?: string };
    const stamped = Date.parse(patch.expires_at ?? '');
    expect(stamped).toBeGreaterThanOrEqual(before + GAME_TTL_MS);
    expect(stamped).toBeLessThanOrEqual(after + GAME_TTL_MS);

    // The game and the sender come from THIS invitation's game_id/invited_by.
    expect(supabaseMock.__fromCalls).toContainEqual({
      table: 'games',
      method: 'eq',
      args: ['id', 'game-9'],
    });
    expect(supabaseMock.__fromCalls).toContainEqual({
      table: 'users',
      method: 'eq',
      args: ['id', 'organiser-1'],
    });

    expect(sendInviteNotificationMock).toHaveBeenCalledWith({
      to: 'spiller@example.com',
      invitedByName: 'Kari',
      inviteToken: 'tok-g',
      expiresAt: patch.expires_at,
      gameName: 'E2E Fredagsrunden',
      gameMode: 'stableford',
    });
    expect(lastRedirect()).toBe(
      '/admin/spillere?status=resent',
    );
  });

  it('started round: refused with resend_game_locked before any write or mail', async () => {
    supabaseMock = buildSupabaseMock([
      gameInviteRow,
      {
        data: {
          name: 'E2E Fredagsrunden',
          game_mode: 'stableford',
          status: 'active',
        },
        error: null,
      },
    ]);
    const { resendInvitation } = await import('./actions');

    await expect(
      resendInvitation(fd({ id: 'inv-g' })),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/admin/spillere?error=resend_game_locked');
    expect(
      supabaseMock.__fromCalls.filter((c) => c.method === 'update'),
    ).toHaveLength(0);
    expect(sendInviteNotificationMock).not.toHaveBeenCalled();
  });

  // #3174: the login gives no roster spot on a round that matches read.
  it.each([
    ['a round that matches read', { data: [{ id: 'match-1' }] }, '/admin/spillere?error=resend_cup_round', 0],
    ['an ordinary cup match', { data: [] }, '/admin/spillere?status=resent', 1],
    ['a round whose matches can not be read', { data: null, error: { message: 'timeout' } }, '/admin/spillere?error=resend_failed', 0],
  ])('%s', async (_what, matches, target, sent) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    adminClientMock.mockReturnValue(buildSupabaseMock([{ error: null, ...matches }]));
    supabaseMock = buildSupabaseMock([
      gameInviteRow,
      { data: { name: 'Dag 1', game_mode: 'stableford', status: 'scheduled', tournament_id: 'cup-1', is_round_card: false, source_game_id: null }, error: null },
      { data: { name: 'Kari' }, error: null },
      { data: [{ id: 'inv-g' }], error: null },
    ]);
    const { resendInvitation } = await import('./actions');
    await expect(resendInvitation(fd({ id: 'inv-g' }))).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe(target);
    expect(sendInviteNotificationMock).toHaveBeenCalledTimes(sent);
    expect(supabaseMock.__fromCalls.filter((c) => c.method === 'update')).toHaveLength(sent);
    expect(supabaseMock.__fromCalls.find((c) => c.table === 'games')?.args[0]).toMatch(/tournament_id, is_round_card, source_game_id/);
  });

  it('a draft: resend_held, with no write and no mail (#2445)', async () => {
    // The invitation is held until the game is published; sendHeldGameInvites
    // gives it a new deadline and mails it then.
    supabaseMock = buildSupabaseMock([
      gameInviteRow,
      {
        data: {
          name: 'E2E Fredagsrunden',
          game_mode: 'stableford',
          status: 'draft',
        },
        error: null,
      },
      { data: { name: 'Kari' }, error: null },
      { data: [{ id: 'inv-g' }], error: null },
    ]);
    const { resendInvitation } = await import('./actions');

    await expect(
      resendInvitation(fd({ id: 'inv-g' })),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe(
      '/admin/spillere?status=resend_held',
    );
    expect(
      supabaseMock.__fromCalls.filter((c) => c.method === 'update'),
    ).toHaveLength(0);
    expect(sendInviteNotificationMock).not.toHaveBeenCalled();
  });

  it('the mail throws after the extension: mail_failed', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    sendInviteNotificationMock.mockRejectedValueOnce(new Error('Resend 500'));
    supabaseMock = buildSupabaseMock([
      gameInviteRow,
      {
        data: {
          name: 'E2E Fredagsrunden',
          game_mode: 'stableford',
          status: 'scheduled',
        },
        error: null,
      },
      { data: { name: 'Kari' }, error: null },
      { data: [{ id: 'inv-g' }], error: null },
    ]);
    const { resendInvitation } = await import('./actions');

    await expect(
      resendInvitation(fd({ id: 'inv-g' })),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe(
      '/admin/spillere?error=mail_failed',
    );
    consoleError.mockRestore();
  });
});

describe('withdrawInvitation — frees the e-mail of an unfinished account (audit 2026-11-20)', () => {
  // The old lookup read only the first page of `auth.admin.listUsers()` (50
  // accounts), so on a larger install the account was never found. The
  // account is now found through public.users (`lookupUserByEmail`).
  it.each([
    ['unfinished profile → the account is deleted', { id: 'u-9' }, { profile_completed_at: null }, true],
    ['finished profile → the account stays', { id: 'u-9' }, { profile_completed_at: '2026-01-01T00:00:00Z' }, false],
    ['no account → nothing to delete', null, null, false],
  ] as const)('%s', async (_label, account, profile, deleted) => {
    supabaseMock = buildSupabaseMock([
      { data: { email: 'Ola_N@Example.test', accepted_at: null }, error: null }, // invitation
      { data: [{ id: 'inv-1' }], error: null }, // invitation delete
    ]);
    lookupUserByEmailMock.mockResolvedValue(account);
    const deleteUser = vi.fn(async () => ({ error: null }));
    const listUsers = vi.fn();
    const users = buildSupabaseMock([{ data: profile, error: null }]);
    adminClientMock.mockReturnValue({ from: users.from, auth: { admin: { deleteUser, listUsers } } });
    const { withdrawInvitation } = await import('./actions');

    await expect(withdrawInvitation(fd({ id: 'inv-1' }))).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/admin/spillere?status=withdrawn');
    expect(lookupUserByEmailMock).toHaveBeenCalledWith('Ola_N@Example.test');
    expect(listUsers).not.toHaveBeenCalled();
    if (deleted) expect(deleteUser).toHaveBeenCalledWith('u-9');
    else expect(deleteUser).not.toHaveBeenCalled();
  });
});

describe('withdrawInvitation — row check (audit 2026-11-20)', () => {
  it('a delete that removed 0 rows says withdraw_failed and frees no account', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { email: 'ola@example.test', accepted_at: null }, error: null }, // invitation
      { data: [], error: null }, // invitation delete: 0 rows
    ]);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { withdrawInvitation } = await import('./actions');

    await expect(withdrawInvitation(fd({ id: 'inv-1' }))).rejects.toBeInstanceOf(RedirectError);

    expect(lastRedirect()).toBe('/admin/spillere?error=withdraw_failed');
    expect(lookupUserByEmailMock).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
