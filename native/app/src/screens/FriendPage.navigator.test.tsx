// native/app/src/screens/FriendPage.navigator.test.tsx
// K7-15 (#3042): vennesiden i en ekte navigator. Type C.
//
// `FriendPage.test.tsx` har en falsk navigator, så den kan ikke vise at «Ferdig»
// etter en blokkering faktisk tar deg ut av siden. Her er stakken ekte.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikkene heises over importene og må bruke require */
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert, type AlertButton, View } from 'react-native';
import { fetchFriendRounds, fetchFriends } from '../data/friends';
import type { RootStackParamList } from '../navigation';
import { SessionProvider } from '../session';
import { FriendPage } from './FriendPage';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('../data/blocks', () => ({ blockUser: jest.fn(async () => ({ ok: true })) }));
jest.mock('../data/reports', () => ({
  ...jest.requireActual('../../../../lib/moderation/reportInput'),
  sendReport: jest.fn(async () => ({ ok: true })),
}));
jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
jest.mock('../data/friends', () => ({
  fetchFriends: jest.fn(),
  fetchFriendRounds: jest.fn(),
  sendFriendRequest: jest.fn(),
  respondToFriendRequest: jest.fn(),
  removeFriend: jest.fn(),
}));

const Stack = createNativeStackNavigator<RootStackParamList>();
const ref = createNavigationContainerRef<RootStackParamList>();
const FriendsStub = () => <View testID="friends-stub" />;
const OtherStub = () => <View testID="other-stub" />;

const routeNames = () => ref.getRootState()?.routes.map((route) => route.name);

async function openStranger() {
  (fetchFriends as jest.Mock).mockResolvedValue({
    ok: true,
    data: { friends: [], incoming: [], outgoing: [], suggestions: [], friendCode: null },
  });
  (fetchFriendRounds as jest.Mock).mockResolvedValue({ ok: false, reason: 'not_friends' });
  await render(
    <SessionProvider value={{ userId: 'me', email: 'meg@example.test' }}>
      <NavigationContainer ref={ref}>
        <Stack.Navigator>
          <Stack.Screen name="Friends" component={FriendsStub} />
          <Stack.Screen name="FriendPage" component={FriendPage} />
          <Stack.Screen name="Leaderboard" component={OtherStub} />
        </Stack.Navigator>
      </NavigationContainer>
    </SessionProvider>,
  );
  await act(async () => {
    ref.navigate('FriendPage', { userId: 'kari', name: 'Kari Nordmann', hcp: null, from: 'league', relation: 'none' });
  });
}

/** «Rapporter eller blokker» → «Blokker» → bekreft i telefonens spørsmål. */
async function blockThroughSheet() {
  await fireEvent.press(await screen.findByTestId('friend-page-moderation'));
  await fireEvent.press(screen.getByTestId('moderation-choose-block'));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 500));
  });
  const buttons = (Alert.alert as unknown as jest.Mock).mock.calls.at(-1)?.[2] as AlertButton[];
  await act(async () => {
    buttons.find((b) => b.text === 'Blokker')?.onPress?.();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

/** Lengre enn ventetiden siden har etter at arket er lukket. */
const afterSheetCloses = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 700));
  });

describe('FriendPage i en ekte navigator (K7-15)', () => {
  it('«Ferdig» etter en blokkering lukker arket først, og går så tilbake til den forrige', async () => {
    await openStranger();
    expect(routeNames()).toEqual(['Friends', 'FriendPage']);

    await blockThroughSheet();
    expect(screen.getByTestId('moderation-receipt-title')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('moderation-done'));

    // Arket er borte, men siden står enda: på iPhone kan ikke stakken poppes
    // mens arket fortsatt blir tatt ned, så siden går ikke i samme slag.
    expect(screen.queryByTestId('moderation-sheet')).toBeNull();
    expect(routeNames()).toEqual(['Friends', 'FriendPage']);

    await afterSheetCloses();
    expect(routeNames()).toEqual(['Friends']);
  });

  it('«Avbryt» uten blokkering lar deg bli på siden', async () => {
    await openStranger();
    await fireEvent.press(await screen.findByTestId('friend-page-moderation'));
    await fireEvent.press(screen.getByTestId('moderation-cancel'));
    await afterSheetCloses();

    expect(routeNames()).toEqual(['Friends', 'FriendPage']);
  });

  it('en annen skjerm som kom oppå mens arket gikk ned, blir stående (#2757)', async () => {
    await openStranger();
    await blockThroughSheet();
    await fireEvent.press(screen.getByTestId('moderation-done'));
    // En lenke åpnes oppå siden før den har gått.
    await act(async () => {
      ref.navigate('Leaderboard', { gameId: 'g1' });
    });
    await afterSheetCloses();

    expect(routeNames()).toEqual(['Friends', 'FriendPage', 'Leaderboard']);
  });
});
