// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { buildSupabaseMock, type QueryResult } from '@/tests/serverActionMocks';
import { createTournamentDraftCore } from './setupCore';
import type { CupDraftValues } from './parseCupDraftForm';

/**
 * Type A (#3174): the app makes the cup's id, so a second try after a lost
 * answer finds the cup from the first one instead of making another.
 */

vi.mock('@/lib/games/expireGameCache', () => ({ expireGameCache: vi.fn() }));
vi.mock('@/lib/i18n/revalidateLocalePath', () => ({ revalidatePath: vi.fn() }));

const ID = '22222222-2222-4222-8222-222222222222';
const ME = '11111111-1111-4111-8111-111111111111';
const values: CupDraftValues = {
  name: 'Høstcupen',
  team1: 'Nord',
  team2: 'Sør',
  fourballAllowance: 90,
  foursomesAllowance: 50,
  greensomeAllowance: 60,
  chapmanAllowance: 60,
  gruesomeAllowance: 60,
  winPoints: undefined,
  tiePoints: undefined,
};
const TAKEN: QueryResult = {
  data: null,
  error: { code: '23505', message: 'duplicate key value violates unique constraint "tournaments_pkey"' },
};

async function create(queue: QueryResult[], over: { id?: string; values?: CupDraftValues } = { id: ID }) {
  const db = buildSupabaseMock(queue);
  const result = await createTournamentDraftCore(db as unknown as Parameters<typeof createTournamentDraftCore>[0], {
    userId: ME,
    groupId: null,
    values,
    ...over,
  });
  return { result, calls: db.__fromCalls, of: (method: string) => db.__fromCalls.filter((c) => c.method === method) };
}

describe('createTournamentDraftCore', () => {
  it('without an id: the database makes it, as before', async () => {
    const { result, of } = await create([{ data: { id: 'ny' }, error: null }], {});
    expect(result).toEqual({ ok: true, id: 'ny' });
    expect(of('insert')[0].args[0]).not.toHaveProperty('id');
  });

  it('a new id is the id of the cup', async () => {
    const { result, of } = await create([{ data: { id: ID }, error: null }]);
    expect(result).toEqual({ ok: true, id: ID });
    expect(of('insert')[0].args[0]).toMatchObject({ id: ID, name: 'Høstcupen', created_by: ME });
    expect(of('update')).toHaveLength(0);
  });

  it('the second try gets the same cup, with the names as they are now', async () => {
    const { result, of } = await create([TAKEN, { data: [{ id: ID }], error: null }]);
    expect(result).toEqual({ ok: true, id: ID });
    expect(of('insert')).toHaveLength(1);
    // Emptied points go back to the database's own 1 and 0.5.
    expect(of('update')[0].args[0]).toMatchObject({
      name: 'Høstcupen',
      team_1_name: 'Nord',
      team_2_name: 'Sør',
      win_points: 1,
      tie_points: 0.5,
    });
    // Only the caller's own cup, and only while it is a draft.
    expect(of('eq').map((c) => c.args)).toEqual([
      ['id', ID],
      ['created_by', ME],
      ['status', 'draft'],
    ]);
  });

  it('an own cup that is no longer a draft is given back, not changed', async () => {
    const { result } = await create([TAKEN, { data: [], error: null }, { data: { id: ID }, error: null }]);
    expect(result).toEqual({ ok: true, id: ID });
  });

  it('the id belongs to someone else: a plain no', async () => {
    const { result, of } = await create([TAKEN, { data: [], error: null }, { data: null, error: null }]);
    expect(result).toEqual({ ok: false, error: 'cup_insert_failed' });
    expect(of('eq').map((c) => c.args).slice(-2)).toEqual([
      ['id', ID],
      ['created_by', ME],
    ]);
  });

  it('another unique rule than the id is a failed write', async () => {
    const other = { code: '23505', message: 'duplicate key value violates unique constraint "tournaments_short_id_unique"' };
    const { result, of } = await create([{ data: null, error: other }]);
    expect(result).toEqual({ ok: false, error: 'cup_insert_failed' });
    expect(of('update')).toHaveLength(0);
  });

  it('the word filter also answers on the second try', async () => {
    const { result } = await create([TAKEN, { data: null, error: { code: 'P0001', message: 'blocked_word' } }]);
    expect(result).toEqual({ ok: false, error: 'blocked_word' });
  });

  it.each([
    ['the update', [TAKEN, { data: null, error: { message: 'boom' } }]],
    ['the read', [TAKEN, { data: [], error: null }, { data: null, error: { message: 'boom' } }]],
  ] as Array<[string, QueryResult[]]>)('%s fails: a failed write', async (_what, queue) => {
    expect((await create(queue)).result).toEqual({ ok: false, error: 'cup_insert_failed' });
  });
});
