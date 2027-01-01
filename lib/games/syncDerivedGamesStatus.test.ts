import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const startScheduledGameMock = vi.fn();
vi.mock('./startScheduledGame', () => ({
  startScheduledGame: (...args: unknown[]) => startScheduledGameMock(...args),
}));

const persistResultSummariesMock = vi.fn().mockResolvedValue(0);
vi.mock('./persistResultSummaries', () => ({
  persistResultSummaries: (...args: unknown[]) => persistResultSummariesMock(...args),
}));

const persistScoreDifferentialsMock = vi.fn().mockResolvedValue(0);
vi.mock('./persistScoreDifferentials', () => ({
  persistScoreDifferentials: (...args: unknown[]) =>
    persistScoreDifferentialsMock(...args),
}));

// #2068: every derived game's own cache tag is expired after its write.
const revalidateTagMock = vi.fn();
vi.mock('next/cache', () => ({
  revalidateTag: (...args: unknown[]) => revalidateTagMock(...args),
}));

import {
  syncDerivedGamesStatus,
  startDerivedGames,
  finishDerivedGames,
} from './syncDerivedGamesStatus';

const HOST = 'host-1';

/**
 * Minimal chainable mock of the two query shapes these helpers issue
 * against `supabase.from('games')`:
 *   - lookup:  .select('id'[, more cols]).eq('source_game_id', id).returns()
 *   - patch:   .update(patch).in('id', ids).select('id')
 * `lookupResult` backs the lookup chain; `updateResult` backs the patch
 * chain (only reached by `syncDerivedGamesStatus`/`finishDerivedGames`).
 */
function makeSupabase(opts: {
  lookupResult: { data: unknown[] | null; error: { message: string } | null };
  updateResult?: { data: { id: string }[] | null; error: { message: string } | null };
}) {
  const updateSpy = vi.fn();
  const patchedIds = vi.fn();
  const client = {
    from: () => ({
      select: () => ({
        eq: () => ({
          returns: () => Promise.resolve(opts.lookupResult),
        }),
      }),
      update: (patch: unknown) => {
        updateSpy(patch);
        return {
          in: (_column: string, ids: string[]) => {
            patchedIds(ids);
            return { select: () => Promise.resolve(opts.updateResult) };
          },
        };
      },
    }),
    updateSpy,
    patchedIds,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
  return client;
}

/** A derived match as the finish and the reopen read it. */
const derivedRow = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  status: 'active',
  game_mode: 'singles_matchplay',
  mode_config: {},
  course_id: 'course-1',
  hole_from: 10,
  hole_to: 18,
  source_game_id: HOST,
  scheduled_tee_off_at: '2026-08-06T08:00:00.000Z',
  game_players: [
    { user_id: 'a1', team_number: 1, withdrawn_at: null },
    { user_id: 'b1', team_number: 2, withdrawn_at: null },
  ],
  ...over,
});

/** #3174: b1 withdrew the day before, so the match is halved and never starts. */
const decidedRow = (id: string) =>
  derivedRow(id, {
    status: 'scheduled',
    game_players: [
      { user_id: 'a1', team_number: 1, withdrawn_at: null },
      { user_id: 'b1', team_number: 2, withdrawn_at: '2026-08-05T08:00:00.000Z' },
    ],
  });

beforeEach(() => {
  revalidateTagMock.mockReset();
  startScheduledGameMock.mockReset();
  persistResultSummariesMock.mockReset().mockResolvedValue(0);
  persistScoreDifferentialsMock.mockReset().mockResolvedValue(0);
});

describe('syncDerivedGamesStatus', () => {
  it('no-ops without issuing an UPDATE when there are 0 derived games', async () => {
    const supabase = makeSupabase({ lookupResult: { data: [], error: null } });

    const result = await syncDerivedGamesStatus(supabase, HOST, {
      status: 'finished',
      ended_at: '2026-08-06T12:00:00.000Z',
    });

    expect(result).toEqual({ count: 0 });
    expect(supabase.updateSpy).not.toHaveBeenCalled();
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it('patches every derived game with the same status/timestamp and returns the count', async () => {
    const supabase = makeSupabase({
      lookupResult: { data: [derivedRow('d1'), derivedRow('d2')], error: null },
      updateResult: { data: [{ id: 'd1' }, { id: 'd2' }], error: null },
    });

    const patch = { status: 'finished' as const, ended_at: '2026-08-06T12:00:00.000Z' };
    const result = await syncDerivedGamesStatus(supabase, HOST, patch);

    expect(result).toEqual({ count: 2 });
    expect(supabase.updateSpy).toHaveBeenCalledWith(patch);
    expect(revalidateTagMock.mock.calls).toEqual([
      ['game-d1', { expire: 0 }],
      ['game-d2', { expire: 0 }],
    ]);
  });

  it('a match decided by a withdrawal stays not started when the round is reopened (#3174)', async () => {
    const supabase = makeSupabase({
      lookupResult: { data: [derivedRow('d1', { status: 'finished' }), decidedRow('d2')], error: null },
      updateResult: { data: [{ id: 'd1' }], error: null },
    });

    await syncDerivedGamesStatus(supabase, HOST, { status: 'active', ended_at: null });

    expect(supabase.patchedIds.mock.calls).toEqual([[['d1']]]);
  });

  it('a match that never started is not opened with the round (#3174)', async () => {
    const supabase = makeSupabase({
      lookupResult: { data: [derivedRow('d1', { status: 'finished' }), derivedRow('d2', { status: 'scheduled' })], error: null },
      updateResult: { data: [{ id: 'd1' }], error: null },
    });

    await syncDerivedGamesStatus(supabase, HOST, { status: 'active', ended_at: null });

    expect(supabase.patchedIds.mock.calls).toEqual([[['d1']]]);
  });

  it('swallows a 0-row UPDATE on a non-empty derived set instead of throwing (#667/#704 pattern)', async () => {
    const supabase = makeSupabase({
      lookupResult: { data: [derivedRow('d1')], error: null },
      updateResult: { data: [], error: null },
    });

    const result = await syncDerivedGamesStatus(supabase, HOST, { status: 'finished' });

    expect(result).toEqual({ count: 0, failed: true });
  });
});

describe('startDerivedGames', () => {
  it('no-ops without calling startScheduledGame when there are 0 derived games', async () => {
    const supabase = makeSupabase({ lookupResult: { data: [], error: null } });

    const result = await startDerivedGames(supabase, HOST);

    expect(result).toEqual({ startedCount: 0, failedIds: [] });
    expect(startScheduledGameMock).not.toHaveBeenCalled();
  });

  it('starts every derived game and counts successes', async () => {
    const supabase = makeSupabase({
      lookupResult: { data: [{ id: 'd1' }, { id: 'd2' }], error: null },
    });
    startScheduledGameMock.mockResolvedValue({ ok: true, started: true });

    const result = await startDerivedGames(supabase, HOST);

    expect(result).toEqual({ startedCount: 2, failedIds: [] });
    expect(startScheduledGameMock).toHaveBeenCalledTimes(2);
    expect(revalidateTagMock.mock.calls).toEqual([
      ['game-d1', { expire: 0 }],
      ['game-d2', { expire: 0 }],
    ]);
  });

  it('collects failed ids without aborting the rest of the batch', async () => {
    const supabase = makeSupabase({
      lookupResult: { data: [{ id: 'd1' }, { id: 'd2' }, { id: 'd3' }], error: null },
    });
    startScheduledGameMock
      .mockResolvedValueOnce({ ok: true, started: true })
      .mockResolvedValueOnce({ ok: false, reason: 'incomplete_sides' })
      .mockRejectedValue(new Error('db down'));

    vi.useFakeTimers();
    try {
      const starting = startDerivedGames(supabase, HOST);
      await vi.runAllTimersAsync();
      const result = await starting;

      expect(result.startedCount).toBe(1);
      expect(result.failedIds).toEqual(['d2', 'd3']);
    } finally {
      vi.useRealTimers();
    }
    // d3 threw, so it got its two extra tries.
    expect(startScheduledGameMock.mock.calls.map(([, id]) => id)).toEqual(['d1', 'd2', 'd3', 'd3', 'd3']);
    // Only the game that actually started is expired.
    expect(revalidateTagMock.mock.calls).toEqual([['game-d1', { expire: 0 }]]);
  });

  it('does not expire a derived game another path already started', async () => {
    const supabase = makeSupabase({
      lookupResult: { data: [{ id: 'd1' }], error: null },
    });
    startScheduledGameMock.mockResolvedValueOnce({ ok: true, started: false });

    const result = await startDerivedGames(supabase, HOST);

    expect(result).toEqual({ startedCount: 1, failedIds: [] });
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it('logs a derived game decided by a withdrawal at info level, not as an error (#1971)', async () => {
    const supabase = makeSupabase({
      lookupResult: { data: [{ id: 'd1' }], error: null },
    });
    startScheduledGameMock.mockResolvedValueOnce({ ok: false, reason: 'decided_by_withdrawal' });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    try {
      const result = await startDerivedGames(supabase, HOST);

      expect(result.failedIds).toEqual(['d1']);
      expect(errorSpy).not.toHaveBeenCalled();
      expect(logSpy).toHaveBeenCalledTimes(1);
    } finally {
      errorSpy.mockRestore();
      logSpy.mockRestore();
    }
  });
});

describe('startDerivedGames — a match the database could not start gets another try (#3174)', () => {
  const two = { data: [{ id: 'd1' }, { id: 'd2' }], error: null };
  const ids = () => startScheduledGameMock.mock.calls.map(([, id]) => id);
  const run = async (supabase: Parameters<typeof startDerivedGames>[0]) => {
    const result = startDerivedGames(supabase, HOST);
    await vi.runAllTimersAsync();
    return result;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each(['db_game', 'db_players'])('%s: only that match is tried again', async (reason) => {
    startScheduledGameMock.mockResolvedValue({ ok: true, started: true }).mockResolvedValueOnce({ ok: false, reason });

    expect(await run(makeSupabase({ lookupResult: two }))).toEqual({ startedCount: 2, failedIds: [] });
    expect(ids()).toEqual(['d1', 'd2', 'd1']);
  });

  it('a start that threw is tried again', async () => {
    startScheduledGameMock.mockResolvedValue({ ok: true, started: true }).mockRejectedValueOnce(new Error('timeout'));

    expect(await run(makeSupabase({ lookupResult: two }))).toEqual({ startedCount: 2, failedIds: [] });
  });

  it('the answer to the first try was lost, and the match had started: its page is read again', async () => {
    startScheduledGameMock
      .mockResolvedValueOnce({ ok: false, reason: 'db_game' })
      .mockResolvedValueOnce({ ok: true, started: false });

    await run(makeSupabase({ lookupResult: { data: [{ id: 'd1' }], error: null } }));
    expect(revalidateTagMock.mock.calls).toEqual([['game-d1', { expire: 0 }]]);
  });

  it.each(['incomplete_sides', 'decided_by_withdrawal', 'cup_finished', 'pending_players'])(
    '%s is not tried again',
    async (reason) => {
      vi.spyOn(console, 'log').mockImplementation(() => {});
      startScheduledGameMock.mockResolvedValue({ ok: false, reason });

      await run(makeSupabase({ lookupResult: two }));
      expect(ids()).toEqual(['d1', 'd2']);
    },
  );

  it.each([
    [['incomplete_sides', 'decided_by_withdrawal'], 1],
    [['cup_finished', 'decided_by_withdrawal'], undefined],
  ])('a match that is never to start is not counted as not started: %j', async (reasons, notStarted) => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    for (const reason of reasons) startScheduledGameMock.mockResolvedValueOnce({ ok: false, reason });
    expect((await run(makeSupabase({ lookupResult: two }))).notStarted).toBe(notStarted);
  });

  it('gives up after two more tries', async () => {
    startScheduledGameMock.mockResolvedValue({ ok: false, reason: 'db_game' });

    const result = await run(makeSupabase({ lookupResult: { data: [{ id: 'd1' }], error: null } }));
    expect(result).toMatchObject({ startedCount: 0, failedIds: ['d1'] });
    expect(ids()).toEqual(['d1', 'd1', 'd1']);
  });

  it('no new try begins later than 15 seconds after the first', async () => {
    startScheduledGameMock.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ ok: false, reason: 'db_game' }), 14_500)),
    );

    await run(makeSupabase({ lookupResult: { data: [{ id: 'd1' }], error: null } }));
    expect(ids()).toEqual(['d1']);
  });

  it('the list of matches could not be read: it is read again', async () => {
    startScheduledGameMock.mockResolvedValue({ ok: true, started: true });
    const lookup = vi
      .fn()
      .mockReturnValueOnce({ data: null, error: { message: 'timeout' } })
      .mockReturnValue(two);

    expect(await run(makeSupabase({ get lookupResult() { return lookup(); } }))).toEqual({ startedCount: 2, failedIds: [] });
  });
});

describe('finishDerivedGames', () => {
  it('no-ops without patching or persisting when there are 0 derived games', async () => {
    const supabase = makeSupabase({ lookupResult: { data: [], error: null } });

    const result = await finishDerivedGames(supabase, HOST, '2026-08-06T12:00:00.000Z');

    expect(result).toEqual({ count: 0 });
    expect(supabase.updateSpy).not.toHaveBeenCalled();
    expect(persistResultSummariesMock).not.toHaveBeenCalled();
    expect(persistScoreDifferentialsMock).not.toHaveBeenCalled();
  });

  it('patches status/ended_at and persists a result summary + score differential per derived game', async () => {
    const rows = [derivedRow('d1'), derivedRow('d2')];
    const supabase = makeSupabase({
      lookupResult: { data: rows, error: null },
      updateResult: { data: [{ id: 'd1' }, { id: 'd2' }], error: null },
    });
    const endedAt = '2026-08-06T12:00:00.000Z';

    const result = await finishDerivedGames(supabase, HOST, endedAt);

    expect(result).toEqual({ count: 2 });
    expect(supabase.updateSpy).toHaveBeenCalledWith({
      status: 'finished',
      ended_at: endedAt,
    });
    expect(revalidateTagMock.mock.calls).toEqual([
      ['game-d1', { expire: 0 }],
      ['game-d2', { expire: 0 }],
    ]);
    // Expired after the summaries are written, so the first read sees them.
    expect(revalidateTagMock.mock.invocationCallOrder[0]).toBeGreaterThan(
      persistScoreDifferentialsMock.mock.invocationCallOrder[1],
    );
    expect(persistResultSummariesMock).toHaveBeenCalledTimes(2);
    expect(persistResultSummariesMock).toHaveBeenCalledWith({ ...rows[0], is_round_card: false });
    expect(persistResultSummariesMock).toHaveBeenCalledWith({ ...rows[1], is_round_card: false });
    expect(persistScoreDifferentialsMock).toHaveBeenCalledWith('d1');
    expect(persistScoreDifferentialsMock).toHaveBeenCalledWith('d2');
  });

  // #3174: the cup derives the points of such a match from «not started» and
  // `withdrawn_at`. Marked finished, it would lose them.
  it('leaves a match decided by a withdrawal as it is, without a result', async () => {
    const supabase = makeSupabase({
      lookupResult: { data: [derivedRow('d1'), decidedRow('d2')], error: null },
      updateResult: { data: [{ id: 'd1' }], error: null },
    });

    expect(await finishDerivedGames(supabase, HOST, '2026-08-06T12:00:00.000Z')).toEqual({ count: 1 });

    expect(supabase.patchedIds.mock.calls).toEqual([[['d1']]]);
    expect(persistResultSummariesMock).toHaveBeenCalledTimes(1);
    expect(persistScoreDifferentialsMock.mock.calls).toEqual([['d1']]);
  });

  it('a match that never started stays scheduled; one finished alone follows (#3174)', async () => {
    const supabase = makeSupabase({
      lookupResult: { data: [derivedRow('d1', { status: 'finished' }), derivedRow('d2', { status: 'scheduled' })], error: null },
      updateResult: { data: [{ id: 'd1' }], error: null },
    });
    await finishDerivedGames(supabase, HOST, '2026-08-06T12:00:00.000Z');
    expect(supabase.patchedIds.mock.calls).toEqual([[['d1']]]);
    expect(persistScoreDifferentialsMock.mock.calls).toEqual([['d1']]);
  });

  it('writes nothing when every match was decided by a withdrawal', async () => {
    const supabase = makeSupabase({ lookupResult: { data: [decidedRow('d1')], error: null } });
    expect(await finishDerivedGames(supabase, HOST, '2026-08-06T12:00:00.000Z')).toEqual({ count: 0 });
    expect(supabase.updateSpy).not.toHaveBeenCalled();
  });

  it('swallows a 0-row UPDATE on a non-empty derived set instead of throwing', async () => {
    const supabase = makeSupabase({
      lookupResult: { data: [derivedRow('d1')], error: null },
      updateResult: { data: [], error: null },
    });

    const result = await finishDerivedGames(supabase, HOST, '2026-08-06T12:00:00.000Z');

    expect(result).toEqual({ count: 0 });
    // The 0-row UPDATE throws inside the try/catch before the persist loop.
    expect(persistResultSummariesMock).not.toHaveBeenCalled();
  });
});
