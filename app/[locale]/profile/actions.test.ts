import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildSupabaseMock,
  makeLocaleRedirectMock,
  RedirectError,
} from '@/tests/serverActionMocks';

/**
 * Unit tests for profile server-actions.
 *
 * Scoped to the trap-#2 fix in updateProfile: a 0-row UPDATE (no matching
 * users row) must come back as error 'unknown', not silently report success.
 */

const redirectMock = makeLocaleRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string } | string) =>
    redirectMock(typeof arg === 'string' ? arg : arg.href),
}));
vi.mock('next-intl/server', () => ({
  getLocale: async () => 'no',
}));

let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => supabaseMock,
}));

const { revalidatePath } = vi.hoisted(() => ({ revalidatePath: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath }));

const recomputeMock = vi.fn(async () => ({ updated: 0 }));
vi.mock('@/lib/games/recomputeCourseHandicap', () => ({
  recomputeCourseHandicapForUser: (...args: unknown[]) => recomputeMock(...(args as [])),
}));

const userIdMock = vi.fn(async (): Promise<string | null> => 'user-1');
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: () => userIdMock() }));

function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [k, v] of Object.entries(entries)) data.set(k, v);
  return data;
}

/** Valid form data that passes all validation gates. */
const validForm = fd({
  name: 'Ola Nordmann',
  nickname: '',
  hcp_index: '12.4',
  gender: 'mens',
  level: 'normal',
});

const IDLE = { error: null };

function lastRedirect(): string | undefined {
  const arg = redirectMock.mock.calls.at(-1)?.[0];
  if (arg === undefined) return undefined;
  return typeof arg === 'string' ? arg : arg.href;
}

beforeEach(() => {
  vi.clearAllMocks();
  // Default: authenticated user
  supabaseMock = buildSupabaseMock([]);
  supabaseMock.auth.getUser = vi.fn(async () => ({
    data: { user: { id: 'user-1' } },
    error: null,
  }));
});

describe('updateProfile — trap #2: 0-row UPDATE treated as failure', () => {
  it('returns error unknown when the UPDATE matches 0 rows, and stays on the form', async () => {
    // Simulate PostgREST returning no rows (user not found / RLS blocked write)
    supabaseMock = buildSupabaseMock([{ data: [], error: null }]);
    supabaseMock.auth.getUser = vi.fn(async () => ({
      data: { user: { id: 'user-1' } },
      error: null,
    }));

    const { updateProfile } = await import('./actions');

    // A refusal comes back to the form, which keeps what was typed (audit 2026-11-20).
    await expect(updateProfile(IDLE, validForm)).resolves.toEqual({ error: 'unknown' });

    expect(lastRedirect()).toBeUndefined();
  });
});

describe('updateProfile — asks back only the id (#2207)', () => {
  it('never asks for every column back: users.email/friend_code are not readable to the player', async () => {
    supabaseMock = buildSupabaseMock([{ data: [{ id: 'user-1' }], error: null }]);
    supabaseMock.auth.getUser = vi.fn(async () => ({
      data: { user: { id: 'user-1' } },
      error: null,
    }));

    const { updateProfile } = await import('./actions');
    await expect(updateProfile(IDLE, validForm)).rejects.toBeInstanceOf(RedirectError);

    const selects = supabaseMock.__fromCalls.filter(
      (c) => c.table === 'users' && c.method === 'select',
    );
    expect(selects.map((c) => c.args)).toEqual([['id']]);
  });
});

// The browser's «back» reads the page from Next's own store. Only a save that
// says the page has changed empties it, so the form gets the new values.
describe('updateProfile — «back» after a save', () => {
  it('a save says that Profil has changed, a refused one does not', async () => {
    const { updateProfile } = await import('./actions');
    const save = (rows: { id: string }[]) => {
      supabaseMock = buildSupabaseMock([{ data: rows, error: null }]);
      supabaseMock.auth.getUser = vi.fn(async () => ({ data: { user: { id: 'user-1' } }, error: null }));
      return updateProfile(IDLE, validForm);
    };
    await expect(save([])).resolves.toEqual({ error: 'unknown' });
    expect(revalidatePath).not.toHaveBeenCalled();
    await expect(save([{ id: 'user-1' }])).rejects.toBeInstanceOf(RedirectError);
    expect(revalidatePath).toHaveBeenCalledWith('/profile');
  });
});

describe('updateProfile — recomputes frozen course handicaps after a hcp edit', () => {
  // Ryder Cup 2026-regresjonen: en spiller retter et glemt plusshandicap-fortegn
  // her mens runden er i gang. Uten dette kallet blir de frosne banehandicapene
  // stående på den gamle verdien ut runden.
  it('passes the SIGNED hcp (plus-handicap → negative) to the recompute', async () => {
    supabaseMock = buildSupabaseMock([{ data: [{ id: 'user-1' }], error: null }]);
    supabaseMock.auth.getUser = vi.fn(async () => ({
      data: { user: { id: 'user-1' } },
      error: null,
    }));

    const { updateProfile } = await import('./actions');
    const form = fd({
      name: 'Sander',
      nickname: '',
      hcp_index: '2.2',
      hcp_plus: 'on',
      gender: 'mens',
      level: 'normal',
    });

    await expect(updateProfile(IDLE, form)).rejects.toBeInstanceOf(RedirectError);

    expect(recomputeMock).toHaveBeenCalledWith('user-1', -2.2);
  });

  it('does not run the recompute when the UPDATE affected 0 rows', async () => {
    supabaseMock = buildSupabaseMock([{ data: [], error: null }]);
    supabaseMock.auth.getUser = vi.fn(async () => ({
      data: { user: { id: 'user-1' } },
      error: null,
    }));

    const { updateProfile } = await import('./actions');

    await expect(updateProfile(IDLE, validForm)).resolves.toEqual({ error: 'unknown' });

    expect(recomputeMock).not.toHaveBeenCalled();
  });
});

describe('updateProfile — #1064 empty gender preserves the existing value', () => {
  it('omits gender from the update payload when the form submits it empty', async () => {
    supabaseMock = buildSupabaseMock([{ data: [{ id: 'user-1' }], error: null }]);
    supabaseMock.auth.getUser = vi.fn(async () => ({
      data: { user: { id: 'user-1' } },
      error: null,
    }));

    const { updateProfile } = await import('./actions');
    const form = fd({
      name: 'Ola Nordmann',
      nickname: '',
      hcp_index: '12.4',
      gender: '',
      level: 'normal',
    });

    await expect(updateProfile(IDLE, form)).rejects.toBeInstanceOf(RedirectError);

    const updateCall = supabaseMock.__fromCalls.find(
      (c) => c.table === 'users' && c.method === 'update',
    );
    expect(updateCall).toBeDefined();
    expect(updateCall!.args[0]).not.toHaveProperty('gender');
  });

  it('still rejects a present-but-invalid gender value', async () => {
    supabaseMock = buildSupabaseMock([]);
    supabaseMock.auth.getUser = vi.fn(async () => ({
      data: { user: { id: 'user-1' } },
      error: null,
    }));

    const { updateProfile } = await import('./actions');
    const form = fd({
      name: 'Ola Nordmann',
      nickname: '',
      hcp_index: '12.4',
      gender: 'bogus',
      level: 'normal',
    });

    await expect(updateProfile(IDLE, form)).resolves.toEqual({ error: 'gender_required' });
    expect(lastRedirect()).toBeUndefined();
  });

  it('still saves a valid gender value when the form provides one', async () => {
    supabaseMock = buildSupabaseMock([{ data: [{ id: 'user-1' }], error: null }]);
    supabaseMock.auth.getUser = vi.fn(async () => ({
      data: { user: { id: 'user-1' } },
      error: null,
    }));

    const { updateProfile } = await import('./actions');

    await expect(updateProfile(IDLE, validForm)).rejects.toBeInstanceOf(RedirectError);

    const updateCall = supabaseMock.__fromCalls.find(
      (c) => c.table === 'users' && c.method === 'update',
    );
    expect(updateCall!.args[0]).toMatchObject({ gender: 'mens' });
  });
});

describe('toggleProductUpdates — the switch «Månedsbrev og spørreskjema på e-post» (#3044)', () => {
  const toggle = async (optIn: boolean, rows: { id: string }[] = [{ id: 'user-1' }]) => {
    supabaseMock = buildSupabaseMock([{ data: rows, error: null }]);
    const { toggleProductUpdates } = await import('./actions');
    const result = await toggleProductUpdates(optIn);
    const calls = supabaseMock.__fromCalls.filter((c) => c.table === 'users');
    return { result, written: calls.find((c) => c.method === 'update')?.args[0], calls };
  };

  it('off writes when, on writes null, in the column both senders read, on the own row', async () => {
    const off = await toggle(false);
    expect(off.result).toEqual({ ok: true });
    expect(off.written).toEqual({
      product_updates_unsubscribed_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/),
    });
    expect(off.calls.find((c) => c.method === 'eq')?.args).toEqual(['id', 'user-1']);

    const on = await toggle(true);
    expect(on.result).toEqual({ ok: true });
    expect(on.written).toEqual({ product_updates_unsubscribed_at: null });
  });

  it('a saved choice says that Profil has changed, a failed one does not', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    await toggle(true, []);
    expect(revalidatePath).not.toHaveBeenCalled();
    await toggle(true);
    expect(revalidatePath).toHaveBeenCalledWith('/profile');
    err.mockRestore();
  });

  it('a write that hit no row is not reported as saved', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(toggle(false, [])).resolves.toMatchObject({ result: { ok: false } });
    err.mockRestore();
  });

  it('writes nothing when nobody is logged in', async () => {
    userIdMock.mockResolvedValueOnce(null);
    await expect(toggle(false)).resolves.toMatchObject({ result: { ok: false }, calls: [] });
  });
});
