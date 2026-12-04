import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildSupabaseMock,
  makeLocaleRedirectMock,
  RedirectError,
} from '@/tests/serverActionMocks';

/**
 * #3074 (acceptance 10 and 11): deleting one e-mail to «Kontakt oss» from
 * its confirmation page. Deletes exactly one row as the admin, logs only the
 * id, closes the GitHub issue afterwards (best-effort).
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
const closeMock = vi.fn(async (..._args: unknown[]) => ({ ok: true }) as { ok: boolean; reason?: string });
vi.mock('@/lib/contact/githubContactIssue', () => ({
  closeContactIssue: (...a: unknown[]) => closeMock(...a),
}));

async function run(fields: Record<string, string>): Promise<string | undefined> {
  const { deleteContactMessage } = await import('./actions');
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  try {
    await deleteContactMessage(fd);
    return undefined;
  } catch (err) {
    if (err instanceof RedirectError) return err.url;
    throw err;
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('deleteContactMessage', () => {
  it('deletes the one row, logs its id and closes its issue', async () => {
    supabaseMock = buildSupabaseMock([{ data: [{ id: 'c1', github_issue_number: 902 }], error: null }]);
    expect(await run({ id: 'c1' })).toBe('/admin/henvendelser?notice=deleted');
    const del = supabaseMock.__fromCalls.find((c) => c.table === 'contact_messages' && c.method === 'delete');
    expect(del).toBeDefined();
    expect(auditMock).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'contact.deleted', targetType: 'contact_message', targetId: 'c1' }),
    );
    expect(auditMock.mock.calls[0]![0]).not.toHaveProperty('payload');
    expect(closeMock).toHaveBeenCalledWith(902);
  });

  it('a failed close leaves the row deleted', async () => {
    supabaseMock = buildSupabaseMock([{ data: [{ id: 'c1', github_issue_number: 902 }], error: null }]);
    closeMock.mockResolvedValueOnce({ ok: false, reason: 'github-error' });
    expect(await run({ id: 'c1' })).toBe('/admin/henvendelser?notice=deleted');
  });

  it('no issue number: nothing to close', async () => {
    supabaseMock = buildSupabaseMock([{ data: [{ id: 'c1', github_issue_number: null }], error: null }]);
    await run({ id: 'c1' });
    expect(closeMock).not.toHaveBeenCalled();
  });

  it('a row already gone is not_found, closes nothing and logs nothing', async () => {
    supabaseMock = buildSupabaseMock([{ data: [], error: null }]);
    expect(await run({ id: 'c1' })).toBe('/admin/henvendelser?error=not_found');
    expect(auditMock).not.toHaveBeenCalled();
    expect(closeMock).not.toHaveBeenCalled();
  });

  it('a DB error is db', async () => {
    supabaseMock = buildSupabaseMock([{ data: null, error: { message: 'boom' } }]);
    expect(await run({ id: 'c1' })).toBe('/admin/henvendelser?error=db');
    expect(closeMock).not.toHaveBeenCalled();
  });

  it('no id: invalid, before any delete', async () => {
    supabaseMock = buildSupabaseMock([]);
    expect(await run({})).toBe('/admin/henvendelser?error=invalid');
    expect(supabaseMock.__fromCalls).toHaveLength(0);
  });
});
