import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

type Row = Record<string, unknown>;

const gamesRows = vi.fn<() => { data: Row[] | null; error?: { message: string } }>();
const eqArg = vi.fn();
const inArg = vi.fn();
const isArg = vi.fn();
const orArg = vi.fn();

// Single games-query mock: select → eq → in → is → order → limit → thenable.
// We capture the filter args so a test can assert the SQL mirrors
// isPubliclyViewable, and drive the returned rows so a test can prove the
// JS predicate gate drops anything the SQL would (defence-in-depth).
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => ({
    from: (table: string) => {
      if (table !== 'games') {
        throw new Error(`unexpected table ${table}`);
      }
      const b: Record<string, unknown> = {
        select: () => b,
        eq: (...args: unknown[]) => {
          eqArg(...args);
          return b;
        },
        in: (...args: unknown[]) => {
          inArg(...args);
          return b;
        },
        is: (...args: unknown[]) => {
          isArg(...args);
          return b;
        },
        or: (...args: unknown[]) => {
          orArg(...args);
          return b;
        },
        order: () => b,
        limit: () => b,
        overrideTypes: () => b,
        then: (
          resolve: (v: unknown) => unknown,
          reject?: (e: unknown) => unknown,
        ) => Promise.resolve(gamesRows()).then(resolve, reject),
      };
      return b;
    },
  }),
}));

// #3030: the list drops rounds dated before today's Oslo date, so the clock is
// fixed (Date only: a dynamic import() hangs under fake timers) to a day before
// the dates the rows below carry. 30 May 2026, 12:00 Oslo.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-05-30T10:00:00Z'));
  gamesRows.mockReset();
  eqArg.mockReset();
  inArg.mockReset();
  isArg.mockReset();
  orArg.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('getPublicDiscoverableGames', () => {
  // Audit 2026-11-20: a failed read is not «no tournaments». The page sends
  // the throw to its error screen; the landing page hides the block.
  it('kaster når lesingen feiler, i stedet for å svare tom liste', async () => {
    gamesRows.mockReturnValue({ data: null, error: { message: 'read failed' } });

    const { getPublicDiscoverableGames } = await import(
      './getPublicDiscoverableGames'
    );
    await expect(getPublicDiscoverableGames()).rejects.toThrow();
  });

  it('returnerer tom liste når ingen offentlige spill finnes', async () => {
    gamesRows.mockReturnValue({ data: [] });

    const { getPublicDiscoverableGames } = await import(
      './getPublicDiscoverableGames'
    );
    expect(await getPublicDiscoverableGames()).toEqual([]);
  });

  it('mapper rad til DiscoverableOpenGame med format (#2258) og dropper status/signups_closed_at', async () => {
    gamesRows.mockReturnValue({
      data: [
        {
          id: 'g1',
          name: 'Sommercup',
          short_id: 'k7m3p9qx',
          scheduled_tee_off_at: '2026-06-01T10:00:00Z',
          registration_mode: 'open',
          status: 'scheduled',
          signups_closed_at: null,
          game_mode: 'skins',
          mode_config: { kind: 'skins', team_size: 1, skins_scoring: 'net' },
          hole_segment: 'full',
          hole_from: 1,
          hole_to: 18,
          start_type: 'first_tee',
          courses: { name: 'Hauger' },
        },
      ],
    });

    const { getPublicDiscoverableGames } = await import(
      './getPublicDiscoverableGames'
    );
    expect(await getPublicDiscoverableGames()).toEqual([
      {
        id: 'g1',
        name: 'Sommercup',
        short_id: 'k7m3p9qx',
        scheduled_tee_off_at: '2026-06-01T10:00:00Z',
        course_name: 'Hauger',
        registration_mode: 'open',
        game_mode: 'skins',
        mode_config: { kind: 'skins', team_size: 1, skins_scoring: 'net' },
        hole_segment: 'full',
        hole_from: 1,
        hole_to: 18,
        start_type: 'first_tee',
      },
    ]);
  });

  it('course-join null → course_name null', async () => {
    gamesRows.mockReturnValue({
      data: [
        {
          id: 'g1',
          name: 'Åpen runde',
          short_id: 'open0001',
          scheduled_tee_off_at: null,
          registration_mode: 'manual_approval',
          status: 'scheduled',
          signups_closed_at: null,
          courses: null,
        },
      ],
    });

    const { getPublicDiscoverableGames } = await import(
      './getPublicDiscoverableGames'
    );
    const result = await getPublicDiscoverableGames();
    expect(result[0].course_name).toBeNull();
    expect(result[0].registration_mode).toBe('manual_approval');
  });

  it('query speiler isPubliclyViewable: scheduled + open/manual_approval + signups åpne', async () => {
    gamesRows.mockReturnValue({ data: [] });

    const { getPublicDiscoverableGames } = await import(
      './getPublicDiscoverableGames'
    );
    await getPublicDiscoverableGames();

    expect(eqArg).toHaveBeenCalledWith('status', 'scheduled');
    expect(inArg).toHaveBeenCalledWith('registration_mode', [
      'open',
      'manual_approval',
    ]);
    expect(isArg).toHaveBeenCalledWith('signups_closed_at', null);
  });

  it('predikat-gate dropper alt som ikke er isPubliclyViewable selv om SQL lekker det', async () => {
    // Even if the DB filter ever drifts, the JS gate is the single home for
    // the rule — invite_only/draft/active/closed must never reach the anon
    // list. Mock leaks all four alongside two genuinely-public rows.
    gamesRows.mockReturnValue({
      data: [
        {
          id: 'ok-open',
          name: 'Åpen',
          short_id: 'ok000001',
          scheduled_tee_off_at: null,
          registration_mode: 'open',
          status: 'scheduled',
          signups_closed_at: null,
          courses: null,
        },
        {
          id: 'ok-manual',
          name: 'Med godkjenning',
          short_id: 'ok000002',
          scheduled_tee_off_at: null,
          registration_mode: 'manual_approval',
          status: 'scheduled',
          signups_closed_at: null,
          courses: null,
        },
        {
          id: 'leak-invite',
          name: 'Privat',
          short_id: 'lk000001',
          scheduled_tee_off_at: null,
          registration_mode: 'invite_only',
          status: 'scheduled',
          signups_closed_at: null,
          courses: null,
        },
        {
          id: 'leak-draft',
          name: 'Utkast',
          short_id: 'lk000002',
          scheduled_tee_off_at: null,
          registration_mode: 'open',
          status: 'draft',
          signups_closed_at: null,
          courses: null,
        },
        {
          id: 'leak-active',
          name: 'I gang',
          short_id: 'lk000003',
          scheduled_tee_off_at: null,
          registration_mode: 'open',
          status: 'active',
          signups_closed_at: null,
          courses: null,
        },
        {
          id: 'leak-closed',
          name: 'Stengt',
          short_id: 'lk000004',
          scheduled_tee_off_at: null,
          registration_mode: 'open',
          status: 'scheduled',
          signups_closed_at: '2026-07-01T10:00:00Z',
          courses: null,
        },
        {
          id: 'leak-cup',
          name: 'Cuprunde',
          short_id: 'lk000005',
          scheduled_tee_off_at: null,
          registration_mode: 'open',
          status: 'scheduled',
          signups_closed_at: null,
          tournament_id: 'cup',
          courses: null,
        },
      ],
    });

    const { getPublicDiscoverableGames } = await import(
      './getPublicDiscoverableGames'
    );
    const result = await getPublicDiscoverableGames();
    expect(result.map((g) => g.id)).toEqual(['ok-open', 'ok-manual']);
  });

  // #3030: a round dated before today's Oslo date is stuck, and the read says
  // so in SQL (the 50-row window is not spent on it) and per row.
  it('#3030: query dropper runder før dagens dato (Oslo) i SQL, og beholder runder uten starttid', async () => {
    gamesRows.mockReturnValue({ data: [] });

    const { getPublicDiscoverableGames } = await import(
      './getPublicDiscoverableGames'
    );
    await getPublicDiscoverableGames();

    // 30 May 2026 is summer time: the Oslo day starts 22:00 UTC the day before.
    expect(orArg.mock.calls).toEqual([
      ['scheduled_tee_off_at.is.null,scheduled_tee_off_at.gte.2026-05-29T22:00:00.000Z'],
    ]);
  });

  it('#3030: radfilteret dropper en runde før dagens dato selv om SQL lekker den; i dag og uten starttid står', async () => {
    const row = (id: string, teeOff: string | null) => ({
      id,
      name: id,
      short_id: `${id}0000`.slice(0, 8),
      scheduled_tee_off_at: teeOff,
      registration_mode: 'open',
      status: 'scheduled',
      signups_closed_at: null,
      courses: null,
    });
    gamesRows.mockReturnValue({
      data: [
        row('yesterday', '2026-05-29T09:00:00Z'),
        // 21:59 UTC on the 29th is 23:59 Oslo: still yesterday.
        row('lastminute', '2026-05-29T21:59:00Z'),
        // Earlier today than now, but today: stays the whole day.
        row('today', '2026-05-30T05:00:00Z'),
        row('tomorrow', '2026-05-31T09:00:00Z'),
        row('undated', null),
      ],
    });

    const { getPublicDiscoverableGames } = await import(
      './getPublicDiscoverableGames'
    );
    const result = await getPublicDiscoverableGames();
    expect(result.map((g) => g.id)).toEqual(['today', 'tomorrow', 'undated']);
  });
});
