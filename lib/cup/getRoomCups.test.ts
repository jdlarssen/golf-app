import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordingClient } from '@/tests/queryBuilderMock';
import type { getRoomCups as GetRoomCups } from './getRoomCups';

// Type A for the Klubbhus room's cup rows (#2493): which cups get a snapshot,
// what a failed snapshot does, and whether you play or only organise. The
// reads behind it are the boundary: the service-role status read and
// `getCupSnapshot`; the cup ids come in from `getMyCupIds`, which the room
// reads once.

const getCupSnapshot = vi.fn();
vi.mock('./getCupSnapshot', () => ({ getCupSnapshot }));

let tournaments: { data: unknown[] | null; error: unknown } = { data: [], error: null };
let ids: Parameters<typeof GetRoomCups>[0] = { ok: true, ids: [], playing: [] };
const db = recordingClient(() => tournaments);
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db.client }));

const { getRoomCups } = await import('./getRoomCups');

const cup = (id: string, status: 'draft' | 'active' | 'finished') => ({
  id,
  name: `Cup ${id}`,
  status,
  created_by: 'someone',
  group_id: null,
  finished_at: status === 'finished' ? '2026-10-01T10:00:00Z' : null,
});
const snapshot = (finishedMatches: number, remainingMatches: number) => ({
  leaderboard: { finishedMatches, remainingMatches },
  rounds: [],
});

// The counts are shared for 15 seconds, and the share lives as long as the module:
// every test starts a minute after the one before. Only the clock is fake.
vi.useFakeTimers({ toFake: ['Date'] });
afterAll(() => {
  vi.useRealTimers();
});
const wait = (ms: number) => vi.setSystemTime(Date.now() + ms);

beforeEach(() => {
  wait(60_000);
  getCupSnapshot.mockReset();
  ids = { ok: true, ids: [], playing: [] };
  db.reset();
  tournaments = { data: [], error: null };
});

describe('getRoomCups', () => {
  it('reads status first and builds a snapshot only for cups that are not finished (15b)', async () => {
    ids = { ok: true, ids: ['a', 'f'], playing: ['a', 'f'] };
    tournaments = { data: [cup('a', 'active'), cup('f', 'finished')], error: null };
    getCupSnapshot.mockResolvedValue(snapshot(1, 2));

    const res = await getRoomCups(ids, 'Ukjent');

    expect(db.calls()).toContainEqual(['in', 'id', ['a', 'f']]);
    expect(getCupSnapshot).toHaveBeenCalledTimes(1);
    expect(getCupSnapshot).toHaveBeenCalledWith('a', 'Ukjent');
    expect(res).toEqual({
      ok: true,
      finishedCount: 1,
      recentFinished: [{ id: 'f', name: 'Cup f' }],
      live: [{ id: 'a', name: 'Cup a', status: 'active', created_by: 'someone', group_id: null, playing: true, progress: { played: 1, total: 3 }, liveProgress: null }],
    });
  });

  it('the app’s Home builds no snapshot for a draft; the web’s room still does', async () => {
    ids = { ok: true, ids: ['a1', 'd1'], playing: ['a1', 'd1'] };
    tournaments = { data: [cup('d1', 'draft'), cup('a1', 'active')], error: null };
    getCupSnapshot.mockResolvedValue(snapshot(3, 5));

    const res = await getRoomCups(ids, 'Ukjent', { skipDrafts: true });
    expect(getCupSnapshot.mock.calls).toEqual([['a1', 'Ukjent']]);
    expect(res.ok && res.live.map((c) => [c.id, c.progress])).toEqual([
      ['d1', null],
      ['a1', { played: 3, total: 8 }],
    ]);

    getCupSnapshot.mockClear();
    wait(15_000);
    await getRoomCups(ids, 'Ukjent');
    expect(getCupSnapshot).toHaveBeenCalledTimes(2);
  });

  it('a snapshot that fails marks that cup alone; the others keep their numbers (#2490)', async () => {
    ids = { ok: true, ids: ['a1', 'a2'], playing: ['a1', 'a2'] };
    tournaments = { data: [cup('a1', 'active'), cup('a2', 'draft')], error: null };
    getCupSnapshot.mockImplementation(async (id: string) => {
      if (id === 'a2') throw new Error('boom');
      return snapshot(3, 5);
    });

    const res = await getRoomCups(ids, 'Ukjent');

    expect(res.ok && res.live.map((c) => [c.id, c.progress])).toEqual([
      ['a1', { played: 3, total: 8 }],
      ['a2', null],
    ]);
  });

  it('works out five cups at a time, in the same order, and one that fails marks its own row', async () => {
    const all = Array.from({ length: 12 }, (_, i) => `c${i}`);
    ids = { ok: true, ids: all, playing: all };
    tournaments = { data: all.map((id) => cup(id, 'active')), error: null };
    let running = 0;
    let most = 0;
    getCupSnapshot.mockImplementation(async (id: string) => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running -= 1;
      if (id === 'c6') throw new Error('boom');
      return snapshot(Number(id.slice(1)), 0);
    });

    const res = await getRoomCups(ids, 'Ukjent');

    expect(most).toBe(5);
    expect(res.ok && res.live.map((c) => [c.id, c.progress?.played ?? null])).toEqual(
      all.map((id, i) => [id, i === 6 ? null : i]),
    );
  });

  it('a cup gone between the status read and its snapshot is marked too, not shown as «no matches»', async () => {
    ids = { ok: true, ids: ['gone'], playing: ['gone'] };
    tournaments = { data: [cup('gone', 'active')], error: null };
    getCupSnapshot.mockResolvedValue(null);

    const res = await getRoomCups(ids, 'Ukjent');

    expect(res.ok && res.live.map((c) => [c.id, c.progress])).toEqual([['gone', null]]);
  });

  it('tells a cup you play in from one you only organise', async () => {
    ids = { ok: true, ids: ['mine', 'theirs'], playing: ['theirs'] };
    tournaments = { data: [cup('mine', 'active'), cup('theirs', 'active')], error: null };
    getCupSnapshot.mockResolvedValue(snapshot(0, 0));

    const res = await getRoomCups(ids, 'Ukjent');

    expect(res.ok && res.live.map((c) => [c.id, c.playing])).toEqual([
      ['mine', false],
      ['theirs', true],
    ]);
  });

  it('no cups: no status read, no snapshots', async () => {
    ids = { ok: true, ids: [], playing: [] };
    await expect(getRoomCups(ids, 'Ukjent')).resolves.toEqual({
      ok: true,
      live: [],
      finishedCount: 0,
      recentFinished: [],
    });
    expect(db.queries).toEqual([]);
    expect(getCupSnapshot).not.toHaveBeenCalled();
  });

  it.each([
    ['the cup ids', () => (ids = { ok: false })],
    [
      'the status',
      () => {
        ids = { ok: true, ids: ['a'], playing: ['a'] };
        tournaments = { data: null, error: { message: 'boom' } };
      },
    ],
  ])('a failed read of %s fails the section (#2490)', async (_label, arrange) => {
    arrange();
    await expect(getRoomCups(ids, 'Ukjent')).resolves.toEqual({ ok: false });
    expect(getCupSnapshot).not.toHaveBeenCalled();
  });

  describe('the counts are shared for 15 seconds, by everyone who sees the cup', () => {
    const player = (playing: string[]) => ({ ok: true as const, ids: ['a'], playing });
    const played = (res: Awaited<ReturnType<typeof GetRoomCups>>) => res.ok && res.live.map((c) => c.progress?.played ?? null);
    beforeEach(() => {
      tournaments = { data: [cup('a', 'active')], error: null };
    });

    it('two players get the same numbers from one snapshot, each with their own «playing»', async () => {
      getCupSnapshot.mockResolvedValueOnce(snapshot(3, 5)).mockResolvedValueOnce(snapshot(4, 4));
      const one = await getRoomCups(player(['a']), 'Ukjent');
      wait(14_999);
      const two = await getRoomCups(player([]), 'Unknown');
      expect(getCupSnapshot).toHaveBeenCalledTimes(1);
      expect([played(one), played(two)]).toEqual([[3], [3]]);
      expect([one, two].map((res) => res.ok && res.live[0].playing)).toEqual([true, false]);
    });

    it('two calls at the same time wait for the same snapshot', async () => {
      getCupSnapshot.mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        return snapshot(3, 5);
      });
      const both = await Promise.all([getRoomCups(player(['a']), 'Ukjent'), getRoomCups(player([]), 'Ukjent')]);
      expect(getCupSnapshot).toHaveBeenCalledTimes(1);
      expect(both.map(played)).toEqual([[3], [3]]);
    });

    it.each([15_000, 24 * 3_600_000])('after %i ms the numbers are new', async (ms) => {
      getCupSnapshot.mockResolvedValueOnce(snapshot(3, 5)).mockResolvedValueOnce(snapshot(4, 4));
      await getRoomCups(player(['a']), 'Ukjent');
      wait(ms);
      expect(played(await getRoomCups(player(['a']), 'Ukjent'))).toEqual([4]);
    });

    it.each([
      ['fails', () => getCupSnapshot.mockRejectedValueOnce(new Error('boom'))],
      ['is empty', () => getCupSnapshot.mockResolvedValueOnce(null)],
    ])('a snapshot that %s is not shared: the next call works it out again', async (_label, first) => {
      first();
      getCupSnapshot.mockResolvedValueOnce(snapshot(4, 4));
      expect(played(await getRoomCups(player(['a']), 'Ukjent'))).toEqual([null]);
      expect(played(await getRoomCups(player(['a']), 'Ukjent'))).toEqual([4]);
    });

    it('a draft is not shared: the organiser sees every change at once', async () => {
      tournaments = { data: [cup('a', 'draft')], error: null };
      getCupSnapshot.mockResolvedValueOnce(snapshot(0, 5)).mockResolvedValueOnce(snapshot(0, 6));
      await getRoomCups(player([]), 'Ukjent');
      const res = await getRoomCups(player([]), 'Ukjent');
      expect(res.ok && res.live[0].progress).toEqual({ played: 0, total: 6 });
    });
  });
});
