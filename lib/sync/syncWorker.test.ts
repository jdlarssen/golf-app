import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createFakeDb } from './testing/fakeDb';
import { FUTURE_CLOCK_ERROR } from './testing/futureClockFixture';
import { REFUSED_REPLY_FIXTURE } from './testing/refusedReplyFixture';
import { REFUSED_TEE_SHOT_ERROR, REFUSED_WRITE_ERROR } from './classifyError';
import type { LocalScore } from './db';

// ── Dexie mock ────────────────────────────────────────────────────────────────
// Shared in-memory fake (see lib/sync/testing/fakeDb.ts) — real IndexedDB is
// never touched. drainQueue reads scores, mutates scores/conflicts and deletes
// from syncQueue; every one of those is a spy on `fake.localDb`.
const fake = createFakeDb();

vi.mock('./db', () => ({
  localDb: fake.localDb,
  scoreKey: fake.scoreKey,
  teeShotKey: fake.teeShotKey,
}));

// Kontrollerbar RPC: hver test setter sin egen implementasjon.
const rpcMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();
// #1368: drainQueue slår opp innlogget bruker én gang per drain for å avgjøre
// om raden ble tastet på DENNE enheten.
const getSessionMock = vi.fn<() => Promise<unknown>>();
// #2211: a locked refusal reads the server's row before it settles —
// `from('scores').select(…).eq(…).eq(…).eq(…).maybeSingle()`.
const maybeSingleMock = vi.fn<() => Promise<unknown>>();
const eqMock = vi.fn();
// #3174: the two players' teams, `from('game_players').select('team_number').eq(…).in(…)`.
const teamsMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const fromMock = vi.fn((table: string) => {
  void table;
  const chain = {
    select: () => chain,
    eq: (column: string, value: unknown) => {
      eqMock(column, value);
      return chain;
    },
    maybeSingle: maybeSingleMock,
    in: teamsMock,
  };
  return chain;
});
vi.mock('@/lib/supabase/client', () => ({
  getBrowserClient: () => ({
    rpc: rpcMock,
    from: fromMock,
    auth: { getSession: getSessionMock },
  }),
}));

const ID = 'g1:u1:5';

function seedScore(
  strokes: number,
  clientUpdatedAt: string,
  overrides: Partial<Pick<LocalScore, 'userId' | 'enteredBy'>> = {},
): LocalScore {
  const userId = overrides.userId ?? 'u1';
  const row: LocalScore = {
    id: ID,
    gameId: 'g1',
    userId,
    holeNumber: 5,
    strokes,
    putts: null,
    enteredBy: overrides.enteredBy ?? userId,
    clientUpdatedAt,
    serverUpdatedAt: null,
  };
  fake.scores.set(ID, row);
  fake.syncQueue.set(ID, {
    id: ID,
    scoreId: ID,
    attemptCount: 0,
    lastError: null,
    createdAt: clientUpdatedAt,
  });
  return row;
}

/** Simulerer writeScore under in-flight RPC: ny verdi + re-put av kø-elementet. */
function burstEditDuringFlight(strokes: number, clientUpdatedAt: string) {
  const row = fake.scores.get(ID)!;
  fake.scores.set(ID, { ...row, strokes, clientUpdatedAt });
  fake.syncQueue.set(ID, {
    id: ID,
    scoreId: ID,
    attemptCount: 0,
    lastError: null,
    createdAt: clientUpdatedAt,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  fake.reset();
  // Standard: 'u1' er innlogget på denne enheten.
  getSessionMock.mockResolvedValue({
    data: { session: { user: { id: 'u1' } } },
    error: null,
  });
});

/** Server-wins-svar: RPC-en avviste vår rad fordi serveren har en nyere. */
function serverWins(strokes: number, putts: number | null = null) {
  return {
    data: [
      {
        was_applied: false,
        strokes,
        putts,
        entered_by: 'u2',
        client_updated_at: '2026-08-14T10:00:05.000Z',
        updated_at: '2026-08-14T10:00:05.500Z',
      },
    ],
    error: null,
  };
}

// #1457: burst-tasting på samme felt mens forrige synk er underveis mistet
// sluttverdien — dequeue-en slettet kø-elementet ubetinget, også når
// writeScore hadde re-putt det for en NYERE verdi under RPC-kallet.
describe('drainQueue — burst-redigering under in-flight RPC (#1457)', () => {
  it('beholder kø-elementet når raden ble redigert under opplastingen; neste drain tar sluttverdien', async () => {
    seedScore(2, '2026-08-06T10:00:00.000Z');

    rpcMock.mockImplementationOnce(async () => {
      // Spilleren tapper videre MENS RPC-en er i lufta.
      burstEditDuringFlight(6, '2026-08-06T10:00:00.500Z');
      return {
        data: [{ was_applied: true, updated_at: '2026-08-06T10:00:01.000Z' }],
        error: null,
      };
    });

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    // Sluttverdien (6) er IKKE lastet opp ennå — kø-elementet må overleve.
    expect(fake.syncQueue.has(ID)).toBe(true);
    expect(fake.scores.get(ID)!.strokes).toBe(6);

    // Neste drain (rolig felt) laster opp sluttverdien og tømmer køen.
    rpcMock.mockResolvedValueOnce({
      data: [{ was_applied: true, updated_at: '2026-08-06T10:00:02.000Z' }],
      error: null,
    });
    await drainQueue();
    expect(fake.syncQueue.has(ID)).toBe(false);
    const uploaded = rpcMock.mock.calls.at(-1)?.[1] as { p_strokes: number };
    expect(uploaded.p_strokes).toBe(6);
  });

  it('server-wins overskriver IKKE en nyere lokal tasting gjort under RPC-en', async () => {
    seedScore(2, '2026-08-06T10:00:00.000Z');

    rpcMock.mockImplementationOnce(async () => {
      burstEditDuringFlight(6, '2026-08-06T10:00:00.500Z');
      // Serveren avviser T1-verdien fordi den har noe «nyere» enn T1 —
      // men den lokale raden er nå T1+500ms og skal stå urørt.
      return {
        data: [
          {
            was_applied: false,
            strokes: 4,
            putts: null,
            entered_by: 'u2',
            client_updated_at: '2026-08-06T10:00:00.250Z',
            updated_at: '2026-08-06T10:00:00.300Z',
          },
        ],
        error: null,
      };
    });

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(fake.scores.get(ID)!.strokes).toBe(6);
    expect(fake.scores.get(ID)!.clientUpdatedAt).toBe('2026-08-06T10:00:00.500Z');
    expect(fake.syncQueue.has(ID)).toBe(true);
  });

  it('kontroll: uten redigering under opplasting tømmes køen som før', async () => {
    seedScore(4, '2026-08-06T10:00:00.000Z');
    rpcMock.mockResolvedValueOnce({
      data: [{ was_applied: true, updated_at: '2026-08-06T10:00:01.000Z' }],
      error: null,
    });

    const { drainQueue } = await import('./syncWorker');
    const res = await drainQueue();

    expect(res.pushed).toBe(1);
    expect(fake.syncQueue.has(ID)).toBe(false);
    expect(fake.scores.get(ID)!.serverUpdatedAt).toBe('2026-08-06T10:00:01.000Z');
  });
});

// #1368: konflikt-varselet (#688) skrev bare rader der enteredBy === userId —
// altså din egen score. Fører du for en medspiller (markør-rollen) har hver
// lokal rad enteredBy = deg og userId = medspilleren, så et tapt LWW-oppgjør
// overskrev tallet du tastet helt stille. Gaten er nå «tastet på DENNE
// enheten» (enteredBy === innlogget bruker).
describe('drainQueue — konflikt-varsel når du fører for andre (#1368)', () => {
  it('markør-rad som taper LWW gir konflikt-varsel merket som andres score', async () => {
    getSessionMock.mockResolvedValue({
      data: { session: { user: { id: 'me' } } },
      error: null,
    });
    seedScore(5, '2026-08-14T10:00:00.000Z', {
      userId: 'mate',
      enteredBy: 'me',
    });
    rpcMock.mockResolvedValueOnce(serverWins(7));

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(fake.conflicts.get(ID)).toMatchObject({
      gameId: 'g1',
      userId: 'mate',
      holeNumber: 5,
      localStrokes: 5,
      serverStrokes: 7,
      forOwnScore: false,
    });
  });

  it('egen score som taper LWW varsler fortsatt (#688-regresjon)', async () => {
    getSessionMock.mockResolvedValue({
      data: { session: { user: { id: 'me' } } },
      error: null,
    });
    seedScore(5, '2026-08-14T10:00:00.000Z', { userId: 'me', enteredBy: 'me' });
    rpcMock.mockResolvedValueOnce(serverWins(7));

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(fake.conflicts.get(ID)).toMatchObject({
      localStrokes: 5,
      serverStrokes: 7,
      forOwnScore: true,
    });
  });

  it('uten sesjon faller gaten tilbake til gammel proxy: egen score varsler', async () => {
    getSessionMock.mockResolvedValue({ data: { session: null }, error: null });
    seedScore(5, '2026-08-14T10:00:00.000Z', { userId: 'u1', enteredBy: 'u1' });
    rpcMock.mockResolvedValueOnce(serverWins(7));

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(fake.conflicts.get(ID)).toMatchObject({ forOwnScore: true });
  });

  it('sesjons-oppslag som feiler kaster ikke, og markør-raden varsler ikke', async () => {
    getSessionMock.mockRejectedValue(new Error('offline'));
    seedScore(5, '2026-08-14T10:00:00.000Z', {
      userId: 'mate',
      enteredBy: 'me',
    });
    rpcMock.mockResolvedValueOnce(serverWins(7));

    const { drainQueue } = await import('./syncWorker');
    const res = await drainQueue();

    expect(res.rejected).toBe(1);
    expect(fake.conflicts.has(ID)).toBe(false);
  });

  it('like slag men ulike putts gir fortsatt ingen varsel', async () => {
    getSessionMock.mockResolvedValue({
      data: { session: { user: { id: 'me' } } },
      error: null,
    });
    seedScore(5, '2026-08-14T10:00:00.000Z', {
      userId: 'mate',
      enteredBy: 'me',
    });
    rpcMock.mockResolvedValueOnce(serverWins(5, 2));

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(fake.conflicts.has(ID)).toBe(false);
  });
});

// #1959: kaster eier-vaktens wipe ved eierbytte, ligger forrige brukers kø
// fortsatt i basen. drainQueue har flere kallere enn motoren (banneret, hull-
// siden, service worker), så sperren må sitte i drainen selv.
describe('drainQueue — sperret etter feilet eierbytte-wipe (#1959)', () => {
  it('gjør null RPC-kall og lar køen stå mens sperren er på', async () => {
    seedScore(4, '2026-09-16T10:00:00.000Z');
    const block = await import('./ownerWipeBlock');
    block.setOwnerWipeBlocked(true);

    const { drainQueue } = await import('./syncWorker');
    const res = await drainQueue();

    expect(rpcMock).not.toHaveBeenCalled();
    expect(res.pushed).toBe(0);
    expect(fake.syncQueue.has(ID)).toBe(true);
    expect(fake.syncQueue.get(ID)!.attemptCount).toBe(0);
  });

  it('drainer som vanlig når sperren er løftet', async () => {
    seedScore(4, '2026-09-16T10:00:00.000Z');
    rpcMock.mockResolvedValueOnce({
      data: [{ was_applied: true, updated_at: '2026-09-16T10:00:01.000Z' }],
      error: null,
    });
    const block = await import('./ownerWipeBlock');
    block.setOwnerWipeBlocked(false);

    const { drainQueue } = await import('./syncWorker');
    expect((await drainQueue()).pushed).toBe(1);
  });
});

// #2211: a write the server refuses because the card is locked (submitted,
// withdrawn, round over) used to vanish: the all-NULL reply read as 'equal',
// the item was dequeued as kept-local, and the phone kept its number for good.
const FINISHED_GAME_GUARD =
  'On a finished game only putts may be changed (scores back-fill guard, #1290)';
const RLS_INSERT_ERROR =
  'new row violates row-level security policy for table "scores"';

/** The row the server actually has — what the settle reads back. */
const SERVER_ROW = {
  strokes: 5,
  putts: 2,
  entered_by: 'mate',
  client_updated_at: '2026-09-25T09:59:00+00:00',
  updated_at: '2026-09-25T09:59:00.5+00:00',
};

function setAttempts(attemptCount: number) {
  fake.syncQueue.set(ID, { ...fake.syncQueue.get(ID)!, attemptCount });
}

describe('drainQueue — låst kort-avslag (#2211)', () => {
  it('NULL-svaret setter telefonen tilbake til serverens tall, og varselet har begge tallene', async () => {
    getSessionMock.mockResolvedValue({
      data: { session: { user: { id: 'me' } } },
      error: null,
    });
    seedScore(4, '2026-09-25T10:00:00.000Z', { userId: 'mate', enteredBy: 'me' });
    rpcMock.mockResolvedValueOnce({ data: REFUSED_REPLY_FIXTURE, error: null });
    maybeSingleMock.mockResolvedValueOnce({ data: SERVER_ROW, error: null });
    maybeSingleMock.mockResolvedValueOnce({ data: { submitted_at: '2026-09-25T09:00:00+00:00', withdrawn_at: null, games: { status: 'active' } }, error: null });

    const { drainQueue } = await import('./syncWorker');
    const res = await drainQueue();

    expect(fromMock).toHaveBeenCalledWith('scores');
    expect(fromMock).toHaveBeenCalledWith('game_players');
    expect(eqMock.mock.calls).toEqual([
      ['game_id', 'g1'],
      ['user_id', 'mate'],
      ['hole_number', 5],
      // p18: the lock is read for the same player before the overwrite.
      ['game_id', 'g1'],
      ['user_id', 'mate'],
    ]);
    expect(fake.scores.get(ID)).toMatchObject({
      strokes: 5,
      putts: 2,
      enteredBy: 'mate',
      clientUpdatedAt: SERVER_ROW.client_updated_at,
      serverUpdatedAt: SERVER_ROW.updated_at,
    });
    expect(fake.syncQueue.size).toBe(0);
    expect(fake.conflicts.get(ID)).toMatchObject({ userId: 'mate', localStrokes: 4, serverStrokes: 5, locked: 'closed' });
    expect(res).toMatchObject({ rejected: 1, abandoned: 0 });
  });

  it('0148-feilen på femte forsøk gir samme oppgjør og varsel', async () => {
    seedScore(4, '2026-09-25T10:00:00.000Z');
    setAttempts(4);
    rpcMock.mockResolvedValueOnce({
      data: null,
      error: { message: FINISHED_GAME_GUARD },
    });
    maybeSingleMock.mockResolvedValueOnce({ data: SERVER_ROW, error: null });
    maybeSingleMock.mockResolvedValueOnce({ data: { submitted_at: null, withdrawn_at: null, games: { status: 'finished' } }, error: null });

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(fake.scores.get(ID)!.strokes).toBe(5);
    expect(fake.syncQueue.size).toBe(0);
    expect(fake.conflicts.get(ID)).toMatchObject({ localStrokes: 4, serverStrokes: 5, locked: 'closed' });
  });

  it('feiler serverlesingen, står elementet til neste drain og raden er urørt', async () => {
    seedScore(4, '2026-09-25T10:00:00.000Z');
    rpcMock.mockResolvedValueOnce({ data: REFUSED_REPLY_FIXTURE, error: null });
    maybeSingleMock.mockResolvedValueOnce({
      data: null,
      error: { message: 'TypeError: Failed to fetch' },
    });

    const { drainQueue } = await import('./syncWorker');
    const res = await drainQueue();

    expect(fake.scores.get(ID)!.strokes).toBe(4);
    const item = fake.syncQueue.get(ID)!;
    expect(item).toMatchObject({ attemptCount: 1, lastError: REFUSED_WRITE_ERROR });
    expect(item.abandonedAt).toBeUndefined();
    expect(res.errored).toBe(1);
  });

  it('avslått førstegangsslag: den lokale raden slettes, og varselet har tallet', async () => {
    seedScore(4, '2026-09-25T10:00:00.000Z');
    setAttempts(4);
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: RLS_INSERT_ERROR } });
    maybeSingleMock.mockResolvedValueOnce({ data: null, error: null });
    // p18: the lock is confirmed before a local stroke is deleted.
    maybeSingleMock.mockResolvedValueOnce({
      data: { submitted_at: '2026-09-25T09:00:00+00:00', withdrawn_at: null, games: { status: 'active' } },
      error: null,
    });

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(fromMock).toHaveBeenCalledWith('game_players');
    expect(fake.scores.has(ID)).toBe(false);
    expect(fake.syncQueue.size).toBe(0);
    expect(fake.conflicts.get(ID)).toMatchObject({ localStrokes: 4, serverStrokes: null, locked: 'closed' });
  });

  it('uten sesjon karanteneres ingenting: en tapt sesjon ser ut som et låst kort', async () => {
    getSessionMock.mockResolvedValue({ data: { session: null }, error: null });
    seedScore(4, '2026-09-25T10:00:00.000Z');
    setAttempts(4);
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: RLS_INSERT_ERROR } });

    const { drainQueue } = await import('./syncWorker');
    const res = await drainQueue();

    expect(fake.scores.get(ID)!.strokes).toBe(4);
    const item = fake.syncQueue.get(ID)!;
    expect(item).toMatchObject({ attemptCount: 5, lastError: RLS_INSERT_ERROR });
    expect(item.abandonedAt).toBeUndefined();
    expect(maybeSingleMock).not.toHaveBeenCalled();
    expect(res.errored).toBe(1);
  });

  it('tapt svar sendt på nytt (samme øyeblikk i serverformat) er ikke et avslag', async () => {
    seedScore(4, '2026-09-25T10:00:00.123Z');
    rpcMock.mockResolvedValueOnce({
      data: [
        {
          was_applied: false,
          strokes: 4,
          putts: null,
          entered_by: 'u1',
          client_updated_at: '2026-09-25T10:00:00.123+00:00',
          updated_at: '2026-09-25T10:00:01+00:00',
        },
      ],
      error: null,
    });

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(fake.syncQueue.has(ID)).toBe(false);
    expect(fake.scores.get(ID)).toMatchObject({
      strokes: 4,
      clientUpdatedAt: '2026-09-25T10:00:00.123Z',
    });
    expect(maybeSingleMock).not.toHaveBeenCalled();
  });
});

// A lost network is not an answer: the last thing the server said still stands,
// so the notice about strokes it refuses does not turn into «waiting».
describe('drainQueue — no network after a refusal', () => {
  const failWith = async (previous: string | null, message: string) => {
    seedScore(4, '2026-12-26T10:00:00.000Z');
    fake.syncQueue.set(ID, { ...fake.syncQueue.get(ID)!, attemptCount: 1, lastError: previous });
    rpcMock.mockResolvedValueOnce({ data: null, error: { message } });
    await (await import('./syncWorker')).drainQueue();
    return fake.syncQueue.get(ID);
  };

  it.each(['TypeError: Failed to fetch', 'Load failed', 'Network request failed (timeout)'])('%s keeps the refusal', async (message) => {
    expect(await failWith(RLS_INSERT_ERROR, message)).toMatchObject({ attemptCount: 2, lastError: RLS_INSERT_ERROR });
  });

  it('another answer from the server replaces it', async () => {
    expect(await failWith(RLS_INSERT_ERROR, 'JWT expired')).toMatchObject({ lastError: 'JWT expired' });
  });

  it('without a refusal the network error is the last error', async () => {
    expect(await failWith('JWT expired', 'Failed to fetch')).toMatchObject({ lastError: 'Failed to fetch' });
  });
});

describe('drainQueue — kall under en pågående drain (#2211)', () => {
  it('gir én ny kjøring som sender elementet som kom i køen imens', async () => {
    seedScore(4, '2026-09-25T10:00:00.000Z');
    const LATER = 'g1:u1:6';
    const { drainQueue } = await import('./syncWorker');

    rpcMock.mockImplementationOnce(async () => {
      // Hole 6 is typed while hole 5 is in the air; HoleClient then calls
      // drainQueue, which finds the first drain still running.
      fake.scores.set(LATER, {
        ...fake.scores.get(ID)!,
        id: LATER,
        holeNumber: 6,
        strokes: 3,
        clientUpdatedAt: '2026-09-25T10:00:01.000Z',
      });
      fake.syncQueue.set(LATER, {
        id: LATER,
        scoreId: LATER,
        attemptCount: 0,
        lastError: null,
        createdAt: '2026-09-25T10:00:01.000Z',
      });
      await drainQueue();
      return {
        data: [{ was_applied: true, updated_at: '2026-09-25T10:00:02.000Z' }],
        error: null,
      };
    });
    rpcMock.mockResolvedValueOnce({
      data: [{ was_applied: true, updated_at: '2026-09-25T10:00:03.000Z' }],
      error: null,
    });

    await drainQueue();

    await vi.waitFor(() => expect(fake.syncQueue.size).toBe(0));
    expect(rpcMock).toHaveBeenCalledTimes(2);
    const second = rpcMock.mock.calls[1]?.[1] as { p_hole_number: number };
    expect(second.p_hole_number).toBe(6);
  });
});

// #2580: the tee-shot branch drains after the strokes with the same rules.
describe('drainQueue — tee shots (#2580)', () => {
  const TID = 'g1:1:7';
  function seedTeeShot(teeShotBy: string | null, clientUpdatedAt: string) {
    fake.teeShots.set(TID, {
      id: TID,
      gameId: 'g1',
      teamNumber: 1,
      holeNumber: 7,
      teeShotBy,
      enteredBy: 'u1',
      clientUpdatedAt,
      serverUpdatedAt: null,
    });
    fake.teeShotQueue.set(TID, {
      id: TID,
      teeShotId: TID,
      attemptCount: 0,
      lastError: null,
      createdAt: clientUpdatedAt,
    });
  }

  it('sends the row with set_team_tee_shot_if_newer and dequeues it when applied', async () => {
    seedTeeShot('marte', '2026-10-14T10:00:00.000Z');
    rpcMock.mockResolvedValueOnce({
      data: [{ was_applied: true, client_updated_at: '2026-10-14T10:00:00+00:00', updated_at: '2026-10-14T10:00:01+00:00' }],
      error: null,
    });
    const { drainQueue } = await import('./syncWorker');

    const result = await drainQueue();

    expect(rpcMock).toHaveBeenCalledWith('set_team_tee_shot_if_newer', {
      p_game_id: 'g1',
      p_team_number: 1,
      p_hole_number: 7,
      p_tee_shot_by: 'marte',
      p_client_updated_at: '2026-10-14T10:00:00.000Z',
    });
    expect(result.pushed).toBe(1);
    expect(fake.teeShotQueue.size).toBe(0);
    expect(fake.teeShots.get(TID)?.serverUpdatedAt).toBe('2026-10-14T10:00:01+00:00');
  });

  it('a refusal puts the server row back and quarantines the item', async () => {
    seedTeeShot('per', '2026-10-14T10:00:00.000Z');
    rpcMock.mockResolvedValueOnce({ data: REFUSED_REPLY_FIXTURE, error: null });
    maybeSingleMock.mockResolvedValueOnce({
      data: {
        tee_shot_by: 'marte',
        entered_by: 'u2',
        client_updated_at: '2026-10-14T09:00:00+00:00',
        updated_at: '2026-10-14T09:00:01+00:00',
      },
      error: null,
    });
    const { drainQueue } = await import('./syncWorker');

    const result = await drainQueue();

    expect(result.abandoned).toBe(1);
    expect(fromMock).toHaveBeenCalledWith('team_tee_shots');
    expect(fake.teeShots.get(TID)?.teeShotBy).toBe('marte');
    expect(fake.teeShotQueue.get(TID)).toMatchObject({
      lastError: REFUSED_TEE_SHOT_ERROR,
      abandonedAt: expect.any(String),
    });
  });

  it('a network error keeps the item for the next drain', async () => {
    seedTeeShot('per', '2026-10-14T10:00:00.000Z');
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: 'Failed to fetch' } });
    const { drainQueue } = await import('./syncWorker');

    const result = await drainQueue();

    expect(result.errored).toBe(1);
    expect(fake.teeShotQueue.get(TID)).toMatchObject({ attemptCount: 1, lastError: 'Failed to fetch' });
    expect(fake.teeShotQueue.get(TID)?.abandonedAt).toBeUndefined();
    expect(fake.teeShots.get(TID)?.teeShotBy).toBe('per');
  });
});

// Audit 20.11 (p18): the failure branch used to write the attempt, the error
// and the quarantine stamp onto the queue item by id, without checking that
// the player had not typed again while the RPC was in the air. writeScore had
// then re-put the item (attemptCount 0) for the NEWER value, and the stale
// failure quarantined it: the new value never left the phone.
describe('drainQueue — failure branch respects a mid-flight edit (p18)', () => {
  it('a permanent error on the last attempt does not quarantine a newer value', async () => {
    seedScore(4, '2026-11-20T10:00:00.000Z');
    setAttempts(4);
    rpcMock.mockImplementationOnce(async () => {
      burstEditDuringFlight(6, '2026-11-20T10:00:00.500Z');
      return { data: null, error: { message: 'violates check constraint "scores_strokes_check"' } };
    });

    const { drainQueue } = await import('./syncWorker');
    const result = await drainQueue();

    expect(result.abandoned).toBe(0);
    expect(fake.syncQueue.get(ID)).toMatchObject({ attemptCount: 0, lastError: null });
    expect(fake.syncQueue.get(ID)?.abandonedAt).toBeUndefined();
    expect(fake.scores.get(ID)!.strokes).toBe(6);
  });

  it('a transient error does not stamp the stale attempt onto the newer value', async () => {
    seedScore(4, '2026-11-20T10:00:00.000Z');
    setAttempts(3);
    rpcMock.mockImplementationOnce(async () => {
      burstEditDuringFlight(6, '2026-11-20T10:00:00.500Z');
      return { data: null, error: { message: 'Failed to fetch' } };
    });

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(fake.syncQueue.get(ID)).toMatchObject({ attemptCount: 0, lastError: null });
  });

  it('control: without an edit the last permanent attempt still quarantines', async () => {
    seedScore(4, '2026-11-20T10:00:00.000Z');
    setAttempts(4);
    rpcMock.mockResolvedValueOnce({
      data: null,
      error: { message: 'violates check constraint "scores_strokes_check"' },
    });

    const { drainQueue } = await import('./syncWorker');
    const result = await drainQueue();

    expect(result.abandoned).toBe(1);
    expect(fake.syncQueue.get(ID)).toMatchObject({ attemptCount: 5, abandonedAt: expect.any(String) });
  });

  it('a tee-shot error on the last attempt does not quarantine a newer choice', async () => {
    const TID = 'g1:1:7';
    fake.teeShots.set(TID, {
      id: TID,
      gameId: 'g1',
      teamNumber: 1,
      holeNumber: 7,
      teeShotBy: 'per',
      enteredBy: 'u1',
      clientUpdatedAt: '2026-11-20T10:00:00.000Z',
      serverUpdatedAt: null,
    });
    fake.teeShotQueue.set(TID, {
      id: TID,
      teeShotId: TID,
      attemptCount: 4,
      lastError: 'violates check constraint',
      createdAt: '2026-11-20T10:00:00.000Z',
    });
    rpcMock.mockImplementationOnce(async () => {
      fake.teeShots.set(TID, {
        ...fake.teeShots.get(TID)!,
        teeShotBy: 'marte',
        clientUpdatedAt: '2026-11-20T10:00:00.500Z',
      });
      fake.teeShotQueue.set(TID, {
        id: TID,
        teeShotId: TID,
        attemptCount: 0,
        lastError: null,
        createdAt: '2026-11-20T10:00:00.500Z',
      });
      return { data: null, error: { message: 'violates check constraint' } };
    });

    const { drainQueue } = await import('./syncWorker');
    const result = await drainQueue();

    expect(result.abandoned).toBe(0);
    expect(fake.teeShotQueue.get(TID)).toMatchObject({ attemptCount: 0, lastError: null });
    expect(fake.teeShotQueue.get(TID)?.abandonedAt).toBeUndefined();
  });
});

// Audit 20.11 (p18): the triggers fired `void drainQueue()` with no catch, so a
// failing local read became an unhandled rejection on every online/focus/tick.
describe('startSyncListener — a failing drain is caught (p18)', () => {
  it('drainQueue resolves with zero counts instead of rejecting (retry button stays usable)', async () => {
    fake.localDb.syncQueue.orderBy.mockImplementation(() => ({
      toArray: async () => {
        throw new Error('IndexedDB closed');
      },
    }));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { drainQueue } = await import('./syncWorker');
    await expect(drainQueue()).resolves.toEqual({ pushed: 0, rejected: 0, errored: 0, abandoned: 0 });
    errorSpy.mockRestore();
  });

  it('logs the failure instead of leaving an unhandled rejection', async () => {
    const boom = new Error('IndexedDB closed');
    fake.localDb.syncQueue.orderBy.mockImplementation(() => ({
      toArray: async () => {
        throw boom;
      },
    }));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    vi.useFakeTimers();
    try {
      const { startSyncListener } = await import('./syncWorker');
      startSyncListener();
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(30_000);
      await vi.runOnlyPendingTimersAsync();
    } finally {
      vi.useRealTimers();
      await new Promise((r) => setTimeout(r, 0));
      process.off('unhandledRejection', onUnhandled);
    }
    expect(unhandled).toEqual([]);
    expect(errorSpy).toHaveBeenCalledWith('[sync] drain failed', boom);
    errorSpy.mockRestore();
  });
});

// Opus review of p18: with 0245 every RLS refusal of a first stroke answers
// the all-NULL row, and the settle deleted the local stroke on the first drain
// whenever the server had no row. «Usendte slag skal aldri forsvinne stille»:
// a local stroke is deleted only when the lock is confirmed (card delivered or
// withdrawn, or the round not active). Otherwise it stays, «not sent».
describe('drainQueue — a refused first stroke is deleted only when the lock is confirmed (p18)', () => {
  it('player not locked: the stroke stays and the item keeps retrying', async () => {
    seedScore(4, '2026-11-20T10:00:00.000Z');
    rpcMock.mockResolvedValueOnce({ data: REFUSED_REPLY_FIXTURE, error: null });
    maybeSingleMock.mockResolvedValueOnce({ data: null, error: null });
    maybeSingleMock.mockResolvedValueOnce({
      data: { submitted_at: null, withdrawn_at: null, games: { status: 'active' } },
      error: null,
    });

    const { drainQueue } = await import('./syncWorker');
    const res = await drainQueue();

    expect(fake.scores.get(ID)!.strokes).toBe(4);
    const item = fake.syncQueue.get(ID)!;
    expect(item).toMatchObject({ attemptCount: 1, lastError: REFUSED_WRITE_ERROR });
    expect(item.abandonedAt).toBeUndefined();
    expect(res).toMatchObject({ errored: 1, abandoned: 0 });
  });

  it('the lock cannot be read (no player row): the stroke stays', async () => {
    seedScore(4, '2026-11-20T10:00:00.000Z');
    rpcMock.mockResolvedValueOnce({ data: REFUSED_REPLY_FIXTURE, error: null });
    maybeSingleMock.mockResolvedValueOnce({ data: null, error: null });
    maybeSingleMock.mockResolvedValueOnce({ data: null, error: null });

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(fake.scores.get(ID)!.strokes).toBe(4);
    expect(fake.syncQueue.get(ID)?.abandonedAt).toBeUndefined();
  });

  it('round no longer active: confirmed lock, the stroke goes and the notice has the number', async () => {
    seedScore(4, '2026-11-20T10:00:00.000Z');
    rpcMock.mockResolvedValueOnce({ data: REFUSED_REPLY_FIXTURE, error: null });
    maybeSingleMock.mockResolvedValueOnce({ data: null, error: null });
    maybeSingleMock.mockResolvedValueOnce({
      data: { submitted_at: null, withdrawn_at: null, games: { status: 'finished' } },
      error: null,
    });

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(fake.scores.has(ID)).toBe(false);
    expect(fake.syncQueue.size).toBe(0);
    expect(fake.conflicts.get(ID)).toMatchObject({ localStrokes: 4, serverStrokes: null, locked: 'closed' });
  });
});

// Opus review of p18: a quarantine stamp clears an old dismissal, so a new
// quarantine is never hidden by a dismissal meant for an earlier one.
describe('drainQueue — quarantine clears dismissedAt (p18)', () => {
  it('the last permanent attempt quarantines with dismissedAt cleared', async () => {
    seedScore(4, '2026-11-20T10:00:00.000Z');
    fake.syncQueue.set(ID, { ...fake.syncQueue.get(ID)!, attemptCount: 4, dismissedAt: '2026-11-20T09:00:00.000Z' });
    rpcMock.mockResolvedValueOnce({
      data: null,
      error: { message: 'violates check constraint "scores_strokes_check"' },
    });

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(fake.syncQueue.get(ID)).toMatchObject({ abandonedAt: expect.any(String), dismissedAt: null });
  });
});

// Opus re-review of p18: the same defect where the server HAS a row. The
// settle overwrote the unsent edit with the server value and called the card
// locked without asking. A refusal that is not a lock (the device may no
// longer score for a flight-mate) keeps the local stroke and retries.
describe('drainQueue — a refusal overwrites the stroke only on a confirmed lock (p18)', () => {
  it('server row exists but the card is not locked: local stroke kept, no quarantine', async () => {
    seedScore(4, '2026-11-20T10:00:00.000Z');
    rpcMock.mockResolvedValueOnce({ data: REFUSED_REPLY_FIXTURE, error: null });
    maybeSingleMock.mockResolvedValueOnce({ data: SERVER_ROW, error: null });
    maybeSingleMock.mockResolvedValueOnce({
      data: { submitted_at: null, withdrawn_at: null, games: { status: 'active' } },
      error: null,
    });

    const { drainQueue } = await import('./syncWorker');
    const res = await drainQueue();

    expect(fake.scores.get(ID)!.strokes).toBe(4);
    expect(fake.syncQueue.get(ID)).toMatchObject({ attemptCount: 1, lastError: REFUSED_WRITE_ERROR });
    expect(fake.syncQueue.get(ID)?.abandonedAt).toBeUndefined();
    expect(res).toMatchObject({ errored: 1, abandoned: 0 });
  });
});

// #3174 (0279): a teammate has delivered, and the team shares a ball on the hole.
// The player's own card is open, so the stroke has to leave the queue: an unsent
// stroke holds back the delivery.
describe('drainQueue — a stroke refused because a teammate has delivered (#3174)', () => {
  /** 0279's answer: what the server has, stamped 1 ms after the phone's. */
  const LOCKED = {
    was_applied: false, strokes: 5 as number | null, putts: null, entered_by: 'mate' as string | null,
    client_updated_at: '2026-12-25T10:00:00.001+00:00', updated_at: '2026-12-25T10:00:00.4+00:00',
  };

  async function drain(reply: typeof LOCKED, teamHasDelivered: () => unknown, owner = 'u1') {
    getSessionMock.mockResolvedValue({ data: { session: { user: { id: 'u1' } } }, error: null });
    seedScore(4, '2026-12-25T10:00:00.000Z', { userId: owner, enteredBy: 'u1' });
    rpcMock.mockImplementation(async (name) =>
      name === 'team_has_delivered' ? teamHasDelivered() : { data: [reply], error: null });
    const { drainQueue } = await import('./syncWorker');
    return drainQueue();
  }

  afterEach(() => {
    rpcMock.mockReset();
  });
  beforeEach(() => {
    teamsMock.mockResolvedValue({ data: [{ team_number: 1 }, { team_number: 1 }], error: null });
  });

  const OTHER_TEAM: [string, () => Promise<unknown>][] = [
    ['another team', async () => ({ data: [{ team_number: 1 }, { team_number: 2 }], error: null })],
    ['a team that cannot be read', async () => { throw new TypeError('Failed to fetch'); }],
  ];

  // «Laget har levert» is about the reader's own team.
  it.each(OTHER_TEAM)('a stroke kept for %s: the server\'s number, and the notice about a delivered card', async (_label, teams) => {
    teamsMock.mockImplementation(teams);
    const res = await drain(LOCKED, () => ({ data: true, error: null }), 'rival');

    expect(teamsMock).toHaveBeenCalledWith('user_id', ['rival', 'u1']);
    expect(fake.conflicts.get(ID)).toMatchObject({ localStrokes: 4, serverStrokes: 5, locked: 'closed' });
    expect(fake.scores.get(ID)!.strokes).toBe(5);
    expect(fake.syncQueue.size).toBe(0);
    expect(res).toMatchObject({ abandoned: 0, errored: 0, rejected: 1 });
  });

  it.each([
    ['the server has a number', 5, 'mate'],
    ['the server has no row', null, 'u1'],
  ])('%s: settled on the first try, and the notice says why', async (_label, strokes, enteredBy) => {
    const res = await drain({ ...LOCKED, strokes, entered_by: enteredBy }, () => ({ data: true, error: null }));

    expect(rpcMock).toHaveBeenCalledWith('team_has_delivered', { p_game_id: 'g1', p_player: 'u1', p_hole: 5 });
    expect(fake.scores.get(ID)!.strokes).toBe(strokes);
    expect(fake.syncQueue.has(ID)).toBe(false);
    expect(fake.conflicts.get(ID)).toMatchObject({ teamDelivered: true });
    expect(res).toMatchObject({ abandoned: 0, errored: 0, rejected: 1 });
  });

  it.each([
    ['no teammate has delivered', () => ({ data: false, error: null })],
  ])('%s: the usual notice', async (_label, answer) => {
    await drain(LOCKED, answer);

    expect(fake.syncQueue.has(ID)).toBe(false);
    expect(fake.conflicts.get(ID)).toMatchObject({ serverStrokes: 5 });
    expect(fake.conflicts.get(ID)).not.toHaveProperty('teamDelivered');
  });

  it.each([
    ['the question fails', () => ({ data: null, error: { message: 'Could not find the function' } })],
    ['no network', () => { throw new TypeError('Failed to fetch'); }],
  ])('%s: the stamp says the team has delivered', async (_label, answer) => {
    await drain(LOCKED, answer);

    expect(fake.syncQueue.has(ID)).toBe(false);
    expect(fake.conflicts.get(ID)).toMatchObject({ serverStrokes: 5, teamDelivered: true });
  });

  // The teammate who holds the row has delivered, so their own card refuses it.
  it.each([
    ['the server has a number', SERVER_ROW, 5],
    ['the server has no row', null, undefined],
  ])('refused by the delivered card of the row\'s player, %s: the same notice', async (_label, serverRow, strokes) => {
    getSessionMock.mockResolvedValue({ data: { session: { user: { id: 'u1' } } }, error: null });
    seedScore(4, '2026-12-25T10:00:00.000Z', { userId: 'mate', enteredBy: 'u1' });
    rpcMock.mockResolvedValueOnce({ data: REFUSED_REPLY_FIXTURE, error: null });
    maybeSingleMock.mockResolvedValueOnce({ data: serverRow, error: null });
    maybeSingleMock.mockResolvedValueOnce({
      data: {
        submitted_at: '2026-12-25T09:59:00+00:00', withdrawn_at: null, team_number: 1,
        games: { status: 'active', game_mode: 'greensome_matchplay', mode_config: {} },
      },
      error: null,
    });
    const { drainQueue } = await import('./syncWorker');
    const res = await drainQueue();

    expect(fake.scores.get(ID)?.strokes).toBe(strokes);
    expect(fake.syncQueue.has(ID)).toBe(false);
    expect(fake.conflicts.get(ID)).toMatchObject({ teamDelivered: true, forOwnScore: false });
    expect(res).toMatchObject({ abandoned: 0, errored: 0, rejected: 1 });
  });

  it.each(OTHER_TEAM)('refused by a delivered card on %s: the notice about a delivered card', async (_label, teams) => {
    teamsMock.mockImplementation(teams);
    seedScore(4, '2026-12-25T10:00:00.000Z', { userId: 'rival', enteredBy: 'u1' });
    rpcMock.mockResolvedValueOnce({ data: REFUSED_REPLY_FIXTURE, error: null });
    maybeSingleMock.mockResolvedValueOnce({ data: SERVER_ROW, error: null });
    maybeSingleMock.mockResolvedValueOnce({
      data: {
        submitted_at: '2026-12-25T09:59:00+00:00', withdrawn_at: null, team_number: 2,
        games: { status: 'active', game_mode: 'greensome_matchplay', mode_config: {} },
      },
      error: null,
    });
    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(fake.conflicts.get(ID)).toMatchObject({ locked: 'closed' });
    expect(fake.syncQueue.size).toBe(0);
  });

  // The card is opened again, and the hole is typed once more.
  it.each([
    ['a new stroke that is saved', { data: [{ was_applied: true, updated_at: '2026-12-25T10:01:00+00:00' }], error: null }, 0],
    ['a new stroke that is refused', { data: [LOCKED], error: null }, 1],
  ])('%s decides if the old notice stays', async (_label, reply, notices) => {
    await drain(LOCKED, () => ({ data: true, error: null }));
    expect(fake.conflicts.size).toBe(1);

    seedScore(6, LOCKED.client_updated_at.replace('.001+00:00', '.000Z'));
    rpcMock.mockImplementation(async (name) => (name === 'team_has_delivered' ? { data: true, error: null } : reply));
    const { drainQueue } = await import('./syncWorker');
    await drainQueue();
    expect(fake.syncQueue.size).toBe(0);
    expect(fake.conflicts.size).toBe(notices);
  });

  // The answer to the first try was lost: the server has the stroke, with the same stamp.
  it('a new stroke that was saved, though the answer was lost: the old notice goes', async () => {
    await drain(LOCKED, () => ({ data: true, error: null }));
    seedScore(6, '2026-12-25T10:05:00.000Z');
    rpcMock.mockResolvedValue({
      data: [{ ...LOCKED, strokes: 6, client_updated_at: '2026-12-25T10:05:00+00:00' }],
      error: null,
    });
    const { drainQueue } = await import('./syncWorker');
    await drainQueue();
    expect(fake.syncQueue.size).toBe(0);
    expect(fake.conflicts.size).toBe(0);
  });

  // A catch-up between the two would leave its notice deleted, unread.
  it('the look in the queue and the removal of the notice are one transaction', async () => {
    seedScore(6, '2026-12-25T10:05:00.000Z');
    rpcMock.mockResolvedValue({ data: [{ was_applied: true, updated_at: '2026-12-25T10:05:01+00:00' }], error: null });
    const { transaction, syncQueue, conflicts } = fake.localDb;
    const run = transaction.getMockImplementation()!;
    const seen: string[] = [];
    transaction.mockImplementationOnce((...args) => {
      const [looked, removed] = [syncQueue.get.mock.calls.length, conflicts.delete.mock.calls.length];
      return Promise.resolve(run(...args)).then((result) => {
        if (syncQueue.get.mock.calls.length > looked) seen.push('looked');
        if (conflicts.delete.mock.calls.length > removed) seen.push('removed');
        expect(args).toEqual(expect.arrayContaining(['rw', syncQueue, conflicts]));
        return result;
      });
    });
    const { drainQueue } = await import('./syncWorker');
    await drainQueue();
    expect(seen).toEqual(['looked', 'removed']);
    expect(conflicts.delete).toHaveBeenCalledTimes(1);
  });

  // The queue has read its list, but the catch-up took the hole out: nothing to send.
  it('a teammate\'s newer number came in while an earlier stroke was sent: the notice stays', async () => {
    const hole = (n: number, strokes: number) => {
      const id = `g1:u1:${n}`;
      const at = `2026-12-25T10:00:0${n}.000Z`;
      fake.scores.set(id, {
        id, gameId: 'g1', userId: 'u1', holeNumber: n, strokes, putts: null, enteredBy: 'u1', clientUpdatedAt: at, serverUpdatedAt: null,
      });
      fake.syncQueue.set(id, { id, scoreId: id, attemptCount: 0, lastError: null, createdAt: at });
    };
    hole(1, 4);
    hole(7, 5);
    const { mergeServerScore } = await import('./mergeServerScore');
    const theirs = '2026-12-25T10:30:00+00:00';
    rpcMock.mockImplementation(async (_name, args) => {
      if ((args as { p_hole_number: number }).p_hole_number === 7) {
        return { data: [{ ...LOCKED, strokes: 6, client_updated_at: theirs }], error: null };
      }
      await mergeServerScore(
        { gameId: 'g1', userId: 'u1', holeNumber: 7, strokes: 6, putts: null, enteredBy: 'mate', clientUpdatedAt: theirs, serverUpdatedAt: theirs },
        'u1',
      );
      return { data: [{ was_applied: true, updated_at: theirs }], error: null };
    });
    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(fake.scores.get('g1:u1:7')).toMatchObject({ strokes: 6, enteredBy: 'mate' });
    expect([...fake.conflicts.keys()]).toEqual(['g1:u1:7']);
  });

  it('a stroke on the teammate\'s row asks about that row', async () => {
    await drain(LOCKED, () => ({ data: true, error: null }), 'mate');

    expect(rpcMock).toHaveBeenCalledWith('team_has_delivered', { p_game_id: 'g1', p_player: 'mate', p_hole: 5 });
    expect(fake.syncQueue.has(ID)).toBe(false);
    expect(fake.conflicts.get(ID)).toMatchObject({ teamDelivered: true, forOwnScore: false });
  });

  // A global admin passes the lock, so a team that has delivered is not why.
  it('a newer number is a newer number, also when the team has delivered', async () => {
    await drain({ ...LOCKED, client_updated_at: '2026-12-25T10:00:09+00:00' }, () => ({ data: true, error: null }));

    expect(fake.syncQueue.has(ID)).toBe(false);
    expect(fake.conflicts.get(ID)).toMatchObject({ serverStrokes: 5 });
    expect(fake.conflicts.get(ID)).not.toHaveProperty('teamDelivered');
  });

  it('an answer without entered_by keeps the name on the phone', async () => {
    await drain({ ...LOCKED, entered_by: null }, () => ({ data: true, error: null }));

    expect(fake.scores.get(ID)).toMatchObject({ strokes: 5, enteredBy: 'u1' });
    expect(fake.syncQueue.has(ID)).toBe(false);
  });
});

// K11-1 (#3042): a phone whose clock runs more than 5 minutes fast corrects a
// hole that already has a score on the server. 0109 refuses the update, and the
// refusal is not permanent, so the item used to retry until real time caught up
// — and «Lever» stayed locked meanwhile.
describe('drainQueue — a phone clock more than 5 minutes fast (K11-1, #3042)', () => {
  const SERVER_NOW = Date.parse('2026-12-05T10:00:00.000Z');
  const SERVER_STAMP = '2026-12-05T09:58:00+00:00';
  const FAST_CLOCK = '2026-12-05T11:00:00.000Z';
  const RESTAMP = '2026-12-05T09:58:00.001Z';

  /** The server's rules for an update of an existing row: 0109's guard, then the write. */
  function serverUpdate(args: unknown) {
    const sent = args as { p_client_updated_at: string; p_strokes: number };
    if (Date.parse(sent.p_client_updated_at) > SERVER_NOW + 5 * 60_000) {
      return { data: null, error: { message: FUTURE_CLOCK_ERROR } };
    }
    return {
      data: [
        {
          was_applied: true,
          strokes: sent.p_strokes,
          client_updated_at: sent.p_client_updated_at.replace('Z', '+00:00'),
          updated_at: '2026-12-05T10:00:00.5+00:00',
        },
      ],
      error: null,
    };
  }

  afterEach(() => {
    rpcMock.mockReset();
    maybeSingleMock.mockReset();
  });

  it('the value reaches the server instead of waiting for real time', async () => {
    seedScore(4, FAST_CLOCK);
    rpcMock.mockImplementation(async (_name, args) => serverUpdate(args));
    maybeSingleMock.mockResolvedValue({ data: { client_updated_at: SERVER_STAMP }, error: null });

    const { drainQueue } = await import('./syncWorker');
    for (let drain = 0; drain < 10 && fake.syncQueue.has(ID); drain++) await drainQueue();

    await vi.waitFor(() => expect(fake.syncQueue.has(ID)).toBe(false));
    expect(rpcMock.mock.calls.at(-1)?.[1]).toMatchObject({ p_strokes: 4, p_client_updated_at: RESTAMP });
  });

  it('after one drain the row carries the server stamp + 1 ms, and a new run sends it', async () => {
    seedScore(4, FAST_CLOCK);
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: FUTURE_CLOCK_ERROR } });
    rpcMock.mockImplementationOnce(async (_name, args) => {
      await held;
      return serverUpdate(args);
    });
    maybeSingleMock.mockResolvedValueOnce({ data: { client_updated_at: SERVER_STAMP }, error: null });

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(fromMock).toHaveBeenCalledWith('scores');
    expect(eqMock.mock.calls).toEqual([
      ['game_id', 'g1'],
      ['user_id', 'u1'],
      ['hole_number', 5],
    ]);
    expect(fake.scores.get(ID)).toMatchObject({ strokes: 4, clientUpdatedAt: RESTAMP });
    expect(fake.syncQueue.get(ID)).toMatchObject({
      createdAt: RESTAMP,
      attemptCount: 1,
      lastError: FUTURE_CLOCK_ERROR,
    });
    await vi.waitFor(() => expect(rpcMock).toHaveBeenCalledTimes(2));
    release();
    await vi.waitFor(() => expect(fake.syncQueue.has(ID)).toBe(false));
  });

  it('applied: the row keeps the stamp the server stored, not the phone\'s', async () => {
    // 0251 stores now() for a first stroke stamped far ahead and answers
    // `was_applied = true` with that stamp.
    seedScore(4, FAST_CLOCK);
    rpcMock.mockResolvedValueOnce({
      data: [
        {
          was_applied: true,
          strokes: 4,
          client_updated_at: '2026-12-05T10:00:00.2+00:00',
          updated_at: '2026-12-05T10:00:00.2+00:00',
        },
      ],
      error: null,
    });

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(fake.scores.get(ID)).toMatchObject({
      clientUpdatedAt: '2026-12-05T10:00:00.2+00:00',
      serverUpdatedAt: '2026-12-05T10:00:00.2+00:00',
    });
    expect(fake.syncQueue.has(ID)).toBe(false);
  });

  it('a tap while the refusal was in the air: the restamp touches nothing (#1457)', async () => {
    seedScore(4, FAST_CLOCK);
    const NEWER = '2026-12-05T11:00:01.000Z';
    rpcMock.mockImplementationOnce(async () => {
      burstEditDuringFlight(6, NEWER);
      return { data: null, error: { message: FUTURE_CLOCK_ERROR } };
    });
    maybeSingleMock.mockResolvedValueOnce({ data: { client_updated_at: SERVER_STAMP }, error: null });

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(fake.scores.get(ID)).toMatchObject({ strokes: 6, clientUpdatedAt: NEWER });
    expect(fake.syncQueue.get(ID)).toMatchObject({ createdAt: NEWER, attemptCount: 0, lastError: null });
  });

  it('the restamp is bounded: a server row stamped ahead of the server clock gives a plain retry, no new run', async () => {
    // An admin write (0109 lets admins through) left the server row 59 minutes
    // ahead of the server clock, so the stamp + 1 ms is the row's own stamp and
    // 0109 refuses it again. Restamping once more would loop forever.
    seedScore(4, FAST_CLOCK);
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: FUTURE_CLOCK_ERROR } });
    maybeSingleMock.mockResolvedValueOnce({
      data: { client_updated_at: '2026-12-05T10:59:59.999+00:00' },
      error: null,
    });

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(fake.scores.get(ID)!.clientUpdatedAt).toBe(FAST_CLOCK);
    expect(fake.syncQueue.get(ID)).toMatchObject({
      createdAt: FAST_CLOCK,
      attemptCount: 1,
      lastError: FUTURE_CLOCK_ERROR,
    });
    expect(fake.syncQueue.get(ID)?.abandonedAt).toBeUndefined();
  });

  it('the server has no row: the item retries as before, untouched', async () => {
    seedScore(4, FAST_CLOCK);
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: FUTURE_CLOCK_ERROR } });
    maybeSingleMock.mockResolvedValueOnce({ data: null, error: null });

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(fake.scores.get(ID)!.clientUpdatedAt).toBe(FAST_CLOCK);
    expect(fake.syncQueue.get(ID)).toMatchObject({ createdAt: FAST_CLOCK, attemptCount: 1 });
    expect(fake.syncQueue.get(ID)?.abandonedAt).toBeUndefined();
  });

  it('applied without a stamp in the reply: the row keeps its own', async () => {
    seedScore(4, FAST_CLOCK);
    rpcMock.mockResolvedValueOnce({
      data: [{ was_applied: true, strokes: 4, updated_at: '2026-12-05T10:00:00.2+00:00' }],
      error: null,
    });

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(fake.scores.get(ID)).toMatchObject({
      clientUpdatedAt: FAST_CLOCK,
      serverUpdatedAt: '2026-12-05T10:00:00.2+00:00',
    });
  });

  it('the server row cannot be read: the item retries as before, untouched', async () => {
    seedScore(4, FAST_CLOCK);
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: FUTURE_CLOCK_ERROR } });
    maybeSingleMock.mockResolvedValueOnce({ data: null, error: { message: 'Failed to fetch' } });

    const { drainQueue } = await import('./syncWorker');
    await drainQueue();

    expect(fake.scores.get(ID)!.clientUpdatedAt).toBe(FAST_CLOCK);
    expect(fake.syncQueue.get(ID)).toMatchObject({
      createdAt: FAST_CLOCK,
      attemptCount: 1,
      lastError: FUTURE_CLOCK_ERROR,
    });
    expect(fake.syncQueue.get(ID)?.abandonedAt).toBeUndefined();
  });
});

// K11-3 (#3042): «Lever scorekort» on the web stops waiting on a refusal for a
// card it leaves open once a drain has finished after the page mounted. The
// signal is set when a pass has run, never by the early replies (a drain
// already running, the owner-switch block): those prove nothing was tried.
describe('getLastDrainAt (K11-3, #3042)', () => {
  it('is null until a drain has run, then the time it finished', async () => {
    const { drainQueue, getLastDrainAt } = await import('./syncWorker');
    expect(getLastDrainAt()).toBeNull();

    const before = Date.now();
    await drainQueue();

    expect(getLastDrainAt()).toBeGreaterThanOrEqual(before);
  });

  it('is not set while the owner-switch block holds the queue', async () => {
    seedScore(4, '2026-12-05T10:00:00.000Z');
    const block = await import('./ownerWipeBlock');
    block.setOwnerWipeBlocked(true);
    const { drainQueue, getLastDrainAt } = await import('./syncWorker');

    await drainQueue();

    expect(getLastDrainAt()).toBeNull();
    block.setOwnerWipeBlocked(false);
  });

  it('is not set by a call that lands while a drain is running', async () => {
    seedScore(4, '2026-12-05T10:00:00.000Z');
    const { drainQueue, getLastDrainAt } = await import('./syncWorker');
    let seenInside: number | null | undefined;
    rpcMock.mockImplementationOnce(async () => {
      await drainQueue();
      seenInside = getLastDrainAt();
      return { data: [{ was_applied: true, updated_at: '2026-12-05T10:00:01.000Z' }], error: null };
    });

    await drainQueue();

    expect(seenInside).toBeNull();
    expect(getLastDrainAt()).not.toBeNull();
  });
});
