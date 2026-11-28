// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock, type QueryOp, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';

// Type A (#3019): which rows and names the «Blokkerte» list gets.

const ME = 'me';

let db: {
  blocks: { blocked_id: string; created_at: string }[];
  people: { id: string; name: string | null; nickname: string | null }[];
  blocksError?: { message: string };
};

function respond(op: QueryOp): QueryResponse {
  if (op.table === 'user_blocks' && op.kind === 'select') {
    if (db.blocksError) return { data: null, error: db.blocksError };
    return { data: db.blocks };
  }
  if (op.table === 'users' && op.kind === 'select') return { data: db.people };
  throw new Error(`unexpected query: ${op.kind} ${op.table}`);
}

const fake = createAdminClientMock({ respond: (op) => respond(op) });

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));

const { listBlocksFor } = await import('./listBlocks');

beforeEach(() => {
  fake.reset();
  db = { blocks: [], people: [] };
});

describe('listBlocksFor', () => {
  it('reads only the blocker’s own rows', async () => {
    await listBlocksFor(ME);

    const read = fake.ops.find((op) => op.table === 'user_blocks');
    expect(read?.filters).toEqual([{ op: 'eq', column: 'blocker_id', value: ME }]);
  });

  it('no blocks: an empty list and no name lookup', async () => {
    await expect(listBlocksFor(ME)).resolves.toEqual([]);
    expect(fake.ops.some((op) => op.table === 'users')).toBe(false);
  });

  it('names come from name, else nickname, in the rows’ order', async () => {
    db.blocks = [
      { blocked_id: 'b', created_at: '2026-11-28T10:00:00Z' },
      { blocked_id: 'a', created_at: '2026-11-03T10:00:00Z' },
    ];
    db.people = [
      { id: 'a', name: 'Jonas Berg', nickname: null },
      { id: 'b', name: null, nickname: 'Kriss' },
    ];

    await expect(listBlocksFor(ME)).resolves.toEqual([
      { userId: 'b', name: 'Kriss', blockedAt: '2026-11-28T10:00:00Z' },
      { userId: 'a', name: 'Jonas Berg', blockedAt: '2026-11-03T10:00:00Z' },
    ]);
  });

  it('a person without a readable row gets null, not a guessed name', async () => {
    db.blocks = [{ blocked_id: 'gone', created_at: '2026-11-28T10:00:00Z' }];

    await expect(listBlocksFor(ME)).resolves.toEqual([
      { userId: 'gone', name: null, blockedAt: '2026-11-28T10:00:00Z' },
    ]);
  });

  it('a read error throws, so the route answers 500', async () => {
    db.blocksError = { message: 'boom' };

    await expect(listBlocksFor(ME)).rejects.toThrow('listBlocksFor: boom');
  });
});
