import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recordingClient } from '@/tests/queryBuilderMock';

// Type A (#3030): the lookup tells «no such round» (null) from «the read
// failed» (throws). The admin client is the boundary, recorded.
let result: { data: unknown; error: unknown } = { data: null, error: null };
const db = recordingClient(() => result);
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db.client }));

const { getGameIdByShortId } = await import('./gameIdByShortId');

beforeEach(() => {
  db.reset();
  result = { data: null, error: null };
});

describe('getGameIdByShortId', () => {
  it('gives the round id, reading only the id by short id', async () => {
    result = { data: { id: 'game-1' }, error: null };
    await expect(getGameIdByShortId('abcd1234')).resolves.toBe('game-1');
    expect(db.calls()).toEqual(
      expect.arrayContaining([
        ['from', 'games'],
        ['select', 'id'],
        ['eq', 'short_id', 'abcd1234'],
      ]),
    );
  });

  it('gives null when no round has the short id', async () => {
    await expect(getGameIdByShortId('abcd1234')).resolves.toBeNull();
  });

  it('throws when the read fails, so it is never taken for «not found»', async () => {
    result = { data: null, error: { message: 'connection reset' } };
    await expect(getGameIdByShortId('abcd1234')).rejects.toThrow('connection reset');
  });
});
