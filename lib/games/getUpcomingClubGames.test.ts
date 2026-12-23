import { beforeEach, describe, expect, it, vi } from 'vitest';

import { recordingClient } from '@/tests/queryBuilderMock';

// The service-role client is the system boundary, recorded by the shared
// `recordingClient`: the unit here IS the query shape (which filters, which
// window), so the tests check which calls are there, never their order.
let rows: unknown[] = [];
const db = recordingClient(() => ({ data: rows, error: null }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db.client }));

const { getUpcomingClubGames } = await import('./getUpcomingClubGames');

const calls = () => db.calls();
const names = () => calls().map((c) => c[0]);

beforeEach(() => {
  db.reset();
  rows = [{ id: 'g1' }];
});

describe('getUpcomingClubGames', () => {
  it('reads the scheduled rounds in the given clubs, earliest tee-off first (no time last), 50 at most', async () => {
    const res = await getUpcomingClubGames(['c1', 'c2']);
    expect(res).toEqual({ data: [{ id: 'g1' }], error: null });
    expect(calls()).toEqual(
      expect.arrayContaining([
        ['from', 'games'],
        ['in', 'group_id', ['c1', 'c2']],
        ['eq', 'status', 'scheduled'],
        ['order', 'scheduled_tee_off_at', { ascending: true, nullsFirst: false }],
        ['limit', 50],
      ]),
    );
  });

  it('without options: no signup or tee-off filter, no organiser or id exclusion', async () => {
    await getUpcomingClubGames(['c1']);
    expect(names().filter((n) => ['gte', 'neq', 'not', 'or'].includes(n))).toEqual([]);
    // Always there: a match on another game's strokes is no round (#3174).
    expect(calls().filter((c) => c[0] === 'is')).toEqual([['is', 'source_game_id', null]]);
  });

  it('openSignupsOnly filters closed signups in the query itself, so the 50-row window is not spent on them', async () => {
    await getUpcomingClubGames(['c1'], { openSignupsOnly: true });
    expect(calls()).toContainEqual(['is', 'signups_closed_at', null]);
    expect(calls().filter((c) => c[0] === 'limit')).toEqual([['limit', 50]]);
  });

  it.each([
    ['excludeCreatedBy', { excludeCreatedBy: 'u1' }, ['neq', 'created_by', 'u1']],
    ['excludeIds', { excludeIds: ['a', 'b'] }, ['not', 'id', 'in', '(a,b)']],
    ['teeOffFrom', { teeOffFrom: '2026-10-05T10:00:00.000Z' }, ['gte', 'scheduled_tee_off_at', '2026-10-05T10:00:00.000Z']],
  ] as const)('%s', async (_label, opts, expected) => {
    await getUpcomingClubGames(['c1'], opts);
    expect(calls()).toContainEqual(expected);
  });

  it('notPastDayAt keeps rounds without a tee-off and any from the start of that Oslo day (#3030); teeOffFrom does not', async () => {
    await getUpcomingClubGames(['c1'], { notPastDayAt: new Date('2026-12-19T09:00:00Z') });
    // Winter: the Oslo day starts 23:00 UTC the evening before.
    expect(calls()).toContainEqual([
      'or',
      'scheduled_tee_off_at.is.null,scheduled_tee_off_at.gte.2026-12-18T23:00:00.000Z',
    ]);
    expect(names()).not.toContain('gte');
  });

  it('limit replaces the 50-row window', async () => {
    await getUpcomingClubGames(['c1'], { limit: 1 });
    expect(calls().filter((c) => c[0] === 'limit')).toEqual([['limit', 1]]);
  });
});
