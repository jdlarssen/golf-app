import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSupabaseMock, makeLocaleRedirectMock, RedirectError } from '@/tests/serverActionMocks';

/** Type A (#3199): a refused address is an answer to the form, never a redirect. */
const redirectMock = makeLocaleRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string } | string) => redirectMock(arg),
}));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'no' }));
vi.mock('@/lib/i18n/revalidateLocalePath', () => ({ revalidatePath: vi.fn() }));
const { sendClubInviteNotificationMock, getAdminClientMock } = vi.hoisted(() => ({
  sendClubInviteNotificationMock: vi.fn(),
  getAdminClientMock: vi.fn(),
}));
vi.mock('@/lib/mail/clubInviteNotification', () => ({ sendClubInviteNotification: sendClubInviteNotificationMock }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: getAdminClientMock }));
let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => supabaseMock }));

/** The database answers `data`, or refuses with `message`. */
function database(data: string | null, message?: string) {
  supabaseMock = buildSupabaseMock(
    [],
    { add_club_member_by_email: data },
    message ? { rpcErrors: { add_club_member_by_email: { message } } } : {},
  );
  supabaseMock.auth.getUser.mockResolvedValue({ data: { user: { id: 'u-1' } } });
}

const EMAIL = 'Kari@example.test';
function form(email: string) {
  const data = new FormData();
  data.set('groupId', 'club-1');
  data.set('email', email);
  return data;
}

beforeEach(() => vi.clearAllMocks());

describe('addMember', () => {
  it.each([
    ['not_found', 'not_found'],
    ['already_member', 'already'],
    ['club_full', 'full'],
    ['club_expired', 'expired'],
  ])('%s: answers %s with the address', async (data, reason) => {
    database(data);
    const { addMember } = await import('./actions');
    await expect(addMember(null, form(EMAIL))).resolves.toEqual({ reason, email: EMAIL });
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it.each([
    ['not_authorized', 'not_auth'],
    ['email_required', 'email_req'],
    ['timeout', 'unknown'],
  ])('the error %s: answers %s with the address', async (message, reason) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    database(null, message);
    const { addMember } = await import('./actions');
    await expect(addMember(null, form(EMAIL))).resolves.toEqual({ reason, email: EMAIL });
  });

  it('an empty field is refused before the database is asked', async () => {
    database('added');
    const { addMember } = await import('./actions');
    await expect(addMember(null, form(''))).resolves.toEqual({ reason: 'email_req', email: '' });
    expect(supabaseMock.rpc).not.toHaveBeenCalled();
  });

  // The receipt does not name the address: the invitation stands in the list under it.
  it.each([
    ['added', 'added', null, 'added=ok'],
    ['invited', 'invited', null, 'invited=ok'],
    ['invited, and the mail failed', 'invited', new Error('Resend 500'), 'invited=ok&mail=failed'],
  ])('%s: the receipt', async (_what, data, mailError, query) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    if (mailError) sendClubInviteNotificationMock.mockRejectedValueOnce(mailError);
    database(data);
    getAdminClientMock.mockReturnValue(
      buildSupabaseMock([{ data: { name: 'Klubben' }, error: null }, { data: { name: 'Ola', nickname: null }, error: null }]),
    );
    const { addMember } = await import('./actions');
    await expect(addMember(null, form(EMAIL))).rejects.toBeInstanceOf(RedirectError);
    expect(redirectMock).toHaveBeenLastCalledWith({ href: `/klubber/club-1/administrer?${query}`, locale: 'no' });
    expect(sendClubInviteNotificationMock).toHaveBeenCalledTimes(data === 'invited' ? 1 : 0);
  });
});
