// native/app/src/navigation.textScale.test.tsx
// #3199: skriftstørrelsen endres mens appen er åpen. Type C.
//
// En side som åpnes på nytt, har hel tekst. Her låses hva som åpnes på nytt
// (skjermen, toppen og bunnmenyen), og at skjermene der du skriver, ikke gjør det.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { RootNavigator } from './navigation';
import { SessionProvider } from './session';

jest.mock('./supabase', () => require('./test/supabaseMock'));
jest.mock('./data/syncTriggers', () => require('./test/syncTriggersMock'));
jest.mock('./data/pushTaps', () => ({ listenForPushTaps: jest.fn(() => () => undefined) }));
jest.mock('./data/pushDevice', () => ({
  settlePushOwner: jest.fn(async () => undefined),
  syncPushToken: jest.fn(async () => undefined),
  listenForPushTokenChanges: jest.fn(() => () => undefined),
}));
jest.mock('./data/dataExport', () => ({
  ...jest.requireActual('./data/dataExport'),
  clearDataExportFiles: jest.fn(),
}));

/** En skjerm som husker hvor mange ganger den er trykket, og kan åpne den neste. */
function mockCounter(id: string, next?: string) {
  const { useState } = require('react');
  const { Text } = require('react-native');
  return function Counter({ navigation }: { navigation: { navigate: (name: string) => void } }) {
    const [taps, setTaps] = useState(0);
    return (
      <>
        <Text testID={id} onPress={() => setTaps(taps + 1)}>{`trykk: ${taps}`}</Text>
        {next ? <Text testID={`${id}-next`} onPress={() => navigation.navigate(next)}>Neste</Text> : null}
      </>
    );
  };
}
jest.mock('./screens/Home', () => ({ Home: mockCounter('home', 'CreateGame') }));
jest.mock('./screens/CreateGame', () => ({
  ...jest.requireActual('./screens/CreateGame'),
  CreateGame: mockCounter('create-game'),
}));

const before = Dimensions.get('window');
const setFontScale = (fontScale: number) => act(async () => Dimensions.set({ window: { ...before, fontScale } }));
beforeEach(() => Dimensions.set({ window: { ...before, fontScale: 1 } }));
afterAll(() => Dimensions.set({ window: before }));

const showApp = () =>
  render(
    <SafeAreaProvider
      initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } }}
    >
      <SessionProvider value={{ userId: 'me', email: null }}>
        <RootNavigator />
      </SessionProvider>
    </SafeAreaProvider>,
  );

it('skjermen og bunnmenyen åpnes på nytt når skriftstørrelsen endres, og bare da', async () => {
  await showApp();
  await fireEvent.press(await screen.findByTestId('home'));
  const menu = screen.getByTestId('bottom-nav');

  // Vinduet melder fra uten at skriften er endret.
  await act(async () => Dimensions.set({ window: { ...before, height: before.height - 1, fontScale: 1 } }));
  expect(screen.getByText('trykk: 1')).toBeTruthy();
  expect(screen.getByTestId('bottom-nav')).toBe(menu);

  await setFontScale(1.35);
  expect(screen.getByText('trykk: 0')).toBeTruthy();
  expect(screen.getByTestId('bottom-nav')).not.toBe(menu);
});

it('«Nytt spill» beholder det som er skrevet, men toppen åpnes på nytt', async () => {
  await showApp();
  await fireEvent.press(await screen.findByTestId('home-next'));
  await fireEvent.press(await screen.findByTestId('create-game'));
  const top = screen.getByTestId('kicker-top-bar');

  await setFontScale(1.35);
  expect(screen.getByTestId('create-game')).toHaveTextContent('trykk: 1');
  expect(screen.getByTestId('kicker-top-bar')).not.toBe(top);
});
