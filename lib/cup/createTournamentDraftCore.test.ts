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

let admin: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => admin }));

const STORED_FIELDS = {
  name: 'Høstcupen',
  team_1_name: 'Nord',
  team_2_name: 'Sør',
  fourball_allowance_pct: 90,
  foursomes_allowance_pct: 50,
  greensome_allowance_pct: 60,
  chapman_allowance_pct: 60,
  gruesome_allowance_pct: 60,
  win_points: 1,
  tie_points: 0.5,
};

/** What the server reads about the cup that has the id. `null`: not the caller's. */
type Stored = { status: string; matches?: number; players?: number; readFails?: boolean } | null;

async function create(
  writes: QueryResult[],
  { stored = null, ...over }: { id?: string; values?: CupDraftValues; stored?: Stored } = { id: ID },
) {
  const db = buildSupabaseMock(writes);
  admin = buildSupabaseMock([], {}, {
    byTable: {
      tournaments: [{ data: stored && { ...STORED_FIELDS, status: stored.status }, error: null }],
      games: [stored?.readFails ? { data: null, error: { message: 'boom' } } : { data: null, count: stored?.matches ?? 0, error: null }],
      tournament_participants: [{ data: null, count: stored?.players ?? 0, error: null }],
    },
  });
  const result = await createTournamentDraftCore(db as unknown as Parameters<typeof createTournamentDraftCore>[0], {
    userId: ME,
    groupId: null,
    values,
    ...over,
  });
  return { result, of: (method: string) => db.__fromCalls.filter((c) => c.method === method) };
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
    const { result, of } = await create([TAKEN, { data: [{ id: ID }], error: null }], { id: ID, stored: { status: 'draft' } });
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
    expect(of('eq').map((c) => c.args)).toEqual([
      ['id', ID],
      ['created_by', ME],
      ['status', 'draft'],
    ]);
  });

  it.each([
    ['has matches', { status: 'draft', matches: 1 }],
    ['has players', { status: 'draft', players: 1 }],
    ['is no longer a draft', { status: 'active' }],
  ])('an own cup that %s is given back as it is', async (_what, stored) => {
    const { result, of } = await create([TAKEN], { id: ID, stored });
    expect(result).toEqual({ ok: true, id: ID });
    expect(of('update')).toHaveLength(0);
  });

  it.each([
    ['another name', { status: 'draft', matches: 1 }, { name: 'Vårcupen' }],
    ['other points', { status: 'draft', players: 1 }, { winPoints: 2 }],
    ['another team', { status: 'active' }, { team2: 'Vest' }],
  ])('a form with %s: the cup that is in use is kept, and the caller hears that it differs', async (_what, stored, change) => {
    const { result, of } = await create([TAKEN], { id: ID, stored, values: { ...values, ...change } });
    expect(result).toEqual({ ok: true, id: ID, differs: true });
    expect(of('update')).toHaveLength(0);
  });

  it('the cup was started before the names were changed: the caller hears that it differs', async () => {
    const { result } = await create([TAKEN, { data: [], error: null }], {
      id: ID,
      stored: { status: 'draft' },
      values: { ...values, name: 'Vårcupen' },
    });
    expect(result).toEqual({ ok: true, id: ID, differs: true });
  });

  it('the id belongs to someone else: a plain no, and nothing is changed', async () => {
    const { result, of } = await create([TAKEN], { id: ID, stored: null });
    expect(result).toEqual({ ok: false, error: 'cup_insert_failed' });
    expect(of('update')).toHaveLength(0);
    expect(admin.__fromCalls.filter((c) => c.table === 'tournaments' && c.method === 'eq').map((c) => c.args)).toEqual([
      ['id', ID],
      ['created_by', ME],
    ]);
  });

  it('the matches could not be read: a failed write, and nothing is changed', async () => {
    const { result, of } = await create([TAKEN], { id: ID, stored: { status: 'draft', readFails: true } });
    expect(result).toEqual({ ok: false, error: 'cup_insert_failed' });
    expect(of('update')).toHaveLength(0);
  });

  it('another unique rule than the id is a failed write', async () => {
    const other = { code: '23505', message: 'duplicate key value violates unique constraint "tournaments_short_id_unique"' };
    const { result } = await create([{ data: null, error: other }], { id: ID, stored: { status: 'draft' } });
    expect(result).toEqual({ ok: false, error: 'cup_insert_failed' });
  });

  it.each([
    ['blocked_word', { code: 'P0001', message: 'blocked_word' }],
    ['cup_insert_failed', { message: 'boom' }],
  ])('the second try is refused: %s', async (error, refusal) => {
    const { result } = await create([TAKEN, { data: null, error: refusal }], { id: ID, stored: { status: 'draft' } });
    expect(result).toEqual({ ok: false, error });
  });
});
