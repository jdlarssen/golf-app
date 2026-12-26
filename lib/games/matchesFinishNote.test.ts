import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';

const { db } = vi.hoisted(() => ({ db: { client: null as unknown } }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db.client }));

import { matchesFinishNote } from './matchesFinishNote';

describe('what the finish of a round says about its matches (#3174)', () => {
  beforeEach(() => vi.restoreAllMocks());

  it.each([
    ['three matches', ['a', 'b', 'c'], null, 'De 3 matchene på runden avsluttes samtidig.'],
    ['one match', ['a'], null, 'Matchen på runden avsluttes samtidig.'],
    ['an ordinary game', [], null, null],
    ['a failed read', [], { message: 'timeout' }, null],
  ])('%s', async (_what, ids, error, text) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fake = createAdminClientMock({ tokens: {}, respond: () => ({ data: error ? null : ids.map((id) => ({ id })), error }) });
    db.client = fake.client;
    expect(await matchesFinishNote('round-1')).toBe(text);
    expect(fake.ops[0].filters).toMatchObject([{ column: 'source_game_id', value: 'round-1' }, { column: 'status', value: 'active' }]);
  });
});
