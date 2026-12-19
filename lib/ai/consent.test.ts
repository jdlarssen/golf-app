import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { aiAllowedUserIds, readAiAllowedUserIds, readAiAllowedUserIdsOrNull, readOwnAiConsent } =
  await import('./consent');

type Answer = { data: unknown; error: unknown };
const NO_GUESTS: Answer = { data: [], error: null };

/**
 * The client is the system boundary. `consents` answers every `ai_consents`
 * read and `users` every `users` read. A list answer is filtered the way
 * PostgREST would (`.in`, `.eq`, `.is`), so a filter the reader leaves out
 * shows in the result. Each read's table and the ids its `.in()` asked for
 * are recorded.
 */
function fakeClient(consents: Answer, users: Answer = NO_GUESTS) {
  const reads: { table: string; ids: string[] }[] = [];
  const from = vi.fn((table: string) => {
    const answer = table === 'users' ? users : consents;
    const filters: ((row: Record<string, unknown>) => boolean)[] = [];
    const builder = {
      select: () => builder,
      in: (col: string, ids: string[]) => {
        reads.push({ table, ids });
        filters.push((row) => ids.includes(row[col] as string));
        return builder;
      },
      eq: (col: string, value: unknown) => {
        filters.push((row) => row[col] === value);
        return builder;
      },
      is: (col: string, value: unknown) => {
        filters.push((row) => row[col] === value);
        return builder;
      },
      maybeSingle: () => Promise.resolve(answer),
      then: (onDone: (a: Answer) => unknown, onFail?: (e: unknown) => unknown) =>
        Promise.resolve(
          Array.isArray(answer.data)
            ? {
                ...answer,
                data: answer.data.filter((row: Record<string, unknown>) =>
                  filters.every((keep) => keep(row)),
                ),
              }
            : answer,
        ).then(onDone, onFail),
    };
    return builder;
  });
  const idsRead = (table: string) => reads.filter((r) => r.table === table).map((r) => r.ids);
  return { client: { from } as never, idsRead, from };
}

/** A row in `users` as the guest read sees it. */
const user = (id: string, isGuest: boolean, deletedAt: string | null = null) => ({
  id,
  is_guest: isGuest,
  deleted_at: deletedAt,
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('aiAllowedUserIds', () => {
  it.each([
    ['ja', [{ user_id: 'a', granted: true }], ['a']],
    ['nei', [{ user_id: 'a', granted: false }], []],
    ['ingen rad', [], []],
    [
      'blandet',
      [
        { user_id: 'a', granted: true },
        { user_id: 'b', granted: false },
        { user_id: 'd', granted: true },
      ],
      ['a', 'd'],
    ],
  ])('%s', (_label, rows, expected) => {
    expect([...aiAllowedUserIds(['a', 'b', 'c', 'd'], rows, [])].sort()).toEqual(expected);
  });

  it('ignores a row for a user that was not asked about', () => {
    expect([...aiAllowedUserIds(['a'], [{ user_id: 'z', granted: true }], [])]).toEqual([]);
  });

  // #3106: a guest has no account and cannot answer, so no row means yes. A
  // row is the guest's own answer, or an objection an administrator put in,
  // and it always wins.
  it.each([
    ['gjest uten rad', [], ['g']],
    ['gjest med nei-rad', [{ user_id: 'g', granted: false }], []],
    ['gjest med ja-rad', [{ user_id: 'g', granted: true }], ['g']],
  ])('%s', (_label, rows, expected) => {
    expect([...aiAllowedUserIds(['g', 'u'], rows, ['g'])]).toEqual(expected);
  });

  it('keeps a user who is not a guest at no without a row', () => {
    expect([...aiAllowedUserIds(['g', 'u'], [], ['g'])]).toEqual(['g']);
  });

  it('ignores a guest that was not asked about', () => {
    expect([...aiAllowedUserIds(['a'], [], ['z'])]).toEqual([]);
  });
});

describe('readAiAllowedUserIds', () => {
  it('returns the users who said yes', async () => {
    const { client } = fakeClient({
      data: [
        { user_id: 'a', granted: true },
        { user_id: 'b', granted: false },
      ],
      error: null,
    });
    expect([...(await readAiAllowedUserIds(client, ['a', 'b', 'c']))]).toEqual(['a']);
  });

  it('fails closed: a read error gives an empty set and is logged', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { client } = fakeClient({ data: null, error: { message: 'boom' } });
    expect((await readAiAllowedUserIds(client, ['a'])).size).toBe(0);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringMatching(/^\[aiConsent\]/), expect.anything());
  });

  // #2561: the Kavalkade must tell a failed read from «nobody said yes», so a
  // read error does not store a year without an opening text.
  it('the OrNull variant gives null on a read error, and the same set otherwise', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = fakeClient({ data: null, error: { message: 'boom' } });
    expect(await readAiAllowedUserIdsOrNull(failing.client, ['a'])).toBeNull();
    const working = fakeClient({ data: [{ user_id: 'a', granted: true }], error: null });
    expect([...((await readAiAllowedUserIdsOrNull(working.client, ['a'])) ?? [])]).toEqual(['a']);
  });

  it('asks nothing for an empty list', async () => {
    const { client, from } = fakeClient({ data: [], error: null });
    expect((await readAiAllowedUserIds(client, [])).size).toBe(0);
    expect(from).not.toHaveBeenCalled();
  });

  it('reads a long list in chunks small enough for the URL, for the answers and the guests', async () => {
    const ids = Array.from({ length: 250 }, (_, i) => `u${i}`);
    const { client, idsRead } = fakeClient({ data: [], error: null });
    await readAiAllowedUserIds(client, ids);
    for (const table of ['ai_consents', 'users']) {
      expect(idsRead(table).flat(), table).toEqual(ids);
      expect(Math.max(...idsRead(table).map((c) => c.length)), table).toBeLessThanOrEqual(100);
    }
  });

  // #3106: a guest without a row is a yes. A deleted guest and a user with an
  // account are not.
  it('adds the guests without a row, but not a deleted guest or a guest who said no', async () => {
    const { client } = fakeClient(
      {
        data: [
          { user_id: 'a', granted: true },
          { user_id: 'g2', granted: false },
        ],
        error: null,
      },
      {
        data: [user('a', false), user('u', false), user('g1', true), user('g2', true), user('g3', true, '2026-12-01T10:00:00Z')],
        error: null,
      },
    );
    expect([...(await readAiAllowedUserIds(client, ['a', 'u', 'g1', 'g2', 'g3']))].sort()).toEqual(['a', 'g1']);
  });

  it('fails closed when the guests cannot be read: null for the OrNull variant, an empty set otherwise', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const consents = { data: [{ user_id: 'a', granted: true }], error: null };
    const failingGuests = { data: null, error: { message: 'boom' } };
    expect(await readAiAllowedUserIdsOrNull(fakeClient(consents, failingGuests).client, ['a', 'g'])).toBeNull();
    expect((await readAiAllowedUserIds(fakeClient(consents, failingGuests).client, ['a', 'g'])).size).toBe(0);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringMatching(/^\[aiConsent\]/), expect.anything());
  });
});

describe('readOwnAiConsent', () => {
  it.each([
    ['ja', { granted: true }, true],
    ['nei', { granted: false }, false],
    ['ingen rad', null, null],
  ])('%s', async (_label, row, expected) => {
    const { client } = fakeClient({ data: row, error: null });
    expect(await readOwnAiConsent(client)).toBe(expected);
  });

  it('throws on a read error, so a page never shows a guessed answer', async () => {
    const { client } = fakeClient({ data: null, error: { message: 'boom' } });
    await expect(readOwnAiConsent(client)).rejects.toThrow(/aiConsent/);
  });
});
