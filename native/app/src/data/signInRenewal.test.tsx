// native/app/src/data/signInRenewal.test.tsx
// #3044: når innloggingen er fornyet etter et brudd, sendes køen, og skjermen i
// fokus leser på nytt, én gang (Type A). Kjeden fra klienten og hit er prøvd i
// `startSession.test.ts`.
import type { AuthChangeEvent } from '@supabase/supabase-js';
import { renderHook } from '@testing-library/react-native';
import { useOnResume } from '../lib/useOnResume';
import { markSignInNotRenewed, noteAuthEvent } from './signInRenewal';
import { startSyncTriggers } from './syncTriggers';
import { drainQueue } from './syncWorker';

jest.mock('./syncWorker', () => ({ drainQueue: jest.fn(async () => undefined) }));
jest.mock('expo-network', () => ({
  addNetworkStateListener: jest.fn(() => ({ remove: jest.fn() })),
  getNetworkStateAsync: jest.fn(async () => ({ isConnected: true })),
}));
let mockFocused = true;
jest.mock('@react-navigation/native', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useFocusEffect: (effect: () => () => void) =>
      useEffect(() => (mockFocused ? effect() : undefined), [effect]),
  };
});

const drain = jest.mocked(drainQueue);

describe('etter en fornyet innlogging (#3044)', () => {
  const reread = jest.fn();
  let stop: () => void;

  beforeEach(async () => {
    jest.useFakeTimers();
    mockFocused = true;
    noteAuthEvent('SIGNED_OUT');
    stop = startSyncTriggers();
    reread.mockClear();
    drain.mockClear();
  });

  afterEach(() => {
    stop();
    jest.useRealTimers();
  });

  /** Kjører beskjeden som venter til biblioteket er ferdig med hendelsen. */
  const flush = () => jest.advanceTimersByTime(1);

  it('ett brudd gir én beskjed, etter at biblioteket er ferdig med hendelsen', async () => {
    await renderHook(() => useOnResume(reread));
    markSignInNotRenewed();
    markSignInNotRenewed();
    noteAuthEvent('TOKEN_REFRESHED');
    expect(drain).not.toHaveBeenCalled();
    flush();
    expect(drain).toHaveBeenCalledTimes(1);
    expect(reread).toHaveBeenCalledTimes(1);

    noteAuthEvent('TOKEN_REFRESHED');
    flush();
    expect(drain).toHaveBeenCalledTimes(1);
    expect(reread).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => void]>([
    ['en vanlig fornyelse', () => noteAuthEvent('TOKEN_REFRESHED')],
    ...(['SIGNED_OUT', 'SIGNED_IN'] as AuthChangeEvent[]).flatMap((event): Array<[string, () => void]> => [
      [
        `${event} etter et brudd`,
        () => {
          markSignInNotRenewed();
          noteAuthEvent(event);
          noteAuthEvent('TOKEN_REFRESHED');
        },
      ],
      [
        `${event} rett etter fornyelsen`,
        () => {
          markSignInNotRenewed();
          noteAuthEvent('TOKEN_REFRESHED');
          noteAuthEvent(event);
        },
      ],
    ]),
  ])('%s gir ingen beskjed', async (_name, happens) => {
    await renderHook(() => useOnResume(reread));
    happens();
    flush();
    expect(drain).not.toHaveBeenCalled();
    expect(reread).not.toHaveBeenCalled();
  });

  it('en skjerm uten fokus leser ikke, og en stoppet lytter får ingen beskjed', async () => {
    mockFocused = false;
    await renderHook(() => useOnResume(reread));
    stop();
    markSignInNotRenewed();
    noteAuthEvent('TOKEN_REFRESHED');
    flush();
    expect(reread).not.toHaveBeenCalled();
    expect(drain).not.toHaveBeenCalled();
  });
});
