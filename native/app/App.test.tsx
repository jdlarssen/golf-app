// native/app/App.test.tsx
// #3044: hvilken port som står foran ved start (Type C). Flere render-tester i
// samme fil er med vilje: hver spør hva som vises, og hva som ikke er montert.
// `AppLockGate` og `lib/appLock` er ekte. Startsvaret er byttet ut; det har sine
// egne tester i `src/data/startSession.test.ts`.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikkene heises over importene og må bruke require */
import { useEffect } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { authenticateAsync } from 'expo-local-authentication';
import App from './App';
import type { StartSession } from './src/data/startSession';
import { setAppLock } from './src/lib/appLock';
import { loadSunlight } from './src/lib/sunlight';
import { applyStoredThemePreference } from './src/lib/themePreference';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest'),
);
jest.mock('expo-local-authentication', () => require('./src/test/localAuthMock').localAuthMock());
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(),
  hideAsync: jest.fn().mockResolvedValue(true),
}));
jest.mock('expo-font', () => ({ useFonts: () => [true, null] }));
jest.mock('react-native-safe-area-context', () => require('./src/test/safeAreaMock').safeAreaMock());
jest.mock('./src/data/syncTriggers', () => require('./src/test/syncTriggersMock'));
jest.mock('./src/lib/recentsScreenshot', () => ({ setRecentsScreenshotEnabled: jest.fn() }));
jest.mock('./src/lib/sunlight', () => ({ loadSunlight: jest.fn() }));
jest.mock('./src/lib/themePreference', () => ({
  ...jest.requireActual('./src/lib/themePreference'),
  applyStoredThemePreference: jest.fn(),
}));
jest.mock('./src/lib/useUpdateGuard', () => ({ useUpdateGuard: jest.fn() }));
jest.mock('./src/lib/useNewVersion', () => ({ NewVersionProvider: mockPassThrough }));
jest.mock('./src/components/newVersion/NewVersionSheet', () => ({ NewVersionSheet: () => null }));
jest.mock('./src/data/pendingAppLink', () => ({ listenForAppLinks: () => () => undefined }));
jest.mock('./src/data/pushDevice', () => ({ ensurePushChannel: jest.fn().mockResolvedValue(undefined) }));
jest.mock('./src/components/OwnerGate', () => ({ OwnerGate: mockPassThrough }));
jest.mock('./src/components/ProfileGate', () => ({ ProfileGate: mockPassThrough }));
jest.mock('./src/components/TermsGate', () => ({ TermsGate: mockPassThrough }));
jest.mock('./src/components/AiConsentGate', () => ({ AiConsentGate: mockPassThrough }));
jest.mock('./src/screens/Login', () => ({ Login: () => mockText('login') }));
jest.mock('./src/navigation', () => ({ RootNavigator: () => <MockNavigator /> }));
jest.mock('./src/data/startSession', () => ({
  watchSession: (onAnswer: (answer: StartSession) => void) => {
    mockAnswer = onAnswer;
    return () => undefined;
  },
}));

function mockPassThrough({ children }: { children: React.ReactNode }) {
  return children;
}
function mockText(testID: string) {
  const { Text } = require('react-native') as typeof import('react-native');
  return <Text testID={testID}>{testID}</Text>;
}
function MockNavigator() {
  const { useSession } = require('./src/session') as typeof import('./src/session');
  const { userId } = useSession();
  useEffect(() => {
    mockMounts.push(userId);
  }, [userId]);
  return mockText('appen');
}
const mockMounts: string[] = [];
let mockAnswer: (answer: StartSession) => void;

const KARI: StartSession = { player: { userId: 'kari', email: null }, storedBeforeStart: true };
const NOBODY: StartSession = { player: null, storedBeforeStart: false };
const authenticate = jest.mocked(authenticateAsync);

/** Det spilleren ser: låseskjermen, innloggingen, appen eller startbildet. */
function shown(): string {
  const seen = ['app-lock-screen', 'login', 'appen'].filter((id) => screen.queryByTestId(id));
  return seen.join('+') || 'startbildet';
}

async function answer(next: StartSession): Promise<void> {
  await act(async () => mockAnswer(next));
}

describe('hva appen viser ved start (#3044)', () => {
  let settle: Array<(result: { success: true }) => void>;

  beforeEach(async () => {
    mockMounts.length = 0;
    settle = [];
    authenticate.mockReset().mockImplementation(() => new Promise((resolve) => settle.push(resolve)));
    jest.mocked(loadSunlight).mockReset().mockResolvedValue(false);
    jest.mocked(applyStoredThemePreference).mockReset().mockResolvedValue('system');
    setAppLock(false);
  });

  afterEach(async () => {
    // Appen tas ned mens klokka er den samme som den ble satt opp med.
    await cleanup();
    jest.useRealTimers();
  });

  const phoneSaysYes = () => act(async () => settle.at(-1)!({ success: true }));

  it('før svaret vises verken innloggingen eller appen, og så vises det svaret sier', async () => {
    await render(<App />);
    expect(shown()).toBe('startbildet');
    await answer(KARI);
    expect(shown()).toBe('appen');
    await answer({ ...KARI });
    expect(mockMounts).toEqual(['kari']);
    await answer(NOBODY);
    expect(shown()).toBe('login');
  });

  it('låsen på: låseskjermen kommer først, også når innloggingen fornyes mens den står', async () => {
    setAppLock(true);
    await render(<App />);
    await answer(KARI);
    expect(shown()).toBe('app-lock-screen');
    await answer({ ...KARI });
    expect(shown()).toBe('app-lock-screen');
    expect(authenticate).toHaveBeenCalledTimes(1);
    expect(mockMounts).toEqual([]);
    await phoneSaysYes();
    expect(shown()).toBe('appen');
  });

  it.each<[string, boolean, string]>([
    ['ingenting lå på telefonen: en ny innlogging låses ikke', false, 'appen'],
    ['lageret kunne ikke leses: låsen spør etter innloggingen', true, 'app-lock-screen'],
  ])('%s', async (_name, storedBeforeStart, expected) => {
    setAppLock(true);
    await render(<App />);
    await answer({ player: null, storedBeforeStart });
    expect(shown()).toBe('login');
    await answer(KARI);
    expect(shown()).toBe(expected);
  });

  it('serveren avviser innloggingen bak låseskjermen: innloggingen vises, og neste innlogging spør én gang', async () => {
    setAppLock(true);
    await render(<App />);
    await answer(KARI);
    await answer(NOBODY);
    expect(shown()).toBe('login');
    await phoneSaysYes();
    expect(shown()).toBe('login');

    await answer(KARI);
    expect(shown()).toBe('app-lock-screen');
    expect(authenticate).toHaveBeenCalledTimes(2);
    await phoneSaysYes();
    expect(shown()).toBe('appen');
    await answer(NOBODY);
    await answer(KARI);
    expect(shown()).toBe('appen');
  });

  it('låsevalget leses sent: ingenting vises før det er lest', async () => {
    // Som ved kaldstart: låsen er av i minnet til valget er lest fra telefonen.
    jest.useFakeTimers();
    let read: (value: string) => void = () => undefined;
    const getItem = jest.spyOn(AsyncStorage, 'getItem').mockReturnValue(new Promise((resolve) => (read = resolve)));
    await render(<App />);
    await answer(KARI);
    await act(async () => {
      jest.advanceTimersByTime(5_000);
    });
    expect(shown()).toBe('startbildet');
    getItem.mockRestore();
    await act(async () => read('1'));
    expect(shown()).toBe('app-lock-screen');
  });

  it.each<[string, () => unknown]>([
    ['sollys', () => jest.mocked(loadSunlight).mockReturnValue(new Promise(() => {}))],
    ['temaet', () => jest.mocked(applyStoredThemePreference).mockReturnValue(new Promise(() => {}))],
  ])('%s leses sent: appen åpner seg etter ett sekund', async (_name, hang) => {
    jest.useFakeTimers();
    hang();
    await render(<App />);
    await answer(KARI);
    await act(async () => {
      jest.advanceTimersByTime(999);
    });
    expect(shown()).toBe('startbildet');
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(shown()).toBe('appen');
  });
});
