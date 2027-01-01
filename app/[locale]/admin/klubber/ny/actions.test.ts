import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSupabaseMock, makeLocaleRedirectMock, RedirectError } from '@/tests/serverActionMocks';

/** Type A (#3199): a refused club is an answer to the form, never a redirect. */
const redirectMock = makeLocaleRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string } | string) => redirectMock(arg),
}));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'no' }));
vi.mock('@/lib/i18n/revalidateLocalePath', () => ({ revalidatePath: vi.fn() }));
let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => supabaseMock }));

/** The database answers with the new club's id, or refuses with `message`. */
function database(message?: string) {
  supabaseMock = buildSupabaseMock(
    [],
    { admin_create_club: message ? null : 'club-1' },
    message ? { rpcErrors: { admin_create_club: { message } } } : {},
  );
  supabaseMock.auth.getUser.mockResolvedValue({ data: { user: { id: 'admin-1' } } });
}

const TYPED = { name: ' Nordre Golfklubb', ownerEmail: 'Kari@example.test ' };
function form() {
  const data = new FormData();
  data.set('name', TYPED.name);
  data.set('owner_email', TYPED.ownerEmail);
  return data;
}

beforeEach(() => vi.clearAllMocks());

describe('createClubForAdmin', () => {
  it.each([
    ['not_authorized', 'not_auth'],
    ['name_required', 'name_req'],
    ['name_too_long', 'too_long'],
    ['owner_email_required', 'email_req'],
    ['owner_not_found', 'owner_not_found'],
    ['timeout', 'unknown'],
  ])('%s: answers %s with both fields as they were typed', async (message, reason) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    database(message);
    const { createClubForAdmin } = await import('./actions');
    await expect(createClubForAdmin(null, form())).resolves.toEqual({ reason, ...TYPED });
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('a created club opens its page, and the database got trimmed values', async () => {
    database();
    const { createClubForAdmin } = await import('./actions');
    await expect(createClubForAdmin(null, form())).rejects.toBeInstanceOf(RedirectError);
    expect(redirectMock).toHaveBeenLastCalledWith({ href: '/admin/klubber/club-1', locale: 'no' });
    expect(supabaseMock.rpc).toHaveBeenCalledWith(
      'admin_create_club',
      expect.objectContaining({ p_name: 'Nordre Golfklubb', p_owner_email: 'Kari@example.test' }),
    );
  });
});
