import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeDb } from './testing/fakeDb';
import { REFUSED_REPLY_FIXTURE } from './testing/refusedReplyFixture';
import { REFUSED_WRITE_ERROR } from './classifyError';

// A number typed on this phone that is not on the card is never lost in silence:
// the notice has the player, the hole, the typed number and the card's number.
const fake = createFakeDb();
vi.mock('./db', () => ({ localDb: fake.localDb, scoreKey: fake.scoreKey, teeShotKey: fake.teeShotKey }));

const rpc = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const read = vi.fn<(table: string) => Promise<unknown>>();
const session = vi.fn<() => Promise<unknown>>();
vi.mock('@/lib/supabase/client', () => ({
  getBrowserClient: () => ({
    rpc,
    from: (table: string) => {
      const chain = { select: () => chain, eq: () => chain, maybeSingle: () => read(table) };
      return chain;
    },
    auth: { getSession: session },
  }),
}));

const KARI = 'g1:kari:5';
const TYPED = '2026-12-26T10:00:00.000Z';
const CARD = {
  strokes: 4 as number | null, putts: null as number | null, entered_by: 'kari',
  client_updated_at: '2026-12-26T09:00:00+00:00', updated_at: '2026-12-26T09:00:01+00:00',
};
const DELIVERED = { submitted_at: '2026-12-26T09:30:00+00:00', withdrawn_at: null as string | null, team_number: null, games: { status: 'active', game_mode: 'stableford', mode_config: {} } };

/** «me» keeps score for Kari. */
function typed(strokes: number | null, putts: number | null = null, userId = 'kari') {
  const id = `g1:${userId}:5`;
  fake.scores.set(id, { id, gameId: 'g1', userId, holeNumber: 5, strokes, putts, enteredBy: 'me', clientUpdatedAt: TYPED, serverUpdatedAt: null, typedHere: true });
  fake.syncQueue.set(id, { id, scoreId: id, attemptCount: 0, lastError: null, createdAt: TYPED });
}

async function refusedWith(card: typeof CARD | null, lock: unknown = DELIVERED) {
  rpc.mockResolvedValue({ data: REFUSED_REPLY_FIXTURE, error: null });
  read.mockImplementation(async (table) => ({ data: table === 'scores' ? card : lock, error: null }));
  return (await import('./syncWorker')).drainQueue();
}

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  fake.reset();
  session.mockResolvedValue({ data: { session: { user: { id: 'me' } } }, error: null });
});

describe('a stroke the locked card refused', () => {
  it('the notice has the player, the hole, the typed number and the card\'s number', async () => {
    typed(6);
    await refusedWith(CARD);

    expect([...fake.conflicts.values()]).toEqual([
      expect.objectContaining({ id: KARI, gameId: 'g1', userId: 'kari', holeNumber: 5, localStrokes: 6, serverStrokes: 4, forOwnScore: false, locked: 'closed' }),
    ]);
    expect(fake.syncQueue.size).toBe(0);
    expect(fake.scores.get(KARI)!.strokes).toBe(4);
  });

  it('the card has nothing on the hole', async () => {
    typed(6);
    await refusedWith(null);
    expect(fake.conflicts.get(KARI)).toMatchObject({ localStrokes: 6, serverStrokes: null, locked: 'closed' });
    expect(fake.scores.has(KARI)).toBe(false);
    expect(fake.syncQueue.size).toBe(0);
  });

  it('a withdrawn player: the notice knows it', async () => {
    typed(6);
    await refusedWith(CARD, { ...DELIVERED, submitted_at: null, withdrawn_at: '2026-12-26T09:30:00+00:00' });
    expect(fake.conflicts.get(KARI)).toMatchObject({ locked: 'withdrawn' });
  });

  it('the reader\'s own card', async () => {
    typed(6, null, 'me');
    await refusedWith(CARD);
    expect(fake.conflicts.get('g1:me:5')).toMatchObject({ forOwnScore: true, locked: 'closed' });
  });

  it('the card already has the same number: nothing is lost, so no notice', async () => {
    typed(4);
    await refusedWith(CARD);
    expect(fake.conflicts.size).toBe(0);
    expect(fake.syncQueue.size).toBe(0);
  });

  it('only the putts differ: the quarantine tells, as before', async () => {
    typed(4, 3);
    await refusedWith(CARD);
    expect(fake.conflicts.size).toBe(0);
    expect(fake.syncQueue.get(KARI)).toMatchObject({ lastError: REFUSED_WRITE_ERROR, abandonedAt: expect.any(String) });
  });

  it('the card is corrected afterwards: the notice follows, and goes when the number is right', async () => {
    typed(6);
    await refusedWith(CARD);
    const { mergeServerScore } = await import('./mergeServerScore');
    const corrected = (strokes: number, at: string) =>
      mergeServerScore({ gameId: 'g1', userId: 'kari', holeNumber: 5, strokes, putts: null, enteredBy: 'org', clientUpdatedAt: at, serverUpdatedAt: at }, 'me');

    await corrected(5, '2026-12-26T11:00:00+00:00');
    expect(fake.conflicts.get(KARI)).toMatchObject({ localStrokes: 6, serverStrokes: 5, locked: 'closed' });
    await corrected(6, '2026-12-26T12:00:00+00:00');
    expect(fake.conflicts.size).toBe(0);
  });
});

describe('«Logg ut» while the player has not seen the notice', () => {
  const logOut = async () => (await import('./localDataCleanup')).prepareLogoutBrowser();

  it.each([
    ['the drain on the way out finds the locked card', async () => typed(6)],
    ['the notice is there from before', async () => { typed(6); await refusedWith(CARD); }],
  ])('%s: the phone keeps everything', async (_label, given) => {
    await given();
    rpc.mockResolvedValue({ data: REFUSED_REPLY_FIXTURE, error: null });
    read.mockImplementation(async (table) => ({ data: table === 'scores' ? CARD : DELIVERED, error: null }));

    expect(await logOut()).toBe('kept');
    expect(fake.syncQueue.size).toBe(0);
    expect(fake.conflicts.get(KARI)).toMatchObject({ localStrokes: 6 });
  });
});

it('the question before a logout or a deletion counts an unread notice, also with an empty queue', async () => {
  typed(6);
  await refusedWith(CARD);
  expect(fake.syncQueue.size).toBe(0);
  expect(await (await import('./localDataCleanup')).unsentAfterDrainBrowser()).toBe(1);
});

describe('«Logg ut» when another phone has a newer number', () => {
  beforeEach(() => vi.useFakeTimers({ now: Date.parse('2026-12-26T12:00:00.000Z'), toFake: ['Date'] }));
  afterEach(() => vi.useRealTimers());

  it('the drain on the way out makes the notice: the phone keeps it', async () => {
    typed(6);
    rpc.mockResolvedValue({ data: [{ was_applied: false, ...CARD, client_updated_at: '2026-12-26T11:00:00+00:00' }], error: null });
    expect(await (await import('./localDataCleanup')).prepareLogoutBrowser()).toBe('kept');
    expect(fake.syncQueue.size).toBe(0);
    expect(fake.conflicts.get(KARI)).toMatchObject({ localStrokes: 6, serverStrokes: 4 });
  });
});

describe('a number typed after the notice', () => {
  const merged = async (strokes: number) => {
    const at = '2026-12-26T11:00:00+00:00';
    return (await import('./mergeServerScore')).mergeServerScore(
      { gameId: 'g1', userId: 'kari', holeNumber: 5, strokes, putts: null, enteredBy: 'kari', clientUpdatedAt: at, serverUpdatedAt: at }, 'me');
  };

  // The notice says «du førte 6. Kortet har 4.»; the player types 4 themselves, without network.
  it.each([[6], [8]])('another phone saves %i: the notice has the last typed number', async (strokes) => {
    typed(6);
    await refusedWith(CARD);
    typed(4);
    await merged(strokes);
    expect(fake.conflicts.get(KARI)).toMatchObject({ localStrokes: 4, serverStrokes: strokes });
  });

  it('a merge brings the number typed since: the old notice is over', async () => {
    typed(6);
    await refusedWith(CARD);
    typed(5);
    await merged(5);
    expect(fake.syncQueue.size).toBe(0);
    expect(fake.conflicts.size).toBe(0);
  });

  // The drain has listed hole 4 and hole 5. While hole 4 is in the air, a merge puts
  // the mate's number on hole 5 and takes it out of the queue.
  it.each([
    ['the server has the same number, newer', { was_applied: false, ...CARD, client_updated_at: '2026-12-26T12:00:00+00:00' }, CARD],
    ['the card is locked and corrected', REFUSED_REPLY_FIXTURE[0], { ...CARD, strokes: 5 }],
  ])('a merge replaces a hole the drain has not come to, and %s: the notice stands', async (_label, reply, card) => {
    const FIRST = 'g1:kari:4';
    fake.scores.set(FIRST, { id: FIRST, gameId: 'g1', userId: 'kari', holeNumber: 4, strokes: 3, putts: null, enteredBy: 'me', clientUpdatedAt: TYPED, serverUpdatedAt: null });
    fake.syncQueue.set(FIRST, { id: FIRST, scoreId: FIRST, attemptCount: 0, lastError: null, createdAt: TYPED });
    typed(6);
    read.mockImplementation(async (table) => ({ data: table === 'scores' ? card : DELIVERED, error: null }));
    rpc.mockImplementationOnce(async () => {
      await merged(4);
      return { data: [{ was_applied: true, ...CARD, strokes: 3, client_updated_at: TYPED }], error: null };
    });
    rpc.mockResolvedValue({ data: [reply], error: null });

    await (await import('./syncWorker')).drainQueue();
    expect(fake.conflicts.get(KARI)).toMatchObject({ localStrokes: 6, serverStrokes: 4 });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('the locked card already has the number typed since: the old notice is over', async () => {
    typed(6);
    await refusedWith(CARD);
    typed(5);
    await refusedWith({ ...CARD, strokes: 5 });
    expect(fake.syncQueue.size).toBe(0);
    expect(fake.conflicts.size).toBe(0);
  });

  // An old quarantined item without a stroke; the hole is typed while the drain reads.
  it('a hole typed between the drain\'s two reads keeps its place in the queue', async () => {
    typed(5);
    const [row, item] = [fake.scores.get(KARI)!, fake.syncQueue.get(KARI)!];
    fake.scores.clear();
    fake.localDb.syncQueue.get.mockImplementationOnce(async () => {
      fake.scores.set(KARI, row);
      return item;
    });
    rpc.mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } });
    await (await import('./syncWorker')).drainQueue();
    expect(fake.syncQueue.has(KARI)).toBe(true);
  });

  it('the server already has the typed number: the old notice is over', async () => {
    typed(6);
    await refusedWith(CARD);
    typed(5);
    rpc.mockResolvedValue({ data: [{ was_applied: false, ...CARD, strokes: 5, client_updated_at: '2026-12-26T11:00:00+00:00' }], error: null });
    await (await import('./syncWorker')).drainQueue();
    expect(fake.scores.get(KARI)!.strokes).toBe(5);
    expect(fake.conflicts.size).toBe(0);
  });
});

describe('a notice is only about a number typed on this phone', () => {
  const MINE = 'g1:me:5';
  const merge = async (strokes: number, minute: number, enteredBy = 'me', reader: string | null = 'me', userId = 'me') => {
    const at = `2026-12-26T11:0${minute}:00+00:00`;
    return (await import('./mergeServerScore')).mergeServerScore(
      { gameId: 'g1', userId, holeNumber: 5, strokes, putts: null, enteredBy, clientUpdatedAt: at, serverUpdatedAt: at }, reader);
  };
  const drain = async () => (await import('./syncWorker')).drainQueue();

  // The scoring link and the player's other phone both save the player as the one who entered it.
  it('the scoring link saves 4 and then 5 in the player\'s name: no notice', async () => {
    await merge(4, 1);
    await merge(5, 2);
    expect(fake.scores.get(MINE)!.strokes).toBe(5);
    expect(fake.conflicts.size).toBe(0);
  });

  it('the player\'s own saved number is corrected by another phone: the notice', async () => {
    typed(4, null, 'me');
    rpc.mockResolvedValue({ data: [{ was_applied: true, ...CARD, client_updated_at: TYPED }], error: null });
    await drain();
    await merge(5, 1, 'ola');
    expect(fake.conflicts.get(MINE)).toMatchObject({ localStrokes: 4, serverStrokes: 5, forOwnScore: true });
  });

  // The mark follows the number: the same number from another phone is still the one typed here.
  it.each([
    ['the mate types the same number, then corrects it', async () => { await merge(4, 1, 'ola'); await merge(5, 2, 'ola'); }, 4],
    ['the scoring link does it in the player\'s name', async () => { await merge(4, 1); await merge(5, 2); }, 4],
    ['the drain gets the same number back with a newer stamp', async () => {
      typed(4, null, 'me');
      rpc.mockResolvedValue({ data: [{ was_applied: false, ...CARD, client_updated_at: '2026-12-26T11:01:00+00:00' }], error: null });
      await drain();
      await merge(5, 2, 'ola');
    }, 4],
    ['the card gets the typed number after a notice, then another', async () => {
      typed(6, null, 'me');
      await merge(4, 1, 'ola');
      await merge(6, 2, 'ola');
      expect(fake.conflicts.size).toBe(0);
      await merge(5, 3, 'ola');
    }, 6],
    ['the locked card has the typed number, then the organiser corrects it', async () => {
      typed(4, null, 'me');
      await refusedWith(CARD);
      await merge(5, 2, 'org');
    }, 4],
  ])('%s: the notice', async (_label, replace, localStrokes) => {
    typed(4, null, 'me');
    rpc.mockResolvedValue({ data: [{ was_applied: true, ...CARD, client_updated_at: TYPED }], error: null });
    await drain();
    await replace();
    expect(fake.conflicts.get(MINE)).toMatchObject({ localStrokes, serverStrokes: 5 });
  });

  it('the team lock refused a hole the server has nothing on, and the notice is removed: nobody cleared the hole', async () => {
    typed(6);
    rpc.mockImplementation(async (name) => name === 'team_has_delivered'
      ? { data: false, error: null }
      : { data: [{ was_applied: false, ...CARD, strokes: null, entered_by: 'me', client_updated_at: '2026-12-26T10:00:00.001+00:00' }], error: null });
    await drain();
    expect(fake.conflicts.get(KARI)).toMatchObject({ localStrokes: 6, serverStrokes: null });
    fake.conflicts.clear();
    await merge(4, 1, 'ola', 'me', 'kari');
    expect(fake.conflicts.size).toBe(0);
  });

  it.each([
    ['the drain', async () => {
      rpc.mockResolvedValue({ data: [{ was_applied: false, ...CARD, client_updated_at: '2026-12-26T11:00:00+00:00' }], error: null });
      await drain();
    }],
    ['a merge', async () => { await merge(4, 1, 'kari', null, 'kari'); }],
  ])('the login could not be renewed, and %s replaces a number kept for a mate: the notice', async (_label, replace) => {
    session.mockResolvedValue({ data: { session: null }, error: null });
    typed(6);
    await replace();
    expect(fake.scores.get(KARI)!.strokes).toBe(4);
    expect(fake.conflicts.get(KARI)).toMatchObject({ localStrokes: 6, serverStrokes: 4, forOwnScore: false });
  });

  describe('only putts are entered while the notice is unread', () => {
    beforeEach(async () => {
      typed(6);
      await merge(4, 1, 'kari', 'me', 'kari');
      const { writeScore } = await import('./writeScore');
      await writeScore({ gameId: 'g1', userId: 'kari', holeNumber: 5, putts: 2, enteredBy: 'me' });
    });

    it('they are saved: the notice stands', async () => {
      rpc.mockResolvedValue({ data: [{ was_applied: true, ...CARD, putts: 2, client_updated_at: TYPED }], error: null });
      await drain();
      expect(fake.syncQueue.size).toBe(0);
      expect(fake.conflicts.get(KARI)).toMatchObject({ localStrokes: 6, serverStrokes: 4 });
    });

    it.each([
      ['another phone has a newer number', async () => { rpc.mockResolvedValue({ data: [{ was_applied: false, ...CARD, strokes: 5, client_updated_at: '2099-01-01T00:00:00+00:00' }], error: null }); await drain(); }],
      ['the card is locked with another number', async () => { await refusedWith({ ...CARD, strokes: 5 }); }],
    ])('%s: the notice still has the typed number', async (_label, replace) => {
      await replace();
      expect(fake.conflicts.get(KARI)).toMatchObject({ localStrokes: 6, serverStrokes: 5 });
    });
  });
});

describe('the server answers with the same instant', () => {
  const answer = (strokes: number) =>
    rpc.mockResolvedValue({ data: [{ was_applied: false, ...CARD, strokes, client_updated_at: '2026-12-26T10:00:00+00:00' }], error: null });

  it('another number: the phone takes it, and the notice has both', async () => {
    typed(4);
    answer(6);
    await (await import('./syncWorker')).drainQueue();
    expect(fake.scores.get(KARI)!.strokes).toBe(6);
    expect(fake.conflicts.get(KARI)).toMatchObject({ localStrokes: 4, serverStrokes: 6 });
    expect(fake.conflicts.get(KARI)).not.toHaveProperty('locked');
    expect(fake.syncQueue.size).toBe(0);
  });

  it('the same number is the phone\'s own stroke: no notice', async () => {
    typed(4);
    answer(4);
    await (await import('./syncWorker')).drainQueue();
    expect(fake.conflicts.size).toBe(0);
    expect(fake.syncQueue.size).toBe(0);
  });
});

describe('the player removes a notice about strokes that never came through', () => {
  const quarantine = (lastError: string) =>
    fake.syncQueue.set(KARI, { ...fake.syncQueue.get(KARI)!, attemptCount: 5, lastError, abandonedAt: TYPED });
  const CHECK = 'violates check constraint "scores_strokes_check"';
  const discard = async () => (await import('./syncWorker')).discardUnsent([...fake.syncQueue.values()]);

  it.each([
    ['the server has a number', CARD, 4],
    ['the server has none', null, undefined],
  ])('%s: the hole takes it, and nothing waits when they log out', async (_label, card, strokes) => {
    typed(6);
    quarantine(CHECK);
    read.mockResolvedValue({ data: card, error: null });

    expect(await discard()).toBe(true);
    expect(fake.scores.get(KARI)?.strokes).toBe(strokes);
    expect(fake.syncQueue.size).toBe(0);
  });

  it.each([
    ['no network', async () => { throw new TypeError('Failed to fetch'); }, 'me'],
    ['no session', async () => ({ data: null, error: null }), null],
  ])('%s: the stroke and the notice stay', async (_label, answer, userId) => {
    typed(6);
    quarantine(CHECK);
    read.mockImplementation(answer);
    session.mockResolvedValue({ data: { session: userId && { user: { id: userId } } }, error: null });

    expect(await discard()).toBe(false);
    expect(fake.scores.get(KARI)!.strokes).toBe(6);
    expect(fake.syncQueue.get(KARI)).toMatchObject({ abandonedAt: TYPED });
  });

  it('the hole was typed again meanwhile: the new stroke stays in the queue', async () => {
    typed(6);
    quarantine(CHECK);
    read.mockImplementation(async () => {
      typed(5);
      return { data: CARD, error: null };
    });
    await discard();
    expect(fake.scores.get(KARI)!.strokes).toBe(5);
    expect(fake.syncQueue.has(KARI)).toBe(true);
  });

  describe('a tee shot', () => {
    const TEE = 'g1:1:7';
    const SHOT = { tee_shot_by: 'kari' as string | null, entered_by: 'kari', client_updated_at: CARD.client_updated_at, updated_at: CARD.updated_at };
    const tapped = (teeShotBy: string, abandonedAt: string | null) => {
      fake.teeShots.set(TEE, { id: TEE, gameId: 'g1', teamNumber: 1, holeNumber: 7, teeShotBy, enteredBy: 'me', clientUpdatedAt: TYPED, serverUpdatedAt: null });
      fake.teeShotQueue.set(TEE, { id: TEE, teeShotId: TEE, attemptCount: 5, lastError: CHECK, createdAt: TYPED, abandonedAt });
    };
    const discardShot = async () => (await import('./syncWorker')).discardUnsent([...fake.teeShotQueue.values()]);

    it.each([
      ['the server has a choice', SHOT, 'kari'],
      ['the server has none', null, undefined],
    ])('%s: the hole takes it', async (_label, row, teeShotBy) => {
      tapped('me', TYPED);
      read.mockResolvedValue({ data: row, error: null });
      expect(await discardShot()).toBe(true);
      expect(fake.teeShots.get(TEE)?.teeShotBy).toBe(teeShotBy);
      expect(fake.teeShotQueue.size).toBe(0);
    });

    it('no network, or chosen again meanwhile: the choice stays in the queue', async () => {
      tapped('me', TYPED);
      read.mockResolvedValueOnce({ data: null, error: { message: 'Failed to fetch' } });
      expect(await discardShot()).toBe(false);
      expect(fake.teeShots.get(TEE)!.teeShotBy).toBe('me');
      expect(fake.teeShotQueue.size).toBe(1);

      read.mockImplementationOnce(async () => {
        tapped('ola', null);
        return { data: SHOT, error: null };
      });
      await discardShot();
      expect(fake.teeShots.get(TEE)!.teeShotBy).toBe('ola');
      expect(fake.teeShotQueue.size).toBe(1);
    });
  });

  it('a refusal that is already settled goes without asking the server', async () => {
    typed(4);
    quarantine(REFUSED_WRITE_ERROR);
    expect(await discard()).toBe(true);
    expect(fake.syncQueue.size).toBe(0);
    expect(read).not.toHaveBeenCalled();
  });
});
