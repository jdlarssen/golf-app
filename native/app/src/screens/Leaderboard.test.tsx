// Native N4 (#1828): den ene render-testen (Type C) på leaderboard-skjermen.
//
// Den svarer på det ingen ren funksjon kan svare på: at slagene fra den lokale
// basen faktisk går gjennom adapteren og den DELTE motoren og kommer ut som
// rader på skjermen — med spillerne i motorens rekkefølge, ikke rosterets.
// Tallene selv er dekket av Type A-testene og av 1176 tester i `lib/scoring`.
//
// Alt utenfor skjermen er mocket (nett, SQLite, realtime); adapteren, motoren
// og reveal-predikatet er ekte delt kode.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { bottomPadding, setBottomInset } from '../test/safeAreaMock';
import { ResultView } from '../components/leaderboard/ResultView';
import { fours, nassauResult } from '../../../../lib/leaderboard/__fixtures__/nassauResult';
import type { ModeResult } from '../../../../lib/scoring/modes/types';
import type { Settlement } from '../../../../lib/scoring/settlement';
import type { GameBundle } from '../data/gameBundle';
import { soloBoardFor } from '../lib/soloBoard';
import { teamBoardFor } from '../lib/teamBoard';
import type { ScreenProps } from '../navigation';
import { stackNavigation } from '../test/stackNavigation';
import { fireForeground, isDeviceOnline } from '../test/syncTriggersMock';
import { Leaderboard, LeaderboardBody } from './Leaderboard';
import { patsomeBoardFor } from '../lib/patsomeBoard';
import { expectBarFollowsTheRule } from '../test/fixedBar';

const GAME_ID = 'game-1';

const bundleGame = {
  id: GAME_ID,
  name: 'Torsdagsrunden',
  status: 'active',
  gameMode: 'stableford',
  modeConfig: { kind: 'stableford', team_size: 1, points_table: 'standard' },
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
};

// Par 4 på alle hull, banehandicap 0: 4 slag = 2 poeng, 6 slag = 0 poeng.
// Makkeren taster bedre enn meg, så motoren skal sette HAM øverst.
/** Et annet spill enn standardbundelen, når en test trenger det. */
const mockBundleOverride: { current: unknown } = { current: null };

const mockBundle = {
  game: bundleGame,
  players: [
    {
      userId: 'me',
      name: 'Meg Selv',
      nickname: null,
      teamNumber: null,
      flightNumber: null,
      courseHandicap: 0,
      teeGender: 'mens',
      submittedAt: null,
      approvedAt: null,
      rejectionReason: null,
      withdrawnAt: null,
    },
    {
      userId: 'mate',
      name: 'Makker Makkersen',
      nickname: null,
      teamNumber: null,
      flightNumber: null,
      courseHandicap: 0,
      teeGender: 'mens',
      submittedAt: null,
      approvedAt: null,
      rejectionReason: null,
      withdrawnAt: null,
    },
  ],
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
};

const mockLocalScores = [
  { userId: 'me', holeNumber: 1, strokes: 6 },
  { userId: 'mate', holeNumber: 1, strokes: 4 },
  { userId: 'me', holeNumber: 2, strokes: 4 },
  { userId: 'mate', holeNumber: 2, strokes: 4 },
].map((row) => ({
  id: `${GAME_ID}:${row.userId}:${row.holeNumber}`,
  gameId: GAME_ID,
  putts: null,
  enteredBy: 'me',
  clientUpdatedAt: '2026-08-30T10:00:00.000Z',
  serverUpdatedAt: null,
  ...row,
}));

// #3174: slagene i de to spillene på en delt cup-dag.
const mockSplitDay: { front: typeof mockLocalScores | null; back: typeof mockLocalScores | null } = { front: null, back: null };

// #2756: et ferdig spill der ingen slag er ført.
const mockNoScores = { on: false };

// #2561: oppgjørsbryteren (rot-`lib/launchRules.ts`), styrt per test.
const mockSettlement = { on: false };
jest.mock('../../../../lib/launchRules', () => ({
  get SHOW_SETTLEMENT_IN_APP() {
    return mockSettlement.on;
  },
}));
beforeEach(() => {
  mockSettlement.on = false;
});
jest.mock('../supabase', () => require('../test/supabaseMock'));
// #2579: tavla vet hvem som ser den («DU», stripa), og stripa står over sikker sone.
jest.mock('../session', () => ({ useSession: () => ({ userId: 'me', email: null }) }));
// #3042 K16-4: adminsvaret, bare hentet for en seer som ikke spiller.
const mockFetchOwnProfile = jest.fn((..._args: unknown[]): Promise<unknown> => Promise.resolve({ isAdmin: false }));
jest.mock('../data/profile', () => ({
  fetchOwnProfile: (...args: unknown[]) => mockFetchOwnProfile(...args),
}));
jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
// #2201: merk-lest har sin egen test; manuell mock i lib/__mocks__/.
jest.mock('../lib/useMarkVisitRead');
jest.mock('../data/gameBundle', () => ({
  loadGameBundle: jest.fn(async () => mockBundleOverride.current ?? mockBundle),
  refreshGameBundle: jest.fn(async () => mockBundleOverride.current ?? mockBundle),
}));
jest.mock('../data/seedScores', () => ({ seedGameScores: jest.fn(async () => 0) }));
// Wolf-valgene (#2255 PR 3b): testen styrer når og om de kommer.
const mockFetchWolfChoices = jest.fn();
jest.mock('../data/choices', () => ({
  fetchWolfChoices: (...args: unknown[]) => mockFetchWolfChoices(...args),
  fetchBingoBangoBongoHoles: jest.fn(async () => []),
}));
// #2632: historien som kommer mens tavla står åpen; testen styrer kanalen.
const mockSubscribeGameStatus = jest.fn((..._args: unknown[]) => () => undefined);
jest.mock('../data/realtime', () => ({
  subscribeGameScores: jest.fn(() => () => undefined),
  subscribeGameStatus: (...args: unknown[]) => mockSubscribeGameStatus(...args),
}));
jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));
jest.mock('../data/db', () => ({
  getDb: jest.fn(async () => ({})),
  listScoresForGame: jest.fn(async (_db: unknown, gameId: string) =>
    mockNoScores.on ? [] : mockSplitDay.front && gameId === 'front9-game' ? mockSplitDay.front : mockSplitDay.back ?? mockLocalScores,
  ),
  // #2751: et utslagsvalg i køen. Tavla skal ikke lese det.
  listPendingTeeStarters: jest.fn(async () => [
    { gameId: 'game-1', teamNumber: 1, teeStarterId: 'me', pending: true, attemptCount: 0 },
  ]),
}));
jest.mock('@react-navigation/native', () => ({

  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
  useIsFocused: () => true,
}));

/** Verdien i én celle, som tekst. */
function cell(rowKey: string, columnKey: string): string {
  return String(
    screen.getByTestId(`leaderboard-table-row-${rowKey}-${columnKey}`).props.children,
  );
}

/** Rekkefølgen på lagtavlas kort (#2579 PR 2), som lagnumre. */
function teamOrder(): string[] {
  return screen
    .getAllByTestId(/^team-row-\d+$/)
    .map((row) => String(row.props.testID).replace('team-row-', ''));
}

/** Rekkefølgen på tavlas rader (#2579), som userId-er. */
function boardOrder(): string[] {
  return screen
    .getAllByTestId(/^board-row-[a-z]+$/)
    .map((row) => String(row.props.testID).replace('board-row-', ''));
}

const mockNavigate = jest.fn();

/** Tavla åpnet fra spillets side (#2746): verken hull eller kort ligger under. */
const FROM_GAME = [
  { name: 'Home' },
  { name: 'GameHome', params: { gameId: GAME_ID } },
  { name: 'Leaderboard', params: { gameId: GAME_ID } },
];

async function renderLeaderboard(nav = stackNavigation(FROM_GAME)) {
  await render(
    <Leaderboard
      {...({
        route: { params: { gameId: GAME_ID } },
        navigation: { ...nav, navigate: mockNavigate, setParams: jest.fn(), setOptions: jest.fn() },
      } as unknown as ScreenProps<'Leaderboard'>)}
    />,
  );
  return nav;
}

describe('Leaderboard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // #3174: slettes cupen, mister kortet flagget, men beholder lagballen.
  describe('scorekortet til en gruppe i en cup', () => {
    const card = (tournamentId: string | null) => ({
      ...mockBundle,
      game: {
        ...bundleGame,
        name: 'Gruppe 2',
        status: 'finished',
        gameMode: 'solo_strokeplay',
        modeConfig: { kind: 'solo_strokeplay', team_size: 1, team_ball: [{ from: 1, to: 9, format: 'foursomes_matchplay' }] },
        tournamentId,
      },
    });
    afterEach(() => {
      mockBundleOverride.current = null;
    });

    it('uten cup: ingen plassering, bare hvor slagene står', async () => {
      mockBundleOverride.current = card(null);
      await renderLeaderboard();
      await waitFor(() => expect(screen.getByTestId('group-card-without-cup')).toBeTruthy());
      expect(screen.getByText(/Gruppe 2 er ferdig/)).toBeTruthy();
      expect(screen.queryByTestId('leaderboard-table')).toBeNull();
      expect(screen.queryByTestId('leaderboard-screen')).toBeNull();
    });

    it('med cup: videre til cupen', async () => {
      mockBundleOverride.current = card('cup-1');
      const nav = await renderLeaderboard();
      await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('Cup', { cupId: 'cup-1' }));
    });
  });

  it('regner ut poengtabellen fra de lokale slagene og tegner motorens rekkefølge', async () => {
    await renderLeaderboard();

    await waitFor(() => {
      expect(screen.getByTestId('leaderboard-table')).toBeTruthy();
    });

    // Makkeren: 2 + 2 poeng, plass 1. Meg: 0 + 2 poeng, plass 2. Rekkefølgen
    // og plasseringen kommer fra motoren — appen sorterer ikke om. Tavla
    // (#2579) tegner dem.
    expect(boardOrder()).toEqual(['mate', 'me']);
    expect(screen.getByTestId('board-row-mate-place')).toHaveTextContent('1');
    expect(screen.getByTestId('board-row-mate-name')).toHaveTextContent('Makker Makkersen', { exact: false });
    expect(screen.getByTestId('board-row-mate-total')).toHaveTextContent('4');

    expect(screen.getByTestId('board-row-me-place')).toHaveTextContent('2');
    expect(screen.getByTestId('board-row-me-name')).toHaveTextContent('Meg Selv', { exact: false });
    expect(screen.getByTestId('board-row-me-total')).toHaveTextContent('2');

    // Stripas knapp går til neste hull, som Hjem-kortet: jeg har ført 1 og 2.
    await fireEvent.press(screen.getByTestId('board-strip-action'));
    expect(mockNavigate).toHaveBeenCalledWith(
      'Hole',
      expect.objectContaining({ gameId: GAME_ID, holeNumber: 3 }),
    );

    // Ingen kanal nummer to: skjermen henger på abonnementet appen alt har.
    const { subscribeGameScores } = require('../data/realtime') as {
      subscribeGameScores: jest.Mock;
    };
    expect(subscribeGameScores).toHaveBeenCalledTimes(1);
    expect(subscribeGameScores.mock.calls[0]![0]).toBe(GAME_ID);

    // #2093: kanalen tilbake etter et brudd → slagene hentes på nytt.
    const { seedGameScores } = require('../data/seedScores') as {
      seedGameScores: jest.Mock;
    };
    expect(seedGameScores).toHaveBeenCalledTimes(1);
    await act(async () => {
      subscribeGameScores.mock.calls[0]![1].onResubscribed();
    });
    expect(seedGameScores).toHaveBeenCalledTimes(2);

    // #2228: appen kom i forgrunnen og sokkelen overlevde. Slagene og spillet
    // hentes likevel på nytt, uten en ny kanal.
    const { refreshGameBundle } = require('../data/gameBundle') as {
      refreshGameBundle: jest.Mock;
    };
    const bundleCalls = refreshGameBundle.mock.calls.length;
    await act(async () => {
      fireForeground();
    });
    expect(seedGameScores).toHaveBeenCalledTimes(3);
    expect(refreshGameBundle).toHaveBeenCalledTimes(bundleCalls + 1);
    expect(subscribeGameScores).toHaveBeenCalledTimes(1);
  });

  // #2746: hull → tavla → stripa → hull. Hullet ligger alt under tavla, så
  // stripa går tilbake dit i stedet for å legge et hull til oppå.
  it('stripas hull går tilbake til hullet som alt ligger under tavla', async () => {
    const nav = await renderLeaderboard(
      stackNavigation([
        { name: 'Home' },
        { name: 'GameHome', params: { gameId: GAME_ID } },
        { name: 'Hole', params: { gameId: GAME_ID, holeNumber: 2 } },
        { name: 'Leaderboard', params: { gameId: GAME_ID } },
      ]),
    );
    await waitFor(() => expect(screen.getByTestId('board-strip-action')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('board-strip-action'));
    expect(nav.popTo).toHaveBeenCalledWith('Hole', expect.objectContaining({ gameId: GAME_ID, holeNumber: 3 }));
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});

// #3113: på en avsluttet runde åpner raden kortet til spilleren. Reaksjonene
// (#2754) er tatt ut av appen: raden er ingen reaksjonsknapp lenger, live eller
// avsluttet.
describe('Leaderboard — kortet etter runden (#3113)', () => {
  beforeEach(() => {
    mockBundleOverride.current = null;
    mockNavigate.mockClear();
  });

  const finished = () => ({ ...mockBundle, game: { ...bundleGame, status: 'finished' } });

  it('avsluttet tavle: hver rad har pila, og raden åpner kortet til spilleren', async () => {
    mockBundleOverride.current = finished();
    await renderLeaderboard();
    await screen.findByTestId('solo-board');
    expect(screen.getByTestId('board-row-mate-chevron')).toBeTruthy();
    expect(screen.getByTestId('board-row-me-chevron')).toBeTruthy();
    const row = screen.getByTestId('board-row-mate');
    expect(row).toHaveProp('accessibilityRole', 'button');
    expect(row).toHaveProp('accessibilityHint', 'Se kortet til Makker');
    await fireEvent.press(row);
    expect(mockNavigate).toHaveBeenLastCalledWith('RoundCard', { gameId: GAME_ID, userId: 'mate' });
  });

  it('live tavle: ingen pil, raden er ingen knapp, og ingen reaksjonsstripe', async () => {
    await renderLeaderboard();
    await screen.findByTestId('solo-board');
    expect(screen.queryByTestId('board-row-mate-chevron')).toBeNull();
    const row = screen.getByTestId('board-row-mate');
    expect(row.props.accessibilityRole).toBeUndefined();
    await fireEvent.press(row);
    expect(screen.queryByTestId('reaction-strip')).toBeNull();
    expect(screen.queryByTestId('reaction-hint')).toBeNull();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('avsluttet tavle: et trykk gir heller ingen reaksjonsstripe', async () => {
    mockBundleOverride.current = finished();
    await renderLeaderboard();
    await fireEvent.press(await screen.findByTestId('board-row-me'));
    expect(screen.queryByTestId('reaction-strip')).toBeNull();
    expect(screen.queryByTestId(/^reaction-plate-/, { includeHiddenElements: true })).toBeNull();
  });

  it('en arrangør som ikke spilte, får ingen pil på den avsluttede tavla', async () => {
    mockBundleOverride.current = {
      ...finished(),
      players: mockBundle.players.map((player) =>
        player.userId === 'me' ? { ...player, userId: 'annen' } : player,
      ),
    };
    await renderLeaderboard();
    await screen.findByTestId('solo-board');
    expect(screen.queryByTestId('board-row-mate-chevron')).toBeNull();
    expect(screen.getByTestId('board-row-mate').props.accessibilityRole).toBeUndefined();
  });

  // #3042 K16-4: RLS gir admin alle slag, så raden åpner kortet også for hen.
  it('en admin som ikke spilte, får pila og åpner kortet til spilleren', async () => {
    mockFetchOwnProfile.mockImplementationOnce(() => Promise.resolve({ isAdmin: true }));
    mockBundleOverride.current = {
      ...finished(),
      players: mockBundle.players.map((player) =>
        player.userId === 'me' ? { ...player, userId: 'annen' } : player,
      ),
    };
    await renderLeaderboard();
    await screen.findByTestId('board-row-mate-chevron');
    await fireEvent.press(screen.getByTestId('board-row-mate'));
    expect(mockNavigate).toHaveBeenLastCalledWith('RoundCard', { gameId: GAME_ID, userId: 'mate' });
  });

  // PR 2: tavlene uten egen tavlevisning går samme vei til skjermen.
  it.each([
    ['nassau', { kind: 'nassau', team_size: 1, nassau_scoring: 'net' }, 'nassau-row-mate', 'mate'],
    ['singles_matchplay', { kind: 'singles_matchplay', team_size: 1, teams_count: 2 }, 'match-side2-open', 'mate'],
  ])('avsluttet %s: et trykk åpner kortet til spilleren', async (gameMode, modeConfig, target, userId) => {
    const players = mockBundle.players.map((player, i) => ({ ...player, teamNumber: i + 1 }));
    mockBundleOverride.current = { ...mockBundle, players, game: { ...bundleGame, status: 'finished', gameMode, modeConfig } };
    await renderLeaderboard();
    await fireEvent.press(await screen.findByTestId(target));
    expect(mockNavigate).toHaveBeenLastCalledWith('RoundCard', { gameId: GAME_ID, userId });
  });

  it('avsluttet lagtavle: kortet til laget åpner scorekortet, med den første på navnelinja', async () => {
    mockBundleOverride.current = {
      ...finished(),
      game: {
        ...bundleGame,
        status: 'finished',
        gameMode: 'texas_scramble',
        modeConfig: { kind: 'texas_scramble', team_size: 2, teams_count: 2, team_handicap_pct: 25 },
      },
      players: [
        { ...mockBundle.players[0], teamNumber: 1 },
        { ...mockBundle.players[1], teamNumber: 1 },
        { ...mockBundle.players[1], userId: 'rival-a', name: 'Rival Ravn', teamNumber: 2 },
        { ...mockBundle.players[1], userId: 'rival-b', name: 'Rita Rask', teamNumber: 2 },
      ],
    };
    await renderLeaderboard();
    await screen.findByTestId('team-board');
    await expectBarFollowsTheRule({ area: 'leaderboard-area', scroll: 'leaderboard-screen', bar: 'board-strip' });
    expect(screen.getByTestId('team-row-1-chevron')).toBeTruthy();
    const card = screen.getByTestId('team-row-1');
    expect(card).toHaveProp('accessibilityRole', 'button');
    await fireEvent.press(card);
    // Ditt lag: du står først på navnelinja («Deg, Makker»).
    expect(mockNavigate).toHaveBeenLastCalledWith('RoundCard', { gameId: GAME_ID, userId: 'me' });
  });
});

describe('Leaderboard — ferdig tavle (#2579)', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
  });
  afterEach(() => {
    mockBundleOverride.current = null;
  });

  // #2751: skjermen, ikke bare kroppen. Valget i køen holder ikke tavla igjen.
  it('Patsome: tavla og stripa tegnes selv om et utslagsvalg venter', async () => {
    mockBundleOverride.current = {
      ...mockBundle,
      game: {
        ...bundleGame,
        gameMode: 'patsome',
        modeConfig: { kind: 'patsome', team_size: 2, teams_count: 2, patsome_scoring: 'net' },
      },
    };
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('patsome-board')).toBeTruthy());
    expect(screen.getByTestId('board-strip-action')).toBeTruthy();
    const { listPendingTeeStarters } = require('../data/db') as { listPendingTeeStarters: jest.Mock };
    expect(listPendingTeeStarters).not.toHaveBeenCalled();
  });

  it('stripas knapp åpner scorekortet', async () => {
    mockBundleOverride.current = { ...mockBundle, game: { ...bundleGame, status: 'finished' } };
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('board-strip-action')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('board-strip-action'));
    expect(mockNavigate).toHaveBeenCalledWith('Scorecard', { gameId: GAME_ID });
  });
});

// #3174: leveringen for hull 10–18 på en delt cup-dag gjelder også 1–9, som er et annet spill.
describe('Leaderboard — stripa for hull 10–18 på en delt cup-dag (#3174)', () => {
  const strokes = (holes: number[]) =>
    holes.flatMap((holeNumber) =>
      ['me', 'mate'].map((userId) => ({ ...mockLocalScores[0]!, id: `${userId}:${holeNumber}`, userId, holeNumber, strokes: 4 })),
    );
  const open = async (front: number[], deliveredAt: string | null = null) => {
    mockSplitDay.front = strokes(front);
    mockSplitDay.back = strokes([10, 11, 12, 13, 14, 15, 16, 17, 18]);
    mockBundleOverride.current = {
      ...mockBundle,
      game: {
        ...bundleGame,
        gameMode: 'best_ball',
        modeConfig: { kind: 'best_ball', team_size: 2, teams_count: 1 },
        holeRange: { from: 10, to: 18 },
        tournamentId: 'cup-1',
      },
      players: mockBundle.players.map((player) => ({ ...player, teamNumber: 1 })),
      segmentSibling: { gameId: 'front9-game', gameMode: 'best_ball', holeSegment: 'front9', mySubmittedAt: deliveredAt, myTeamNumber: 1 },
    };
    await renderLeaderboard();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    return screen.findByTestId('board-strip-action');
  };
  beforeEach(() => mockNavigate.mockClear());
  afterEach(() => {
    mockBundleOverride.current = null;
    mockSplitDay.front = mockSplitDay.back = null;
  });

  it('1–9 er ikke begynt: stripa går til hull 1 i det andre spillet', async () => {
    const button = await open([]);
    expect(button).toHaveTextContent('Hull 1');
    await fireEvent.press(button);
    expect(mockNavigate).toHaveBeenCalledWith('Hole', { gameId: 'front9-game', holeNumber: 1 });
  });

  it.each<[string, number[], string | null]>([
    ['begynt', [1, 2], null],
    ['levert', [], '2027-01-01T10:00:00.000Z'],
  ])('1–9 er %s: stripa leverer', async (_what, front, deliveredAt) => {
    const button = await open(front, deliveredAt);
    await fireEvent.press(button);
    expect(mockNavigate).toHaveBeenCalledWith('Scorecard', { gameId: GAME_ID });
  });
});

// #2632: historien fra pressetribunen. Sitatet i båndets forlengelse øverst, hele
// historien nederst, og begge kommer av seg selv mens tavla står åpen.
describe('Leaderboard — historien fra pressetribunen (#2632)', () => {
  const REPORT = 'Tre par på rad la grunnlaget. Så kom regnet.\nBak henne ble det jevnt.';
  const finished = (overrides: Record<string, unknown> = {}) => ({
    ...mockBundle,
    game: { ...bundleGame, status: 'finished', roundReport: REPORT, ...overrides },
  });

  beforeEach(() => {
    mockNavigate.mockClear();
    mockSubscribeGameStatus.mockClear();
  });
  const realScrollTo = (require('react-native').ScrollView as { prototype: { scrollTo?: unknown } })
    .prototype.scrollTo;
  afterEach(() => {
    mockBundleOverride.current = null;
    jest.restoreAllMocks();
    (require('react-native').ScrollView as { prototype: { scrollTo?: unknown } }).prototype.scrollTo =
      realScrollTo;
  });

  it('solo: sitatet øverst, og hele historien etter tavla', async () => {
    mockBundleOverride.current = finished();
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('round-report')).toBeTruthy());

    expect(screen.getByTestId('round-report-quote-text')).toHaveTextContent(
      '«Tre par på rad la grunnlaget.»',
    );
    expect(screen.getByTestId('round-report-quote-link')).toBeTruthy();
    const card = screen.getByTestId('round-report');
    expect(card).toHaveTextContent('Fra pressetribunen', { exact: false });
    // Teksten ordrett: første setning står i kortet òg, og begge avsnitt er med.
    expect(card).toHaveTextContent('Tre par på rad la grunnlaget. Så kom regnet.', { exact: false });
    expect(card).toHaveTextContent('Bak henne ble det jevnt.', { exact: false });
    expect(card).toHaveTextContent('Skrevet av AI ut fra slagene dere førte.', { exact: false });
    // Sitatet først, kortet sist (etter tavla).
    const order = screen.getAllByTestId(/^(round-report-quote|board-row-mate-place|round-report)$/);
    expect(order.map((n) => n.props.testID)).toEqual([
      'round-report-quote',
      'board-row-mate-place',
      'round-report',
    ]);
  });

  it('solo med sideturnering: kortet står etter sideturneringen', async () => {
    mockBundleOverride.current = finished({
      sideTournamentEnabled: true,
      sideLdCount: 1,
      sideCtpCount: 1,
      sideDisabledCategories: [],
    });
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('round-report')).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId('side-tournament-section')).toBeTruthy());
    const order = screen.getAllByTestId(
      /^(round-report-quote|board-row-mate-place|side-tournament-section|round-report)$/,
    );
    expect(order.map((n) => n.props.testID)).toEqual([
      'round-report-quote',
      'board-row-mate-place',
      'side-tournament-section',
      'round-report',
    ]);
  });

  it('#3198: en cupmatch over ni hull uten hullkonkurranser har sideturneringen sin', async () => {
    mockBundleOverride.current = finished({
      sideTournamentEnabled: true,
      sideLdCount: 0,
      sideCtpCount: 0,
      sideDisabledCategories: [],
      holeRange: { from: 1, to: 9 },
    });
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('round-report')).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId('side-tournament-section')).toBeTruthy());
  });

  it('lenka under sitatet ruller til kortet', async () => {
    const ScrollView = require('react-native').ScrollView as { prototype: { scrollTo?: unknown } };
    const scrollTo = jest.fn();
    ScrollView.prototype.scrollTo = scrollTo;
    mockBundleOverride.current = finished();
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('round-report')).toBeTruthy());
    await act(async () => {
      fireEvent(screen.getByTestId('round-report'), 'layout', {
        nativeEvent: { layout: { x: 0, y: 640, width: 366, height: 300 } },
      });
    });

    await fireEvent.press(screen.getByTestId('round-report-quote-link'));

    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ y: 628 }));
  });

  it('lagtavla: sitatet og kortet vises', async () => {
    mockBundleOverride.current = finished({
      gameMode: 'best_ball',
      modeConfig: { kind: 'best_ball', team_size: 2, teams_count: 2 },
    });
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('round-report')).toBeTruthy());
    expect(screen.getByTestId('round-report-quote')).toBeTruthy();
  });

  it('formater uten egen tavle (skins): sitatet under resultatets topp, kortet nederst', async () => {
    mockBundleOverride.current = finished({
      gameMode: 'skins',
      modeConfig: { kind: 'skins', team_size: 1, skins_scoring: 'net' },
    });
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('round-report')).toBeTruthy());
    expect(screen.getByTestId('result-hero')).toBeTruthy();
    expect(screen.queryByTestId('leaderboard-subtitle')).toBeNull();
    expect(screen.getByTestId('round-report-quote')).toBeTruthy();
    expect(screen.queryByTestId('board-strip-action')).toBeNull();
  });

  it('ferdig spill uten historie: verken sitat eller kort', async () => {
    mockBundleOverride.current = finished({ roundReport: null });
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('board-row-mate-place')).toBeTruthy());
    expect(screen.queryByTestId('round-report-quote')).toBeNull();
    expect(screen.queryByTestId('round-report')).toBeNull();
  });

  it('aktivt spill med historie i raden: verken sitat eller kort', async () => {
    mockBundleOverride.current = finished({ status: 'active' });
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('board-row-mate-place')).toBeTruthy());
    expect(screen.queryByTestId('round-report-quote')).toBeNull();
    expect(screen.queryByTestId('round-report')).toBeNull();
    expect(mockSubscribeGameStatus).not.toHaveBeenCalled();
  });

  it('historien kommer mens tavla står åpen: sitat og kort uten trykk, og kanalen lukkes', async () => {
    const stop = jest.fn();
    mockSubscribeGameStatus.mockReturnValue(stop);
    mockBundleOverride.current = finished({ roundReport: null });
    await renderLeaderboard();
    await waitFor(() => expect(mockSubscribeGameStatus).toHaveBeenCalledTimes(1));
    expect(mockSubscribeGameStatus.mock.calls[0]![0]).toBe(GAME_ID);
    expect(screen.queryByTestId('round-report')).toBeNull();

    // Sveipet er ferdig: raden har fått historien.
    mockBundleOverride.current = finished();
    await act(async () => {
      (mockSubscribeGameStatus.mock.calls[0]![1] as { onUpdate: () => void }).onUpdate();
    });

    await waitFor(() => expect(screen.getByTestId('round-report')).toBeTruthy());
    expect(screen.getByTestId('round-report-quote')).toBeTruthy();
    await waitFor(() => expect(stop).toHaveBeenCalled());
  });

  it('kanalen som kommer tilbake etter et brudd henter på nytt', async () => {
    mockSubscribeGameStatus.mockReturnValue(() => undefined);
    mockBundleOverride.current = finished({ roundReport: null });
    await renderLeaderboard();
    await waitFor(() => expect(mockSubscribeGameStatus).toHaveBeenCalledTimes(1));
    mockBundleOverride.current = finished();
    await act(async () => {
      (mockSubscribeGameStatus.mock.calls[0]![1] as { onResubscribed: () => void }).onResubscribed();
    });
    await waitFor(() => expect(screen.getByTestId('round-report')).toBeTruthy());
  });

  it('ferdig spill som alt har historien: ingen kanal', async () => {
    mockBundleOverride.current = finished();
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('round-report')).toBeTruthy());
    expect(mockSubscribeGameStatus).not.toHaveBeenCalled();
  });
});

describe('Leaderboard — hentingen av slagene (#2255 PR 3a)', () => {
  it('feiler den (uten nett): tavla fra telefonens slag, og en linje som sier det', async () => {
    const { seedGameScores } = require('../data/seedScores') as { seedGameScores: jest.Mock };
    seedGameScores.mockRejectedValueOnce(new Error('nett'));
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('leaderboard-seed-failed')).toBeTruthy());
    expect(screen.getByTestId('leaderboard-table')).toBeTruthy();
  });

  it('lykkes den: ingen linje', async () => {
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('leaderboard-table')).toBeTruthy());
    expect(screen.queryByTestId('leaderboard-seed-failed')).toBeNull();
  });
});

describe('Leaderboard — Wolf-valgene (#2255 PR 3b)', () => {
  const wolfBundle = () => ({
    ...mockBundle,
    game: {
      ...mockBundle.game,
      gameMode: 'wolf',
      modeConfig: { kind: 'wolf', team_size: 1, teams_count: 4, wolf_scoring: 'net' },
    },
  });

  afterEach(() => {
    mockBundleOverride.current = null;
    mockFetchWolfChoices.mockReset();
  });

  // #1954 D2: uten lagret kopi og uten svar (tidstaket) sto bare «Fikk ikke
  // tak i spillet.», uten en vei videre. Nå har den «Prøv igjen», som Spill-hjem.
  it('spillet kom ikke, og ingenting er lagret: «Prøv igjen» henter på nytt', async () => {
    isDeviceOnline.mockReturnValueOnce(false); // ellers prøver siden én gang til av seg selv
    const { loadGameBundle, refreshGameBundle } = require('../data/gameBundle') as {
      loadGameBundle: jest.Mock;
      refreshGameBundle: jest.Mock;
    };
    loadGameBundle.mockResolvedValueOnce(undefined);
    refreshGameBundle.mockRejectedValueOnce(new TypeError('Network request failed (timeout)'));
    await renderLeaderboard();
    await waitFor(() =>
      expect(screen.getByTestId('game-retry')).toBeTruthy(),
    );
    await fireEvent.press(screen.getByTestId('game-retry'));
    await waitFor(() => expect(screen.queryByTestId('game-error')).toBeNull());
  });

  it('mens første henting går: et hjul, ikke «Fikk ikke tak i valgene»', async () => {
    mockBundleOverride.current = wolfBundle();
    mockFetchWolfChoices.mockReturnValue(new Promise(() => undefined));
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('leaderboard-spinner')).toBeTruthy());
    expect(screen.queryByTestId('leaderboard-missing-choices')).toBeNull();
  });

  // #1954 D3 (kontrollrunden på #2624): formatene uten egen tavle (matchplay,
  // Wolf, Nassau, Skins, BBB) står i en vanlig rullevisning, og den skal ende
  // over systemlinja.
  it('rullevisningen for Wolf ender over systemlinja', async () => {
    mockBundleOverride.current = wolfBundle();
    mockFetchWolfChoices.mockResolvedValue([]);
    setBottomInset(48);
    try {
      await renderLeaderboard();
      await waitFor(() => expect(screen.getByTestId('leaderboard-screen')).toBeTruthy());
      expect(bottomPadding('leaderboard-screen')).toBe(20 + 48);
    } finally {
      setBottomInset(0);
    }
  });

  it('når hentingen feiler: den ærlige beskjeden', async () => {
    mockBundleOverride.current = wolfBundle();
    mockFetchWolfChoices.mockRejectedValue(new Error('nett'));
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('leaderboard-missing-choices')).toBeTruthy());
    expect(screen.getByTestId('leaderboard-missing-choices')).toHaveTextContent(
      'Fikk ikke tak i valgene som avgjør poengene. Tabellen kommer når nettet er tilbake.',
    );
  });
});

describe('LeaderboardBody', () => {
  const withGame = (overrides: Record<string, unknown>) =>
    ({ ...mockBundle, game: { ...bundleGame, ...overrides } }) as never;

  // #1978: best ball er det ene formatet der webben klipper den LIVE tabellen
  // til første halvdel. Fikstur med to lag på par 4 og banehandicap 0, så
  // tallene er lette å regne i hodet: lag 1 fører 4 på hvert hull, lag 2 fører
  // 5. Front 9 = 36 mot 45; hele runden = 72 mot 90. Forskjellen mellom de to
  // ER regresjonen.
  const BEST_BALL_TEAMS = [
    { userId: 'me', name: 'Meg Selv', teamNumber: 1, strokes: 4 },
    { userId: 'mate', name: 'Makker Makkersen', teamNumber: 1, strokes: 5 },
    { userId: 'rival', name: 'Rival Rivalsen', teamNumber: 2, strokes: 5 },
    { userId: 'rival2', name: 'Andre Rival', teamNumber: 2, strokes: 6 },
  ];

  const bestBallBundle = (holesScored: number) =>
    ({
      ...mockBundle,
      game: {
        ...bundleGame,
        gameMode: 'best_ball',
        modeConfig: { kind: 'best_ball', team_size: 2, teams_count: 2 },
        status: 'active',
        scoreVisibility: 'live',
      },
      players: BEST_BALL_TEAMS.map((p) => ({
        userId: p.userId,
        name: p.name,
        nickname: null,
        teamNumber: p.teamNumber,
        flightNumber: 1,
        courseHandicap: 0,
        teeGender: 'mens',
        submittedAt: null,
        approvedAt: null,
        rejectionReason: null,
        withdrawnAt: null,
      })),
      _holesScored: holesScored,
    }) as never;

  // `holesByTeam` overstyrer antallet for enkeltlag (#1982: lag 2 henger etter).
  const bestBallScores = (holesScored: number, holesByTeam: Record<number, number> = {}) =>
    BEST_BALL_TEAMS.flatMap((p) =>
      Array.from({ length: holesByTeam[p.teamNumber] ?? holesScored }, (_, i) => ({
        id: `${GAME_ID}:${p.userId}:${i + 1}`,
        gameId: GAME_ID,
        userId: p.userId,
        holeNumber: i + 1,
        strokes: p.strokes,
        putts: null,
        enteredBy: p.userId,
        clientUpdatedAt: '2026-08-30T10:00:00.000Z',
        serverUpdatedAt: null,
      })),
    );

  // Lagtavla (#2579 PR 2) får modellen fra skjermen, som i appen.
  const bestBallBody = (holesScored: number, holesByTeam: Record<number, number> = {}) => {
    const bundle = bestBallBundle(holesScored);
    const scores = bestBallScores(holesScored, holesByTeam);
    return { bundle, scores, teamBoard: teamBoardFor({ bundle, scores, userId: 'me' }) };
  };

  it('klipper best ball til front 9 mens runden går — som nettsiden', async () => {
    // Alle 18 hull ført. Webben viser likevel bare front 9 og skriver at
    // resten kommer når arrangøren avslutter; appen viste 18-hulls-summen.
    await render(<LeaderboardBody {...bestBallBody(18)} />);

    expect(screen.getByTestId('leaderboard-first-half-locked')).toBeTruthy();
    // 36/45 er ni-hulls-summen. 72/90 ville vært lekkasjen.
    expect(teamOrder()).toEqual(['1', '2']);
    expect(screen.getByTestId('team-row-1-total')).toHaveTextContent('36');
    expect(screen.getByTestId('team-row-2-total')).toHaveTextContent('45');
    // Hullene står ved summen (#1982), og teller bare front 9.
    expect(screen.getByTestId('team-row-1-under')).toHaveTextContent(/^9\D/);
    expect(screen.getByTestId('team-row-2-under')).toHaveTextContent(/^9\D/);
  });

  it('lister trukne spillere under den ferdige best ball-tavla, som nettsiden (#1954 A3)', async () => {
    // Best ball viser lista bare når spillet er ferdig (webbens `full`); regelen
    // per visning er testet som ren funksjon i `withdrawnBoard.test.ts`.
    const bundle = bestBallBundle(18) as unknown as {
      game: Record<string, unknown>;
      players: { userId: string; withdrawnAt: string | null }[];
    };
    bundle.game = { ...bundle.game, status: 'finished' };
    bundle.players = bundle.players.map((p) =>
      p.userId === 'rival2' ? { ...p, withdrawnAt: '2026-08-30T11:00:00.000Z' } : p,
    );
    const scores = bestBallScores(18);
    await render(
      <LeaderboardBody
        bundle={bundle as never}
        scores={scores}
        teamBoard={teamBoardFor({ bundle: bundle as never, scores, userId: 'me' })}
      />,
    );

    const section = screen.getByTestId('withdrawn-players');
    expect(section).toHaveTextContent(/^Trukne spillere/);
    expect(screen.getByTestId('withdrawn-player-rival2')).toHaveTextContent('Andre RivalTrukket');
    expect(screen.queryByTestId('withdrawn-player-me')).toBeNull();
  });

  it('viser hvor mange hull hvert lag har spilt når lagene er ulikt langt (#1982)', async () => {
    // Lag 1 er gjennom hull 9 og åpner porten; lag 2 har ført 7. Motoren
    // teller hullene som mangler som 0, så lag 2 leder på 35 mot 36. Uten
    // hullene ved summen sa ingenting på skjermen at summene gjelder ulikt antall hull.
    await render(<LeaderboardBody {...bestBallBody(9, { 2: 7 })} />);

    expect(screen.getByTestId('leaderboard-first-half-locked')).toBeTruthy();
    expect(teamOrder()).toEqual(['2', '1']);
    expect(screen.getByTestId('team-row-1-under')).toHaveTextContent(/^9\D/);
    expect(screen.getByTestId('team-row-2-under')).toHaveTextContent(/^7\D/);
    expect(screen.getByTestId('team-row-2-total')).toHaveTextContent('35');
  });

  it('sier fra før noe lag er gjennom hull 9', async () => {
    await render(<LeaderboardBody bundle={bestBallBundle(3)} scores={bestBallScores(3)} />);

    expect(screen.getByTestId('leaderboard-first-half-waiting')).toBeTruthy();
    expect(screen.queryByTestId('leaderboard-table')).toBeNull();
  });

  it('holder netto og poeng tilbake i en reveal-runde som fortsatt går', async () => {
    // Stableford i reveal: brutto vises, poengene ikke. En «Poeng»-kolonne her
    // ville vært hele lekkasjen.
    await render(
      <LeaderboardBody
        bundle={withGame({ scoreVisibility: 'reveal', status: 'active' })}
        scores={mockLocalScores}
      />,
    );

    expect(screen.getByTestId('leaderboard-gross-only')).toBeTruthy();
    expect(screen.queryByText('Poeng')).toBeNull();
    // Brutto for meg: 6 + 4. Ingen plassering.
    expect(cell('me', 'gross')).toBe('10');
    expect(screen.queryByText('#')).toBeNull();
  });

  it('viser INGENTING i en matchplay-duell som spilles blindt', async () => {
    await render(
      <LeaderboardBody
        bundle={withGame({
          gameMode: 'singles_matchplay',
          modeConfig: { kind: 'singles_matchplay', team_size: 1, teams_count: 2 },
          scoreVisibility: 'reveal',
          status: 'active',
        })}
        scores={mockLocalScores}
      />,
    );

    expect(screen.getByTestId('leaderboard-hidden')).toBeTruthy();
    expect(screen.queryByTestId('leaderboard-table')).toBeNull();
  });

  // #2751: porten er åpen, og tavla står der lenken til nettsiden sto.
  it('Patsome: tegner tavla, uten henvisning til nettsiden', async () => {
    const bundle = withGame({
      gameMode: 'patsome',
      modeConfig: { kind: 'patsome', team_size: 2, teams_count: 2, patsome_scoring: 'net' },
    });
    const model = patsomeBoardFor({ bundle, scores: mockLocalScores, userId: 'me' });
    expect(model).not.toBeNull();

    await render(<LeaderboardBody bundle={bundle} scores={mockLocalScores} patsomeBoard={model} />);

    expect(screen.getByTestId('patsome-board')).toBeTruthy();
    expect(screen.getByTestId('patsome-holes')).toBeTruthy();
    expect(screen.queryByTestId('leaderboard-gated-format')).toBeNull();
    expect(screen.queryByTestId('leaderboard-gated-format-link')).toBeNull();
  });

  it('sier at oppsettet mangler — ikke at formatet finnes på nettsiden', async () => {
    // Raden gir to motstridende svar på hva runden er: `game_mode` sier
    // stableford, `mode_config.kind` sier skins. Motoren narrower på `kind`,
    // så en gjetning her ville gitt tall som ser riktige ut. Fram til #1844
    // delte grenen tekst med den gatede over og sendte spilleren til en
    // nettside-tabell vi ikke vet finnes.
    //
    // En config som bare MANGLER er noe annet og havner ikke her lenger
    // (#1976) — den utledes fra `game_mode`, slik webben gjør.
    await render(
      <LeaderboardBody
        bundle={withGame({ modeConfig: { kind: 'skins', team_size: 1, skins_scoring: 'net' } })}
        scores={mockLocalScores}
      />,
    );
    expect(screen.getByTestId('leaderboard-missing-config')).toBeTruthy();
    expect(screen.getByText('Formatet er ikke satt opp for denne runden.')).toBeTruthy();
    expect(screen.queryByTestId('leaderboard-gated-format')).toBeNull();
    // Og ingen knapp: nettsiden har ikke svaret her (eierpresisering på #1891).
    expect(screen.queryByTestId('leaderboard-gated-format-link')).toBeNull();
  });

  it('sier rolig fra når ingen har ført et slag ennå', async () => {
    await render(<LeaderboardBody bundle={withGame({})} scores={[]} />);
    expect(screen.getByTestId('leaderboard-empty')).toHaveTextContent(
      'Ingen slag er ført ennå. Tabellen fyller seg mens dere spiller.',
    );
  });

  it('en avsluttet runde uten slag venter ikke på noe (#3199)', async () => {
    await render(<LeaderboardBody bundle={withGame({ status: 'finished' })} scores={[]} />);
    expect(screen.getByTestId('leaderboard-empty')).toHaveTextContent('Ingen slag ble ført i runden.');
  });

  // #2752: en arrangør som ikke spiller, når kampen fra cup-rommet. RLS gir hen
  // spillet, men ikke slagene, så «ingen slag er ført» ville vært usant.
  it('du spiller ikke kampen: teksten påstår ikke at ingen har ført slag', async () => {
    const others = mockBundle.players.filter((player) => player.userId !== 'me');
    await render(<LeaderboardBody bundle={{ ...mockBundle, players: others } as never} scores={[]} />);
    expect(screen.getByTestId('leaderboard-empty')).toHaveTextContent(
      'Du spiller ikke denne matchen, og her står ingen slag.',
    );
  });

  // #2221 ga resultatskjermen et pengeoppgjør når spillet har kroner per enhet.
  // #2561: appen viser ingen kroner ved lansering (eieren 13.10, rot-
  // `lib/launchRules.ts`), så kortet står bare når bryteren er på. Makker vinner
  // hull 1, hull 2 er likt: 1 skin mot 0. Beløpene er Type A-dekket i
  // `lib/scoring/settlement.test.ts`.
  it('#2561: pengeoppgjøret følger oppgjørsbryteren', async () => {
    mockSettlement.on = false;
    const skinsConfig = { kind: 'skins', team_size: 1, skins_scoring: 'gross' };
    const { rerender } = await render(
      <LeaderboardBody
        bundle={withGame({ gameMode: 'skins', modeConfig: skinsConfig })}
        scores={mockLocalScores}
      />,
    );
    expect(screen.getByTestId('skins-view')).toBeTruthy();
    expect(screen.queryByTestId('settlement')).toBeNull();

    await rerender(
      <LeaderboardBody
        bundle={withGame({
          gameMode: 'skins',
          modeConfig: { ...skinsConfig, kr_per_unit: 50 },
        })}
        scores={mockLocalScores}
      />,
    );
    expect(screen.getByTestId('skins-view')).toBeTruthy();
    expect(screen.queryByTestId('settlement')).toBeNull();

    // Bryteren på: kortet fra #2221 står som før.
    mockSettlement.on = true;
    await rerender(
      <LeaderboardBody
        bundle={withGame({
          gameMode: 'skins',
          modeConfig: { ...skinsConfig, kr_per_unit: 50 },
        })}
        scores={mockLocalScores}
      />,
    );
    expect(screen.getByTestId('settlement')).toBeTruthy();
    expect(screen.getByTestId('settlement-stake').props.children).toBe('50 kr per skin');
    expect(screen.getAllByTestId(/^settlement-player-[a-z]+$/)).toHaveLength(2);
    expect(screen.getByTestId('settlement-player-mate-net').props.children).toMatch(/^\+/);
    expect(screen.getByTestId('settlement-player-me-net').props.children).toMatch(/^−/);
    expect(screen.getByTestId('settlement-payment-0-line').props.children).toBe(
      'Meg Selv → Makker Makkersen',
    );
    mockSettlement.on = false;
  });
});

describe('ResultView', () => {
  // #2221: et ferdig oppgjør som prop. Tallene er motorens og Type A-dekket;
  // her gjelder det bare at visningen tegner kortet når det finnes.
  const SETTLEMENT: Settlement = {
    krPerUnit: 20,
    unitLabel: 'poeng',
    perPlayer: [
      { userId: 'me', units: 4, netKr: 30 },
      { userId: 'mate', units: 1, netKr: -30 },
    ],
    payments: [{ fromUserId: 'mate', toUserId: 'me', kr: 30 }],
  };

  // Én render-test per ny visning (#1832). De svarer på ÉN ting: at motorens
  // rader faktisk blir til rader på skjermen, og at `ResultView` ruter de to
  // kindsene dit. Tallene selv er motorens og er dekket i `lib/scoring`.
  it('tegner wolf-totalene og alle hullene: avgjorte som kort, uspilte som en smal linje', async () => {
    const result = {
      kind: 'wolf',
      scoring: 'net',
      rotation: 'random_with_trailing',
      players: [
        {
          userId: 'me',
          teamNumber: 1,
          totalPoints: 4,
          wolfHolesPlayed: 2,
          blindWolfWins: 0,
          rank: 1,
          tiedWith: [],
        },
        {
          userId: 'mate',
          teamNumber: 2,
          totalPoints: 1,
          wolfHolesPlayed: 1,
          blindWolfWins: 0,
          rank: 2,
          tiedWith: [],
        },
      ],
      holes: [
        {
          holeNumber: 1,
          par: 4,
          strokeIndex: 1,
          wolfUserId: 'me',
          choice: 'partner',
          partnerUserId: 'mate',
          stake: 2,
          outcome: 'wolf_side_wins',
          players: [],
          pointsByPlayer: { me: 4, mate: 4, other: 0 },
        },
        // Ingen har valgt her ennå — hullet står likevel, som en smal linje
        // med hvem som er wolf, slik nettsiden viser alle hullene (#1990).
        {
          holeNumber: 2,
          par: 4,
          strokeIndex: 2,
          wolfUserId: 'mate',
          choice: null,
          partnerUserId: null,
          stake: 1,
          outcome: 'pending',
          players: [],
          pointsByPlayer: {},
        },
      ],
    } as unknown as ModeResult;

    await render(
      <ResultView
        result={result}
        status="active"
        settlement={SETTLEMENT}
        nameOf={(userId) => (userId === 'me' ? 'Meg Selv' : 'Makker Makkersen')}
      />,
    );

    expect(screen.getByTestId('wolf-view')).toBeTruthy();
    expect(screen.getByTestId('settlement')).toBeTruthy();
    expect(cell('me', 'points')).toBe('4');
    expect(cell('mate', 'rank')).toBe('2');

    expect(screen.getByTestId('wolf-hole-1-line').props.children).toBe(
      'Wolf: Meg Selv · Partner: Makker Makkersen · Wolf vant',
    );
    expect(screen.getByTestId('wolf-hole-1-points').props.children).toBe(
      'Meg Selv +4 · Makker Makkersen +4',
    );
    // Det uspilte hullet er med, men som linja, ikke som kortet.
    expect(screen.getByTestId('wolf-hole-2')).toBeTruthy();
    expect(screen.getByTestId('wolf-hole-2-pending').props.children).toBe(
      'Hull 2 · par 4 · Wolf: Makker Makkersen · Ikke valgt ennå',
    );
    expect(screen.queryByTestId('wolf-hole-2-line')).toBeNull();
    expect(screen.queryByTestId('wolf-hole-1-pending')).toBeNull();
  });

  it('tegner BBB-poengene med fordelingen bak dem', async () => {
    const result = {
      kind: 'bingo_bango_bongo',
      holes: [],
      players: [
        {
          userId: 'me',
          bingos: 2,
          bangos: 1,
          bongos: 0,
          totalPoints: 3,
          rank: 1,
          tiedWith: [],
        },
        {
          userId: 'mate',
          bingos: 0,
          bangos: 1,
          bongos: 1,
          totalPoints: 2,
          rank: 2,
          tiedWith: [],
        },
      ],
    } as unknown as ModeResult;

    await render(
      <ResultView
        result={result}
        status="active"
        settlement={SETTLEMENT}
        nameOf={(userId) => (userId === 'me' ? 'Meg Selv' : 'Makker Makkersen')}
      />,
    );

    expect(screen.getByTestId('bbb-view')).toBeTruthy();
    expect(screen.getByTestId('settlement')).toBeTruthy();
    expect(screen.getByTestId('bbb-player-me-points').props.children).toBe(3);
    expect(
      screen.getByTestId('bbb-player-mate-breakdown').props.children.join(''),
    ).toBe('0 bingo · 1 bango · 1 bongo');
    // Noen har poeng, så «ingenting registrert ennå» skal ikke stå der.
    expect(screen.queryByTestId('bbb-no-points')).toBeNull();
  });

  // #2221: de tre pengeformatene appen ikke kan lage, men viser når de er
  // laget på nettsiden. Den eneste testen av at disse grenene tegner kortet.
  const twoPlayers = <T extends object>(line: (userId: string, i: number) => T) =>
    ['me', 'mate'].map((userId, i) => ({ userId, rank: i + 1, tiedWith: [], ...line(userId, i) }));
  it.each([
    // #2755: Nassau har egen tavle, så resultatet kommer fra den ekte motoren.
    ['nassau', nassauResult({ me: fours(9), mate: fours(9) })],
    [
      'nines',
      {
        kind: 'nines',
        variant: 'nines',
        scoring: 'net',
        holes: [],
        players: twoPlayers((_id, i) => ({ totalPoints: 9 - i, holesScored: 2 })),
      },
    ],
    [
      'acey_deucey',
      {
        kind: 'acey_deucey',
        scoring: 'net',
        holes: [],
        players: twoPlayers((_id, i) => ({ total: 3 - 3 * i, aces: 1 - i, deuces: i })),
      },
    ],
  ])('tegner pengeoppgjøret i %s når spillet har kroner per enhet', async (_kind, result) => {
    await render(
      <ResultView
        result={result as unknown as ModeResult}
        status="active"
        settlement={SETTLEMENT}
        nameOf={(userId) => (userId === 'me' ? 'Meg Selv' : 'Makker Makkersen')}
      />,
    );

    expect(screen.getByTestId(_kind === 'nassau' ? 'nassau-view' : 'leaderboard-table')).toBeTruthy();
    expect(screen.getByTestId('settlement')).toBeTruthy();
  });

  it('acey deucey: en spiller under null har langt minus, som på Hjem (#3209)', async () => {
    const result = {
      kind: 'acey_deucey',
      scoring: 'net',
      holes: [],
      players: twoPlayers((_id, i) => ({ total: 3 - 6 * i, aces: 1 - i, deuces: i })),
    };
    await render(
      <ResultView result={result as unknown as ModeResult} status="active" settlement={null} nameOf={(userId) => userId} />,
    );
    expect(screen.getByTestId('leaderboard-table-row-me-total')).toHaveTextContent('3');
    expect(screen.getByTestId('leaderboard-table-row-mate-total')).toHaveTextContent('−3');
  });

  // #1892: Hull-kolonnen er «thru»-informasjon under runden og støy på
  // sluttresultatet når alle spilte like mange. Regelen selv er Type A-dekket i
  // `lib/leaderboard/holesColumn.test.ts` — disse to svarer bare på om tavla
  // (#2579) faktisk får kolonnen eller ikke.
  const finishedBoard = (holesPlayed: Record<string, number>, overrides: Record<string, unknown> = {}) => {
    const bundle = {
      ...mockBundle,
      game: { ...bundleGame, status: 'finished', ...overrides },
    } as never;
    const scores = Object.entries(holesPlayed).flatMap(([userId, holes]) =>
      Array.from({ length: holes }, (_, i) => ({
        id: `${GAME_ID}:${userId}:${i + 1}`,
        gameId: GAME_ID,
        userId,
        holeNumber: i + 1,
        strokes: userId === 'mate' ? 4 : 5,
        putts: null,
        enteredBy: userId,
        clientUpdatedAt: '2026-08-30T10:00:00.000Z',
        serverUpdatedAt: null,
      })),
    );
    return { bundle, scores, soloBoard: soloBoardFor({ bundle, scores, userId: 'me' }) };
  };

  it('dropper Hull-kolonnen på et ferdig spill der alle spilte like mange hull', async () => {
    await render(<LeaderboardBody {...finishedBoard({ mate: 18, me: 18 })} />);

    expect(screen.getByTestId('board-row-me-total')).toBeTruthy();
    expect(screen.queryByTestId('board-row-me-holes')).toBeNull();
    expect(screen.queryByTestId('board-row-mate-holes')).toBeNull();
  });

  it('beholder Hull-kolonnen på et ferdig spill der én ga seg etter 12', async () => {
    await render(<LeaderboardBody {...finishedBoard({ mate: 18, me: 12 })} />);

    // Tavla bytter ikke form per rad: begge radene får kolonnen.
    expect(screen.getByTestId('board-row-mate-holes')).toHaveTextContent('18');
    expect(screen.getByTestId('board-row-me-holes')).toHaveTextContent('12');
  });

  // #1982: samme regel på lagtavla (#2579 PR 2). Texas-grenen tegner også
  // ambrose og florida scramble — motoren sender `texas_scramble` for alle tre.
  it('viser hullene i Texas scramble når et ferdig lag mangler hull', async () => {
    const texas = finishedBoard(
      { me: 16, mate: 18 },
      { gameMode: 'texas_scramble', modeConfig: { kind: 'texas_scramble', team_size: 1, teams_count: 2, team_handicap_pct: 0 } },
    );
    const bundle = {
      ...(texas.bundle as GameBundle),
      players: (texas.bundle as GameBundle).players.map((p, i) => ({ ...p, teamNumber: i + 1 })),
    };
    await render(
      <LeaderboardBody
        bundle={bundle}
        scores={texas.scores}
        teamBoard={teamBoardFor({ bundle, scores: texas.scores, userId: 'me' })}
      />,
    );

    const team = (userId: string) => String(bundle.players.find((p) => p.userId === userId)?.teamNumber);
    expect(screen.getByTestId(`team-row-${team('me')}-under`)).toHaveTextContent(/16$/);
    expect(screen.getByTestId(`team-row-${team('mate')}-under`)).toHaveTextContent(/18$/);
  });

  it('viser Hull-kolonnen i slagspill og beholder streken for den som ikke har ført noe', async () => {
    await render(
      <LeaderboardBody
        {...finishedBoard(
          { mate: 18, me: 0 },
          { gameMode: 'solo_strokeplay', modeConfig: { kind: 'solo_strokeplay', team_size: 1 } },
        )}
      />,
    );

    expect(screen.getByTestId('board-row-mate-holes')).toHaveTextContent('18');
    expect(screen.getByTestId('board-row-me-holes')).toHaveTextContent('0');
    expect(screen.getByTestId('board-row-me-total')).toHaveTextContent('—');
  });

  it('sier rolig fra i stedet for å krasje på en ukjent resultatform', async () => {
    // Eldre app, nyere server: motoren sender en `kind` denne versjonen ikke
    // kjenner. `tsc` fanger den når vi bygger MOT den nye motoren — dette er
    // fallskjermen for tilfellet der appen alt står på telefonen.
    const fromTheFuture = { kind: 'lasersnooker', players: [] } as unknown as ModeResult;
    await render(
      <ResultView
        result={fromTheFuture}
        status="active"
        settlement={null}
        nameOf={() => 'Ukjent'}
      />,
    );
    expect(screen.getByTestId('leaderboard-unknown-format')).toBeTruthy();
    // Nevner IKKE nettsiden (#1844): vi vet ikke om formatet finnes der.
    expect(screen.getByText('Appen kjenner ikke dette formatet ennå. Oppdater appen.')).toBeTruthy();
    expect(screen.queryByTestId('leaderboard-gated-format-link')).toBeNull();
  });
});

// #2756: resultatets topp (tegningene `Resultat-B-*`). Type B: bare et avsluttet
// spill som kommer gjennom alle portene, får setningen og knappen.
describe('resultatets topp', () => {
  const game = (overrides: Record<string, unknown> = {}) => ({
    ...mockBundle,
    game: { ...bundleGame, status: 'finished', ...overrides },
  });

  afterEach(() => {
    mockBundleOverride.current = null;
    mockNoScores.on = false;
    jest.restoreAllMocks();
  });

  it('et ferdig spill: setningen sier det samme tallet som raden, og nummer to har sølv', async () => {
    mockBundleOverride.current = game();
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('result-hero')).toBeTruthy());
    expect(screen.getByTestId('result-hero-sentence')).toHaveTextContent('Makker vant med 4 poeng');
    expect(screen.getByTestId('board-row-mate-total')).toHaveTextContent('4');
    expect(within(screen.getByTestId('board-row-me-place')).getByTestId('board-medal-2')).toBeTruthy();
    // Vinneren har tavlas egen gullskive, ikke en medalje.
    expect(within(screen.getByTestId('board-row-mate-place')).getByTestId('board-leader-disc')).toBeTruthy();
  });

  it('skjermleseren leser radene i plass-rekkefølge', async () => {
    mockBundleOverride.current = game();
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('board-row-me-place')).toBeTruthy());
    const rows = screen.getAllByTestId(/^board-row-(me|mate)$/).map((row) => row.props.accessibilityLabel);
    expect(rows[0]).toMatch(/^Makker/);
    expect(rows[1]).toMatch(/^Meg/);
  });

  it('stripa har tekst-tak bare under resultatets topp', async () => {
    mockBundleOverride.current = game();
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('result-hero')).toBeTruthy());
    expect(within(screen.getByTestId('board-strip')).getByText('Scorekortet').props.maxFontSizeMultiplier).toBe(1.5);
  });

  it('sitatet har samme tak, så det ikke blir større enn setningen', async () => {
    mockBundleOverride.current = game({ roundReport: 'Marte åpnet sterkt. Resten jaget forgjeves.' });
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('round-report-quote-text')).toBeTruthy());
    expect(screen.getByTestId('round-report-quote-text').props.maxFontSizeMultiplier).toBe(1.5);
  });

  it('en aktiv runde: stripa følger telefonens tekst, og står fast bare når det er plass (#3044)', async () => {
    mockBundleOverride.current = game({ status: 'active' });
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('board-strip')).toBeTruthy());
    await expectBarFollowsTheRule({ area: 'leaderboard-area', scroll: 'leaderboard-screen', bar: 'board-strip' });
    expect(screen.getByTestId('board-strip-action').props.children).toBeTruthy();
    const label = within(screen.getByTestId('board-strip-action')).getByText(/./);
    expect(label.props.maxFontSizeMultiplier).toBeUndefined();
  });

  it('en aktiv runde har verken setning, knapp eller medalje', async () => {
    mockBundleOverride.current = game({ status: 'active' });
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('board-row-mate-place')).toBeTruthy());
    expect(screen.queryByTestId('result-hero')).toBeNull();
    expect(screen.queryByTestId('share-result')).toBeNull();
    expect(screen.queryByTestId('board-medal-2')).toBeNull();
  });

  it('en blind runde under spill: ingen setning', async () => {
    mockBundleOverride.current = game({ status: 'active', scoreVisibility: 'reveal' });
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('leaderboard-gross-only')).toBeTruthy());
    expect(screen.queryByTestId('result-hero')).toBeNull();
  });

  it('en blind runde som avsluttes mens tavla står åpen: avsløringen kommer uten trykk (revisjonen 20.11)', async () => {
    mockSubscribeGameStatus.mockClear();
    mockSubscribeGameStatus.mockReturnValue(() => undefined);
    mockBundleOverride.current = game({ status: 'active', scoreVisibility: 'reveal' });
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('leaderboard-gross-only')).toBeTruthy());
    await waitFor(() => expect(mockSubscribeGameStatus).toHaveBeenCalledTimes(1));
    expect(mockSubscribeGameStatus.mock.calls[0]![0]).toBe(GAME_ID);

    // Arrangøren avslutter: raden endres, og tavla henter spillet på nytt.
    mockBundleOverride.current = game({ status: 'finished', scoreVisibility: 'reveal' });
    await act(async () => {
      (mockSubscribeGameStatus.mock.calls[0]![1] as { onUpdate: () => void }).onUpdate();
    });
    await waitFor(() => expect(screen.getByTestId('result-hero')).toBeTruthy());
    expect(screen.queryByTestId('leaderboard-gross-only')).toBeNull();
  });

  // Ingen format er stengt i dag (`GATED_MODES` er tom), så porten prøves med
  // motorens svar: alt som ikke når tabellen, får ingen setning.
  it('et motorproblem: den rolige noten, ingen setning', async () => {
    mockBundleOverride.current = game({ modeConfig: { kind: 'skins', team_size: 1, skins_scoring: 'net' } });
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('leaderboard-missing-config')).toBeTruthy());
    expect(screen.queryByTestId('result-hero')).toBeNull();
  });

  it('et stengt format: gate-noten, verken setning eller knapp', async () => {
    jest.spyOn(require('../lib/formatGate'), 'gateReason').mockReturnValue('mode');
    mockBundleOverride.current = game();
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('leaderboard-gated-format')).toBeTruthy());
    expect(screen.queryByTestId('result-hero')).toBeNull();
    expect(screen.queryByTestId('share-result')).toBeNull();
  });

  it('et ferdig spill uten slag: «ingen slag», verken setning eller knapp', async () => {
    mockNoScores.on = true;
    mockBundleOverride.current = game();
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('leaderboard-empty')).toBeTruthy());
    expect(screen.queryByTestId('result-hero')).toBeNull();
    expect(screen.queryByTestId('share-result')).toBeNull();
  });

  it('et format uten tavle: setningen over tabellen, og spillnavnet står ikke to ganger', async () => {
    mockBundleOverride.current = game({
      gameMode: 'nines',
      modeConfig: { kind: 'nines', team_size: 1, nines_variant: 'nines', nines_scoring: 'net' },
    });
    await renderLeaderboard();
    await waitFor(() => expect(screen.getByTestId('result-hero')).toBeTruthy());
    expect(screen.getByTestId('leaderboard-table')).toBeTruthy();
    expect(screen.queryByTestId('leaderboard-subtitle')).toBeNull();
    expect(screen.getAllByText(/Torsdagsrunden/)).toHaveLength(1);
  });
});

// #3113 PR 2 (eierens svar 2: «alle tavler»): hver tavle lar deg åpne kortet
// etter runden. Der tavla har én rad per spiller eller lag, er raden knappen;
// i matchplay er det navnet til en side. Hver visning får `onOpenCard` fra
// `ResultView`; porten (avsluttet runde, du spiller) er `LeaderboardBody` sin,
// prøvd under for et format uten egen tavle.
describe('ResultView — kortet fra hver tavle (#3113)', () => {
  const nameOf = (userId: string) => `${userId[0]!.toUpperCase()}${userId.slice(1)} Navn`;
  const shortNameOf = (userId: string) => `${userId[0]!.toUpperCase()}${userId.slice(1)}`;
  const two = <T extends object>(line: (userId: string, i: number) => T) =>
    ['me', 'mate'].map((userId, i) => ({ userId, rank: i + 1, tiedWith: [], ...line(userId, i) }));
  const sides = (a: string[], b: string[]) => [
    { sideNumber: 1, players: a.map((userId) => ({ userId })) },
    { sideNumber: 2, players: b.map((userId) => ({ userId })) },
  ];
  const match = { holes: [], holesUp: 1, holesPlayed: 18, result: { kind: 'won', winner: 'side1', margin: '1 up' } };
  const patsomeBundle = {
    ...mockBundle,
    game: {
      ...bundleGame,
      status: 'finished',
      gameMode: 'patsome',
      modeConfig: { kind: 'patsome', team_size: 2, teams_count: 2, patsome_scoring: 'net' },
    },
    players: [
      { ...mockBundle.players[0], teamNumber: 1 },
      { ...mockBundle.players[1], teamNumber: 1 },
      { ...mockBundle.players[1], userId: 'rival', name: 'Rival Ravn', teamNumber: 2 },
      { ...mockBundle.players[1], userId: 'rival2', name: 'Rita Rask', teamNumber: 2 },
    ],
  } as unknown as GameBundle;

  it.each([
    ['wolf', { kind: 'wolf', scoring: 'net', rotation: 'random', holes: [], players: two((_id, i) => ({ teamNumber: i + 1, totalPoints: 4 - i, wolfHolesPlayed: 1, blindWolfWins: 0 })) }, 'leaderboard-table-row-mate', 'mate'],
    ['bingo_bango_bongo', { kind: 'bingo_bango_bongo', holes: [], players: two((_id, i) => ({ bingos: 1, bangos: i, bongos: 0, totalPoints: 1 + i })) }, 'bbb-player-mate', 'mate'],
    ['nines', { kind: 'nines', variant: 'nines', scoring: 'net', holes: [], players: two((_id, i) => ({ totalPoints: 9 - i, holesScored: 18 })) }, 'leaderboard-table-row-mate', 'mate'],
    ['round_robin', { kind: 'round_robin', holes: [], players: two((_id, i) => ({ totalHoleWins: 6 - i, totalHolesLost: 2 + i })) }, 'leaderboard-table-row-mate', 'mate'],
    ['acey_deucey', { kind: 'acey_deucey', scoring: 'net', holes: [], players: two((_id, i) => ({ total: 3 - 3 * i, aces: 1 - i, deuces: i })) }, 'leaderboard-table-row-mate', 'mate'],
    ['skins', { kind: 'skins', scoring: 'net', carriedPot: 0, holes: [], players: two((_id, i) => ({ holesWon: [], totalSkins: 2 - i })) }, 'skins-standing-mate', 'mate'],
    ['nassau', nassauResult({ me: fours(18), mate: fours(18) }), 'nassau-row-mate', 'mate'],
    ['singles_matchplay', { kind: 'singles_matchplay', sides: [{ userId: 'me' }, { userId: 'mate' }], ...match }, 'match-side2-open', 'mate'],
    ['fourball_matchplay', { kind: 'fourball_matchplay', sides: sides(['me', 'mate'], ['rival', 'rival2']), ...match }, 'match-side2-open', 'rival'],
    ['foursomes_matchplay', { kind: 'foursomes_matchplay', sides: sides(['me', 'mate'], ['rival', 'rival2']), ...match }, 'match-side1-open', 'me'],
    ['patsome', { kind: 'patsome', teams: [] }, 'team-row-2', null],
  ])('%s: et trykk åpner kortet, og uten onOpenCard er det ingen knapp', async (kind, result, target, userId) => {
    const patsomeBoard =
      kind === 'patsome' ? patsomeBoardFor({ bundle: patsomeBundle, scores: mockLocalScores, userId: 'me' }) : null;
    const view = (onOpenCard?: (id: string) => void) => (
      <ResultView
        result={result as unknown as ModeResult}
        status="finished"
        settlement={null}
        nameOf={nameOf}
        shortNameOf={shortNameOf}
        viewerUserId="me"
        patsomeBoard={patsomeBoard}
        onOpenCard={onOpenCard}
      />
    );
    const onOpenCard = jest.fn();
    const { rerender } = await render(view(onOpenCard));
    const element = screen.getByTestId(target);
    expect(element).toHaveProp('accessibilityRole', 'button');
    expect(screen.getByTestId(`${target.replace(/-open$/, '')}-chevron`)).toBeTruthy();
    await fireEvent.press(element);
    // Patsome: den første på navnelinja til Lag 2 (fornavnene i rekkefølge).
    expect(onOpenCard).toHaveBeenCalledWith(userId ?? patsomeBoard!.rows.find((r) => r.teamNumber === 2)!.cardUserId);
    expect(onOpenCard).toHaveBeenCalledTimes(1);

    await rerender(view());
    expect(screen.queryByTestId(`${target.replace(/-open$/, '')}-chevron`)).toBeNull();
    expect(screen.queryAllByRole('button').map((button) => button.props.testID)).not.toContain(target);
  });
});

// #3113: en som har trukket seg, har ingen brikke på kortskjermen. Kortet går
// til den første som fortsatt er med (`cardOwner`), og en rad uten noen igjen
// er ingen knapp.
describe('ResultView — en som har trukket seg (#3113)', () => {
  const nameOf = (userId: string) => userId;
  const active = (ids: readonly string[]) => ids.find((id) => id !== 'rival' && id !== 'mate') ?? null;

  it('alternate shot: navnet til siden åpner kortet til makkeren når den første har trukket seg', async () => {
    const onOpenCard = jest.fn();
    const result = {
      kind: 'foursomes_matchplay',
      sides: [
        { sideNumber: 1, players: [{ userId: 'me' }, { userId: 'mate2' }] },
        { sideNumber: 2, players: [{ userId: 'rival' }, { userId: 'rival2' }] },
      ],
      holes: [],
      holesUp: 0,
      holesPlayed: 18,
      result: null,
    } as unknown as ModeResult;
    await render(
      <ResultView result={result} status="finished" settlement={null} nameOf={nameOf} onOpenCard={onOpenCard} cardOwnerOf={active} />,
    );
    await fireEvent.press(screen.getByTestId('match-side2-open'));
    expect(onOpenCard).toHaveBeenCalledWith('rival2');
  });

  it('Wolf: raden til en som har trukket seg, er ingen knapp og har ingen pil', async () => {
    const result = {
      kind: 'wolf',
      scoring: 'net',
      rotation: 'random',
      holes: [],
      players: ['me', 'mate'].map((userId, i) => ({ userId, rank: i + 1, tiedWith: [], teamNumber: i + 1, totalPoints: 4 - i, wolfHolesPlayed: 1, blindWolfWins: 0 })),
    } as unknown as ModeResult;
    await render(
      <ResultView result={result} status="finished" settlement={null} nameOf={nameOf} onOpenCard={jest.fn()} cardOwnerOf={active} />,
    );
    expect(screen.getByTestId('leaderboard-table-row-me')).toHaveProp('accessibilityRole', 'button');
    expect(screen.getByTestId('leaderboard-table-row-mate').props.accessibilityRole).toBeUndefined();
    expect(screen.queryByTestId('leaderboard-table-row-mate-chevron')).toBeNull();
  });
});

// #2479: the team tables name a named team by its name, the rest «Lag N».
describe('ResultView — lagnavn (#2479)', () => {
  it('patsome uten tavle: et lag med navn heter navnet i tabellen', async () => {
    const result = {
      kind: 'patsome',
      teams: [
        { teamNumber: 1, playerIds: ['me'], rank: 1, totalPoints: 30 },
        { teamNumber: 2, playerIds: ['mate'], rank: 2, totalPoints: 28 },
      ],
    } as unknown as ModeResult;
    await render(
      <ResultView
        result={result}
        status="finished"
        settlement={null}
        nameOf={(userId) => (userId === 'me' ? 'Meg' : 'Makker')}
        teamNames={{ 1: 'Slicerne' }}
      />,
    );
    expect(screen.getByText('Slicerne · Meg')).toBeTruthy();
    expect(screen.getByText('Lag 2 · Makker')).toBeTruthy();
  });

  it('foursomes: en side med navn står med navnet foran spillerne, og setningen bruker navnet', async () => {
    const result = {
      kind: 'foursomes_matchplay',
      sides: [
        { sideNumber: 1, players: [{ userId: 'me' }, { userId: 'mate' }] },
        { sideNumber: 2, players: [{ userId: 'rival' }, { userId: 'rival2' }] },
      ],
      holes: [],
      holesUp: 0,
      holesPlayed: 18,
      result: null,
    } as unknown as ModeResult;
    await render(
      <ResultView result={result} status="finished" settlement={null} nameOf={(id) => id} teamNames={{ 1: 'Slicerne' }} />,
    );
    expect(screen.getByTestId('match-side1-name')).toHaveTextContent('Slicerne · me & mate');
    expect(screen.getByTestId('match-side2-name')).toHaveTextContent('rival & rival2');
    expect(screen.getByText(/W = Slicerne tok hullet · L = rival & rival2 tok hullet/)).toBeTruthy();
  });
});

describe('LeaderboardBody — porten foran kortet (#3113)', () => {
  const skins = (overrides: Record<string, unknown>, players: readonly object[] = mockBundle.players) =>
    ({
      ...mockBundle,
      game: { ...bundleGame, gameMode: 'skins', modeConfig: { kind: 'skins', team_size: 1, skins_scoring: 'net' }, ...overrides },
      players,
    }) as never;

  it('avsluttet runde du spilte: raden i stillingen åpner kortet', async () => {
    const onOpenCard = jest.fn();
    await render(<LeaderboardBody bundle={skins({ status: 'finished' })} scores={mockLocalScores} onOpenCard={onOpenCard} />);
    await fireEvent.press(screen.getByTestId('skins-standing-mate'));
    expect(onOpenCard).toHaveBeenCalledWith('mate');
  });

  it('runden pågår: ingen pil og ingen knapp', async () => {
    const onOpenCard = jest.fn();
    await render(<LeaderboardBody bundle={skins({ status: 'active' })} scores={mockLocalScores} onOpenCard={onOpenCard} />);
    expect(screen.getByTestId('skins-standing')).toBeTruthy();
    expect(screen.queryByTestId('skins-standing-mate-chevron')).toBeNull();
    expect(screen.getByTestId('skins-standing-mate').props.accessibilityRole).toBeUndefined();
  });

  it('en som har trukket seg, har ingen pil i stillingen etter runden', async () => {
    const players = mockBundle.players.map((player) =>
      player.userId === 'mate' ? { ...player, withdrawnAt: '2026-11-01T10:00:00Z' } : player,
    );
    await render(
      <LeaderboardBody bundle={skins({ status: 'finished' }, players)} scores={mockLocalScores} onOpenCard={jest.fn()} />,
    );
    expect(screen.getByTestId('skins-standing-me-chevron')).toBeTruthy();
    // Motoren beholder raden hens i stillingen, men den åpner ingenting.
    expect(screen.getByTestId('skins-standing-mate').props.accessibilityRole).toBeUndefined();
    expect(screen.queryByTestId('skins-standing-mate-chevron')).toBeNull();
  });

  it('du spilte ikke: ingen pil og ingen knapp, også etter runden', async () => {
    const onOpenCard = jest.fn();
    const others = mockBundle.players.map((player) => (player.userId === 'me' ? { ...player, userId: 'annen' } : player));
    await render(
      <LeaderboardBody bundle={skins({ status: 'finished' }, others)} scores={mockLocalScores} onOpenCard={onOpenCard} />,
    );
    expect(screen.getByTestId('skins-standing')).toBeTruthy();
    expect(screen.queryByTestId('skins-standing-mate-chevron')).toBeNull();
  });
});
