// Native N3 (#1825): drain-utfallene. Rekkefølgen rundt `upsert_score_if_newer`
// er speilet kode (avgjørelsene selv kommer fra `lib/sync/`), og speil er
// nettopp det som stille kan gå ut av takt — derfor er hvert utfall låst her:
// applied, server-wins, edited-mid-flight (#1457), retry og abandon (#668),
// oppgjøret av et låst avslag og den nye kjøringen etter en pågående drain
// (#2211).
/* eslint-disable @typescript-eslint/no-require-imports -- modulene hentes per test, etter jest.resetModules() (se harness.ts) */
import { waitFor } from '@testing-library/react-native';
import { useFreshModules } from '../test/harness';
import { MAX_PERMANENT_ATTEMPTS, REFUSED_TEE_SHOT_ERROR, REFUSED_WRITE_ERROR } from '../../../../lib/sync/classifyError';
import { REFUSED_REPLY_FIXTURE } from '../../../../lib/sync/testing/refusedReplyFixture';
import { FUTURE_CLOCK_ERROR } from '../../../../lib/sync/testing/futureClockFixture';

jest.mock('../supabase', () => require('../test/supabaseMock'));

const GAME = 'game-1';
const ME = 'user-me';
const MATE = 'user-mate';
const FROZEN = '2026-08-30T10:00:00.000Z';
const SERVER_TIME = '2026-08-30T10:00:09.000Z';

type StubResult = import('../test/supabaseMock').StubResult;
type Mocks = typeof import('../test/supabaseMock');
type Db = typeof import('./db');

function mocks(): Mocks {
  return require('../test/supabaseMock') as Mocks;
}

/** Svaret RPC-en gir når den faktisk skrev raden. */
function appliedRow(overrides: Record<string, unknown> = {}) {
  return {
    data: [
      {
        game_id: GAME,
        user_id: ME,
        hole_number: 1,
        strokes: 4,
        putts: null,
        entered_by: ME,
        client_updated_at: FROZEN,
        updated_at: SERVER_TIME,
        was_applied: true,
        ...overrides,
      },
    ],
    error: null,
  };
}

async function typeStroke(strokes: number, holeNumber = 1, userId = ME): Promise<void> {
  const { writeScore } = require('./writeScore') as typeof import('./writeScore');
  await writeScore({
    gameId: GAME,
    userId,
    holeNumber,
    strokes,
    enteredBy: ME,
  });
}

describe('drainQueue', () => {
  useFreshModules();

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(FROZEN) });
    mocks().currentDeviceUserId.mockResolvedValue(ME);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('lander raden og tar den ut av køen når serveren applyer', async () => {
    const { supabase } = mocks();
    supabase.rpc.mockResolvedValue(appliedRow());
    await typeStroke(4);

    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    const result = await drainQueue('test');

    expect(result).toEqual({ pushed: 1, rejected: 0, errored: 0, abandoned: 0 });
    const { getDb, getScore, listQueue, scoreKey } = require('./db') as Db;
    const db = await getDb();
    expect(await getScore(db, scoreKey(GAME, ME, 1))).toMatchObject({
      strokes: 4,
      serverUpdatedAt: SERVER_TIME,
    });
    expect(await listQueue(db)).toHaveLength(0);
    // Hele raden går med i RPC-en — putts rir på samme LWW-rad (#939).
    expect(supabase.rpc).toHaveBeenCalledWith('upsert_score_if_newer', {
      p_game_id: GAME,
      p_user_id: ME,
      p_hole_number: 1,
      p_strokes: 4,
      p_entered_by: ME,
      p_client_updated_at: FROZEN,
      p_putts: null,
    });
  });

  it('lar server-raden vinne og bokfører et konfliktvarsel', async () => {
    const { supabase } = mocks();
    await typeStroke(4);
    // Serveren har en NYERE rad: RPC-en avviser opplastingen, og LWW sier at
    // server-verdien skal skrives over den lokale.
    supabase.rpc.mockResolvedValue(
      appliedRow({
        was_applied: false,
        strokes: 6,
        putts: 2,
        entered_by: MATE,
        client_updated_at: '2026-08-30T10:00:05.000Z',
      }),
    );

    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    const result = await drainQueue('test');

    expect(result).toEqual({ pushed: 0, rejected: 1, errored: 0, abandoned: 0 });
    const { getDb, getScore, listConflictsForGame, listQueue, scoreKey } =
      require('./db') as Db;
    const db = await getDb();
    expect(await getScore(db, scoreKey(GAME, ME, 1))).toMatchObject({
      strokes: 6,
      putts: 2,
      enteredBy: MATE,
      clientUpdatedAt: '2026-08-30T10:00:05.000Z',
      serverUpdatedAt: SERVER_TIME,
    });
    // Tallet som ble overskrevet var tastet på DENNE enheten → varsel (#1611).
    const conflicts = await listConflictsForGame(db, GAME);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      localStrokes: 4,
      serverStrokes: 6,
      forOwnScore: true,
    });
    expect(await listQueue(db)).toHaveLength(0);
  });

  it('rører ingenting når spilleren taster videre mens RPC-en er i lufta (#1457)', async () => {
    const { supabase } = mocks();
    await typeStroke(4);
    supabase.rpc.mockImplementation(async () => {
      // Trykket som kommer mens kallet står ute: writeScore re-putter kø-
      // elementet for den NYERE verdien.
      await typeStroke(7);
      return appliedRow();
    });

    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    const result = await drainQueue('test');

    expect(result).toEqual({ pushed: 0, rejected: 0, errored: 0, abandoned: 0 });
    const { getDb, getScore, listQueue, scoreKey } = require('./db') as Db;
    const db = await getDb();
    // Sluttverdien står, uten server-stempel, og elementet venter på neste drain.
    expect(await getScore(db, scoreKey(GAME, ME, 1))).toMatchObject({
      strokes: 7,
      serverUpdatedAt: null,
    });
    expect(await listQueue(db)).toHaveLength(1);
  });

  it('teller opp forsøket og lar elementet stå ved en transient feil', async () => {
    const { supabase } = mocks();
    supabase.rpc.mockResolvedValue({
      data: null,
      error: { message: 'Network request failed' },
    });
    await typeStroke(4);

    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    const result = await drainQueue('test');

    expect(result).toEqual({ pushed: 0, rejected: 0, errored: 1, abandoned: 0 });
    const { getDb, listQueue } = require('./db') as Db;
    const queue = await listQueue(await getDb());
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({
      attemptCount: 1,
      lastError: 'Network request failed',
      abandonedAt: null,
    });
  });

  it('et avslag står når neste forsøk ikke får svar: nettfeil er ikke et svar', async () => {
    const { supabase } = mocks();
    const RLS = 'new row violates row-level security policy for table "scores"';
    await typeStroke(4);
    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    supabase.rpc.mockResolvedValue({ data: null, error: { message: RLS } });
    await drainQueue('test');
    supabase.rpc.mockResolvedValue({ data: null, error: { message: 'Network request failed' } });
    await drainQueue('test');

    const { getDb, listQueue } = require('./db') as Db;
    expect(await listQueue(await getDb())).toEqual([expect.objectContaining({ attemptCount: 2, lastError: RLS, abandonedAt: null })]);
  });

  it('setter et permanent feilende element i karantene og hopper over det siden (#668)', async () => {
    const { supabase } = mocks();
    await typeStroke(4);

    const { getDb, listQueue, putQueueItem, scoreKey } = require('./db') as Db;
    const db = await getDb();
    const id = scoreKey(GAME, ME, 1);
    // Fire forsøk er alt brukt; det femte er det som tipper over taket.
    await putQueueItem(db, {
      id,
      scoreId: id,
      attemptCount: 4,
      lastError: 'permission denied for table scores',
      createdAt: FROZEN,
    });
    supabase.rpc.mockResolvedValue({
      data: null,
      error: { message: 'permission denied for table scores' },
    });

    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    expect(await drainQueue('test')).toEqual({
      pushed: 0,
      rejected: 0,
      errored: 0,
      abandoned: 1,
    });

    const afterAbandon = await listQueue(db);
    expect(afterAbandon).toHaveLength(1);
    expect(afterAbandon[0]!.abandonedAt).not.toBeNull();
    expect(afterAbandon[0]!.attemptCount).toBe(5);

    // Neste drain skal ikke røre den i det hele tatt — raden blir stående som
    // spor av feilen, men den går aldri inn i retry-løkka igjen.
    expect(await drainQueue('test')).toEqual({
      pushed: 0,
      rejected: 0,
      errored: 0,
      abandoned: 0,
    });
    expect(supabase.rpc).toHaveBeenCalledTimes(1);
  });

  it('rydder bort et kø-element uten score-rad', async () => {
    const { supabase } = mocks();
    const { getDb, listQueue, putQueueItem } = require('./db') as Db;
    const db = await getDb();
    await putQueueItem(db, {
      id: 'foreldreløs',
      scoreId: 'foreldreløs',
      attemptCount: 0,
      lastError: null,
      createdAt: FROZEN,
    });

    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    await drainQueue('test');

    expect(supabase.rpc).not.toHaveBeenCalled();
    expect(await listQueue(db)).toHaveLength(0);
  });

  // #2211: et kort som er levert, trukket eller i en avsluttet runde er låst
  // på serveren. Avslaget kom før som en NULL-rad uten feil, ble lest som
  // 'equal' og tatt ut av køen, og telefonen beholdt tallet for godt.
  describe('låst kort-avslag (#2211)', () => {
    const FINISHED_GAME_GUARD =
      'On a finished game only putts may be changed (scores back-fill guard, #1290)';
    const SERVER_ROW = {
      strokes: 5,
      putts: 2,
      entered_by: MATE,
      client_updated_at: '2026-08-30T09:59:00+00:00',
      updated_at: '2026-08-30T09:59:00.5+00:00',
    };

    async function lastAttemptOf(attemptCount: number): Promise<void> {
      const { getDb, putQueueItem, scoreKey } = require('./db') as Db;
      const id = scoreKey(GAME, ME, 1);
      await putQueueItem(await getDb(), {
        id,
        scoreId: id,
        attemptCount,
        lastError: null,
        createdAt: FROZEN,
      });
    }

    it('NULL-svaret setter telefonen tilbake til serverens tall, og varselet har begge tallene', async () => {
      const { supabase, queryStub, routeFrom, stepArgs } = mocks();
      await typeStroke(4);
      supabase.rpc.mockResolvedValue({ data: REFUSED_REPLY_FIXTURE, error: null });
      const read = queryStub({ data: SERVER_ROW, error: null });
      routeFrom({
        scores: [read],
        // p18: låsen bekreftes før serverens tall skrives over det lokale.
        game_players: [
          queryStub({
            data: { submitted_at: '2026-08-30T09:00:00+00:00', withdrawn_at: null, games: { status: 'active' } },
            error: null,
          }),
        ],
      });

      const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
      const result = await drainQueue('test');

      expect(result).toEqual({ pushed: 0, rejected: 1, errored: 0, abandoned: 0 });
      expect(stepArgs(read, 'eq')).toEqual([
        ['game_id', GAME],
        ['user_id', ME],
        ['hole_number', 1],
      ]);
      const { getDb, getScore, listConflictsForGame, listQueue, scoreKey } =
        require('./db') as Db;
      const db = await getDb();
      expect(await getScore(db, scoreKey(GAME, ME, 1))).toMatchObject({
        strokes: 5,
        putts: 2,
        enteredBy: MATE,
        clientUpdatedAt: SERVER_ROW.client_updated_at,
        serverUpdatedAt: SERVER_ROW.updated_at,
      });
      expect(await listQueue(db)).toEqual([]);
      expect(await listConflictsForGame(db, GAME)).toEqual([
        expect.objectContaining({ userId: ME, holeNumber: 1, localStrokes: 4, serverStrokes: 5, forOwnScore: true, locked: 'closed' }),
      ]);
      // Fra en annen runde vises det også.
      expect(await listConflictsForGame(db, 'game-2')).toHaveLength(1);
    });

    it('0148-feilen på femte forsøk gir samme oppgjør og varsel', async () => {
      const { supabase, queryStub, routeFrom } = mocks();
      await typeStroke(4);
      await lastAttemptOf(4);
      supabase.rpc.mockResolvedValue({
        data: null,
        error: { message: FINISHED_GAME_GUARD, code: '42501' },
      });
      routeFrom({
        scores: [queryStub({ data: SERVER_ROW, error: null })],
        game_players: [
          queryStub({ data: { submitted_at: null, withdrawn_at: null, games: { status: 'finished' } }, error: null }),
        ],
      });

      const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
      await drainQueue('test');

      const { getDb, getScore, listConflicts, listQueue, scoreKey } = require('./db') as Db;
      const db = await getDb();
      expect((await getScore(db, scoreKey(GAME, ME, 1)))!.strokes).toBe(5);
      expect(await listQueue(db)).toEqual([]);
      expect(await listConflicts(db)).toMatchObject([{ localStrokes: 4, serverStrokes: 5, locked: 'closed' }]);
    });

    it('uten sesjon karanteneres ingenting: en tapt sesjon ser ut som et låst kort', async () => {
      const { supabase } = mocks();
      mocks().currentDeviceUserId.mockResolvedValue(null);
      await typeStroke(4);
      await lastAttemptOf(4);
      supabase.rpc.mockResolvedValue({
        data: null,
        error: {
          message: 'new row violates row-level security policy for table "scores"',
          code: '42501',
        },
      });

      const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
      const result = await drainQueue('test');

      expect(result).toEqual({ pushed: 0, rejected: 0, errored: 1, abandoned: 0 });
      expect(supabase.from).not.toHaveBeenCalled();
      const { getDb, getScore, listQueue, scoreKey } = require('./db') as Db;
      const db = await getDb();
      expect((await getScore(db, scoreKey(GAME, ME, 1)))!.strokes).toBe(4);
      const queue = await listQueue(db);
      expect(queue[0]).toMatchObject({ attemptCount: 5, abandonedAt: null });
    });

    it('tapt svar sendt på nytt (samme øyeblikk i serverformat) er ikke et avslag', async () => {
      const { supabase } = mocks();
      await typeStroke(4);
      supabase.rpc.mockResolvedValue(
        appliedRow({
          was_applied: false,
          client_updated_at: '2026-08-30T10:00:00+00:00',
        }),
      );

      const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
      const result = await drainQueue('test');

      expect(result).toEqual({ pushed: 0, rejected: 0, errored: 0, abandoned: 0 });
      expect(supabase.from).not.toHaveBeenCalled();
      const { getDb, getScore, listQueue, scoreKey } = require('./db') as Db;
      const db = await getDb();
      expect(await listQueue(db)).toHaveLength(0);
      expect(await getScore(db, scoreKey(GAME, ME, 1))).toMatchObject({
        strokes: 4,
        clientUpdatedAt: FROZEN,
      });
    });
  });

  // #1954 D2: drainen stopper ved første NETTFEIL, så én drain er bundet til
  // ett tidstak. En annen feil på ett element stopper ikke resten av køen.
  it('en permanent feil på første slag stopper ikke det neste', async () => {
    const { supabase } = mocks();
    await typeStroke(4, 1);
    await typeStroke(5, 2);
    supabase.rpc
      .mockResolvedValueOnce({ data: null, error: { message: 'new row violates check constraint "scores_strokes_check"' } })
      .mockResolvedValueOnce(appliedRow({ hole_number: 2, strokes: 5 }));

    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    expect(await drainQueue('test')).toEqual({ pushed: 1, rejected: 0, errored: 1, abandoned: 0 });
    expect(supabase.rpc).toHaveBeenCalledTimes(2);
  });

  it('et kall under en pågående drain gir én ny kjøring (#2211)', async () => {
    const { supabase } = mocks();
    await typeStroke(4, 1);
    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    supabase.rpc
      .mockImplementationOnce(async () => {
        // Hull 2 tastes mens hull 1 står ute; hullskjermen kaller så
        // drainQueue, som finner den første drainen i gang.
        await typeStroke(3, 2);
        await drainQueue('hull');
        return appliedRow();
      })
      .mockResolvedValueOnce(appliedRow({ hole_number: 2, strokes: 3 }));

    await drainQueue('test');

    const { getDb, listQueue } = require('./db') as Db;
    const db = await getDb();
    await waitFor(async () => expect(await listQueue(db)).toHaveLength(0));
    expect(supabase.rpc).toHaveBeenCalledTimes(2);
    expect(supabase.rpc.mock.calls[1]![1]).toMatchObject({ p_hole_number: 2 });
  });

  // #2580: utslagsgrenen, med samme regler som slagene (webbens drainTeeShots).
  describe('utslag (#2580)', () => {
    function teeReply(overrides: Record<string, unknown> = {}) {
      return {
        data: [
          {
            game_id: GAME,
            team_number: 1,
            hole_number: 7,
            tee_shot_by: MATE,
            entered_by: ME,
            client_updated_at: FROZEN,
            updated_at: SERVER_TIME,
            was_applied: true,
            ...overrides,
          },
        ],
        error: null,
      };
    }

    async function tapTeeShot(teeShotBy: string | null = MATE): Promise<void> {
      const { writeTeeShot } = require('./writeTeeShot') as typeof import('./writeTeeShot');
      await writeTeeShot({ gameId: GAME, teamNumber: 1, holeNumber: 7, teeShotBy, enteredBy: ME });
    }

    // #1954 D2: stoppet ved første nettfeil gjelder begge køene.
    it('en nettfeil på et slag: utslagskøen prøves ikke mot det samme nettet', async () => {
      const { supabase } = mocks();
      await typeStroke(4, 1);
      await tapTeeShot();
      supabase.rpc.mockResolvedValue({ data: null, error: { message: 'TypeError: Network request failed (timeout)' } });

      const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
      await drainQueue('test');
      expect(supabase.rpc).toHaveBeenCalledTimes(1);
      expect(supabase.rpc.mock.calls.map((call) => call[0])).not.toContain('set_team_tee_shot_if_newer');
    });

    // Tvillingen til slag-testen: en annen feil enn nett stopper ikke resten.
    it('en permanent feil på første utslag stopper ikke det andre', async () => {
      const { supabase } = mocks();
      const { writeTeeShot } = require('./writeTeeShot') as typeof import('./writeTeeShot');
      await writeTeeShot({ gameId: GAME, teamNumber: 1, holeNumber: 7, teeShotBy: MATE, enteredBy: ME });
      await writeTeeShot({ gameId: GAME, teamNumber: 1, holeNumber: 8, teeShotBy: MATE, enteredBy: ME });
      supabase.rpc
        .mockResolvedValueOnce({ data: null, error: { message: 'new row violates check constraint "team_tee_shots_check"' } })
        .mockResolvedValueOnce(teeReply({ hole_number: 8 }));

      const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
      expect(await drainQueue('test')).toEqual({ pushed: 1, rejected: 0, errored: 1, abandoned: 0 });
    });

    it('en nettfeil på første utslag: det andre prøves ikke', async () => {
      const { supabase } = mocks();
      const { writeTeeShot } = require('./writeTeeShot') as typeof import('./writeTeeShot');
      await writeTeeShot({ gameId: GAME, teamNumber: 1, holeNumber: 7, teeShotBy: MATE, enteredBy: ME });
      await writeTeeShot({ gameId: GAME, teamNumber: 1, holeNumber: 8, teeShotBy: MATE, enteredBy: ME });
      supabase.rpc.mockResolvedValue({ data: null, error: { message: 'Error: fetch failed: java.net.SocketTimeoutException' } });

      const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
      expect(await drainQueue('test')).toEqual({ pushed: 0, rejected: 0, errored: 1, abandoned: 0 });
      expect(supabase.rpc).toHaveBeenCalledTimes(1);
    });

    it('lagret: sendes med set_team_tee_shot_if_newer og tas ut av køen', async () => {
      const { supabase } = mocks();
      await tapTeeShot();
      supabase.rpc.mockResolvedValue(teeReply());

      const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
      expect(await drainQueue('test')).toEqual({ pushed: 1, rejected: 0, errored: 0, abandoned: 0 });
      expect(supabase.rpc).toHaveBeenCalledWith('set_team_tee_shot_if_newer', {
        p_game_id: GAME,
        p_team_number: 1,
        p_hole_number: 7,
        p_tee_shot_by: MATE,
        p_client_updated_at: FROZEN,
      });
      const { getDb, getTeeShot, listTeeShotQueue, teeShotKey } = require('./db') as Db;
      const db = await getDb();
      expect(await listTeeShotQueue(db)).toEqual([]);
      expect(await getTeeShot(db, teeShotKey(GAME, 1, 7))).toMatchObject({ serverUpdatedAt: SERVER_TIME });
    });

    it('serveren har en nyere rad: den skrives over den lokale', async () => {
      const { supabase } = mocks();
      await tapTeeShot();
      supabase.rpc.mockResolvedValue(
        teeReply({ tee_shot_by: ME, entered_by: MATE, client_updated_at: '2026-08-30T10:00:05.000+00:00', was_applied: false }),
      );

      const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
      expect(await drainQueue('test')).toEqual({ pushed: 0, rejected: 1, errored: 0, abandoned: 0 });
      const { getDb, getTeeShot, listTeeShotQueue, teeShotKey } = require('./db') as Db;
      const db = await getDb();
      expect(await getTeeShot(db, teeShotKey(GAME, 1, 7))).toMatchObject({
        teeShotBy: ME,
        enteredBy: MATE,
        clientUpdatedAt: '2026-08-30T10:00:05.000+00:00',
      });
      expect(await listTeeShotQueue(db)).toEqual([]);
    });

    it('avslått: raden settes tilbake til serverens og kø-elementet går i karantene', async () => {
      const { supabase, queryStub, routeFrom, stepArgs } = mocks();
      await tapTeeShot();
      supabase.rpc.mockResolvedValue({ data: REFUSED_REPLY_FIXTURE, error: null });
      const read = queryStub({
        data: { tee_shot_by: ME, entered_by: MATE, client_updated_at: '2026-08-30T09:59:00+00:00', updated_at: '2026-08-30T09:59:00.5+00:00' },
        error: null,
      });
      routeFrom({ team_tee_shots: [read] });

      const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
      expect(await drainQueue('test')).toEqual({ pushed: 0, rejected: 0, errored: 0, abandoned: 1 });
      expect(stepArgs(read, 'eq')).toEqual([
        ['game_id', GAME],
        ['team_number', 1],
        ['hole_number', 7],
      ]);
      const { getDb, getTeeShot, listTeeShotQueue, teeShotKey } = require('./db') as Db;
      const db = await getDb();
      expect(await getTeeShot(db, teeShotKey(GAME, 1, 7))).toMatchObject({ teeShotBy: ME, enteredBy: MATE });
      const [item] = await listTeeShotQueue(db);
      expect(item).toMatchObject({ attemptCount: 1, lastError: REFUSED_TEE_SHOT_ERROR });
      expect(item!.abandonedAt).not.toBeNull();
    });

    it('avslått førstegangsvalg: serveren har ingen rad, så den lokale slettes', async () => {
      const { supabase, queryStub, routeFrom } = mocks();
      await tapTeeShot();
      supabase.rpc.mockResolvedValue({ data: REFUSED_REPLY_FIXTURE, error: null });
      routeFrom({ team_tee_shots: [queryStub({ data: null, error: null })] });

      const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
      await drainQueue('test');
      const { getDb, getTeeShot, teeShotKey } = require('./db') as Db;
      expect(await getTeeShot(await getDb(), teeShotKey(GAME, 1, 7))).toBeUndefined();
    });

    it('nettfeil: prøver igjen, aldri karantene', async () => {
      const { supabase } = mocks();
      await tapTeeShot();
      supabase.rpc.mockResolvedValue({ data: null, error: { message: 'TypeError: Network request failed' } });

      const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
      expect(await drainQueue('test')).toEqual({ pushed: 0, rejected: 0, errored: 1, abandoned: 0 });
      const { getDb, listTeeShotQueue } = require('./db') as Db;
      const [item] = await listTeeShotQueue(await getDb());
      expect(item).toMatchObject({ attemptCount: 1, lastError: 'TypeError: Network request failed', abandonedAt: null });
    });
  });

  // #2751: utslagsvalget. Første valg som når serveren, gjelder, og ingenting
  // i svaret eller køtellingen venter på det.
  describe('utslagsvalg (#2751)', () => {
    const reply = (tee_starter: string | null, was_applied: boolean | null) => ({
      data: [{ tee_starter, was_applied }],
      error: null,
    });

    async function pick(teeStarterId = ME, teamNumber = 1): Promise<void> {
      const { writeTeeStarter } = require('./writeTeeStarter') as typeof import('./writeTeeStarter');
      await writeTeeStarter({ gameId: GAME, teamNumber, teeStarterId });
    }

    async function localRows() {
      const { getDb, listTeeStartersForGame } = require('./db') as Db;
      return listTeeStartersForGame(await getDb(), GAME);
    }

    function tapStarterCalls(): unknown[][] {
      return mocks().supabase.rpc.mock.calls.filter((call: unknown[]) => call[0] === 'set_tee_starter_if_unset');
    }

    it('sendes med set_tee_starter_if_unset, og raden er ferdig sendt', async () => {
      const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
      await pick();
      mocks().supabase.rpc.mockResolvedValue(reply(ME, true));

      await drainQueue();

      expect(mocks().supabase.rpc).toHaveBeenCalledWith('set_tee_starter_if_unset', {
        p_game_id: GAME,
        p_team_number: 1,
        p_tee_starter: ME,
      });
      expect(await localRows()).toEqual([expect.objectContaining({ teeStarterId: ME, pending: false })]);
    });

    it('kom makkeren først: raden tar serverens valg, og det sendes ikke igjen', async () => {
      const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
      await pick(ME);
      mocks().supabase.rpc.mockResolvedValue(reply(MATE, false));

      await drainQueue();
      await drainQueue();

      expect(await localRows()).toEqual([expect.objectContaining({ teeStarterId: MATE, pending: false })]);
      expect(tapStarterCalls()).toHaveLength(1);
    });

    it('avslag (avsluttet spill, eller den valgte er borte): raden slettes stille', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
      await pick();
      mocks().supabase.rpc.mockResolvedValue(reply(null, null));

      const result = await drainQueue();

      expect(await localRows()).toEqual([]);
      expect(result).toEqual({ pushed: 0, rejected: 0, errored: 0, abandoned: 0 });
      expect(warn).toHaveBeenCalledWith('[drainTeeStarters] serveren avviste valget', { gameId: GAME, teamNumber: 1 });
      warn.mockRestore();
    });

    it('uten sesjon sendes ingenting: raden venter, og ingen forsøk brukes opp', async () => {
      const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
      await pick();
      mocks().currentDeviceUserId.mockResolvedValue(null);

      await drainQueue();

      expect(tapStarterCalls()).toHaveLength(0);
      expect(await localRows()).toEqual([expect.objectContaining({ pending: true, attemptCount: 0 })]);
    });

    it('nettfeil: stopper ved første, teller opp, og neste forsøk kan lykkes', async () => {
      const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
      await pick(ME, 1);
      await pick(MATE, 2);
      mocks().supabase.rpc.mockResolvedValueOnce({ data: null, error: { message: 'TypeError: Network request failed' } });

      await drainQueue();

      expect(tapStarterCalls()).toHaveLength(1);
      expect(await localRows()).toEqual([
        expect.objectContaining({ teamNumber: 1, pending: true, attemptCount: 1 }),
        expect.objectContaining({ teamNumber: 2, pending: true, attemptCount: 0 }),
      ]);

      mocks().supabase.rpc.mockResolvedValueOnce(reply(ME, true)).mockResolvedValueOnce(reply(MATE, true));
      await drainQueue();

      expect(await localRows()).toEqual([
        expect.objectContaining({ teamNumber: 1, pending: false }),
        expect.objectContaining({ teamNumber: 2, pending: false }),
      ]);
    });

    it('permanent feil: etter taket slutter telefonen å sende, og raden står som hint', async () => {
      const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
      await pick();
      mocks().supabase.rpc.mockResolvedValue({ data: null, error: { message: 'new row violates check constraint' } });

      for (let attempt = 0; attempt < 7; attempt++) await drainQueue();

      expect(tapStarterCalls()).toHaveLength(MAX_PERMANENT_ATTEMPTS);
      expect(await localRows()).toEqual([
        expect.objectContaining({ teeStarterId: ME, pending: false, attemptCount: MAX_PERMANENT_ATTEMPTS }),
      ]);
    });

    it('nettet er borte på slagene: valget prøves ikke i samme drain', async () => {
      const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
      await typeStroke(4);
      await pick();
      mocks().supabase.rpc.mockResolvedValue({ data: null, error: { message: 'TypeError: Network request failed' } });

      await drainQueue();

      expect(tapStarterCalls()).toHaveLength(0);
      expect(await localRows()).toEqual([expect.objectContaining({ pending: true, attemptCount: 0 })]);
    });

    it('en feil i valg-grenen velter ikke drainen', async () => {
      const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const { drainQueue, getLastDrain } = require('./syncWorker') as typeof import('./syncWorker');
      await pick();
      mocks().supabase.rpc.mockRejectedValue(new Error('uventet'));

      await expect(drainQueue()).resolves.toEqual({ pushed: 0, rejected: 0, errored: 0, abandoned: 0 });

      expect(error).toHaveBeenCalledWith('[drainTeeStarters] feilet', expect.any(Error));
      expect(getLastDrain()).toMatchObject({ queued: 0 });
      error.mockRestore();
    });

    it('holder ingenting igjen: valget teller ikke i køen, og ikke i svaret', async () => {
      const { drainQueue, getLastDrain } = require('./syncWorker') as typeof import('./syncWorker');
      const { getDb, listQueue, listTeeShotQueue } = require('./db') as Db;
      await pick();

      const db = await getDb();
      expect(await listQueue(db)).toEqual([]);
      expect(await listTeeShotQueue(db)).toEqual([]);

      mocks().supabase.rpc.mockResolvedValue(reply(ME, true));
      expect(await drainQueue()).toEqual({ pushed: 0, rejected: 0, errored: 0, abandoned: 0 });
      expect(getLastDrain()).toMatchObject({ queued: 0 });
    });
  });
});

// Revisjonen 20.11 (p18): feilgrenen skrev forsøket, feilen og karantene-
// stempelet på kø-elementet etter id, uten å sjekke at spilleren ikke hadde
// tastet på nytt mens RPC-en var i lufta. writeScore hadde da lagt elementet i
// køen på nytt (forsøk 0) for den NYERE verdien, og den foreldede feilen satte
// det i karantene: den nye verdien kom aldri av telefonen.
describe('drainQueue: feilgrenen respekterer en tasting under kallet (p18)', () => {
  useFreshModules();

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(FROZEN) });
    mocks().currentDeviceUserId.mockResolvedValue(ME);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  async function primeAttempts(attemptCount: number): Promise<void> {
    const { getDb, putQueueItem, scoreKey } = require('./db') as Db;
    const id = scoreKey(GAME, ME, 1);
    await putQueueItem(await getDb(), {
      id,
      scoreId: id,
      attemptCount,
      lastError: 'violates check constraint',
      createdAt: FROZEN,
    });
  }

  it('en permanent feil på siste forsøk setter ikke en nyere verdi i karantene', async () => {
    const { supabase } = mocks();
    await typeStroke(4);
    await primeAttempts(MAX_PERMANENT_ATTEMPTS - 1);
    supabase.rpc.mockImplementationOnce(async () => {
      jest.advanceTimersByTime(500);
      await typeStroke(6);
      return { data: null, error: { message: 'new row violates check constraint "scores_strokes_check"' } };
    });

    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    expect(await drainQueue('test')).toEqual({ pushed: 0, rejected: 0, errored: 0, abandoned: 0 });

    const { getDb, listQueue } = require('./db') as Db;
    const [queued] = await listQueue(await getDb());
    expect(queued).toMatchObject({ attemptCount: 0, lastError: null, abandonedAt: null });
  });

  it('en forbigående feil skriver ikke det gamle forsøket på den nyere verdien', async () => {
    const { supabase } = mocks();
    await typeStroke(4);
    await primeAttempts(2);
    supabase.rpc.mockImplementationOnce(async () => {
      jest.advanceTimersByTime(500);
      await typeStroke(6);
      return { data: null, error: { message: 'Network request failed' } };
    });

    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    await drainQueue('test');

    const { getDb, listQueue } = require('./db') as Db;
    expect((await listQueue(await getDb()))[0]).toMatchObject({ attemptCount: 0, lastError: null });
  });

  it('et utslag på siste forsøk setter ikke et nyere valg i karantene', async () => {
    const { supabase } = mocks();
    const { writeTeeShot } = require('./writeTeeShot') as typeof import('./writeTeeShot');
    const tap = (teeShotBy: string) =>
      writeTeeShot({ gameId: GAME, teamNumber: 1, holeNumber: 7, teeShotBy, enteredBy: ME });
    await tap(ME);
    const { getDb, listTeeShotQueue, putTeeShotQueueItem, teeShotKey } = require('./db') as Db;
    const db = await getDb();
    const id = teeShotKey(GAME, 1, 7);
    await putTeeShotQueueItem(db, {
      id,
      teeShotId: id,
      attemptCount: MAX_PERMANENT_ATTEMPTS - 1,
      lastError: 'violates check constraint',
      createdAt: FROZEN,
    });
    supabase.rpc.mockImplementationOnce(async () => {
      jest.advanceTimersByTime(500);
      await tap(MATE);
      return { data: null, error: { message: 'violates check constraint' } };
    });

    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    expect((await drainQueue('test')).abandoned).toBe(0);
    expect((await listTeeShotQueue(db))[0]).toMatchObject({ attemptCount: 0, lastError: null, abandonedAt: null });
  });

  // Revisjonen 20.11 (p18): utløserne kaller `void drainQueue(...)`. Et kall som
  // kaster (en RPC som avviser i stedet for å svare med feil), ble et ubehandlet
  // løfte. Nå logges det, og drainen svarer med null.
  it('kaster aldri: et uventet unntak logges og gir null-svar', async () => {
    const { supabase } = mocks();
    await typeStroke(4);
    const boom = new Error('uventet');
    supabase.rpc.mockRejectedValue(boom);
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    await expect(drainQueue('test')).resolves.toEqual({ pushed: 0, rejected: 0, errored: 0, abandoned: 0 });
    expect(error).toHaveBeenCalledWith('[drainQueue] feilet', boom);
    error.mockRestore();
  });
});

// Opus-gjennomgangen av p18: med 0245 gir hvert RLS-avslag av et førstegangsslag
// NULL-raden, og oppgjøret slettet det lokale slaget ved første drain når
// serveren ikke hadde noen rad. «Usendte slag skal aldri forsvinne stille»: et
// lokalt slag slettes bare når låsen er bekreftet (kortet levert eller trukket,
// eller runden ikke aktiv). Ellers står det, «ikke sendt».
describe('drainQueue: et avvist førstegangsslag slettes bare ved bekreftet lås (p18)', () => {
  useFreshModules();

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(FROZEN) });
    mocks().currentDeviceUserId.mockResolvedValue(ME);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  async function refuseWithoutServerRow(lockState: Record<string, unknown> | null) {
    const { supabase, queryStub, routeFrom } = mocks();
    await typeStroke(4);
    supabase.rpc.mockResolvedValue({ data: REFUSED_REPLY_FIXTURE, error: null });
    routeFrom({
      scores: [queryStub({ data: null, error: null })],
      game_players: [queryStub({ data: lockState, error: null })],
    });
    const { onStrokeReplaced } = require('./strokeReplaced') as typeof import('./strokeReplaced');
    const told = jest.fn();
    onStrokeReplaced(GAME, told);
    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    const result = await drainQueue('test');
    const { getDb, getScore, listConflicts, listQueue, scoreKey } = require('./db') as Db;
    const db = await getDb();
    return { told, result, score: await getScore(db, scoreKey(GAME, ME, 1)), queue: await listQueue(db), conflicts: await listConflicts(db) };
  }

  it.each([
    ['levert kort', 'closed', '2026-08-30T09:00:00+00:00', null],
    ['trukket spiller', 'withdrawn', null, '2026-08-30T09:00:00+00:00'],
  ])('%s: slaget går, og varselet har tallet og grunnen', async (_label, locked, submitted_at, withdrawn_at) => {
    const { told, score, queue, conflicts } = await refuseWithoutServerRow({
      submitted_at,
      withdrawn_at,
      games: { status: 'active' },
    });
    // Skjermene får vite at slaget er borte (#3174).
    expect(told).toHaveBeenCalledTimes(1);
    expect(score).toBeUndefined();
    expect(queue).toEqual([]);
    expect(conflicts).toMatchObject([{ localStrokes: 4, serverStrokes: null, locked }]);
  });

  it('spilleren spiller fortsatt: slaget står, og elementet prøver igjen', async () => {
    const { result, score, queue } = await refuseWithoutServerRow({
      submitted_at: null,
      withdrawn_at: null,
      games: { status: 'active' },
    });
    expect(score).toMatchObject({ strokes: 4 });
    expect(queue[0]).toMatchObject({ attemptCount: 1, lastError: REFUSED_WRITE_ERROR, abandonedAt: null });
    expect(result).toMatchObject({ errored: 1, abandoned: 0 });
  });

  // Opus-gjennomgang nr. 2 av p18: samme feil når serveren HAR en rad. Et avslag
  // som ikke er en lås, skal ikke skrive serverens tall over det usendte slaget.
  it('serveren har en rad, men kortet er ikke låst: det lokale slaget står', async () => {
    const { supabase, queryStub, routeFrom } = mocks();
    await typeStroke(4);
    supabase.rpc.mockResolvedValue({ data: REFUSED_REPLY_FIXTURE, error: null });
    routeFrom({
      scores: [
        queryStub({
          data: {
            strokes: 6,
            putts: null,
            entered_by: MATE,
            client_updated_at: '2026-08-30T09:59:00+00:00',
            updated_at: '2026-08-30T09:59:01+00:00',
          },
          error: null,
        }),
      ],
      game_players: [queryStub({ data: { submitted_at: null, withdrawn_at: null, games: { status: 'active' } }, error: null })],
    });
    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    const result = await drainQueue('test');

    const { getDb, getScore, listQueue, scoreKey } = require('./db') as Db;
    const db = await getDb();
    expect(await getScore(db, scoreKey(GAME, ME, 1))).toMatchObject({ strokes: 4 });
    expect((await listQueue(db))[0]).toMatchObject({ attemptCount: 1, abandonedAt: null });
    expect(result).toMatchObject({ errored: 1, abandoned: 0 });
  });

  it('låsen kan ikke leses (ingen spillerrad): slaget står', async () => {
    const { score, queue } = await refuseWithoutServerRow(null);
    expect(score).toMatchObject({ strokes: 4 });
    expect(queue[0]!.abandonedAt).toBeNull();
  });
});

// #3174 (0279): makkeren har levert, og laget deler ball på hullet. Mitt eget kort
// er åpent, så bare databasen kan si at slaget er låst. Det må ut av køen: et
// usendt slag holder «Lever» låst.
describe('drainQueue: et slag avvist fordi makkeren har levert (#3174)', () => {
  useFreshModules();

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(FROZEN) });
    mocks().currentDeviceUserId.mockResolvedValue(ME);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  /** Svaret 0279 gir: det serveren har, stemplet 1 ms etter telefonens. */
  const LOCKED = { was_applied: false, strokes: 6 as number | null, putts: null, entered_by: MATE as string | null, updated_at: FROZEN };

  const teamsOf = (...numbers: number[]): StubResult => ({ data: numbers.map((team_number) => ({ team_number })), error: null });
  const SAME_TEAM = teamsOf(1, 1);
  const OTHER_TEAM: [string, StubResult][] = [
    ['et annet lag', teamsOf(1, 2)],
    ['et lag som ikke kan leses', { data: null, error: { message: 'Network request failed' } }],
  ];

  async function drain(reply: typeof LOCKED, teamHasDelivered: () => unknown, owner = ME, laterMs = 1, teams?: StubResult) {
    const { supabase } = mocks();
    const { onStrokeReplaced } = require('./strokeReplaced') as typeof import('./strokeReplaced');
    const told = jest.fn();
    onStrokeReplaced(GAME, told);
    if (teams) mocks().routeFrom({ game_players: [mocks().queryStub(teams)] });
    await typeStroke(4, 1, owner);
    supabase.rpc.mockImplementation(async (name: string, args: { p_client_updated_at: string }) =>
      name === 'team_has_delivered'
        ? teamHasDelivered()
        : {
            data: [{ ...reply, client_updated_at: new Date(Date.parse(args.p_client_updated_at) + laterMs).toISOString() }],
            error: null,
          });
    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    const result = await drainQueue('test');
    const { getDb, getScore, listConflictsForGame, listQueue, scoreKey } = require('./db') as Db;
    const db = await getDb();
    return {
      supabase,
      told,
      result,
      score: await getScore(db, scoreKey(GAME, owner, 1)),
      queue: await listQueue(db),
      conflicts: await listConflictsForGame(db, GAME),
    };
  }

  it.each([
    ['serveren har et tall', 6, MATE],
    ['serveren har ingen rad', null, ME],
  ])('%s: gjort opp ved første forsøk, og varselet sier hvorfor', async (_label, strokes, enteredBy) => {
    const { supabase, told, result, score, queue, conflicts } = await drain(
      { ...LOCKED, strokes, entered_by: enteredBy },
      () => ({ data: true, error: null }),
    );

    // Skjermene leser slagene på nytt når de får vite det.
    expect(told).toHaveBeenCalledTimes(1);
    expect(supabase.rpc).toHaveBeenCalledWith('team_has_delivered', { p_game_id: GAME, p_player: ME, p_hole: 1 });
    expect(score!.strokes).toBe(strokes);
    expect(queue).toHaveLength(0);
    expect(conflicts).toMatchObject([{ teamDelivered: true }]);
    expect(result).toMatchObject({ abandoned: 0, errored: 0, rejected: 1 });
  });

  it('lagets slag ligger på makkerens rad: spørsmålet gjelder den raden', async () => {
    const { supabase, score, queue, conflicts } = await drain(LOCKED, () => ({ data: true, error: null }), MATE, 1, SAME_TEAM);

    expect(supabase.rpc).toHaveBeenCalledWith('team_has_delivered', { p_game_id: GAME, p_player: MATE, p_hole: 1 });
    expect(score).toMatchObject({ userId: MATE, strokes: 6 });
    expect(queue).toHaveLength(0);
    expect(conflicts).toMatchObject([{ teamDelivered: true, forOwnScore: false }]);
  });

  // «Laget har levert» gjelder leserens eget lag.
  it.each(OTHER_TEAM)('slag ført for %s: serverens tall, og varselet om et levert kort', async (_label, teams) => {
    const { told, result, score, queue, conflicts } = await drain(LOCKED, () => ({ data: true, error: null }), MATE, 1, teams);

    expect(told).toHaveBeenCalledTimes(1);
    expect(score).toMatchObject({ strokes: 6 });
    expect(conflicts).toMatchObject([{ localStrokes: 4, serverStrokes: 6, locked: 'closed' }]);
    expect(queue).toEqual([]);
    expect(result).toMatchObject({ abandoned: 0, errored: 0, rejected: 1 });
  });

  // Kortet er åpnet igjen, og hullet føres på nytt.
  it('et nytt slag som er lagret, fjerner varselet om det forrige', async () => {
    const { supabase, conflicts } = await drain(LOCKED, () => ({ data: true, error: null }));
    expect(conflicts).toHaveLength(1);

    await typeStroke(5);
    supabase.rpc.mockResolvedValue({ data: [{ was_applied: true, updated_at: SERVER_TIME }], error: null });
    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    await drainQueue('test');
    const { getDb, listConflictsForGame, listQueue } = require('./db') as Db;
    const db = await getDb();
    expect(await listQueue(db)).toHaveLength(0);
    expect(await listConflictsForGame(db, GAME)).toHaveLength(0);
  });

  // Svaret på første sending kom ikke fram: serveren har slaget, med samme stempel.
  it('et nytt slag er lagret, men svaret ble borte: det gamle varselet går bort', async () => {
    const { supabase } = await drain(LOCKED, () => ({ data: true, error: null }));
    await typeStroke(5);
    supabase.rpc.mockImplementation(async (_name: string, args: { p_client_updated_at: string }) => ({
      data: [{ ...LOCKED, strokes: 5, client_updated_at: args.p_client_updated_at }],
      error: null,
    }));
    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    await drainQueue('test');
    const { getDb, listConflictsForGame, listQueue } = require('./db') as Db;
    const db = await getDb();
    expect(await listQueue(db)).toHaveLength(0);
    expect(await listConflictsForGame(db, GAME)).toHaveLength(0);
  });

  // Køen har lest lista si, men hentingen tok hullet ut: ikke noe å sende.
  it('makkerens nyere tall kom inn mens et tidligere slag ble sendt: varselet står', async () => {
    const { supabase } = mocks();
    await typeStroke(4, 1);
    jest.setSystemTime(new Date(Date.parse(FROZEN) + 1000));
    await typeStroke(5, 7);
    const { mergeServerScore } = require('./realtime') as typeof import('./realtime');
    const theirs = new Date(Date.parse(FROZEN) + 60_000).toISOString();
    supabase.rpc.mockImplementation(async (_name: string, args: { p_hole_number: number }) => {
      if (args.p_hole_number === 7) {
        return { data: [{ ...LOCKED, client_updated_at: theirs }], error: null };
      }
      await mergeServerScore(
        { gameId: GAME, userId: ME, holeNumber: 7, strokes: 6, putts: null, enteredBy: MATE, clientUpdatedAt: theirs, serverUpdatedAt: theirs },
        ME,
      );
      return { data: [{ was_applied: true, updated_at: SERVER_TIME }], error: null };
    });
    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    await drainQueue('test');
    const { getDb, getScore, listConflictsForGame, scoreKey } = require('./db') as Db;
    const db = await getDb();

    expect(supabase.rpc).toHaveBeenCalledTimes(1);
    expect(await getScore(db, scoreKey(GAME, ME, 7))).toMatchObject({ strokes: 6, enteredBy: MATE });
    expect(await listConflictsForGame(db, GAME)).toMatchObject([{ holeNumber: 7, serverStrokes: 6 }]);
  });

  it.each([
    ['ingen makker har levert', () => ({ data: false, error: null })],
  ])('%s: slaget er gjort opp, med det vanlige varselet', async (_label, answer) => {
    const { queue, conflicts } = await drain(LOCKED, answer);

    expect(queue).toHaveLength(0);
    expect(conflicts).toMatchObject([{ serverStrokes: 6, teamDelivered: undefined }]);
  });

  it.each([
    ['spørsmålet feiler', () => ({ data: null, error: { message: 'Could not find the function' } })],
    ['uten nett', () => { throw new TypeError('Network request failed'); }],
  ])('%s: stempelet sier at laget har levert', async (_label, answer) => {
    const { queue, conflicts } = await drain(LOCKED, answer);

    expect(queue).toHaveLength(0);
    expect(conflicts).toMatchObject([{ serverStrokes: 6, teamDelivered: true }]);
  });

  // Makkeren som eier raden, har levert, så det er hens eget kort som avviser.
  it.each<[string, StubResult, object]>([
    ['mitt lag', SAME_TEAM, { teamDelivered: true, locked: undefined }],
    ...OTHER_TEAM.map(([label, teams]): [string, StubResult, object] => [label, teams, { teamDelivered: undefined, locked: 'closed' }]),
  ])('avvist av det leverte kortet til den som eier raden, på %s', async (_label, teams, reason) => {
    const { supabase, queryStub, routeFrom } = mocks();
    const { onStrokeReplaced } = require('./strokeReplaced') as typeof import('./strokeReplaced');
    const told = jest.fn();
    onStrokeReplaced(GAME, told);
    await typeStroke(4, 1, MATE);
    supabase.rpc.mockResolvedValue({ data: REFUSED_REPLY_FIXTURE, error: null });
    routeFrom({
      scores: [queryStub({ data: null, error: null })],
      game_players: [
        queryStub({
          data: {
            submitted_at: FROZEN,
            withdrawn_at: null,
            team_number: 1,
            games: { status: 'active', game_mode: 'greensome_matchplay', mode_config: {} },
          },
          error: null,
        }),
        queryStub(teams),
      ],
    });
    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    const result = await drainQueue('test');
    const { getDb, getScore, listConflictsForGame, listQueue, scoreKey } = require('./db') as Db;
    const db = await getDb();

    expect(told).toHaveBeenCalledTimes(1);
    expect(await getScore(db, scoreKey(GAME, MATE, 1))).toBeUndefined();
    expect(await listQueue(db)).toEqual([]);
    expect(await listConflictsForGame(db, GAME)).toEqual([expect.objectContaining({ ...reason, forOwnScore: false })]);
    expect(result).toMatchObject({ abandoned: 0, errored: 0, rejected: 1 });
  });

  // Låsen gjelder ikke global admin, så et lag som har levert, er ikke grunnen.
  it('et nyere tall er et nyere tall, også når laget har levert', async () => {
    const { queue, conflicts } = await drain(LOCKED, () => ({ data: true, error: null }), ME, 9000);

    expect(queue).toHaveLength(0);
    expect(conflicts).toMatchObject([{ serverStrokes: 6, teamDelivered: undefined }]);
  });

  it('et svar uten entered_by stopper ikke køen', async () => {
    const { score, queue } = await drain({ ...LOCKED, entered_by: null }, () => ({ data: true, error: null }));

    expect(score).toMatchObject({ strokes: 6, enteredBy: ME });
    expect(queue).toHaveLength(0);
  });
});

// K11-1 (#3042): telefonklokka går mer enn 5 minutter for fort, og spilleren
// retter et hull som har en score på serveren. 0109 avviser oppdateringen. Før
// sto elementet i køen til ekte tid tok igjen klokka, og «Lever» var sperret.
describe('drainQueue: klokka går for fort (K11-1, #3042)', () => {
  useFreshModules();

  // Serverens klokke er FROZEN; telefonens går én time foran.
  const FAST_CLOCK = '2026-08-30T11:00:00.000Z';
  const SERVER_STAMP = '2026-08-30T09:58:00+00:00';
  const RESTAMP = '2026-08-30T09:58:00.001Z';

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(FAST_CLOCK) });
    mocks().currentDeviceUserId.mockResolvedValue(ME);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  /** Serverens regler for en oppdatering av en rad som finnes: 0109-vakta, så skrivingen. */
  function serverUpdate(args: { p_client_updated_at: string; p_strokes: number }) {
    if (Date.parse(args.p_client_updated_at) > Date.parse(FROZEN) + 5 * 60_000) {
      return { data: null, error: { message: FUTURE_CLOCK_ERROR } };
    }
    return appliedRow({
      strokes: args.p_strokes,
      client_updated_at: args.p_client_updated_at.replace('Z', '+00:00'),
    });
  }

  it('verdien når serveren i stedet for å vente på ekte tid', async () => {
    const { supabase, queryStub, routeFrom } = mocks();
    await typeStroke(4);
    supabase.rpc.mockImplementation(async (_name: string, args: { p_client_updated_at: string; p_strokes: number }) =>
      serverUpdate(args),
    );
    routeFrom({ scores: [queryStub({ data: { client_updated_at: SERVER_STAMP }, error: null })] });

    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    const { getDb, listQueue } = require('./db') as Db;
    const db = await getDb();
    for (let drain = 0; drain < 10 && (await listQueue(db)).length > 0; drain++) await drainQueue('test');

    await waitFor(async () => expect(await listQueue(db)).toHaveLength(0));
    expect(supabase.rpc.mock.calls.at(-1)![1]).toMatchObject({ p_strokes: 4, p_client_updated_at: RESTAMP });
  });

  it('etter én drain har raden serverens stempel + 1 ms, og en ny kjøring sender den', async () => {
    const { supabase, queryStub, routeFrom, stepArgs } = mocks();
    await typeStroke(4);
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    supabase.rpc
      .mockResolvedValueOnce({ data: null, error: { message: FUTURE_CLOCK_ERROR } })
      .mockImplementationOnce(async (_name: string, args: { p_client_updated_at: string; p_strokes: number }) => {
        await held;
        return serverUpdate(args);
      });
    const read = queryStub({ data: { client_updated_at: SERVER_STAMP }, error: null });
    routeFrom({ scores: [read] });

    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    await drainQueue('test');

    expect(stepArgs(read, 'eq')).toEqual([
      ['game_id', GAME],
      ['user_id', ME],
      ['hole_number', 1],
    ]);
    const { getDb, getScore, listQueue, scoreKey } = require('./db') as Db;
    const db = await getDb();
    expect(await getScore(db, scoreKey(GAME, ME, 1))).toMatchObject({ strokes: 4, clientUpdatedAt: RESTAMP });
    expect((await listQueue(db))[0]).toMatchObject({
      createdAt: RESTAMP,
      attemptCount: 1,
      lastError: FUTURE_CLOCK_ERROR,
      abandonedAt: null,
    });
    await waitFor(() => expect(supabase.rpc).toHaveBeenCalledTimes(2));
    release();
    await waitFor(async () => expect(await listQueue(db)).toHaveLength(0));
  });

  it('lagret: raden beholder stempelet serveren lagret, ikke telefonens', async () => {
    // 0251 lagrer now() for et første slag stemplet langt fram og svarer
    // `was_applied = true` med det stempelet.
    const { supabase } = mocks();
    await typeStroke(4);
    supabase.rpc.mockResolvedValueOnce(appliedRow({ client_updated_at: '2026-08-30T10:00:00.2+00:00' }));

    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    await drainQueue('test');

    const { getDb, getScore, listQueue, scoreKey } = require('./db') as Db;
    const db = await getDb();
    expect(await getScore(db, scoreKey(GAME, ME, 1))).toMatchObject({
      clientUpdatedAt: '2026-08-30T10:00:00.2+00:00',
      serverUpdatedAt: SERVER_TIME,
    });
    expect(await listQueue(db)).toHaveLength(0);
  });

  it('en tasting mens avslaget var i lufta: omstemplingen rører ingenting (#1457)', async () => {
    const { supabase, queryStub, routeFrom } = mocks();
    await typeStroke(4);
    supabase.rpc.mockImplementationOnce(async () => {
      await typeStroke(7);
      return { data: null, error: { message: FUTURE_CLOCK_ERROR } };
    });
    routeFrom({ scores: [queryStub({ data: { client_updated_at: SERVER_STAMP }, error: null })] });

    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    await drainQueue('test');

    const NEWER = '2026-08-30T11:00:00.001Z';
    const { getDb, getScore, listQueue, scoreKey } = require('./db') as Db;
    const db = await getDb();
    expect(await getScore(db, scoreKey(GAME, ME, 1))).toMatchObject({ strokes: 7, clientUpdatedAt: NEWER });
    expect((await listQueue(db))[0]).toMatchObject({ createdAt: NEWER, attemptCount: 0, lastError: null });
  });

  it('omstemplingen har en grense: en serverrad stemplet foran serverens klokke gir vanlig nytt forsøk, ingen ny kjøring', async () => {
    // Et admin-skriv (0109 slipper admin gjennom) lot serverraden stå 59 minutter
    // foran serverens klokke. Stempelet + 1 ms er da radens eget, og 0109 avviser
    // det igjen. Å stemple om enda en gang ville gått i løkke for alltid.
    const { supabase, queryStub, routeFrom } = mocks();
    await typeStroke(4);
    supabase.rpc.mockResolvedValueOnce({ data: null, error: { message: FUTURE_CLOCK_ERROR } });
    routeFrom({
      scores: [queryStub({ data: { client_updated_at: '2026-08-30T10:59:59.999+00:00' }, error: null })],
    });

    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    await drainQueue('test');
    await jest.advanceTimersByTimeAsync(20);

    expect(supabase.rpc).toHaveBeenCalledTimes(1);
    const { getDb, getScore, listQueue, scoreKey } = require('./db') as Db;
    const db = await getDb();
    expect(await getScore(db, scoreKey(GAME, ME, 1))).toMatchObject({ clientUpdatedAt: FAST_CLOCK });
    expect((await listQueue(db))[0]).toMatchObject({
      createdAt: FAST_CLOCK,
      attemptCount: 1,
      lastError: FUTURE_CLOCK_ERROR,
      abandonedAt: null,
    });
  });

  it('serveren har ingen rad: elementet prøver igjen som før, urørt', async () => {
    const { supabase, queryStub, routeFrom } = mocks();
    await typeStroke(4);
    supabase.rpc.mockResolvedValueOnce({ data: null, error: { message: FUTURE_CLOCK_ERROR } });
    routeFrom({ scores: [queryStub({ data: null, error: null })] });

    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    await drainQueue('test');

    const { getDb, getScore, listQueue, scoreKey } = require('./db') as Db;
    const db = await getDb();
    expect(await getScore(db, scoreKey(GAME, ME, 1))).toMatchObject({ clientUpdatedAt: FAST_CLOCK });
    expect((await listQueue(db))[0]).toMatchObject({ createdAt: FAST_CLOCK, attemptCount: 1, abandonedAt: null });
  });

  it('lagret uten stempel i svaret: raden beholder sitt eget', async () => {
    const { supabase } = mocks();
    await typeStroke(4);
    supabase.rpc.mockResolvedValueOnce(appliedRow({ client_updated_at: undefined }));

    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    await drainQueue('test');

    const { getDb, getScore, scoreKey } = require('./db') as Db;
    const db = await getDb();
    expect(await getScore(db, scoreKey(GAME, ME, 1))).toMatchObject({
      clientUpdatedAt: FAST_CLOCK,
      serverUpdatedAt: SERVER_TIME,
    });
  });

  it('serverraden kan ikke leses: elementet prøver igjen som før, urørt', async () => {
    const { supabase, queryStub, routeFrom } = mocks();
    await typeStroke(4);
    supabase.rpc.mockResolvedValueOnce({ data: null, error: { message: FUTURE_CLOCK_ERROR } });
    routeFrom({ scores: [queryStub({ data: null, error: { message: 'Network request failed' } })] });

    const { drainQueue } = require('./syncWorker') as typeof import('./syncWorker');
    await drainQueue('test');

    const { getDb, getScore, listQueue, scoreKey } = require('./db') as Db;
    const db = await getDb();
    expect(await getScore(db, scoreKey(GAME, ME, 1))).toMatchObject({ clientUpdatedAt: FAST_CLOCK });
    expect((await listQueue(db))[0]).toMatchObject({
      createdAt: FAST_CLOCK,
      attemptCount: 1,
      lastError: FUTURE_CLOCK_ERROR,
      abandonedAt: null,
    });
  });
});

// Et tall som ble tastet her og ikke står på kortet, blir aldri borte i stillhet.
describe('drainQueue: tall som ikke kom med', () => {
  useFreshModules();

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(FROZEN) });
    mocks().currentDeviceUserId.mockResolvedValue(ME);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  async function state(userId = ME) {
    const { getDb, getScore, listConflicts, listQueue, scoreKey } = require('./db') as Db;
    const db = await getDb();
    return { score: await getScore(db, scoreKey(GAME, userId, 1)), queue: await listQueue(db), conflicts: await listConflicts(db) };
  }

  it.each([
    ['et annet tall: telefonen tar basens, og varselet har begge', 6, [{ localStrokes: 4, serverStrokes: 6, locked: undefined }]],
    ['samme tall er eget slag: ikke noe varsel', 4, []],
  ])('samme tidspunkt, %s', async (_label, strokes, notices) => {
    await typeStroke(4);
    mocks().supabase.rpc.mockResolvedValue(appliedRow({ strokes, was_applied: false }));
    await (require('./syncWorker') as typeof import('./syncWorker')).drainQueue('test');
    const { score, queue, conflicts } = await state();
    expect(score!.strokes).toBe(strokes);
    expect(queue).toEqual([]);
    expect(conflicts).toMatchObject(notices);
  });

  it('kortet rettes etterpå: varselet følger med, og går når tallet er riktig', async () => {
    const { supabase, queryStub, routeFrom } = mocks();
    await typeStroke(6, 1, MATE);
    supabase.rpc.mockResolvedValue({ data: REFUSED_REPLY_FIXTURE, error: null });
    routeFrom({
      scores: [queryStub({ data: { strokes: 4, putts: null, entered_by: MATE, client_updated_at: '2026-08-30T09:00:00+00:00', updated_at: SERVER_TIME }, error: null })],
      game_players: [queryStub({ data: { submitted_at: FROZEN, withdrawn_at: null, games: { status: 'active' } }, error: null })],
    });
    await (require('./syncWorker') as typeof import('./syncWorker')).drainQueue('test');
    const { mergeServerScores } = require('./realtime') as typeof import('./realtime');
    const corrected = (strokes: number, at: string) =>
      mergeServerScores([{ gameId: GAME, userId: MATE, holeNumber: 1, strokes, putts: null, enteredBy: 'org', clientUpdatedAt: at, serverUpdatedAt: at }], ME);

    await corrected(5, '2026-08-30T11:00:00+00:00');
    expect((await state()).conflicts).toMatchObject([{ localStrokes: 6, serverStrokes: 5, locked: 'closed' }]);
    await corrected(6, '2026-08-30T12:00:00+00:00');
    expect((await state()).conflicts).toEqual([]);
  });

  it.each([[6], [8]])('tastet på nytt uten nett, så lagrer en annen telefon %i: varselet har det siste tallet', async (strokes) => {
    const { getDb, putConflict, scoreKey } = require('./db') as Db;
    await putConflict(await getDb(), {
      id: scoreKey(GAME, MATE, 1), gameId: GAME, userId: MATE, holeNumber: 1, localStrokes: 6, serverStrokes: 4, resolvedAt: FROZEN, forOwnScore: false,
    });
    await typeStroke(4, 1, MATE);
    const at = '2026-08-30T11:00:00+00:00';
    const { mergeServerScores } = require('./realtime') as typeof import('./realtime');
    await mergeServerScores([{ gameId: GAME, userId: MATE, holeNumber: 1, strokes, putts: null, enteredBy: MATE, clientUpdatedAt: at, serverUpdatedAt: at }], ME);
    expect((await state()).conflicts).toMatchObject([{ localStrokes: 4, serverStrokes: strokes }]);
  });

  // Drainen har listet hull 1 og hull 2. Mens hull 1 er i lufta, legger en henting
  // makkerens tall på hull 2 og tar det ut av køen.
  it.each([
    ['basen har samme tall, nyere', false],
    ['kortet er låst og rettet', true],
  ])('hentingen bytter et hull drainen ikke har kommet til, og %s: varselet står', async (_label, locked) => {
    const { supabase, queryStub, routeFrom } = mocks();
    await typeStroke(3, 1, MATE);
    await typeStroke(6, 2, MATE);
    const at = '2026-08-30T11:00:00+00:00';
    supabase.rpc.mockImplementationOnce(async () => {
      const { mergeServerScores } = require('./realtime') as typeof import('./realtime');
      await mergeServerScores([{ gameId: GAME, userId: MATE, holeNumber: 2, strokes: 4, putts: null, enteredBy: MATE, clientUpdatedAt: at, serverUpdatedAt: at }], ME);
      return appliedRow({ strokes: 3 });
    });
    supabase.rpc.mockResolvedValue(
      locked ? { data: REFUSED_REPLY_FIXTURE, error: null } : appliedRow({ strokes: 4, was_applied: false, client_updated_at: '2026-08-30T12:00:00+00:00' }),
    );
    routeFrom({
      scores: [queryStub({ data: { strokes: 5, putts: null, entered_by: MATE, client_updated_at: '2026-08-30T12:00:00+00:00', updated_at: SERVER_TIME }, error: null })],
      game_players: [queryStub({ data: { submitted_at: FROZEN, withdrawn_at: null, games: { status: 'active' } }, error: null })],
    });

    await (require('./syncWorker') as typeof import('./syncWorker')).drainQueue('test');
    expect((await state()).conflicts).toMatchObject([{ holeNumber: 2, localStrokes: 6, serverStrokes: 4 }]);
    expect(supabase.rpc).toHaveBeenCalledTimes(1);
  });

  it('det låste kortet har alt tallet som er tastet siden: det gamle varselet er over', async () => {
    const { supabase, queryStub, routeFrom } = mocks();
    const { getDb, putConflict, scoreKey } = require('./db') as Db;
    await putConflict(await getDb(), {
      id: scoreKey(GAME, ME, 1), gameId: GAME, userId: ME, holeNumber: 1, localStrokes: 6, serverStrokes: 4, resolvedAt: FROZEN, forOwnScore: true,
    });
    await typeStroke(5);
    supabase.rpc.mockResolvedValue({ data: REFUSED_REPLY_FIXTURE, error: null });
    routeFrom({
      scores: [queryStub({ data: { strokes: 5, putts: null, entered_by: MATE, client_updated_at: '2026-08-30T09:00:00+00:00', updated_at: SERVER_TIME }, error: null })],
      game_players: [queryStub({ data: { submitted_at: FROZEN, withdrawn_at: null, games: { status: 'active' } }, error: null })],
    });
    await (require('./syncWorker') as typeof import('./syncWorker')).drainQueue('test');
    const { queue, conflicts } = await state();
    expect(queue).toEqual([]);
    expect(conflicts).toEqual([]);
  });

  // Et gammelt karanteneelement uten slag; hullet tastes mens drainen leser.
  it('et hull som tastes mellom drainens to lesinger, beholder plassen i køen', async () => {
    const db = require('./db') as Db;
    await typeStroke(3);
    await db.deleteScore(await db.getDb(), db.scoreKey(GAME, ME, 1));
    const read = db.getQueueItem;
    const spy = jest.spyOn(db, 'getQueueItem').mockImplementationOnce(async (conn, id) => {
      await typeStroke(5);
      return read(conn, id);
    });
    await (require('./syncWorker') as typeof import('./syncWorker')).drainQueue('test');
    spy.mockRestore();
    const { score, queue } = await state();
    expect(score!.strokes).toBe(5);
    expect(queue).toHaveLength(1);
  });

  describe('varselet gjelder bare et tall som er tastet på denne telefonen', () => {
    const merge = (strokes: number, hour: number, enteredBy: string, userId = ME, reader: string | null = ME) => {
      const at = `2026-08-30T${hour}:00:00+00:00`;
      const { mergeServerScores } = require('./realtime') as typeof import('./realtime');
      return mergeServerScores([{ gameId: GAME, userId, holeNumber: 1, strokes, putts: null, enteredBy, clientUpdatedAt: at, serverUpdatedAt: at }], reader);
    };
    const drain = () => (require('./syncWorker') as typeof import('./syncWorker')).drainQueue('test');
    const putts = () =>
      (require('./writeScore') as typeof import('./writeScore')).writeScore({ gameId: GAME, userId: MATE, holeNumber: 1, putts: 2, enteredBy: ME });

    it('føringslenken gir 4 og så 5 i spillerens navn: ikke noe varsel', async () => {
      await merge(4, 11, ME);
      await merge(5, 12, ME);
      const { score, conflicts } = await state();
      expect(score!.strokes).toBe(5);
      expect(conflicts).toEqual([]);
    });

    it('eget tall er lagret, så retter en annen telefon det: varsel', async () => {
      await typeStroke(4);
      mocks().supabase.rpc.mockResolvedValue(appliedRow({ strokes: 4 }));
      await drain();
      await merge(5, 12, MATE);
      expect((await state()).conflicts).toMatchObject([{ localStrokes: 4, serverStrokes: 5, forOwnScore: true }]);
    });

    // Merket følger tallet: det samme tallet fra en annen telefon er fortsatt det som ble tastet her.
    it.each([
      ['medspilleren fører det samme, og retter det så', async () => { await merge(4, 11, MATE); await merge(5, 12, MATE); }, 4],
      ['føringslenken gjør det i spillerens navn', async () => { await merge(4, 11, ME); await merge(5, 12, ME); }, 4],
      ['drainen får det samme tallet tilbake med nyere stempel', async () => {
        await typeStroke(4);
        mocks().supabase.rpc.mockResolvedValue(appliedRow({ strokes: 4, was_applied: false, client_updated_at: '2026-08-30T11:00:00+00:00' }));
        await drain();
        await merge(5, 12, MATE);
      }, 4],
      ['kortet får det tastede tallet etter et varsel, og så et annet', async () => {
        await typeStroke(6);
        await merge(4, 11, MATE);
        await merge(6, 12, MATE);
        expect((await state()).conflicts).toEqual([]);
        await merge(5, 13, MATE);
      }, 6],
      ['det låste kortet har det tastede tallet, og så retter arrangøren det', async () => {
        await typeStroke(4);
        const { supabase, queryStub, routeFrom } = mocks();
        supabase.rpc.mockResolvedValue({ data: REFUSED_REPLY_FIXTURE, error: null });
        routeFrom({
          scores: [queryStub({ data: { strokes: 4, putts: null, entered_by: ME, client_updated_at: '2026-08-30T09:00:00+00:00', updated_at: SERVER_TIME }, error: null })],
          game_players: [queryStub({ data: { submitted_at: FROZEN, withdrawn_at: null, games: { status: 'active' } }, error: null })],
        });
        await drain();
        await merge(5, 12, MATE);
      }, 4],
    ])('%s: varsel', async (_label, replace, localStrokes) => {
      await typeStroke(4);
      mocks().supabase.rpc.mockResolvedValue(appliedRow({ strokes: 4 }));
      await drain();
      await replace();
      expect((await state()).conflicts).toMatchObject([{ localStrokes, serverStrokes: 5 }]);
    });

    it('basen hadde ikke noe på hullet, og varselet er fjernet: ingen tømte hullet', async () => {
      await typeStroke(6, 1, MATE);
      mocks().supabase.rpc.mockResolvedValue(appliedRow({ strokes: null, was_applied: false, entered_by: ME, client_updated_at: '2026-08-30T11:00:00+00:00' }));
      await drain();
      const { deleteConflict, getDb } = require('./db') as Db;
      const [notice] = (await state()).conflicts;
      expect(notice).toMatchObject({ localStrokes: 6, serverStrokes: null });
      await deleteConflict(await getDb(), notice!.id);
      await merge(4, 12, MATE, MATE);
      expect((await state()).conflicts).toEqual([]);
    });

    it.each([
      ['drainen', async () => {
        mocks().supabase.rpc.mockResolvedValue(appliedRow({ strokes: 4, was_applied: false, client_updated_at: '2026-08-30T11:00:00+00:00' }));
        await drain();
      }],
      ['hentingen', async () => { await merge(4, 11, MATE, MATE, null); }],
    ])('innloggingen kunne ikke fornyes, og %s bytter et tall ført for en medspiller: varsel', async (_label, replace) => {
      mocks().currentDeviceUserId.mockResolvedValue(null);
      await typeStroke(6, 1, MATE);
      await replace();
      const { score, conflicts } = await state(MATE);
      expect(score!.strokes).toBe(4);
      expect(conflicts).toMatchObject([{ localStrokes: 6, serverStrokes: 4, forOwnScore: false }]);
    });

    it('bare putter mens varselet er ulest: varselet står, og følger kortet', async () => {
      await typeStroke(6, 1, MATE);
      await merge(4, 11, MATE, MATE);
      await putts();
      mocks().supabase.rpc.mockResolvedValue(appliedRow({ strokes: 4, putts: 2, client_updated_at: '2026-08-30T11:00:00.001+00:00' }));
      await drain();
      expect((await state()).queue).toEqual([]);
      expect((await state()).conflicts).toMatchObject([{ localStrokes: 6, serverStrokes: 4 }]);
      await putts();
      await merge(5, 13, MATE, MATE);
      expect((await state()).conflicts).toMatchObject([{ localStrokes: 6, serverStrokes: 5 }]);
    });
  });

  describe('spilleren fjerner varselet om slag som aldri kom fram', () => {
    async function quarantined(): Promise<void> {
      const { getDb, listQueue, markQueueAbandoned } = require('./db') as Db;
      await typeStroke(6);
      const db = await getDb();
      const [item] = await listQueue(db);
      await markQueueAbandoned(db, item!.id, { attemptCount: 5, lastError: 'violates check constraint', abandonedAt: FROZEN });
    }
    const discard = async () => {
      const { discardUnsent } = require('./syncWorker') as typeof import('./syncWorker');
      return discardUnsent((await state()).queue);
    };

    it.each([
      ['har et tall', { strokes: 4, putts: null, entered_by: MATE, client_updated_at: FROZEN, updated_at: SERVER_TIME }, 4],
      ['har ingen rad', null, undefined],
    ])('basen %s: hullet tar det, og «Logg ut» teller 0', async (_label, row, strokes) => {
      const { queryStub, routeFrom } = mocks();
      await quarantined();
      routeFrom({ scores: [queryStub({ data: row, error: null })] });
      expect(await discard()).toBe(true);
      const { score, queue } = await state();
      expect(score?.strokes).toBe(strokes);
      expect(queue).toEqual([]);
    });

    it.each([
      ['uten nett', { data: null, error: { message: 'Network request failed' } }, ME],
      ['uten sesjon', { data: null, error: null }, null],
    ])('%s: slaget og varselet står', async (_label, answer, userId) => {
      const { queryStub, routeFrom, currentDeviceUserId } = mocks();
      await quarantined();
      routeFrom({ scores: [queryStub(answer)] });
      currentDeviceUserId.mockResolvedValue(userId);
      expect(await discard()).toBe(false);
      const { score, queue } = await state();
      expect(score!.strokes).toBe(6);
      expect(queue).toMatchObject([{ abandonedAt: FROZEN }]);
    });

    it('hullet er tastet på nytt imens: det nye slaget står i køen', async () => {
      const { queryStub, routeFrom } = mocks();
      await quarantined();
      const answer = { data: { strokes: 4, putts: null, entered_by: MATE, client_updated_at: FROZEN, updated_at: SERVER_TIME }, error: null };
      const stub = Object.assign(queryStub(answer), {
        maybeSingle: async () => {
          await typeStroke(5);
          return answer;
        },
      });
      routeFrom({ scores: [stub] });
      await discard();
      const { score, queue } = await state();
      expect(score!.strokes).toBe(5);
      expect(queue).toMatchObject([{ abandonedAt: null }]);
    });

    it.each([
      ['basen har et valg: hullet tar det', { data: { tee_shot_by: MATE, entered_by: MATE, client_updated_at: FROZEN, updated_at: SERVER_TIME }, error: null }, true, MATE, 0],
      ['basen har ingen: valget går', { data: null, error: null }, true, undefined, 0],
      ['uten nett: valget står i køen', { data: null, error: { message: 'Network request failed' } }, false, ME, 1],
    ])('utslag, %s', async (_label, answer, done, teeShotBy, waiting) => {
      const { queryStub, routeFrom } = mocks();
      const { writeTeeShot } = require('./writeTeeShot') as typeof import('./writeTeeShot');
      const { getDb, getTeeShot, listTeeShotQueue, markTeeShotQueueAbandoned, teeShotKey } = require('./db') as Db;
      await writeTeeShot({ gameId: GAME, teamNumber: 1, holeNumber: 7, teeShotBy: ME, enteredBy: ME });
      const db = await getDb();
      const id = teeShotKey(GAME, 1, 7);
      await markTeeShotQueueAbandoned(db, id, { attemptCount: 5, lastError: 'violates check constraint', abandonedAt: FROZEN });
      routeFrom({ team_tee_shots: [queryStub(answer)] });

      const { discardUnsent } = require('./syncWorker') as typeof import('./syncWorker');
      expect(await discardUnsent(await listTeeShotQueue(db))).toBe(done);
      expect((await getTeeShot(db, id))?.teeShotBy).toBe(teeShotBy);
      expect(await listTeeShotQueue(db)).toHaveLength(waiting);
    });
  });
});
