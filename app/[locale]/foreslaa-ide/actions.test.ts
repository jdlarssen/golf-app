import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildSupabaseMock,
  makeLocaleRedirectMock,
  RedirectError,
} from '@/tests/serverActionMocks';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';

/**
 * Co-located test for submitIdea — #984 (Foreslå en idé).
 *
 * Focus (the insert contract + gating; RLS itself is verified live against
 * staging via role/JWT simulation, not mockable here):
 * - empty / oversized text → redirect with ?error=empty, NO insert
 * - unauthenticated → redirect /login
 * - happy path → inserts {user_id, text} into idea_submissions, redirects ?sent=1
 */

const redirectMock = makeLocaleRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string } | string) => redirectMock(arg),
}));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'no' }));

let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => supabaseMock,
}));

// #2207: the admins' addresses come from the admin client (getPrivateUserFields)
// for the ids the submitter's own read returned.
let adminEmailRows: Array<{ id: string; email: string; friend_code: string }> = [];
const adminFake = createAdminClientMock({
  respond: (op) => (op.table === 'users' ? { data: adminEmailRows } : { data: null }),
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => adminFake.client }));

// K10-1 (#3042): the admins a non-admin submitter mails are their co-players.
// Default: admin-1 is one.
const coPlayerIdsMock = vi.fn(async (_userId: string) => ['admin-1']);
vi.mock('@/lib/users/getCoPlayerIds', () => ({
  getCoPlayerIds: (userId: string) => coPlayerIdsMock(userId),
}));

const mailMock = vi.fn(async (..._args: unknown[]) => {});
vi.mock('@/lib/mail/ideaSubmittedNotification', () => ({
  sendIdeaSubmittedNotification: (...args: unknown[]) => mailMock(...args),
}));

const issueMock = vi.fn(async (..._args: unknown[]): Promise<unknown> => ({
  ok: false,
  reason: 'no-token',
}));
vi.mock('@/lib/ideas/githubIdeaIssue', () => ({
  createIdeaIssue: (...args: unknown[]) => issueMock(...args),
}));

const COUNT_OK = { data: null, count: 0, error: null }; // daily-cap count

const userId = '252e1a6f-660c-41a7-a289-5a16aaa4e4a1';

function setAuth(user: { id: string } | null) {
  supabaseMock.auth.getUser = vi.fn(async () => ({ data: { user } })) as unknown as
    typeof supabaseMock.auth.getUser;
}

function lastRedirect(): string | undefined {
  const arg = redirectMock.mock.calls.at(-1)?.[0];
  if (arg == null) return undefined;
  return typeof arg === 'string' ? arg : arg.href;
}

async function run(fd: FormData) {
  const { submitIdea } = await import('./actions');
  try {
    return await submitIdea(fd);
  } catch (err) {
    if (!(err instanceof RedirectError)) throw err;
  }
}

function form(text: string): FormData {
  const fd = new FormData();
  fd.set('text', text);
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  adminFake.reset();
  adminEmailRows = [{ id: 'admin-1', email: 'admin@example.test', friend_code: 'k0de' }];
});

describe('submitIdea', () => {
  it('rejects empty text without touching the database', async () => {
    supabaseMock = buildSupabaseMock([]);
    setAuth({ id: userId });

    await run(form('   '));

    expect(lastRedirect()).toBe('/foreslaa-ide?error=empty');
    expect(supabaseMock.from).not.toHaveBeenCalled();
  });

  it('rejects text over 2000 chars', async () => {
    supabaseMock = buildSupabaseMock([]);
    setAuth({ id: userId });

    await run(form('x'.repeat(2001)));

    expect(lastRedirect()).toBe('/foreslaa-ide?error=empty');
    expect(supabaseMock.from).not.toHaveBeenCalled();
  });

  // #2277: «Si fra» on a course page opens the box with «Om banen X: » in the
  // field. Sending that untouched is an empty idea, and the error keeps ?bane.
  it('treats the untouched course prefill as empty and keeps bane on the error redirect', async () => {
    supabaseMock = buildSupabaseMock([]);
    setAuth({ id: userId });
    const fd = form('Om banen Stiklestad Golfbane: ');
    fd.set('prefill', 'Om banen Stiklestad Golfbane: ');
    fd.set('bane', 'stiklestad-golfbane');

    await run(fd);

    expect(lastRedirect()).toBe('/foreslaa-ide?bane=stiklestad-golfbane&error=empty');
    expect(supabaseMock.from).not.toHaveBeenCalled();
  });

  it('sends the prefill once the golfer has written after it', async () => {
    supabaseMock = buildSupabaseMock([
      COUNT_OK,
      { data: [{ id: 'idea-1' }], error: null },
      { data: { name: 'Per' }, error: null },
      { data: [{ id: 'admin-1', name: 'Jørgen', locale: 'no' }], error: null },
    ]);
    setAuth({ id: userId });
    const fd = form('Om banen Stiklestad Golfbane: hull 7 er par 4');
    fd.set('prefill', 'Om banen Stiklestad Golfbane: ');
    fd.set('bane', 'stiklestad-golfbane');

    await run(fd);

    const insert = supabaseMock.__fromCalls.find(
      (c) => c.table === 'idea_submissions' && c.method === 'insert',
    );
    expect(insert?.args[0]).toEqual({
      user_id: userId,
      text: 'Om banen Stiklestad Golfbane: hull 7 er par 4',
    });
    expect(lastRedirect()).toBe('/foreslaa-ide?sent=1');
  });

  it('redirects unauthenticated users to /login', async () => {
    supabaseMock = buildSupabaseMock([]);
    setAuth(null);

    await run(form('En god idé'));

    expect(lastRedirect()).toBe('/login');
  });

  it('inserts the idea with the caller user_id and redirects to the sent state', async () => {
    supabaseMock = buildSupabaseMock([
      COUNT_OK,
      { data: [{ id: 'idea-1' }], error: null }, // insert .select('id')
      { data: { name: 'Per Spiller' }, error: null }, // submitter name
      {
        data: [{ id: 'admin-1', name: 'Jørgen', locale: 'no' }],
        error: null,
      }, // admins the submitter's own client sees
    ]);
    setAuth({ id: userId });

    await run(form('  Putt-statistikk per hull  '));

    const insert = supabaseMock.__fromCalls.find(
      (c) => c.table === 'idea_submissions' && c.method === 'insert',
    );
    expect(insert?.args[0]).toEqual({ user_id: userId, text: 'Putt-statistikk per hull' });
    expect(mailMock).toHaveBeenCalledTimes(1);
    expect(mailMock).toHaveBeenCalledWith(expect.objectContaining({ to: 'admin@example.test' }));
    expect(lastRedirect()).toBe('/foreslaa-ide?sent=1');
  });

  it('never selects users.email on the submitter\'s client; addresses only for the rows it returned (#2207)', async () => {
    supabaseMock = buildSupabaseMock([
      COUNT_OK,
      { data: [{ id: 'idea-1' }], error: null },
      { data: { name: 'Per' }, error: null },
      { data: [{ id: 'admin-1', name: 'Jørgen', locale: 'no' }], error: null },
    ]);
    setAuth({ id: userId });

    await run(form('En idé'));

    const userSelects = supabaseMock.__fromCalls
      .filter((c) => c.table === 'users' && c.method === 'select')
      .map((c) => String(c.args[0]));
    expect(userSelects.some((cols) => /email/.test(cols))).toBe(false);
    expect(adminFake.ops).toEqual([
      expect.objectContaining({
        table: 'users',
        filters: [{ op: 'in', column: 'id', value: ['admin-1'] }],
      }),
    ]);
  });

  it('a non-admin submitter mails only the admins they share a round with (K10-1)', async () => {
    // From 0263 an organiser who does not play also sees the users rows of
    // the players in their rounds, admins included. Visible is not co-player:
    // admin-2 plays in a round the submitter organises, and gets no mail.
    supabaseMock = buildSupabaseMock([
      COUNT_OK,
      { data: [{ id: 'idea-1' }], error: null },
      { data: { name: 'Per', is_admin: false }, error: null },
      {
        data: [
          { id: 'admin-1', name: 'Jørgen', locale: 'no' },
          { id: 'admin-2', name: 'Kari', locale: 'no' },
        ],
        error: null,
      },
    ]);
    adminEmailRows = [
      { id: 'admin-1', email: 'admin@example.test', friend_code: 'k0de' },
      { id: 'admin-2', email: 'admin2@example.test', friend_code: 'k0d2' },
    ];
    setAuth({ id: userId });

    await run(form('En idé'));

    expect(coPlayerIdsMock).toHaveBeenCalledWith(userId);
    expect(mailMock).toHaveBeenCalledTimes(1);
    expect(mailMock).toHaveBeenCalledWith(expect.objectContaining({ to: 'admin@example.test' }));
  });

  it('an admin submitter still mails every other admin, with no co-player lookup', async () => {
    supabaseMock = buildSupabaseMock([
      COUNT_OK,
      { data: [{ id: 'idea-1' }], error: null },
      { data: { name: 'Jørgen', is_admin: true }, error: null },
      {
        data: [
          { id: userId, name: 'Jørgen', locale: 'no' },
          { id: 'admin-1', name: 'Kari', locale: 'no' },
          { id: 'admin-2', name: 'Ola', locale: 'no' },
        ],
        error: null,
      },
    ]);
    adminEmailRows = [
      { id: 'admin-1', email: 'admin@example.test', friend_code: 'k0de' },
      { id: 'admin-2', email: 'admin2@example.test', friend_code: 'k0d2' },
    ];
    setAuth({ id: userId });

    await run(form('En idé'));

    expect(coPlayerIdsMock).not.toHaveBeenCalled();
    expect(mailMock).toHaveBeenCalledTimes(2);
  });

  it('still reaches the sent state when the admin mail fails (best-effort)', async () => {
    supabaseMock = buildSupabaseMock([
      COUNT_OK,
      { data: [{ id: 'idea-1' }], error: null },
      { data: { name: 'Per' }, error: null },
      { data: [{ id: 'admin-1', name: 'Jørgen', locale: 'no' }], error: null },
    ]);
    setAuth({ id: userId });
    mailMock.mockRejectedValueOnce(new Error('resend down'));

    await run(form('En idé'));

    expect(lastRedirect()).toBe('/foreslaa-ide?sent=1');
  });

  /** The form makes the id of the row, so two presses send one idea. */
  describe('one press, one idea', () => {
    const ID = '5f0c3d1e-8a57-4a53-9d5e-0c1b2a3f4e5d';
    const TAKEN = { data: null, error: { code: '23505', message: 'duplicate key value' } };
    const withId = (text: string) => {
      const fd = form(text);
      fd.set('id', ID);
      return fd;
    };

    it('the row gets the id of the form, and the cap does not count that row', async () => {
      supabaseMock = buildSupabaseMock([COUNT_OK, { data: [{ id: ID }], error: null }]);
      setAuth({ id: userId });
      issueMock.mockResolvedValueOnce({ ok: true });

      await run(withId('En idé'));

      const insert = supabaseMock.__fromCalls.find((c) => c.method === 'insert');
      expect(insert?.args[0]).toEqual({ id: ID, user_id: userId, text: 'En idé' });
      expect(supabaseMock.__fromCalls).toContainEqual({ table: 'idea_submissions', method: 'neq', args: ['id', ID] });
    });

    it('a second try says «sent» and sends nothing more', async () => {
      supabaseMock = buildSupabaseMock([COUNT_OK, TAKEN, { data: { text: 'En idé' }, error: null }]);
      setAuth({ id: userId });

      await run(withId('  En idé '));

      expect(lastRedirect()).toBe('/foreslaa-ide?sent=1');
      expect(issueMock).not.toHaveBeenCalled();
      expect(mailMock).not.toHaveBeenCalled();
    });

    it('a second try with another text says that the first one is sent', async () => {
      supabaseMock = buildSupabaseMock([COUNT_OK, TAKEN, { data: { text: 'En idé' }, error: null }]);
      setAuth({ id: userId });

      expect(await run(withId('En annen idé'))).toBe('already_sent');
      expect(redirectMock).not.toHaveBeenCalled();
      expect(issueMock).not.toHaveBeenCalled();
      expect(mailMock).not.toHaveBeenCalled();
    });

    it.each([
      ['there is no such idea of theirs', { data: null, error: null }],
      ['the read fails', { data: null, error: { message: 'boom' } }],
    ])('an id in use is a failed write when %s', async (_what, read) => {
      supabaseMock = buildSupabaseMock([COUNT_OK, TAKEN, read]);
      setAuth({ id: userId });
      await expect(run(withId('En idé'))).rejects.toBeDefined();
      expect(redirectMock).not.toHaveBeenCalled();
    });

    it.each([
      ['an empty text', '  ', [], '/foreslaa-ide?error=empty'],
      ['the daily cap', 'En idé', [{ data: null, count: 5, error: null }], '/foreslaa-ide?error=rate'],
    ])('%s keeps the id of the form', async (_what, text, queue, href) => {
      supabaseMock = buildSupabaseMock(queue);
      setAuth({ id: userId });
      await run(withId(text));
      expect(lastRedirect()).toBe(`${href}&form=${ID}`);
    });
  });

  describe('GitHub issue', () => {
    const issueOk = { ok: true, number: 4000, url: 'https://github.com/x/y/issues/4000' };

    it('publishes the idea text only and sends no admin mail when the issue is created', async () => {
      supabaseMock = buildSupabaseMock([COUNT_OK, { data: [{ id: 'idea-1' }], error: null }]);
      setAuth({ id: userId });
      issueMock.mockResolvedValueOnce(issueOk);

      await run(form('Putt-statistikk per hull'));

      expect(issueMock).toHaveBeenCalledTimes(1);
      const [text, adminUrl] = issueMock.mock.calls[0]!;
      expect(text).toBe('Putt-statistikk per hull');
      expect(String(adminUrl)).toMatch(/\/admin\/ideer$/);
      expect(issueMock.mock.calls[0]).toHaveLength(2); // nothing about the player
      expect(mailMock).not.toHaveBeenCalled();
      expect(supabaseMock.__fromCalls.some((c) => c.table === 'users')).toBe(false);
      expect(lastRedirect()).toBe('/foreslaa-ide?sent=1');
    });

    it('falls back to the admin mail when the issue fails, and the idea is still stored', async () => {
      supabaseMock = buildSupabaseMock([
        COUNT_OK,
        { data: [{ id: 'idea-1' }], error: null },
        { data: { name: 'Per' }, error: null },
        { data: [{ id: 'admin-1', name: 'Jørgen', locale: 'no' }], error: null },
      ]);
      setAuth({ id: userId });
      issueMock.mockResolvedValueOnce({ ok: false, reason: 'github-error' });

      await run(form('En idé'));

      expect(
        supabaseMock.__fromCalls.some((c) => c.table === 'idea_submissions' && c.method === 'insert'),
      ).toBe(true);
      expect(mailMock).toHaveBeenCalledTimes(1);
      expect(lastRedirect()).toBe('/foreslaa-ide?sent=1');
    });

    it('never publishes a course report; it goes by mail', async () => {
      supabaseMock = buildSupabaseMock([
        COUNT_OK,
        { data: [{ id: 'idea-1' }], error: null },
        { data: { name: 'Per' }, error: null },
        { data: [{ id: 'admin-1', name: 'Jørgen', locale: 'no' }], error: null },
      ]);
      setAuth({ id: userId });
      const fd = form('Om banen X: hull 7 er par 4');
      fd.set('prefill', 'Om banen X: ');
      fd.set('bane', 'x');

      await run(fd);

      expect(issueMock).not.toHaveBeenCalled();
      expect(mailMock).toHaveBeenCalledTimes(1);
    });

    it('stops at the daily cap before storing or publishing anything', async () => {
      supabaseMock = buildSupabaseMock([{ data: null, count: 5, error: null }]);
      setAuth({ id: userId });

      await run(form('Enda en idé'));

      expect(lastRedirect()).toBe('/foreslaa-ide?error=rate');
      expect(
        supabaseMock.__fromCalls.some((c) => c.method === 'insert'),
      ).toBe(false);
      expect(issueMock).not.toHaveBeenCalled();
      expect(mailMock).not.toHaveBeenCalled();
    });

    it('keeps the idea but does not publish when the cap count fails', async () => {
      supabaseMock = buildSupabaseMock([
        { data: null, count: null, error: { message: 'boom' } },
        { data: [{ id: 'idea-1' }], error: null },
        { data: { name: 'Per' }, error: null },
        { data: [{ id: 'admin-1', name: 'Jørgen', locale: 'no' }], error: null },
      ]);
      setAuth({ id: userId });

      await run(form('En idé'));

      expect(issueMock).not.toHaveBeenCalled();
      expect(mailMock).toHaveBeenCalledTimes(1);
      expect(lastRedirect()).toBe('/foreslaa-ide?sent=1');
    });
  });
});
