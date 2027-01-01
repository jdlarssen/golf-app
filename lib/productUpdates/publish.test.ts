import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildSupabaseMock, type QueryResult } from '@/tests/serverActionMocks';

/**
 * #2201: news about Tørny goes to signed-up, live accounts only. A guest or an
 * anonymised account can never read the row, so it never gets one.
 *
 * Query order on the admin client:
 *   [0] product_updates.insert(...).select('id').single()
 *   [1] users.select('id')...range(0, 999).returns()  (one short page ends it)
 */

let adminMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => adminMock,
}));

const notifyMock = vi.fn(async () => ({ shouldAlsoSendMail: false }));
vi.mock('@/lib/notifications/notify', () => ({
  notify: (...args: unknown[]) => notifyMock(...(args as [])),
}));

const UPDATE_ID = '00000000-0000-0000-0000-0000000000aa';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('publishProductUpdate', () => {
  it('reads recipients without guests and deleted accounts, and notifies each', async () => {
    adminMock = buildSupabaseMock([
      { data: { id: UPDATE_ID }, error: null },
      { data: [{ id: 'u1' }, { id: 'u2' }], error: null },
    ]);
    const { publishProductUpdate } = await import('./publish');

    const result = await publishProductUpdate({
      title: 'Nytt',
      body: 'Tekst',
      createdByUserId: 'admin-1',
    });

    const userCalls = adminMock.__fromCalls.filter((c) => c.table === 'users');
    expect(userCalls).toContainEqual(expect.objectContaining({ method: 'eq', args: ['is_guest', false] }));
    expect(userCalls).toContainEqual(expect.objectContaining({ method: 'is', args: ['deleted_at', null] }));
    expect(notifyMock).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ id: UPDATE_ID, recipientCount: 2, failedCount: 0 });
  });
});

/** The form makes the id, so the same press again finds the row from the first. */
describe('publishProductUpdate — the same form again', () => {
  const TAKEN = { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "product_updates_pkey"' } };
  const ROW = { title: 'Nytt', body: 'Tekst', link: '/cup', cta_label: 'Se cupen' };
  const input = { id: UPDATE_ID, title: ' Nytt ', body: 'Tekst', link: '/cup', cta_label: 'Se cupen', createdByUserId: 'admin-1' };
  const run = async (queue: QueryResult[], over: Partial<typeof input> = {}) => {
    adminMock = buildSupabaseMock(queue);
    const { publishProductUpdate } = await import('./publish');
    return publishProductUpdate({ ...input, ...over });
  };
  const calls = (table: string, method: string) =>
    adminMock.__fromCalls.filter((c) => c.table === table && c.method === method).map((c) => c.args);

  it('the row gets the id from the form, and everyone is notified once', async () => {
    const result = await run([{ data: { id: UPDATE_ID }, error: null }, { data: [{ id: 'u1' }], error: null }]);
    expect(calls('product_updates', 'insert')[0][0]).toMatchObject({ id: UPDATE_ID, title: 'Nytt' });
    expect(notifyMock).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ id: UPDATE_ID, recipientCount: 1, failedCount: 0 });
  });

  it('a second try notifies nobody, and answers with how many got the first', async () => {
    const result = await run([TAKEN, { data: ROW, error: null }, { count: 40, error: null }]);
    expect(result).toEqual({ id: UPDATE_ID, recipientCount: 40, failedCount: 0, repeated: 'same' });
    expect(notifyMock).not.toHaveBeenCalled();
    expect(calls('product_updates', 'insert')).toHaveLength(1);
    expect(calls('product_updates', 'eq')).toEqual([['id', UPDATE_ID], ['created_by', 'admin-1']]);
    expect(calls('notifications', 'eq')).toEqual([['kind', 'product_update'], ['payload->>source_id', UPDATE_ID]]);
  });

  it.each([{ title: 'Nyere' }, { body: 'Annen tekst' }, { link: '/liga' }, { cta_label: '' }])(
    'the text was changed between the tries (%j): says so, and changes nothing',
    async (over) => {
      const result = await run([TAKEN, { data: ROW, error: null }, { count: 40, error: null }], over);
      expect(result.repeated).toBe('changed');
      expect(notifyMock).not.toHaveBeenCalled();
      expect(calls('product_updates', 'update')).toHaveLength(0);
    },
  );

  it.each([
    ['the id belongs to someone else', [TAKEN, { data: null, error: null }]],
    ['the first row cannot be read', [TAKEN, { data: null, error: { message: 'boom' } }]],
    ['the notifications cannot be counted', [TAKEN, { data: ROW, error: null }, { count: null, error: { message: 'boom' } }]],
    ['another error than a taken id', [{ data: null, error: { code: '23503', message: 'fk' } }, { data: ROW, error: null }, { count: 40, error: null }]],
  ] as Array<[string, QueryResult[]]>)('%s: a failed try', async (_what, queue) => {
    await expect(run(queue)).rejects.toThrow('publishProductUpdate');
    expect(notifyMock).not.toHaveBeenCalled();
  });
});
