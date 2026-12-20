import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { buildSupabaseMock } from '@/tests/serverActionMocks';
import { planTeeRemovals } from './teeRemovalPlan';

const COURSE = 'course-1';

function client(queue: Parameters<typeof buildSupabaseMock>[0]) {
  return buildSupabaseMock(queue) as unknown as SupabaseClient<Database> & {
    __fromCalls: { table: string; method: string; args: unknown[] }[];
  };
}

describe('planTeeRemovals (#3104 B4)', () => {
  it('keeps every tee the form still has: nothing to remove, no games read', async () => {
    const c = client([{ data: [{ id: 'a' }, { id: 'b' }], error: null }]);
    await expect(planTeeRemovals(c, COURSE, ['a', 'b'])).resolves.toEqual({
      ok: true,
      hardDelete: [],
      archive: [],
    });
    expect(c.__fromCalls.some((call) => call.table === 'games')).toBe(false);
  });

  it('an unused removed tee is hard-deleted, a tee a round uses is archived', async () => {
    const c = client([
      { data: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], error: null },
      { data: [{ tee_box_id: 'c' }, { tee_box_id: 'c' }, { tee_box_id: null }], error: null },
      { data: [], error: null },
    ]);
    await expect(planTeeRemovals(c, COURSE, ['a'])).resolves.toEqual({
      ok: true,
      hardDelete: ['b'],
      archive: ['c'],
    });
  });

  it('#3104 19.12: only ordinary tees are candidates; a proposed tee is its proposal\'s to decide', async () => {
    const c = client([{ data: [{ id: 'a' }], error: null }]);
    await planTeeRemovals(c, COURSE, ['a']);
    expect(c.__fromCalls).toContainEqual({ table: 'tee_boxes', method: 'is', args: ['proposed_at', null] });
  });

  it('no tees on the course and an empty form: nothing to do', async () => {
    const c = client([{ data: [], error: null }]);
    await expect(planTeeRemovals(c, COURSE, [])).resolves.toEqual({
      ok: true,
      hardDelete: [],
      archive: [],
    });
  });

  it('a failed tee read is not «nothing to remove»', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const c = client([{ data: null, error: { message: 'boom' } }]);
    await expect(planTeeRemovals(c, COURSE, [])).resolves.toEqual({ ok: false });
  });

  it('#3105: a tee only one player uses (their own tee) is archived, not deleted', async () => {
    const c = client([
      { data: [{ id: 'a' }, { id: 'red' }], error: null },
      { data: [], error: null },
      { data: [{ tee_box_id: 'red' }], error: null },
    ]);
    await expect(planTeeRemovals(c, COURSE, [])).resolves.toEqual({
      ok: true,
      hardDelete: ['a'],
      archive: ['red'],
    });
  });

  it('#3105: a failed player-tee read is not «no round uses it» either', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const c = client([
      { data: [{ id: 'a' }], error: null },
      { data: [], error: null },
      { data: null, error: { message: 'boom' } },
    ]);
    await expect(planTeeRemovals(c, COURSE, [])).resolves.toEqual({ ok: false });
  });

  it('a failed games read is not «no round uses it» (that would hard-delete a played tee)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const c = client([
      { data: [{ id: 'a' }], error: null },
      { data: null, error: { message: 'boom' } },
    ]);
    await expect(planTeeRemovals(c, COURSE, [])).resolves.toEqual({ ok: false });
  });
});
