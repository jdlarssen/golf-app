// native/app/src/navigation.results.test.tsx
// Toppen på resultatsiden i appens egen navigator. Type C.
//
// Resultatsiden startet med iPhonens topp og byttet til vår når runden var lest.
// iPhonens topp tar plass fra skjermen; vår er en del av den. Byttet endret
// derfor høyden på skjermen mens den åpnet seg. `Leaderboard.test.tsx` rendrer
// skjermen uten navigator og kan ikke se det.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { loadGameBundle, refreshGameBundle } from './data/gameBundle';
import { RootNavigator } from './navigation';
import { SessionProvider } from './session';

jest.mock('./supabase', () => require('./test/supabaseMock'));
jest.mock('./data/syncTriggers', () => require('./test/syncTriggersMock'));
jest.mock('./data/gameBundle', () => ({ loadGameBundle: jest.fn(), refreshGameBundle: jest.fn() }));
jest.mock('./data/seedScores', () => ({ seedGameScores: jest.fn(async () => 0) }));
jest.mock('./data/realtime', () => ({
  subscribeGameScores: jest.fn(() => () => undefined),
  subscribeGameStatus: jest.fn(() => () => undefined),
}));
jest.mock('./data/db', () => ({
  getDb: jest.fn(async () => ({})),
  listScoresForGame: jest.fn(async () => mockScores),
  listPendingTeeStarters: jest.fn(async () => []),
}));
jest.mock('./lib/useMarkVisitRead');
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
jest.mock('./screens/Home', () => {
  const { Text } = require('react-native');
  return {
    Home: ({ navigation }: { navigation: { navigate: (name: string, params: object) => void } }) => (
      <Text testID="open" onPress={() => navigation.navigate('Leaderboard', { gameId: 'game-1' })}>
        Åpne
      </Text>
    ),
  };
});

const player = (userId: string, name: string) => ({
  userId,
  name,
  nickname: null,
  teamNumber: userId === 'me' ? 1 : 2,
  flightNumber: null,
  courseHandicap: 0,
  teeGender: 'mens',
  submittedAt: null,
  approvedAt: null,
  rejectionReason: null,
  withdrawnAt: null,
});

const round = (gameMode: string, status: 'active' | 'finished') => ({
  game: {
    id: 'game-1',
    name: 'Torsdagsrunden',
    status,
    gameMode,
    modeConfig: { kind: gameMode, team_size: 1 },
    courseId: 'course-1',
    teeBoxId: 'tee-1',
    requirePeerApproval: false,
    scheduledTeeOffAt: null,
    holeRange: { from: 1, to: 18 },
    sourceGameId: null,
    createdBy: 'me',
    scoreVisibility: 'live',
    tournamentId: null,
    foursomesSide1TeeStarterUserId: null,
    foursomesSide2TeeStarterUserId: null,
  },
  players: [player('me', 'Kari Kompis'), player('mate', 'Ola Kompis')],
  courseName: 'Testbanen',
  teeBoxName: 'Gul',
  holes: Array.from({ length: 18 }, (_, i) => ({
    holeNumber: i + 1,
    parMens: 4,
    parLadies: 4,
    parJuniors: 4,
    strokeIndex: i + 1,
  })),
  fetchedAt: '2026-08-30T10:00:00.000Z',
});

const stroke = (userId: string, holeNumber: number, strokes: number) => ({
  id: `game-1:${userId}:${holeNumber}`,
  gameId: 'game-1',
  userId,
  holeNumber,
  strokes,
  putts: null,
  enteredBy: 'me',
  clientUpdatedAt: '2026-08-30T10:00:00.000Z',
  serverUpdatedAt: null,
});

const mockScores = Array.from({ length: 18 }, (_, i) => [stroke('me', i + 1, 4), stroke('mate', i + 1, 5)]).flat();

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };

/** Er iPhonens topp skjult på skjermen øverst i stakken? */
function phoneTopHidden(): unknown {
  const tops: Node[] = [];
  const walk = (node: Node | string | (Node | string)[] | null): void => {
    if (node === null || typeof node === 'string') return;
    if (Array.isArray(node)) return node.forEach(walk);
    if (node.type === 'RNSScreenStackHeaderConfig') tops.push(node);
    walk(node.children);
  };
  walk(screen.toJSON() as unknown as Node);
  return tops.at(-1)?.props.hidden;
}

/** Åpner resultatsiden fra Hjem, med runden holdt igjen til `land` kalles. */
async function openResults(bundle: ReturnType<typeof round>) {
  let land = () => {};
  const held = new Promise((resolve) => {
    land = () => resolve(bundle);
  });
  jest.mocked(loadGameBundle).mockReturnValue(held as never);
  jest.mocked(refreshGameBundle).mockReturnValue(held as never);
  await render(
    <SafeAreaProvider
      initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } }}
    >
      <SessionProvider value={{ userId: 'me', email: null }}>
        <RootNavigator />
      </SessionProvider>
    </SafeAreaProvider>,
  );
  await fireEvent.press(await screen.findByTestId('open'));
  return () => act(async () => land());
}

// Én av hver vei gjennom toppen: tavla, resultatets topp, og et format uten tavle.
it.each([
  ['tavla i en runde som pågår', round('solo_strokeplay', 'active'), 'board-top-bar'],
  ['resultatets topp i en ferdig runde', round('solo_strokeplay', 'finished'), 'board-top-bar'],
  ['resultatets topp i et format uten tavle', round('singles_matchplay', 'finished'), 'board-top-bar'],
  ['et format uten tavle som pågår', round('singles_matchplay', 'active'), 'kicker-top-bar'],
])('vår topp fra første tegning, og iPhonens kommer aldri: %s', async (_name, bundle, top) => {
  const land = await openResults(bundle);

  expect(screen.getByTestId('leaderboard-loading')).toBeTruthy();
  expect(screen.getByTestId('kicker-top-bar')).toBeTruthy();
  expect(screen.getByText('Resultater')).toBeTruthy();
  expect(phoneTopHidden()).toBe(true);

  await land();
  await waitFor(() => expect(screen.getByTestId('leaderboard-screen')).toBeTruthy());
  expect(screen.getByTestId(top)).toBeTruthy();
  expect(screen.getByTestId('header-back')).toBeTruthy();
  expect(phoneTopHidden()).toBe(true);
});
