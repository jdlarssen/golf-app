// native/app/src/data/unrenewedSignIn.test.ts
// #3044: datalaget mens innloggingen på telefonen ikke er fornyet. Klienten er
// ekte, og bare `fetch` er byttet: innloggingsserveren svarer 503, og databasen er
// oppe. Reglene: ingen kall går uten spillerens innlogging, ingen slag gis opp,
// ingen runde leses som borte, og ingen tom liste erstatter den lagrede.
/* eslint-disable @typescript-eslint/no-require-imports -- modulene hentes per test, etter jest.resetModules() (se harness.ts) */
import {
  serveBackend,
  signInFor,
  storeSignIn,
  useFreshModules,
  useHangingNetwork,
  type RenewalReply,
} from '../test/harness';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest'),
);
jest.mock('expo-network', () => ({ getNetworkStateAsync: async () => ({ isConnected: true }) }));

const ME = 'kari';
const GAME = 'game-1';
const NOW = '2026-12-27T10:00:00.000Z';

const GAME_ROW = {
  id: GAME,
  name: 'Søndagsrunden',
  status: 'active',
  game_mode: 'stableford',
  mode_config: {},
  course_id: 'course-1',
  hole_from: 1,
  hole_to: 18,
  hcp_allowance_pct: 100,
  side_disabled_categories: [],
  courses: { name: 'Banen', course_holes: [] },
  created_at: NOW,
};

/** Databasens svar på et kall med spillerens innlogging. */
function asPlayer(url: string, init: RequestInit): unknown {
  if (url.includes('/rpc/')) {
    const args = JSON.parse(String(init.body)) as Record<string, unknown>;
    return [
      {
        tee_starter: args.p_tee_starter,
        tee_shot_by: args.p_tee_shot_by,
        strokes: args.p_strokes,
        putts: null,
        entered_by: ME,
        client_updated_at: args.p_client_updated_at,
        updated_at: NOW,
        was_applied: true,
      },
    ];
  }
  if (url.includes('/games?')) return [GAME_ROW];
  if (url.includes('games.status')) return [{ game_id: GAME, games: GAME_ROW }];
  return [];
}

describe('innloggingen er ikke fornyet (#3044)', () => {
  useFreshModules();
  const network = useHangingNetwork();
  let reply: RenewalReply;
  let backend: ReturnType<typeof serveBackend>;

  beforeEach(async () => {
    jest.useFakeTimers({ now: new Date(NOW) });
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    reply = 'down';
    backend = serveBackend(network.fetch(), () => reply, asPlayer);
    await storeSignIn(signInFor(ME, -60));
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  /** Flytter klokka et sekund av gangen til svaret er her. */
  async function settle<T>(work: Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: Error }> {
    let done: { ok: true; value: T } | { ok: false; error: Error } | null = null;
    void work.then(
      (value) => (done = { ok: true, value }),
      (error: Error) => (done = { ok: false, error }),
    );
    for (let s = 0; s < 300 && !done; s += 1) await jest.advanceTimersByTimeAsync(1000);
    return done!;
  }

  /** Venter til fornyelsen har feilet. Biblioteket svarer da «ikke fornyet» i 60 sekunder. */
  async function renewalFails(): Promise<void> {
    const { currentDeviceUserId } = require('../supabase') as typeof import('../supabase');
    expect(await settle(currentDeviceUserId())).toEqual({ ok: true, value: null });
  }

  /** Innloggingsserveren svarer igjen, og klokka går forbi de 60 sekundene. */
  async function renewed(): Promise<void> {
    reply = 'renews';
    await jest.advanceTimersByTimeAsync(61_000);
  }

  // ── Køen ────────────────────────────────────────────────────────────────────

  const db = () => require('./db') as typeof import('./db');
  const drain = () => settle((require('./syncWorker') as typeof import('./syncWorker')).drainQueue('test'));

  const QUEUES = {
    slag: async () => {
      const { writeScore } = require('./writeScore') as typeof import('./writeScore');
      await writeScore({ gameId: GAME, userId: ME, holeNumber: 1, strokes: 4, enteredBy: ME });
    },
    utslag: async () => {
      const { writeTeeShot } = require('./writeTeeShot') as typeof import('./writeTeeShot');
      await writeTeeShot({ gameId: GAME, teamNumber: 1, holeNumber: 1, teeShotBy: ME, enteredBy: ME });
    },
    utslagsvalg: async () => {
      const { writeTeeStarter } = require('./writeTeeStarter') as typeof import('./writeTeeStarter');
      await writeTeeStarter({ gameId: GAME, teamNumber: 1, teeStarterId: ME });
    },
  };

  /** Alt som venter på å bli sendt, og om noe av det er gitt opp. */
  async function waiting(): Promise<{ count: number; givenUp: number }> {
    const base = await db().getDb();
    const queued = [...(await db().listQueue(base)), ...(await db().listTeeShotQueue(base))];
    const starters = await db().listPendingTeeStarters(base);
    return { count: queued.length + starters.length, givenUp: queued.filter((item) => item.abandonedAt).length };
  }

  it.each<[string, Array<keyof typeof QUEUES>]>([
    ['et slag', ['slag']],
    ['et utslag', ['utslag']],
    ['et utslagsvalg', ['utslagsvalg']],
    ['alle tre', ['slag', 'utslag', 'utslagsvalg']],
  ])('%s venter gjennom seks tømminger, og sendes når innloggingen er fornyet', async (_name, queues) => {
    for (const queue of queues) await QUEUES[queue]();
    for (let n = 0; n < 6; n += 1) {
      await drain();
      await jest.advanceTimersByTimeAsync(30_000);
    }
    expect(backend.databaseCalls()).toEqual([]);
    expect(await waiting()).toEqual({ count: queues.length, givenUp: 0 });

    await renewed();
    await drain();
    expect(backend.databaseCalls()).toHaveLength(queues.length);
    expect(await waiting()).toEqual({ count: 0, givenUp: 0 });
  });

  it('avviser serveren innloggingen, ligger slaget der til samme spiller har logget inn igjen', async () => {
    reply = 'rejects';
    await QUEUES.slag();
    await drain();
    expect(backend.databaseCalls()).toEqual([]);
    expect(await waiting()).toEqual({ count: 1, givenUp: 0 });

    reply = 'renews';
    const { supabase } = require('../supabase') as typeof import('../supabase');
    await settle(supabase.auth.verifyOtp({ email: `${ME}@example.com`, token: '12345678', type: 'email' }));
    await drain();
    expect(await waiting()).toEqual({ count: 0, givenUp: 0 });
  });

  // ── Det som er lagret ───────────────────────────────────────────────────────

  // Biblioteket prøver en lesing på nytt etter 1, 2 og 4 sekunder. Begynner lesingen
  // 55 sekunder etter bruddet, kommer siste forsøk etter at innloggingen er fornyet.
  const RENEWED_MEANWHILE = [
    ['og er ikke fornyet før lesingen er ferdig', 50, false],
    ['og er fornyet før siste forsøk', 55, true],
  ] as const;

  const bundles = () => require('./gameBundle') as typeof import('./gameBundle');
  const home = () => require('./homeList') as typeof import('./homeList');

  it('runden: en nettfeil, aldri «borte», og kopien på telefonen kan leses', async () => {
    reply = 'renews';
    const first = await settle(bundles().refreshGameBundle(GAME));
    expect(first).toMatchObject({ ok: true });
    await storeSignIn(signInFor(ME, -60));
    reply = 'down';
    backend.databaseCalls().length = 0;

    const { GameNotFoundError } = require('./gameNotFound') as typeof import('./gameNotFound');
    const { isNetworkFailureMessage } = require('./timedFetch') as typeof import('./timedFetch');
    const second = await settle(bundles().refreshGameBundle(GAME));
    if (second.ok) throw new Error('runden ble hentet uten innlogging');
    expect(second.error).not.toBeInstanceOf(GameNotFoundError);
    expect(isNetworkFailureMessage(second.error.message)).toBe(true);
    expect(backend.databaseCalls()).toEqual([]);
    expect(await bundles().loadGameBundle(GAME)).toMatchObject({ game: { id: GAME } });
  });

  it.each(RENEWED_MEANWHILE)('runden, innloggingen mangler %s', async (_name, startAfterS, fetched) => {
    await renewalFails();
    reply = 'renews';
    await jest.advanceTimersByTimeAsync(startAfterS * 1000);
    const result = await settle(bundles().refreshGameBundle(GAME));
    const { GameNotFoundError } = require('./gameNotFound') as typeof import('./gameNotFound');
    if (!result.ok) expect(result.error).not.toBeInstanceOf(GameNotFoundError);
    expect(result.ok).toBe(fetched);
  });

  it('null rader med spillerens innlogging er fortsatt «borte»', async () => {
    reply = 'renews';
    serveBackend(network.fetch(), () => reply);
    const { GameNotFoundError } = require('./gameNotFound') as typeof import('./gameNotFound');
    const result = await settle(bundles().refreshGameBundle(GAME));
    expect(result).toMatchObject({ ok: false, error: expect.any(GameNotFoundError) });
  });

  it.each(RENEWED_MEANWHILE)('Hjem, innloggingen mangler %s', async (_name, startAfterS, fetched) => {
    const stored = { version: home().HOME_PAYLOAD_VERSION, cards: [], lastRound: null, fetchedAt: 'sist' };
    await db().withTxn((txn) =>
      db().putCacheEntry(txn, { key: home().HOME_CACHE_KEY, payload: JSON.stringify(stored), fetchedAt: 'sist' }),
    );
    await renewalFails();
    reply = 'renews';
    await jest.advanceTimersByTimeAsync(startAfterS * 1000);
    const result = await settle(home().refreshHomeCards(ME));
    expect(result.ok).toBe(fetched);
    const kept = await home().loadHomeCards();
    if (result.ok) {
      expect(result.value.cards.map((card) => card.gameId)).toEqual([GAME]);
      expect(kept).toEqual(result.value);
    } else {
      expect(kept).toEqual(stored);
    }
  });

  const seeds = () => require('./seedScores') as typeof import('./seedScores');
  const choices = () => require('./choices') as typeof import('./choices');
  const history = () => require('./roundHistory') as typeof import('./roundHistory');
  const winners = () => require('./sideWinners') as typeof import('./sideWinners');

  it.each<[string, () => Promise<unknown>]>([
    ['seedGameScores', () => seeds().seedGameScores(GAME)],
    ['seedGameTeeShots', () => seeds().seedGameTeeShots(GAME)],
    ['fetchWolfChoices', () => choices().fetchWolfChoices(GAME)],
    ['fetchBingoBangoBongoHoles', () => choices().fetchBingoBangoBongoHoles(GAME)],
    ['fetchRoundHistory', () => history().fetchRoundHistory(ME)],
    ['fetchSideWinners', () => winners().fetchSideWinners(GAME)],
  ])('%s er en feil, aldri et tomt svar', async (_name, read) => {
    expect(await settle(read())).toMatchObject({ ok: false });
    expect(backend.databaseCalls()).toEqual([]);
  });

  it('kvitteringen er ikke lastet, og en avsluttet runde får ikke merket «komplett»', async () => {
    const { fetchGameReceipt } = require('./gameReceipt') as typeof import('./gameReceipt');
    expect(await settle(fetchGameReceipt(GAME))).toEqual({ ok: true, value: { ok: false, reason: 'load_failed' } });

    const { refreshFinishedRound } = require('./homeHero') as typeof import('./homeHero');
    await settle(refreshFinishedRound(GAME));
    const base = await db().getDb();
    expect(await base.getAllAsync('SELECT key FROM cache_entries')).toEqual([]);
  });

  it.each<[string, () => Promise<unknown>, unknown]>([
    ['profilen', () => (require('./profileGate') as typeof import('./profileGate')).profileStepFor(ME), null],
    ['vilkårene', () => (require('./termsGate') as typeof import('./termsGate')).termsStepFor(ME), false],
    ['AI-spørsmålet', () => (require('./aiConsentGate') as typeof import('./aiConsentGate')).aiConsentStepFor(ME), false],
  ])('porten for %s slipper spilleren inn innen 5 sekunder', async (_name, step, letIn) => {
    let answer: unknown = 'venter';
    void step().then((value) => (answer = value));
    await jest.advanceTimersByTimeAsync(5_000);
    expect(answer).toBe(letIn);
  });
});
