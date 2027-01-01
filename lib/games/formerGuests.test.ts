// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock, type QueryOp, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';

/** Type A (#3174): a guest who has got an account is an ordinary player in the round. */

let answer: (op: QueryOp) => QueryResponse;
const fake = createAdminClientMock({ respond: (op) => answer(op) });
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));

import { releaseFormerGuests } from './formerGuests';

const row = (id: string, isGuest: boolean | null) => ({ id, users: isGuest === null ? null : { is_guest: isGuest } });
const updates = () => fake.ops.filter((op) => op.kind === 'update');

beforeEach(() => {
  fake.reset();
  vi.spyOn(console, 'error').mockClear().mockImplementation(() => {});
});

describe('releaseFormerGuests', () => {
  it('only those who are no longer guests, in this round, with an open request', async () => {
    answer = (op) =>
      op.kind === 'select'
        ? { data: [row('still', true), row('former', false), row('unknown', null)] }
        : { data: [{ id: 'former' }] };
    await releaseFormerGuests('runde');
    expect(fake.ops[0]!.filters).toEqual([
      { op: 'eq', column: 'game_id', value: 'runde' },
      { op: 'in', column: 'status', value: ['pending', 'approved'] },
      { op: 'not', column: 'brought_by_user_id', value: null },
    ]);
    expect(updates()).toHaveLength(1);
    expect(updates()[0]!.payload).toEqual({ brought_by_user_id: null });
    expect(updates()[0]!.filters).toEqual([{ op: 'in', column: 'id', value: ['former'] }]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('guests only: nothing is written', async () => {
    answer = () => ({ data: [row('still', true)] });
    await releaseFormerGuests('runde');
    expect(updates()).toEqual([]);
  });

  it.each<[string, (op: QueryOp) => QueryResponse]>([
    ['the read fails', () => ({ data: null, error: { message: 'boom' } })],
    ['the write fails', (op) => (op.kind === 'select' ? { data: [row('former', false)] } : { data: null, error: { message: 'boom' } })],
    ['the write changes nothing', (op) => ({ data: op.kind === 'select' ? [row('former', false)] : [] })],
    ['something throws', () => { throw new Error('boom'); }],
  ])('%s: it is logged, and the caller goes on', async (_what, respond) => {
    answer = respond;
    await expect(releaseFormerGuests('runde')).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledTimes(1);
  });
});
