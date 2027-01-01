// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { createAdminClientMock, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';
import { isCourseInUse, readCourseUsage } from './courseUsage';

/** Type A (#3192): which rounds and leagues hold on to a course. */
let answers: Record<string, QueryResponse>;
const fake = createAdminClientMock({ respond: (op) => answers[op.table] ?? { data: [], count: 0 } });
const read = () => readCourseUsage(fake.client as unknown as SupabaseClient<Database>, 'c1');

beforeEach(() => {
  answers = {};
});

describe('readCourseUsage', () => {
  it('nobody uses the course', async () => {
    const usage = await read();
    expect(usage).toEqual({ games: 0, leagues: 0 });
    expect(isCourseInUse(usage)).toBe(false);
  });

  it('a league that only has the course on a round counts, and each league counts once', async () => {
    answers = {
      leagues: { data: [{ id: 'l1' }] },
      league_rounds: { data: [{ league_id: 'l1' }, { league_id: 'l2' }, { league_id: 'l2' }] },
    };
    const usage = await read();
    expect(usage).toEqual({ games: 0, leagues: 2 });
    expect(isCourseInUse(usage)).toBe(true);
  });

  it.each(['games', 'leagues', 'league_rounds'])('a failed read of %s throws', async (table) => {
    answers = { [table]: { data: null, count: null, error: { message: 'nede' } } };
    await expect(read()).rejects.toMatchObject({ message: 'nede' });
  });
});
