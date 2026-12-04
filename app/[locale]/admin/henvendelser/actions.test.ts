import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MailSendError } from '@/lib/mail/send';
import {
  buildSupabaseMock,
  makeLocaleRedirectMock,
  RedirectError,
} from '@/tests/serverActionMocks';

/**
 * #3074: the admin's actions on an e-mail to «Kontakt oss» (acceptance 9 and
 * 11). Each writes as the admin, asserts the row, logs only the id, closes
 * the GitHub issue afterwards (best-effort), and goes back to the list. The
 * admin-only RLS is in supabase/tests/contact_messages_rls_test.sql.
 */

let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => supabaseMock }));
vi.mock('@/lib/admin/auth', () => ({
  requireAdmin: vi.fn(async () => ({ userId: 'admin-1', name: 'Sara', isAdmin: true })),
}));
const auditMock = vi.fn(async (..._args: unknown[]) => {});
vi.mock('@/lib/admin/auditLog', () => ({ logAdminEvent: (...a: unknown[]) => auditMock(...a) }));
vi.mock('@/lib/i18n/revalidateLocalePath', () => ({ revalidatePath: vi.fn() }));
const redirectMock = makeLocaleRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string } | string) => redirectMock(arg),
}));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'no' }));
const sendReplyMock = vi.fn(async (..._args: unknown[]) => {});
vi.mock('@/lib/contact/sendContactReply', () => ({
  sendContactReply: (...a: unknown[]) => sendReplyMock(...a),
}));
const closeMock = vi.fn(async (..._args: unknown[]) => ({ ok: true }) as { ok: boolean; reason?: string });
vi.mock('@/lib/contact/githubContactIssue', () => ({
  closeContactIssue: (...a: unknown[]) => closeMock(...a),
}));

/** The redirect URL, or the form state «Send svar» returns without leaving the page. */
async function run(
  action: 'sendContactReplyAction' | 'markContactHandled',
  fields: Record<string, string>,
): Promise<string | { error: string | null } | undefined> {
  const actions = await import('./actions');
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  try {
    if (action === 'sendContactReplyAction') return await actions.sendContactReplyAction({ error: null }, fd);
    await actions.markContactHandled(fd);
    return undefined;
  } catch (err) {
    if (err instanceof RedirectError) return err.url;
    throw err;
  }
}

const OPEN_ROW = {
  id: 'c1',
  from_address: 'ola@example.com',
  subject: 'Spørsmål',
  message_id: '<m1@example.com>',
  github_issue_number: 900,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('sendContactReplyAction', () => {
  it('sends with the row message_id, then stores reply, replied_at and handled_at, and closes the issue', async () => {
    supabaseMock = buildSupabaseMock([
      { data: OPEN_ROW, error: null }, // read
      { data: [{ id: 'c1' }], error: null }, // update .select('id')
    ]);
    expect(await run('sendContactReplyAction', { id: 'c1', reply: ' Hei Ola! ' })).toBe(
      '/admin/henvendelser?notice=replied',
    );
    expect(sendReplyMock).toHaveBeenCalledWith({
      to: 'ola@example.com',
      subject: 'Spørsmål',
      replyText: 'Hei Ola!',
      messageId: '<m1@example.com>',
    });
    const update = supabaseMock.__fromCalls.find((c) => c.table === 'contact_messages' && c.method === 'update');
    const patch = update?.args[0] as Record<string, string>;
    expect(patch).toMatchObject({ reply_text: 'Hei Ola!', handled_by: 'admin-1' });
    expect(patch.replied_at).toBe(patch.handled_at);
    expect(typeof patch.replied_at).toBe('string');
    expect(auditMock).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'contact.replied', targetType: 'contact_message', targetId: 'c1' }),
    );
    expect(auditMock.mock.calls[0]![0]).not.toHaveProperty('payload');
    expect(closeMock).toHaveBeenCalledWith(900);
  });

  it('a failed send stores nothing, closes nothing and shows an error in the form', async () => {
    supabaseMock = buildSupabaseMock([{ data: OPEN_ROW, error: null }]);
    sendReplyMock.mockRejectedValueOnce(new MailSendError('Resend send failed: x', { outcome: 'not_sent' }));
    expect(await run('sendContactReplyAction', { id: 'c1', reply: 'Hei' })).toEqual({ error: 'send_failed' });
    expect(supabaseMock.__fromCalls.some((c) => c.method === 'update')).toBe(false);
    expect(auditMock).not.toHaveBeenCalled();
    expect(closeMock).not.toHaveBeenCalled();
  });

  it('an unknown send outcome warns instead of asking for a retry, and stores nothing', async () => {
    supabaseMock = buildSupabaseMock([{ data: OPEN_ROW, error: null }]);
    sendReplyMock.mockRejectedValueOnce(new MailSendError('Resend request failed', { outcome: 'unknown' }));
    expect(await run('sendContactReplyAction', { id: 'c1', reply: 'Hei' })).toEqual({ error: 'send_unknown' });
    expect(supabaseMock.__fromCalls.some((c) => c.method === 'update')).toBe(false);
    expect(closeMock).not.toHaveBeenCalled();
  });

  it('stores only while the message is still open, so a second tab keeps the first reply', async () => {
    supabaseMock = buildSupabaseMock([
      { data: OPEN_ROW, error: null },
      { data: [{ id: 'c1' }], error: null },
    ]);
    await run('sendContactReplyAction', { id: 'c1', reply: 'Hei' });
    const updateIndex = supabaseMock.__fromCalls.findIndex((c) => c.method === 'update');
    const guard = supabaseMock.__fromCalls
      .slice(updateIndex)
      .find((c) => c.method === 'is' && c.args[0] === 'handled_at');
    expect(guard?.args).toEqual(['handled_at', null]);
  });

  it('a failed close leaves the reply sent and stored', async () => {
    supabaseMock = buildSupabaseMock([
      { data: OPEN_ROW, error: null },
      { data: [{ id: 'c1' }], error: null },
    ]);
    closeMock.mockResolvedValueOnce({ ok: false, reason: 'github-error' });
    expect(await run('sendContactReplyAction', { id: 'c1', reply: 'Hei' })).toBe(
      '/admin/henvendelser?notice=replied',
    );
    expect(closeMock).toHaveBeenCalledWith(900);
  });

  it('sent but not stored: says so, so the admin does not send it twice', async () => {
    supabaseMock = buildSupabaseMock([
      { data: OPEN_ROW, error: null },
      { data: [], error: null },
    ]);
    expect(await run('sendContactReplyAction', { id: 'c1', reply: 'Hei' })).toBe(
      '/admin/henvendelser?notice=replied_unsaved',
    );
  });

  it('refuses an empty or too long reply before reading or sending, and keeps the form', async () => {
    supabaseMock = buildSupabaseMock([]);
    expect(await run('sendContactReplyAction', { id: 'c1', reply: '  ' })).toEqual({ error: 'invalid' });
    expect(await run('sendContactReplyAction', { id: 'c1', reply: 'x'.repeat(5001) })).toEqual({
      error: 'text_too_long',
    });
    expect(supabaseMock.__fromCalls).toHaveLength(0);
    expect(sendReplyMock).not.toHaveBeenCalled();
  });

  it('counts a CRLF line break as one character, as the browser did', async () => {
    supabaseMock = buildSupabaseMock([
      { data: OPEN_ROW, error: null },
      { data: [{ id: 'c1' }], error: null },
    ]);
    // 5 000 characters for the browser's maxLength, 5 001 as submitted.
    const reply = `${'x'.repeat(2499)}\r\n${'y'.repeat(2500)}`;
    expect(await run('sendContactReplyAction', { id: 'c1', reply })).toBe('/admin/henvendelser?notice=replied');
    const patch = supabaseMock.__fromCalls.find((c) => c.method === 'update')?.args[0] as Record<string, string>;
    expect(patch.reply_text).toBe(`${'x'.repeat(2499)}\n${'y'.repeat(2500)}`);
  });

  it('an already handled message is not_found and nothing is sent', async () => {
    supabaseMock = buildSupabaseMock([{ data: null, error: null }]);
    expect(await run('sendContactReplyAction', { id: 'c1', reply: 'Hei' })).toBe(
      '/admin/henvendelser?error=not_found',
    );
    expect(sendReplyMock).not.toHaveBeenCalled();
  });

  it('no issue number: nothing to close', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { ...OPEN_ROW, github_issue_number: null }, error: null },
      { data: [{ id: 'c1' }], error: null },
    ]);
    await run('sendContactReplyAction', { id: 'c1', reply: 'Hei' });
    expect(closeMock).not.toHaveBeenCalled();
  });
});

describe('markContactHandled', () => {
  it('marks the message handled, logs the id and closes its issue', async () => {
    supabaseMock = buildSupabaseMock([{ data: [{ id: 'c1', github_issue_number: 901 }], error: null }]);
    expect(await run('markContactHandled', { id: 'c1' })).toBe('/admin/henvendelser?notice=handled');
    const update = supabaseMock.__fromCalls.find((c) => c.method === 'update');
    expect(update?.args[0]).toMatchObject({ handled_by: 'admin-1' });
    expect(auditMock).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'contact.handled', targetId: 'c1' }),
    );
    expect(closeMock).toHaveBeenCalledWith(901);
  });

  it('a failed close leaves the message handled', async () => {
    supabaseMock = buildSupabaseMock([{ data: [{ id: 'c1', github_issue_number: 901 }], error: null }]);
    closeMock.mockResolvedValueOnce({ ok: false, reason: 'no-token' });
    expect(await run('markContactHandled', { id: 'c1' })).toBe('/admin/henvendelser?notice=handled');
  });

  it('a second click finds no open row, says so and closes nothing', async () => {
    supabaseMock = buildSupabaseMock([{ data: [], error: null }]);
    expect(await run('markContactHandled', { id: 'c1' })).toBe('/admin/henvendelser?error=not_found');
    expect(closeMock).not.toHaveBeenCalled();
  });

  it('a DB error is db, and closes nothing', async () => {
    supabaseMock = buildSupabaseMock([{ data: null, error: { message: 'boom' } }]);
    expect(await run('markContactHandled', { id: 'c1' })).toBe('/admin/henvendelser?error=db');
    expect(closeMock).not.toHaveBeenCalled();
  });
});
