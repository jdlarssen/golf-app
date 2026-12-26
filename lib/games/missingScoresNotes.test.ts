import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

// #3209: who lacks a score, for everyone the page asks about at once.
let admin: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => admin }));

import { missingScoresNotes } from './missingScoresNotes';

const NINA = { userId: 'nina', name: 'Nina' };
const upTo = (user_id: string, last: number) =>
  Array.from({ length: last }, (_, i) => ({ user_id, hole_number: i + 1, strokes: 4 }));

describe('missingScoresNotes', () => {
  beforeEach(() => {
    const scores = [{ data: [...upTo('nina', 10), ...upTo('jon', 12), ...upTo('kari', 11)], error: null }];
    admin = buildSupabaseMock([], {}, { byTable: { scores } });
  });

  it('one sentence per player who lacks a score, from one read', async () => {
    expect(await missingScoresNotes('g1', [NINA, { userId: 'jon', name: 'Jon' }, { userId: 'kari', name: null }])).toEqual([
      'Nina mangler score på hull 11–12. Er de spilt, før scorene først.',
      'Du mangler score på hull 12. Er det spilt, før scoren først.',
    ]);
    expect(admin.__fromCalls.filter((c) => c.table === 'scores' && c.method === 'select')).toHaveLength(1);
  });

  it('a failed read asks for the scores without names, and is not «nobody lacks one»', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    admin = buildSupabaseMock([], {}, { byTable: { scores: [{ data: null, error: { message: 'boom' } }] } });
    expect(await missingScoresNotes('g1', [NINA])).toEqual([
      'Mangler en spiller score på hull som er spilt, før scorene først.',
    ]);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('reads nothing when there is nobody to ask about', async () => {
    expect(await missingScoresNotes('g1', [])).toEqual([]);
    expect(admin.__fromCalls).toEqual([]);
  });
});
