// useGameBundle (Type A for hooken, #1954 Del B): på en golfbane med dårlig
// dekning kan hentingen henge (i ekte flymodus på Android sto spillsiden og
// lastet i over 18 s, fordi ingen ledd har en timeout). Hooken gir opp etter
// GAME_BUNDLE_TIMEOUT_MS, så skjermen kan si «Fikk ikke tak i spillet» og la
// spilleren prøve igjen. Og et spill som er borte, er borte også når en eldre
// kopi ligger lagret: kopien slettes, og skjermen får vite det.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factoryen heises over importene og må bruke require */
import { act, renderHook } from '@testing-library/react-native';
import { GameNotFoundError } from '../data/gameNotFound';
import { isDeviceOnline } from '../test/syncTriggersMock';
import { GAME_BUNDLE_RETRY_PAUSE_MS, GAME_BUNDLE_TIMEOUT_MS, useGameBundle } from './useGameData';

jest.mock('../supabase', () => require('../test/supabaseMock'));

// `mockFocus.leave()` er en annen side oppå denne: fokuset går, men siden står montert.
const mockFocus: { leave: () => void } = { leave: () => undefined };
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = require('react') as typeof import('react');
    useEffect(() => {
      const cleanup = callback();
      mockFocus.leave = () => cleanup?.();
      return cleanup;
    }, [callback]);
  },
}));
jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));

jest.mock('./useOnResume', () => ({ useOnResume: () => undefined }));

jest.mock('../data/gameBundle', () => ({
  loadGameBundle: jest.fn(),
  refreshGameBundle: jest.fn(),
  forgetGameBundle: jest.fn(async () => undefined),
}));

const { loadGameBundle, refreshGameBundle, forgetGameBundle } = require('../data/gameBundle') as {
  loadGameBundle: jest.Mock;
  refreshGameBundle: jest.Mock;
  forgetGameBundle: jest.Mock;
};

const CACHED = { game: { id: 'g1' }, players: [], fetchedAt: '2026-10-19T08:00:00.000Z' };

beforeEach(() => {
  loadGameBundle.mockReset();
  refreshGameBundle.mockReset();
  forgetGameBundle.mockClear();
  isDeviceOnline.mockReturnValue(true);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('gir opp en henting som henger, og en ny henting kan lykkes', async () => {
  jest.useFakeTimers();
  loadGameBundle.mockResolvedValue(undefined);
  refreshGameBundle.mockReturnValue(new Promise(() => undefined)); // henger for alltid
  const { result } = await renderHook(() => useGameBundle('g1'));
  expect(result.current.loading).toBe(true);

  // #3199: den første gir opp, og den andre starter med en gang. Hjulet står hele tiden.
  await act(async () => {
    jest.advanceTimersByTime(GAME_BUNDLE_TIMEOUT_MS);
  });
  expect(refreshGameBundle).toHaveBeenCalledTimes(2);
  expect(result.current.loading).toBe(true);
  expect(result.current.errorText).toBeNull();

  await act(async () => {
    jest.advanceTimersByTime(GAME_BUNDLE_TIMEOUT_MS - 1);
  });
  expect(result.current.loading).toBe(true);

  await act(async () => {
    jest.advanceTimersByTime(1);
  });
  expect(result.current.loading).toBe(false);
  expect(result.current.bundle).toBeNull();
  expect(result.current.errorText).not.toBeNull();
  expect(result.current.notFound).toBe(false);
  expect(refreshGameBundle).toHaveBeenCalledTimes(2);

  // «Prøv igjen»: neste henting kommer fram.
  refreshGameBundle.mockResolvedValueOnce(CACHED);
  await act(async () => {
    await result.current.refresh();
  });
  expect(result.current.bundle).toBe(CACHED);
  expect(result.current.errorText).toBeNull();
});

it('et spill som er borte, er borte også med en lagret kopi: kopien glemmes', async () => {
  loadGameBundle.mockResolvedValue(CACHED);
  refreshGameBundle.mockRejectedValue(new GameNotFoundError('g1'));
  const { result } = await renderHook(() => useGameBundle('g1'));
  await act(async () => undefined);

  expect(result.current.notFound).toBe(true);
  expect(result.current.bundle).toBeNull();
  expect(forgetGameBundle).toHaveBeenCalledWith('g1');
});

it('en vanlig feil lar den lagrede kopien stå', async () => {
  loadGameBundle.mockResolvedValue(CACHED);
  refreshGameBundle.mockRejectedValue(new TypeError('Network request failed'));
  const { result } = await renderHook(() => useGameBundle('g1'));
  await act(async () => undefined);

  expect(result.current.notFound).toBe(false);
  expect(result.current.bundle).toBe(CACHED);
  expect(forgetGameBundle).not.toHaveBeenCalled();
});

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const FRESH = { game: { id: 'g1' }, players: [], fetchedAt: '2026-10-19T09:00:00.000Z' };

it('en eldre henting som lander sist, overskriver ikke en nyere som lyktes', async () => {
  loadGameBundle.mockResolvedValue(undefined);
  const older = deferred<unknown>();
  refreshGameBundle.mockReturnValueOnce(older.promise).mockResolvedValueOnce(FRESH);
  const { result } = await renderHook(() => useGameBundle('g1'));

  await act(async () => {
    await result.current.refresh(); // nyere, lykkes
  });
  expect(result.current.bundle).toBe(FRESH);

  await act(async () => {
    older.reject(new GameNotFoundError('g1')); // eldre, lander sist
    await Promise.resolve();
  });
  expect(result.current.bundle).toBe(FRESH);
  expect(result.current.notFound).toBe(false);
  expect(result.current.errorText).toBeNull();
  expect(forgetGameBundle).not.toHaveBeenCalled();
});

it('avbryter selve hentingen når taket nås, og sier ingenting etter unmount', async () => {
  jest.useFakeTimers();
  loadGameBundle.mockResolvedValue(undefined);
  refreshGameBundle.mockReturnValue(new Promise(() => undefined));
  const { unmount } = await renderHook(() => useGameBundle('g1'));
  const signal = (refreshGameBundle.mock.calls[0][1] as { signal: AbortSignal }).signal;
  expect(signal.aborted).toBe(false);

  await act(async () => {
    jest.advanceTimersByTime(GAME_BUNDLE_TIMEOUT_MS);
  });
  expect(signal.aborted).toBe(true);

  await unmount();

  // En ny henting som henger, og så forsvinner skjermen før taket.
  const { result: second, unmount: unmountSecond } = await renderHook(() => useGameBundle('g2'));
  void second;
  const errorsBefore = (console.error as jest.Mock).mock.calls.length;
  await unmountSecond();
  await act(async () => {
    jest.advanceTimersByTime(GAME_BUNDLE_TIMEOUT_MS);
  });
  expect((console.error as jest.Mock).mock.calls.length).toBe(errorsBefore);
});

it('«Prøv igjen» uten lagret pakke viser at det hentes', async () => {
  isDeviceOnline.mockReturnValue(false);
  loadGameBundle.mockResolvedValue(undefined);
  refreshGameBundle.mockRejectedValueOnce(new TypeError('Network request failed'));
  const { result } = await renderHook(() => useGameBundle('g1'));
  await act(async () => undefined);
  expect(result.current.loading).toBe(false);

  const retry = deferred<unknown>();
  refreshGameBundle.mockReturnValueOnce(retry.promise);
  let pending!: Promise<void>;
  await act(async () => {
    pending = result.current.refresh();
  });
  expect(result.current.loading).toBe(true);
  await act(async () => {
    retry.resolve(FRESH);
    await pending;
  });
  expect(result.current.loading).toBe(false);
  expect(result.current.bundle).toBe(FRESH);
});

// #3199: på en ny telefon er første henting av runden ofte den tregeste, og den ga opp
// etter ett forsøk. Uten noe å vise prøver den én gang til av seg selv.
describe('andre forsøk når telefonen ikke har noe å vise', () => {
  const HANGING = () => new Promise(() => undefined);
  const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));

  beforeEach(() => {
    jest.useFakeTimers();
    loadGameBundle.mockResolvedValue(undefined);
  });

  it('det andre forsøket kommer fram: runden vises, uten feil på veien', async () => {
    refreshGameBundle.mockReturnValueOnce(HANGING()).mockResolvedValueOnce(FRESH);
    const { result } = await renderHook(() => useGameBundle('g1'));
    await wait(GAME_BUNDLE_TIMEOUT_MS);

    expect(result.current.bundle).toBe(FRESH);
    expect(result.current.errorText).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it('feilet den første fort, venter den andre ett sekund', async () => {
    refreshGameBundle.mockRejectedValueOnce(new Error('503')).mockResolvedValueOnce(FRESH);
    const { result } = await renderHook(() => useGameBundle('g1'));
    await wait(GAME_BUNDLE_RETRY_PAUSE_MS - 1);
    expect(refreshGameBundle).toHaveBeenCalledTimes(1);
    expect(result.current.loading).toBe(true);

    await wait(1);
    expect(refreshGameBundle).toHaveBeenCalledTimes(2);
    expect(result.current.bundle).toBe(FRESH);
  });

  it.each<[string, () => void]>([
    ['telefonen har en lagret kopi', () => loadGameBundle.mockResolvedValue(CACHED)],
    ['telefonen sier at den er uten nett', () => isDeviceOnline.mockReturnValue(false)],
  ])('bare ett forsøk når %s', async (_when, arrange) => {
    arrange();
    refreshGameBundle.mockRejectedValue(new TypeError('Network request failed'));
    const { result } = await renderHook(() => useGameBundle('g1'));
    await wait(GAME_BUNDLE_RETRY_PAUSE_MS);

    expect(refreshGameBundle).toHaveBeenCalledTimes(1);
    expect(result.current.loading).toBe(false);
    expect(result.current.errorText).not.toBeNull();
  });

  it('nettet feiler før telefonen har lest kopien sin: den venter på lesingen, og prøver ikke igjen', async () => {
    const stored = deferred<unknown>();
    loadGameBundle.mockReturnValue(stored.promise);
    refreshGameBundle.mockRejectedValue(new TypeError('Network request failed'));
    const { result } = await renderHook(() => useGameBundle('g1'));
    await act(async () => stored.resolve(CACHED));
    expect(result.current.bundle).toBe(CACHED);
    expect(result.current.answered).toBe(true);
    await wait(GAME_BUNDLE_RETRY_PAUSE_MS);
    expect(refreshGameBundle).toHaveBeenCalledTimes(1);
  });

  it('bare ett forsøk når runden er borte', async () => {
    refreshGameBundle.mockRejectedValue(new GameNotFoundError('g1'));
    const { result } = await renderHook(() => useGameBundle('g1'));
    await wait(GAME_BUNDLE_RETRY_PAUSE_MS);

    expect(refreshGameBundle).toHaveBeenCalledTimes(1);
    expect(result.current.notFound).toBe(true);
  });

  it.each<[string, number, () => Promise<never>]>([
    ['etter en henting som hang', GAME_BUNDLE_TIMEOUT_MS, HANGING as () => Promise<never>],
    ['i pausen etter en rask feil', GAME_BUNDLE_RETRY_PAUSE_MS, () => Promise.reject(new Error('503'))],
  ])('har spilleren gått ut av siden, starter ikke den andre (%s)', async (_when, ms, first) => {
    refreshGameBundle.mockImplementation(first);
    const { unmount } = await renderHook(() => useGameBundle('g1'));
    await unmount();
    await wait(ms);
    expect(refreshGameBundle).toHaveBeenCalledTimes(1);

    // Samme når en annen side ligger oppå. Kommer spilleren tilbake, henter fokuset på nytt.
    refreshGameBundle.mockClear();
    await renderHook(() => useGameBundle('g1'));
    mockFocus.leave();
    await wait(ms);
    expect(refreshGameBundle).toHaveBeenCalledTimes(1);
  });

  it('har spilleren gått til en annen runde, starter ikke den andre, og et sent svar vises ikke', async () => {
    const lateG1 = deferred<unknown>();
    const other = { game: { id: 'g2' }, players: [], fetchedAt: '2026-10-19T08:00:00.000Z' };
    // g1 henger i begge forsøkene, og det andre svarer etter at spilleren er på g2.
    refreshGameBundle.mockReturnValueOnce(HANGING()).mockReturnValueOnce(lateG1.promise);
    const { result, rerender } = await renderHook(({ id }: { id: string }) => useGameBundle(id), {
      initialProps: { id: 'g1' },
    });
    await wait(GAME_BUNDLE_TIMEOUT_MS);
    refreshGameBundle.mockReturnValueOnce(HANGING());
    await rerender({ id: 'g2' });
    await act(async () => lateG1.resolve(CACHED));
    expect(result.current.bundle).toBeNull();
    expect(result.current.loading).toBe(true);

    // Fra g2 til g3 mens den første hentingen av g2 går: bare g3 hentes videre.
    refreshGameBundle.mockResolvedValue(other);
    await rerender({ id: 'g3' });
    await wait(GAME_BUNDLE_TIMEOUT_MS);
    expect(refreshGameBundle.mock.calls.map(([id]) => id as string)).toEqual(['g1', 'g1', 'g2', 'g3']);
  });

  it('feiler den første mens en nyere henting går, står hjulet til den nyere har svart', async () => {
    const older = deferred<unknown>();
    const newer = deferred<unknown>();
    refreshGameBundle.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const { result } = await renderHook(() => useGameBundle('g1'));
    await act(async () => void result.current.refresh());
    await act(async () => older.reject(new Error('503')));
    expect(result.current.loading).toBe(true);
    expect(result.current.errorText).toBeNull();

    await act(async () => newer.resolve(FRESH));
    expect(result.current.bundle).toBe(FRESH);
    expect(refreshGameBundle).toHaveBeenCalledTimes(2);
  });
});

// #1954 D2 (søsken-funn): et varseltrykk navigerer til GameHome med en annen
// gameId, og uten `getId` i navigatoren får den samme skjermen nye parametre.
// Hooken skal da ikke vise det forrige spillet under det nye spillets id.
describe('bytte av gameId i samme skjerm (varseltrykk)', () => {
  const OTHER = { game: { id: 'g2' }, players: [], fetchedAt: '2026-10-19T08:00:00.000Z' };

  it('viser ikke det forrige spillet mens det nye hentes', async () => {
    loadGameBundle.mockResolvedValue(undefined);
    refreshGameBundle.mockResolvedValueOnce(CACHED);
    const { result, rerender } = await renderHook(({ id }: { id: string }) => useGameBundle(id), {
      initialProps: { id: 'g1' },
    });
    expect(result.current.bundle).toBe(CACHED);

    refreshGameBundle.mockReturnValueOnce(new Promise(() => undefined)); // g2 henger
    await rerender({ id: 'g2' });
    expect(result.current.bundle).toBeNull();
    expect(result.current.loading).toBe(true);
  });

  it('en henting av det forrige spillet som lander etter byttet, vises ikke', async () => {
    loadGameBundle.mockResolvedValue(undefined);
    let landG1!: (bundle: unknown) => void;
    refreshGameBundle.mockReturnValueOnce(
      new Promise((resolve) => {
        landG1 = resolve;
      }),
    );
    const { result, rerender } = await renderHook(({ id }: { id: string }) => useGameBundle(id), {
      initialProps: { id: 'g1' },
    });

    let landG2!: (bundle: unknown) => void;
    refreshGameBundle.mockReturnValueOnce(
      new Promise((resolve) => {
        landG2 = resolve;
      }),
    );
    await rerender({ id: 'g2' });

    await act(async () => {
      landG1(CACHED);
    });
    expect(result.current.bundle).toBeNull();
    // Hjulet står: det er g2 som hentes.
    expect(result.current.loading).toBe(true);

    await act(async () => {
      landG2(OTHER);
    });
    expect(result.current.bundle).toBe(OTHER);
  });
});
