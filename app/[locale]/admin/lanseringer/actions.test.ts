import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildSupabaseMock,
  makeRedirectMock,
  RedirectError,
} from '@/tests/serverActionMocks';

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

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => supabaseMock,
}));

/**
 * Wire `auth.getUser()` to the in-test supabase mock with a stable admin
 * uuid (`admin-1`). The action's role-helper reads `userId` from this call
 * — keeping the value matches the existing assertions
 * (`createdByUserId: 'admin-1'`, `sentByUserId: 'admin-1'`).
 */
function setAdminUser(id = 'admin-1') {
  supabaseMock.auth.getUser = vi.fn(async () => ({
    data: { user: { id, email: 'admin@example.com' } },
    error: null,
  }));
}

const publishMock = vi.fn();
vi.mock('@/lib/productUpdates/publish', () => ({
  publishProductUpdate: (input: unknown) => publishMock(input),
}));

const stampMock = vi.fn();
vi.mock('@/lib/loops/launchMarker', () => ({
  stampLaunchBoard: (title: string) => stampMock(title),
}));

const editMock = vi.fn();
vi.mock('@/lib/productUpdates/edit', () => ({
  editProductUpdate: (input: unknown) => editMock(input),
}));

function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [k, v] of Object.entries(entries)) data.set(k, v);
  return data;
}

function lastRedirect(): string | undefined {
  return redirectMock.mock.calls.at(-1)?.[0];
}

beforeEach(() => {
  vi.clearAllMocks();
  // Default: admin-only access. Role-helper reads `is_admin` + `email` +
  // `name` from the users-row; only `is_admin` actually gates here, the
  // rest are harmless extras the helper ignores at the callsite.
  supabaseMock = buildSupabaseMock([
    { data: { is_admin: true, email: null, name: 'Admin' }, error: null },
  ]);
  setAdminUser();
});

describe('publishProductUpdateAction', () => {
  it('redirecter til / når bruker ikke er admin', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false, email: null, name: null }, error: null },
    ]);
    setAdminUser();
    const { publishProductUpdateAction } = await import('./actions');

    await expect(
      publishProductUpdateAction(fd({ title: 'X', body: 'Y' })),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/');
  });

  it('redirecter med ?error=title_required når tittel mangler', async () => {
    const { publishProductUpdateAction } = await import('./actions');

    await expect(
      publishProductUpdateAction(fd({ title: '   ', body: 'Y' })),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toContain('error=title_required');
  });

  it('redirecter med ?error=body_required når brødtekst mangler', async () => {
    const { publishProductUpdateAction } = await import('./actions');

    await expect(
      publishProductUpdateAction(fd({ title: 'X', body: '' })),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toContain('error=body_required');
  });

  it('redirecter med ?error=link_must_be_internal når lenke ikke starter med /', async () => {
    const { publishProductUpdateAction } = await import('./actions');

    await expect(
      publishProductUpdateAction(
        fd({ title: 'X', body: 'Y', link: 'https://evil.example.com' }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toContain('error=link_must_be_internal');
  });

  it('redirecter med ?error=cta_without_link når cta uten link', async () => {
    const { publishProductUpdateAction } = await import('./actions');

    await expect(
      publishProductUpdateAction(
        fd({ title: 'X', body: 'Y', cta_label: 'Prøv det' }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toContain('error=cta_without_link');
  });

  it('happy path: kaller publishProductUpdate og redirecter med ?published=1', async () => {
    publishMock.mockResolvedValueOnce({
      id: 'pu-1',
      recipientCount: 5,
      failedCount: 0,
    });
    const { publishProductUpdateAction } = await import('./actions');

    await expect(
      publishProductUpdateAction(
        fd({
          title: 'Texas scramble er ute!',
          body: 'Ny modus tilgjengelig.',
          link: '/admin/games/new',
          cta_label: 'Prøv det',
        }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(publishMock).toHaveBeenCalledWith({
      title: 'Texas scramble er ute!',
      body: 'Ny modus tilgjengelig.',
      link: '/admin/games/new',
      cta_label: 'Prøv det',
      createdByUserId: 'admin-1',
    });
    expect(lastRedirect()).toBe('/admin/lanseringer?published=1&recipients=5');
    expect(stampMock).toHaveBeenCalledTimes(1);
    expect(stampMock).toHaveBeenCalledWith('Texas scramble er ute!');
  });

  it('stempler ikke tavla ved valideringsfeil', async () => {
    const { publishProductUpdateAction } = await import('./actions');

    await expect(
      publishProductUpdateAction(fd({ title: '   ', body: 'Y' })),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(stampMock).not.toHaveBeenCalled();
  });

  it('stempler ikke tavla når publiseringen feiler', async () => {
    publishMock.mockRejectedValueOnce(new Error('db nede'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { publishProductUpdateAction } = await import('./actions');

    await expect(
      publishProductUpdateAction(fd({ title: 'X', body: 'Y' })),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/admin/lanseringer?error=publish_failed');
    expect(stampMock).not.toHaveBeenCalled();
  });

  it('best-effort: stampLaunchBoard som avviser gir likevel ?published=1', async () => {
    publishMock.mockResolvedValueOnce({ id: 'pu-2', recipientCount: 3, failedCount: 0 });
    stampMock.mockRejectedValueOnce(new Error('github nede'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { publishProductUpdateAction } = await import('./actions');

    await expect(
      publishProductUpdateAction(fd({ title: 'X', body: 'Y' })),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(stampMock).toHaveBeenCalledWith('X');
    expect(lastRedirect()).toBe('/admin/lanseringer?published=1&recipients=3');
  });

  it('best-effort: stampLaunchBoard som kaster synkront gir likevel ?published=1', async () => {
    publishMock.mockResolvedValueOnce({ id: 'pu-3', recipientCount: 4, failedCount: 0 });
    stampMock.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { publishProductUpdateAction } = await import('./actions');

    await expect(
      publishProductUpdateAction(fd({ title: 'X', body: 'Y' })),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/admin/lanseringer?published=1&recipients=4');
  });

  describe('the same form again', () => {
    const FORM = '22222222-2222-4222-8222-222222222222';
    const publish = async () => {
      const { publishProductUpdateAction } = await import('./actions');
      await expect(
        publishProductUpdateAction(fd({ id: FORM, title: 'X', body: 'Y' })),
      ).rejects.toBeInstanceOf(RedirectError);
      return lastRedirect();
    };

    it('the id of the form goes on to the write', async () => {
      publishMock.mockResolvedValueOnce({ id: FORM, recipientCount: 5, failedCount: 0 });
      expect(await publish()).toBe('/admin/lanseringer?published=1&recipients=5');
      expect(publishMock.mock.calls[0][0].id).toBe(FORM);
    });

    it('an id that is not a uuid is not sent on', async () => {
      publishMock.mockResolvedValueOnce({ id: 'pu-1', recipientCount: 5, failedCount: 0 });
      const { publishProductUpdateAction } = await import('./actions');
      await expect(publishProductUpdateAction(fd({ id: 'x', title: 'X', body: 'Y' }))).rejects.toBeInstanceOf(RedirectError);
      expect(publishMock.mock.calls[0][0].id).toBeUndefined();
    });

    it('a second try answers like the first, and does not mark the board again', async () => {
      publishMock.mockResolvedValueOnce({ id: FORM, recipientCount: 5, failedCount: 0, repeated: 'same' });
      expect(await publish()).toBe('/admin/lanseringer?published=1&recipients=5');
      expect(stampMock).not.toHaveBeenCalled();
    });

    it('a second try with another text says that the first one is out', async () => {
      publishMock.mockResolvedValueOnce({ id: FORM, recipientCount: 5, failedCount: 0, repeated: 'changed' });
      expect(await publish()).toBe('/admin/lanseringer?error=already_published');
      expect(stampMock).not.toHaveBeenCalled();
    });

    it('a field that is filled in wrong keeps the id for the next one', async () => {
      const { publishProductUpdateAction } = await import('./actions');
      await expect(
        publishProductUpdateAction(fd({ id: FORM, title: 'X', body: 'Y', cta_label: 'Se cupen' })),
      ).rejects.toBeInstanceOf(RedirectError);
      expect(lastRedirect()).toBe(`/admin/lanseringer?error=cta_without_link&form=${FORM}`);
      expect(publishMock).not.toHaveBeenCalled();
    });

    it('a failed try keeps the id for the next one', async () => {
      publishMock.mockRejectedValueOnce(new Error('db nede'));
      vi.spyOn(console, 'error').mockImplementation(() => {});
      expect(await publish()).toBe(`/admin/lanseringer?error=publish_failed&form=${FORM}`);
    });
  });
});

describe('editProductUpdateAction', () => {
  it('redirecter til / når bruker ikke er admin', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false, email: null, name: null }, error: null },
    ]);
    setAdminUser();
    const { editProductUpdateAction } = await import('./actions');

    await expect(
      editProductUpdateAction(fd({ id: 'pu-1', title: 'X', body: 'Y' })),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/');
    expect(editMock).not.toHaveBeenCalled();
  });

  it('redirecter med ?error=edit_failed når id mangler', async () => {
    const { editProductUpdateAction } = await import('./actions');

    await expect(
      editProductUpdateAction(fd({ title: 'X', body: 'Y' })),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/admin/lanseringer?error=edit_failed');
    expect(editMock).not.toHaveBeenCalled();
  });

  it('redirecter tilbake til rediger-siden med validerings-feilkode', async () => {
    const { editProductUpdateAction } = await import('./actions');

    await expect(
      editProductUpdateAction(fd({ id: 'pu-1', title: '  ', body: 'Y' })),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(
      '/admin/lanseringer/pu-1/rediger?error=title_required',
    );
    expect(editMock).not.toHaveBeenCalled();
  });

  it('happy path: kaller editProductUpdate og redirecter med ?edited=1', async () => {
    editMock.mockResolvedValueOnce({ notificationCount: 17 });
    const { editProductUpdateAction } = await import('./actions');

    await expect(
      editProductUpdateAction(
        fd({
          id: 'pu-9',
          title: 'Rettet tittel',
          body: 'Rettet tekst.',
          link: '/foreslaa-ide',
          cta_label: 'Foreslå',
        }),
      ),
    ).rejects.toBeInstanceOf(RedirectError);

    expect(editMock).toHaveBeenCalledWith({
      id: 'pu-9',
      title: 'Rettet tittel',
      body: 'Rettet tekst.',
      link: '/foreslaa-ide',
      cta_label: 'Foreslå',
    });
    expect(lastRedirect()).toBe('/admin/lanseringer?edited=1&notifs=17');
  });
});

/** What Next writes in the error behind a redirect is its own business: the answer stays the same. */
describe('a redirect after the write is not a failed write', () => {
  beforeEach(() => {
    redirectMock.mockImplementationOnce((url: string) => {
      throw Object.assign(new RedirectError(url), { message: 'another text' });
    });
  });

  it('a published update', async () => {
    publishMock.mockResolvedValueOnce({ id: 'pu-1', recipientCount: 5, failedCount: 0 });
    const { publishProductUpdateAction } = await import('./actions');
    await expect(publishProductUpdateAction(fd({ title: 'X', body: 'Y' }))).rejects.toBeInstanceOf(RedirectError);
    expect(redirectMock.mock.calls.map(([url]) => url)).toEqual(['/admin/lanseringer?published=1&recipients=5']);
  });

  it('an update that was out already, with another text', async () => {
    publishMock.mockResolvedValueOnce({ id: 'pu-1', recipientCount: 5, failedCount: 0, repeated: 'changed' });
    const { publishProductUpdateAction } = await import('./actions');
    await expect(publishProductUpdateAction(fd({ title: 'X', body: 'Y' }))).rejects.toBeInstanceOf(RedirectError);
    expect(redirectMock.mock.calls.map(([url]) => url)).toEqual(['/admin/lanseringer?error=already_published']);
  });

  it('an edited update', async () => {
    editMock.mockResolvedValueOnce({ notificationCount: 3 });
    const { editProductUpdateAction } = await import('./actions');
    await expect(editProductUpdateAction(fd({ id: 'pu-1', title: 'X', body: 'Y' }))).rejects.toBeInstanceOf(RedirectError);
    expect(redirectMock.mock.calls.map(([url]) => url)).toEqual(['/admin/lanseringer?edited=1&notifs=3']);
  });
});

describe('editProductUpdateAction — a failed write', () => {
  it('goes back to the edit page with edit_failed', async () => {
    editMock.mockRejectedValueOnce(new Error('db nede'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { editProductUpdateAction } = await import('./actions');
    await expect(editProductUpdateAction(fd({ id: 'pu-1', title: 'X', body: 'Y' }))).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/admin/lanseringer/pu-1/rediger?error=edit_failed');
  });
});
