import { beforeEach, describe, expect, it, vi } from 'vitest';

import { recordingClient, type QueryCall } from '@/tests/queryBuilderMock';

// The service-role client is the system boundary, recorded by the shared
// `recordingClient`: the unit here IS the query shape (which filters, which
// window), so the tests check which calls are there, never their order.
let rows: unknown[] = [];
let readBy: { source_game_id: string }[] = [];
let readByError: { message: string } | null = null;
const isReadBy = (query: QueryCall[]) => query.some((c) => c[0] === 'not' && c[1] === 'source_game_id');
const db = recordingClient((query) =>
  isReadBy(query) ? { data: readBy, error: readByError } : { data: rows, error: null });
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db.client }));

const { getUpcomingClubGames } = await import('./getUpcomingClubGames');
const { isSignupClosed } = await import('./signupClosed');

/** The calls of the query for the rounds themselves. */
const calls = () => db.queries.filter((q) => !isReadBy(q)).flat();
const names = () => calls().map((c) => c[0]);

beforeEach(() => {
  db.reset();
  rows = [{ id: 'g1' }];
  readBy = [];
  readByError = null;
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

  // #3174: a cup round that matches read is played by those in the matches.
  it('openSignupsOnly leaves out a scorecard and a round that matches read, in the query itself', async () => {
    readBy = [{ source_game_id: 'host' }, { source_game_id: 'host' }];
    await getUpcomingClubGames(['c1'], { excludeIds: ['mine'], openSignupsOnly: true });
    expect(calls()).toContainEqual(['is', 'tournament_id', null]);
    expect(calls()).toContainEqual(['is', 'is_round_card', false]);
    expect(calls()).toContainEqual(['not', 'id', 'in', '(mine,host)']);
    const read = db.queries.find(isReadBy);
    expect(read).toContainEqual(['in', 'group_id', ['c1']]);
    // Only the hosts that could be listed, or the list outgrows the URL.
    expect(read).toContainEqual(['eq', 'host.status', 'scheduled']);
    expect(read).toContainEqual(['eq', 'host.is_round_card', false]);
  });

  it('without it they are in the list, with the signup closed', async () => {
    readBy = [{ source_game_id: 'host' }];
    rows = [
      { id: 'host', is_round_card: false, signups_closed_at: null },
      { id: 'card', is_round_card: true, signups_closed_at: null },
      { id: 'by-hand', is_round_card: true, signups_closed_at: '2026-12-01T10:00:00Z' },
      { id: 'other', is_round_card: false, signups_closed_at: null },
    ];
    const { data } = await getUpcomingClubGames(['c1']);
    expect(data!.map((r) => [r.id, isSignupClosed(r)])).toEqual([
      ['host', true],
      ['card', true],
      ['by-hand', true],
      ['other', false],
    ]);
    expect(names()).not.toContain('not');
    expect(calls()).not.toContainEqual(['is', 'is_round_card', false]);
  });

  it('a failed read of the matches is a failed list, not a list with cup rounds in it', async () => {
    readByError = { message: 'timeout' };
    expect(await getUpcomingClubGames(['c1'])).toMatchObject({ data: null, error: { message: expect.stringContaining('timeout') } });
  });

  it('limit replaces the 50-row window', async () => {
    await getUpcomingClubGames(['c1'], { limit: 1 });
    expect(calls().filter((c) => c[0] === 'limit')).toEqual([['limit', 1]]);
  });
});
