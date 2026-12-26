// K11-2a (#3042): køsperren foran handlingene som låser kort. Regelen for hva som
// teller, er låst i `lib/sync/queueScope.test.ts`; her låses hookens egen
// oppførsel: sperret til køen er lest, tøm og les ved fokus, snevring til én kamp
// eller én spiller, og den siste lesingen rett før kallet.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikker henter modulen med require */
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { REFUSED_WRITE_ERROR } from '../../../../lib/sync/classifyError';
import { listQueue } from '../data/db';
import { drainQueue } from '../data/syncWorker';
import { markDrained, mockQueueState, queuedStroke, resetQueue } from '../test/queueGateMock';
import { isQueueBlocked, useQueueGate } from './useQueueGate';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('../data/db', () => require('../test/queueGateMock').queueDbMock());
jest.mock('../data/syncWorker', () => require('../test/queueGateMock').drainMock());
// Fokus = montering, og testen kan gi skjermen fokus på nytt (`refocus`).
let mockFocus: () => void = () => undefined;
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => {
    mockFocus = callback;
    require('react').useEffect(callback, [callback]);
  },
}));

const GAME = 'game-1';
const MATCH = 'game-2';
const OTHER = 'game-9';
const ME = 'user-me';
const MATE = 'user-mate';

afterEach(() => {
  resetQueue();
  jest.clearAllMocks();
});

describe('useQueueGate', () => {
  it('sperrer til køen er lest, og teller så det som kan nå serveren i spillene', async () => {
    mockQueueState.strokes = [
      queuedStroke(`${GAME}:${MATE}:3`),
      queuedStroke(`${GAME}:${MATE}:4`, { lastError: REFUSED_WRITE_ERROR }),
      queuedStroke(`${OTHER}:${ME}:3`),
    ];
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    (listQueue as jest.Mock).mockImplementation(() => held.then(() => mockQueueState.strokes));
    const { result } = await renderHook(() => useQueueGate([GAME]));

    expect(result.current.counts()).toBeNull();
    expect(isQueueBlocked(result.current.counts())).toBe(true);
    await act(async () => {
      release();
    });
    await waitFor(() => expect(result.current.counts()).toEqual({ strokes: 1, teeShots: 0 }));
    (listQueue as jest.Mock).mockImplementation(async () => mockQueueState.strokes);
  });

  it('tømmer køen ved fokus og leser den igjen etterpå', async () => {
    mockQueueState.strokes = [queuedStroke(`${GAME}:${ME}:3`)];
    (drainQueue as jest.Mock).mockImplementationOnce(async () => {
      mockQueueState.strokes = [];
      return { pushed: 1, rejected: 0, errored: 0, abandoned: 0 };
    });
    const { result } = await renderHook(() => useQueueGate([GAME]));

    expect(drainQueue).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(result.current.counts()).toEqual({ strokes: 0, teeShots: 0 }));
    expect(isQueueBlocked(result.current.counts())).toBe(false);
  });

  it('begynner å lese når skjermen får et kort å låse, uten nytt fokus (#3199)', async () => {
    mockQueueState.strokes = [queuedStroke(`${GAME}:${ME}:3`)];
    const { result, rerender } = await renderHook(({ ids }: { ids: string[] }) => useQueueGate(ids), {
      initialProps: { ids: [] as string[] },
    });
    expect(result.current.counts()).toEqual({ strokes: 0, teeShots: 0 });
    expect(drainQueue).not.toHaveBeenCalled();
    expect(listQueue).not.toHaveBeenCalled();

    await rerender({ ids: [GAME] });
    await waitFor(() => expect(result.current.counts()).toEqual({ strokes: 1, teeShots: 0 }));
    expect(drainQueue).toHaveBeenCalledTimes(1);
  });

  it('snevrer inn til én kamp eller én spiller', async () => {
    mockQueueState.strokes = [queuedStroke(`${GAME}:${MATE}:3`), queuedStroke(`${MATCH}:${ME}:5`)];
    const { result } = await renderHook(() => useQueueGate([GAME, MATCH]));

    await waitFor(() => expect(result.current.counts()).toEqual({ strokes: 2, teeShots: 0 }));
    expect(result.current.counts({ gameId: MATCH })).toEqual({ strokes: 1, teeShots: 0 });
    expect(result.current.counts({ playerId: ME })).toEqual({ strokes: 1, teeShots: 0 });
    expect(result.current.counts({ gameId: GAME, playerId: ME })).toEqual({ strokes: 0, teeShots: 0 });
  });

  it('leser køen rett før kallet: et slag som kom etter siste lesing, holder kallet igjen', async () => {
    const { result } = await renderHook(() => useQueueGate([GAME]));
    await waitFor(() => expect(result.current.counts()).toEqual({ strokes: 0, teeShots: 0 }));

    mockQueueState.strokes = [queuedStroke(`${GAME}:${ME}:7`)];
    let clear = true;
    await act(async () => {
      clear = await result.current.confirmClear();
    });
    expect(clear).toBe(false);

    resetQueue();
    await act(async () => {
      clear = await result.current.confirmClear();
    });
    expect(clear).toBe(true);
  });

  it('et avslag holder sperren igjen til en tømming er ferdig etter at skjermen fikk fokus', async () => {
    // Evaluatoren på K11-2a: den første lesingen går parallelt med tømmingen. Et
    // avslag fra før kan ha blitt avslått av en tilstand som er borte nå, så det
    // teller til køen har fått ett forsøk til.
    mockQueueState.strokes = [queuedStroke(`${GAME}:${MATE}:3`, { lastError: REFUSED_WRITE_ERROR })];
    let finish: () => void = () => undefined;
    (drainQueue as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => {
            markDrained();
            resolve({ pushed: 0, rejected: 0, errored: 1, abandoned: 0 });
          };
        }),
    );
    const { result } = await renderHook(() => useQueueGate([GAME]));

    await waitFor(() => expect(result.current.counts()).toEqual({ strokes: 1, teeShots: 0 }));
    let clear = true;
    await act(async () => {
      clear = await result.current.confirmClear();
    });
    expect(clear).toBe(false);

    await act(async () => {
      finish();
    });
    await waitFor(() => expect(result.current.counts()).toEqual({ strokes: 0, teeShots: 0 }));
  });

  it('nytt fokus: et avslag holder igjen til tømmingen ved det fokuset er ferdig', async () => {
    // Evaluatoren på K11-2a, runde 2: GameHome blir stående montert under hullene,
    // så sperren der får fokus igjen og igjen. Hvert fokus tømmer på nytt.
    mockQueueState.strokes = [queuedStroke(`${GAME}:${MATE}:3`, { lastError: REFUSED_WRITE_ERROR })];
    const { result } = await renderHook(() => useQueueGate([GAME]));
    await waitFor(() => expect(result.current.counts()).toEqual({ strokes: 0, teeShots: 0 }));

    let finish: () => void = () => undefined;
    (drainQueue as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => {
            markDrained();
            resolve({ pushed: 0, rejected: 0, errored: 1, abandoned: 0 });
          };
        }),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      mockFocus();
    });
    let clear = true;
    await act(async () => {
      clear = await result.current.confirmClear();
    });
    expect(clear).toBe(false);
    expect(result.current.counts()).toEqual({ strokes: 1, teeShots: 0 });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      finish();
    });
    await waitFor(() => expect(result.current.counts()).toEqual({ strokes: 0, teeShots: 0 }));
  });

  it('nytt omfang: tellingen fra det gamle åpner ikke knappen', async () => {
    mockQueueState.strokes = [queuedStroke(`${MATCH}:${ME}:2`)];
    const { result, rerender } = await renderHook(({ games }: { games: string[] }) => useQueueGate(games), {
      initialProps: { games: [GAME] },
    });
    await waitFor(() => expect(result.current.counts()).toEqual({ strokes: 0, teeShots: 0 }));

    // Den nye lesingen holdes igjen: til den lander, sperrer tellingen fra det gamle omfanget.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    (listQueue as jest.Mock).mockImplementation(() => held.then(() => mockQueueState.strokes));
    await rerender({ games: [MATCH] });
    expect(result.current.counts()).toBeNull();

    await act(async () => {
      release();
    });
    await waitFor(() => expect(result.current.counts()).toEqual({ strokes: 1, teeShots: 0 }));
    (listQueue as jest.Mock).mockImplementation(async () => mockQueueState.strokes);
  });

  it('ukjente spill sperrer; en tom liste sperrer ingenting', async () => {
    const unknown = await renderHook(() => useQueueGate(null));
    expect(unknown.result.current.counts()).toBeNull();
    let clear = true;
    await act(async () => {
      clear = await unknown.result.current.confirmClear();
    });
    expect(clear).toBe(false);

    mockQueueState.strokes = [queuedStroke(`${GAME}:${ME}:3`)];
    const none = await renderHook(() => useQueueGate([]));
    await waitFor(() => expect(none.result.current.counts()).toEqual({ strokes: 0, teeShots: 0 }));
  });
});
