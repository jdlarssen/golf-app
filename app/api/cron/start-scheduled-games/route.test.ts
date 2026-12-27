// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Type A (#1524): to-fase-orkestreringen i sweepen (#1450) — flipp alle
 * forfalte spill først, DERETTER ett varsel-pass. Utvelgelsen av hvilket spill
 * hver spiller varsles om er Type A i
 * `lib/notifications/startNotificationTargets.test.ts` og re-asserteres ikke
 * her; selektoren kjøres ekte gjennom ruta så koblingen er bevist.
 */

const dueReturnsMock = vi.fn<
  (...args: unknown[]) => Promise<{ data: unknown; error: unknown }>
>();
/** gameId → aktiv tropp, slik `from('game_players')`-oppslaget ser den. */
const rosters = new Map<string, { user_id: string }[]>();
/** Hvilke spill sweepen faktisk slo opp tropp for (#1524 punkt 3: avledede spill spares). */
const rosterLookups: string[] = [];

// Supabase-kjedene ruta faktisk bruker:
//   games:        select().eq().lte().gte().returns()
//   game_players: select().eq('game_id', id).is().returns()
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => ({
    from: (table: string) => {
      if (table === 'games') {
        return {
          select: () => ({
            eq: () => ({
              lte: () => ({ gte: () => ({ returns: dueReturnsMock }) }),
            }),
          }),
        };
      }
      if (table === 'game_players') {
        return {
          select: () => ({
            eq: (_column: string, gameId: string) => ({
              is: () => {
                rosterLookups.push(gameId);
                return {
                  returns: () =>
                    Promise.resolve({
                      data: rosters.get(gameId) ?? [],
                      error: null,
                    }),
                };
              },
            }),
          }),
        };
      }
      throw new Error(`unexpected from(${table}) call`);
    },
  }),
}));

vi.mock('@/lib/games/startScheduledGame', () => ({
  startScheduledGame: vi.fn(),
}));
vi.mock('@/lib/games/syncDerivedGamesStatus', () => ({
  startDerivedGames: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/notifications/events', () => ({
  notifyPlayersGameStarted: vi.fn().mockResolvedValue(undefined),
}));
// Behold den ekte `isStructuralBlockReason` (ren regel) — kun varsel-IO stubbes.
vi.mock('@/lib/notifications/autoStartBlocked', async (importActual) => {
  const actual =
    await importActual<typeof import('@/lib/notifications/autoStartBlocked')>();
  return {
    ...actual,
    maybeNotifyAutoStartBlocked: vi.fn().mockResolvedValue(undefined),
  };
});
// revalidateTag kaster utenfor Next-runtime.
vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));

import { NextRequest } from 'next/server';
import { startScheduledGame } from '@/lib/games/startScheduledGame';
import { startDerivedGames } from '@/lib/games/syncDerivedGamesStatus';
import { maybeNotifyAutoStartBlocked } from '@/lib/notifications/autoStartBlocked';
import { notifyPlayersGameStarted } from '@/lib/notifications/events';
import { POST } from './route';

const startScheduledGameMock = vi.mocked(startScheduledGame);
const startDerivedGamesMock = vi.mocked(startDerivedGames);
const notifyStartedMock = vi.mocked(notifyPlayersGameStarted);
const blockedNoticeMock = vi.mocked(maybeNotifyAutoStartBlocked);

type DueRow = {
  id: string;
  name: string;
  created_by: string | null;
  tournament_id: string | null;
  hole_from: number;
  hole_to: number;
  source_game_id: string | null;
};

function dueGame(overrides: Partial<DueRow> & { id: string }): DueRow {
  return {
    name: `Runde ${overrides.id}`,
    created_by: 'admin-1',
    tournament_id: null,
    hole_from: 1,
    hole_to: 18,
    source_game_id: null,
    ...overrides,
  };
}

function cronRequest() {
  return new NextRequest('http://localhost/api/cron/start-scheduled-games', {
    method: 'POST',
    headers: { authorization: 'Bearer test-secret' },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  rosters.clear();
  rosterLookups.length = 0;
  process.env.CRON_SECRET = 'test-secret';
  dueReturnsMock.mockResolvedValue({ data: [], error: null });
});

afterEach(() => {
  delete process.env.CRON_SECRET;
});

describe('POST /api/cron/start-scheduled-games', () => {
  it('splittet cup-dag: fire startede spill gir nøyaktig ett varsel, på vert-spillet', async () => {
    // #1441: greensome (front9, vert), best ball (back9, vert) og to avledede
    // singles — samme fire spillere, samme cup, samme minutt.
    const players = [{ user_id: 'p1' }, { user_id: 'p2' }, { user_id: 'p3' }, { user_id: 'p4' }];
    rosters.set('g-front', players);
    rosters.set('g-back', players);
    dueReturnsMock.mockResolvedValue({
      data: [
        dueGame({ id: 'g-back', tournament_id: 'cup-1', hole_from: 10, hole_to: 18 }),
        dueGame({ id: 'g-d1', tournament_id: 'cup-1', hole_from: 10, hole_to: 18, source_game_id: 'g-back' }),
        dueGame({ id: 'g-front', tournament_id: 'cup-1', hole_from: 1, hole_to: 9 }),
        dueGame({ id: 'g-d2', tournament_id: 'cup-1', hole_from: 10, hole_to: 18, source_game_id: 'g-back' }),
      ],
      error: null,
    });
    startScheduledGameMock.mockResolvedValue({ ok: true, started: true });

    const res = await POST(cronRequest());

    expect(notifyStartedMock).toHaveBeenCalledTimes(1);
    expect(notifyStartedMock.mock.calls[0][1].id).toBe('g-front');
    expect(notifyStartedMock.mock.calls[0][0]).toEqual(players);
    // Hver vunnet flipp drar med seg sine avledede spill.
    expect(startDerivedGamesMock).toHaveBeenCalledTimes(4);
    // Avledede spill (source_game_id satt) filtreres FØR tropp-oppslaget —
    // bare de to vert-spillene koster en DB-rundtur.
    expect(rosterLookups).toEqual(['g-back', 'g-front']);
    await expect(res.json()).resolves.toMatchObject({
      ok: true,
      checked: 4,
      started: ['g-back', 'g-d1', 'g-front', 'g-d2'],
    });
  });

  // #3174: Nina trakk seg, så best ballen starter aldri. Singelen gikk ut av den
  // i starten, og ingen annen runde sier fra for den.
  it('en singel som forlot runden sin, varsler Kari og Per én gang hver', async () => {
    const pair = [{ user_id: 'kari' }, { user_id: 'per' }];
    rosters.set('g-single', pair);
    dueReturnsMock.mockResolvedValue({
      data: [
        dueGame({ id: 'g-back', tournament_id: 'cup-1', hole_from: 10 }),
        dueGame({ id: 'g-single', tournament_id: 'cup-1', hole_from: 10, source_game_id: 'g-back' }),
      ],
      error: null,
    });
    startScheduledGameMock.mockImplementation(async (_client, id) =>
      id === 'g-back' ? { ok: false, reason: 'decided_by_withdrawal' } : { ok: true, started: true, leftRound: true },
    );

    await POST(cronRequest());

    expect(notifyStartedMock.mock.calls.map(([players, game]) => [players, game.id, game.sourceGameId])).toEqual([[pair, 'g-single', null]]);
  });

  it('en annen start-vei vant flippen (started:false) → ingen varsel', async () => {
    rosters.set('g1', [{ user_id: 'p1' }]);
    dueReturnsMock.mockResolvedValue({ data: [dueGame({ id: 'g1' })], error: null });
    startScheduledGameMock.mockResolvedValue({ ok: true, started: false });

    const res = await POST(cronRequest());

    expect(notifyStartedMock).not.toHaveBeenCalled();
    await expect(res.json()).resolves.toMatchObject({ ok: true, started: [] });
  });

  it('et spill databasen avviser stopper ikke de neste, og avslaget logges (#3199)', async () => {
    const info = vi.spyOn(console, 'log').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    rosters.set('g3', [{ user_id: 'p3' }]);
    dueReturnsMock.mockResolvedValue({
      data: [dueGame({ id: 'g1' }), dueGame({ id: 'g2' }), dueGame({ id: 'g3' })],
      error: null,
    });
    startScheduledGameMock
      // Minicup: en spiller gikk ut mens runden startet.
      .mockResolvedValueOnce({
        ok: false,
        reason: 'rotation_player_count',
        rotationMode: 'mini_cup',
        rotationActiveCount: 3,
      })
      // Minicup: spillerlista var hel igjen da starten leste den på nytt.
      .mockResolvedValueOnce({ ok: false, reason: 'db_game' })
      .mockResolvedValueOnce({ ok: true, started: true });

    const res = await POST(cronRequest());

    await expect(res.json()).resolves.toEqual({
      ok: true,
      checked: 3,
      started: ['g3'],
      blocked: [
        { id: 'g1', reason: 'rotation_player_count' },
        { id: 'g2', reason: 'db_game' },
      ],
    });
    expect(notifyStartedMock.mock.calls.map((c) => c[1].id)).toEqual(['g3']);
    // Bare det arrangøren må rette, gir varsel; en feil i databasen prøves igjen.
    expect(blockedNoticeMock.mock.calls.map((c) => c[0].gameId)).toEqual(['g1']);
    expect(info.mock.calls.flat().join('\n')).toContain('g1 blocked: rotation_player_count');
    expect(error.mock.calls.flat().join('\n')).toContain('g2 could not start: db_game');
    info.mockRestore();
    error.mockRestore();
  });

  describe('en cuprunde som ikke startet, gir arrangøren ett varsel', () => {
    /** Ett rundekort og to matcher på det. Matchene står først i svaret fra basen. */
    const card = dueGame({ id: 'g-card', tournament_id: 'cup-1' });
    const matches = ['g-single', 'g-best-ball'].map((id) =>
      dueGame({ id, tournament_id: 'cup-1', source_game_id: 'g-card' }),
    );
    const blockedFor = (reasons: Record<string, string>) =>
      startScheduledGameMock.mockImplementation(async (_client, id) =>
        reasons[id]
          ? ({ ok: false, reason: reasons[id] } as Awaited<ReturnType<typeof startScheduledGame>>)
          : { ok: true, started: true },
      );
    const noticed = () => blockedNoticeMock.mock.calls.map(([o]) => [o.gameId, o.reason]);

    beforeEach(() => {
      vi.spyOn(console, 'log').mockImplementation(() => {});
      dueReturnsMock.mockResolvedValue({ data: [...matches, card], error: null });
    });

    it('Nina spiller fra en tee uten kvinnerating: bare rundekortet varsles', async () => {
      blockedFor({ 'g-card': 'tee_missing_rating', 'g-single': 'tee_missing_rating', 'g-best-ball': 'tee_missing_rating' });

      const res = await POST(cronRequest());

      expect(noticed()).toEqual([['g-card', 'tee_missing_rating']]);
      // Svaret fra sveipen viser fortsatt alle tre.
      await expect(res.json()).resolves.toMatchObject({
        blocked: [{ id: 'g-single' }, { id: 'g-best-ball' }, { id: 'g-card' }],
      });
    });

    it('en match med en egen grunn gir sitt eget varsel', async () => {
      blockedFor({ 'g-card': 'tee_missing_rating', 'g-single': 'incomplete_sides', 'g-best-ball': 'tee_missing_rating' });

      await POST(cronRequest());

      expect(noticed()).toEqual([
        ['g-single', 'incomplete_sides'],
        ['g-card', 'tee_missing_rating'],
      ]);
    });

    it('runden startet, men matchen gjorde det ikke: matchen varsles', async () => {
      blockedFor({ 'g-single': 'tee_missing_rating' });

      await POST(cronRequest());

      expect(noticed()).toEqual([['g-single', 'tee_missing_rating']]);
    });

    it('en runde som kaster, stopper ikke varselet om en runde før den', async () => {
      startScheduledGameMock
        .mockResolvedValueOnce({ ok: false, reason: 'no_players' })
        .mockRejectedValueOnce(new Error('boom'));

      await expect(POST(cronRequest())).rejects.toThrow('boom');

      expect(noticed()).toEqual([['g-single', 'no_players']]);
    });
  });

  it('spillerne får beskjed om runden som startet, før arrangøren om den som ikke gjorde det', async () => {
    // «Runden er i gang» sendes bare i dette minuttet; det andre prøves igjen i neste.
    const info = vi.spyOn(console, 'log').mockImplementation(() => {});
    rosters.set('g2', [{ user_id: 'p2' }]);
    dueReturnsMock.mockResolvedValue({ data: [dueGame({ id: 'g1' }), dueGame({ id: 'g2' })], error: null });
    startScheduledGameMock
      .mockResolvedValueOnce({ ok: false, reason: 'no_players' })
      .mockResolvedValueOnce({ ok: true, started: true });

    await POST(cronRequest());

    expect(notifyStartedMock.mock.invocationCallOrder[0]).toBeLessThan(blockedNoticeMock.mock.invocationCallOrder[0]!);
    info.mockRestore();
  });

  it('kast midt i løkka varsler fortsatt spillene som rakk å starte (finally)', async () => {
    rosters.set('g1', [{ user_id: 'p1' }]);
    rosters.set('g2', [{ user_id: 'p2' }]);
    dueReturnsMock.mockResolvedValue({
      data: [dueGame({ id: 'g1' }), dueGame({ id: 'g2' })],
      error: null,
    });
    startScheduledGameMock
      .mockResolvedValueOnce({ ok: true, started: true })
      .mockRejectedValueOnce(new Error('boom'));

    await expect(POST(cronRequest())).rejects.toThrow('boom');

    expect(notifyStartedMock).toHaveBeenCalledTimes(1);
    expect(notifyStartedMock.mock.calls[0][1].id).toBe('g1');
  });

  it('en match venter på runden sin (#3174): ingen start og ingen melding til arrangøren', async () => {
    dueReturnsMock.mockResolvedValue({ data: [dueGame({ id: 'g-match', tournament_id: 'cup-1', source_game_id: 'g-back' })], error: null });
    startScheduledGameMock.mockResolvedValue({ ok: false, reason: 'waits_for_round' });

    await expect((await POST(cronRequest())).json()).resolves.toMatchObject({ started: [], blocked: [{ id: 'g-match', reason: 'waits_for_round' }] });

    expect(maybeNotifyAutoStartBlocked).not.toHaveBeenCalled();
    expect(startDerivedGamesMock).not.toHaveBeenCalled();
  });
});
