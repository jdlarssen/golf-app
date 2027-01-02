// #1874: den ene render-testen (Type C) for roster-raden på spill-hjem.
//
// Hva raden SIER er ren logikk og dekket i `roster.test.ts` — det gjentas ikke
// her. Det som blir igjen er de to koblingene ingen ren funksjon kan bekrefte:
//
//  1. **Merkelappene kommer faktisk ut på skjermen** — wolf-raden med sine hull
//     og uten «Flight N»/«Lag N», round robin uten noe, lag-formatene som før.
//     Eieren leste «Flight 3 · Lag 3» som «dere går hver for dere»; det er
//     motsatt av sant, og feilen var synlig først i tapptest.
//  2. **Den lengste merkelappen får plass.** «Wolf på hull 3, 6, 9, 12, 15 og
//     18» er så lang som det blir, og uten `flexShrink` renner den ut av raden
//     på en smal telefon (#1842: tekst som klippes er tekst som lyver).
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { clearUnsavedChoices, startChoiceSave } from '../../../../lib/choices/unsavedChoices';
import * as Clipboard from 'expo-clipboard';
import { AccessibilityInfo, Alert, Keyboard, Linking, ScrollView } from 'react-native';
import type { ReactElement } from 'react';
import type { BundleGame, BundlePlayer, GameBundle } from '../data/gameBundle';
import { TICKET_TEXT } from '../lib/ticketCopy';
import type { ScreenProps } from '../navigation';
import { stackNavigation } from '../test/stackNavigation';
import { holeScores, homeBundle, homePlayer } from '../test/homeFixtures';
import { THREE_BY_SIX } from '../test/mixedRoundFixtures';
import { roundMatch } from '../test/roundCardFixtures';
import { fireForeground, isDeviceOnline } from '../test/syncTriggersMock';
import { GameHome, RosterRow } from './GameHome';
import { setBottomInset, bottomPadding } from '../test/safeAreaMock';

// Skjermen drar inn arrangør-seksjonen, som drar inn klienten. Raden selv rører
// ingenting av det — mocken er der bare for at modulgrafen skal kunne lastes.
jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('../data/cupManage', () => ({
  fetchCupIsRunning: jest.fn(async () => mockCupRunning),
}));
jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
// #2201: merk-lest har sin egen test; manuell mock i lib/__mocks__/.
jest.mock('../lib/useMarkVisitRead');
// Skjerm-testen (#2067) under: bundel og slag fra enheten, ingen nett.
jest.mock('../data/gameBundle', () => ({
  loadGameBundle: jest.fn(async () => mockState.bundle),
  refreshGameBundle: jest.fn(async () => mockState.bundle),
  forgetGameBundle: jest.fn(async () => undefined),
}));
jest.mock('../data/seedScores', () => ({ seedGameScores: jest.fn(async () => 0) }));
jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));
// Venterommet (#2219) lytter på spillets status. Testen fyrer oppdateringen selv.
jest.mock('../data/realtime', () => ({
  subscribeGameStatus: jest.fn(() => () => undefined),
}));
jest.mock('../data/db', () => ({
  getDb: jest.fn(async () => ({})),
  listScoresForGame: jest.fn(async (_db: unknown, gameId: string) =>
    gameId === 'front9-game'
      ? [
          ...mockState.front.map((holeNumber) => ({ gameId: 'front9-game', userId: 'me', holeNumber, strokes: 4 })),
          ...(mockState.frontGuest ?? []).map((holeNumber) => ({ gameId: 'front9-game', userId: 'ola', holeNumber, strokes: 4 })),
        ]
      : gameId === 'back9-game' && mockState.back
        ? mockState.back.map((holeNumber) => ({ gameId: 'back9-game', userId: 'me', holeNumber, strokes: 4 }))
        : mockState.scores,
  ),
  // K11-2a: køsperren foran «Trekk meg» og arrangørens «Trekk» leser køen.
  listQueue: jest.fn(async () => []),
  listTeeShotQueue: jest.fn(async () => []),
}));
jest.mock('../data/syncWorker', () => require('../test/queueGateMock').drainMock());
jest.mock('../session', () => ({
  useSession: () => ({ userId: 'me', email: 'meg@example.test' }),
}));
// Fokus-refetchen kommer fra navigasjonen; effekten er den samme uten en hel
// NavigationContainer.
// Del-knappen (#2255) deler via RN `Share`; her holder det å se hva den får.
jest.mock('../lib/shareLive', () => ({
  shareLiveFollow: jest.fn(async () => ({ ok: true })),
  canShareLiveFollow: jest.fn((token: string | null) => token !== null),
}));
// #1954 A1: spillerens eget trekk går via ruta; her holder det å se kallet.
jest.mock('../data/withdrawSelf', () => ({
  withdrawSelf: jest.fn(async () => ({ ok: true, kept: true })),
  undoSelfWithdraw: jest.fn(async () => ({ ok: true })),
}));
// #3138: «Send resultatet til gjesten» spør ruta; her holder det å se kallet.
const mockGuestTargets = jest.fn(
  async (..._args: unknown[]): Promise<unknown> => [{ userId: 'gjest', name: 'Gina Gjest', sentTo: null }],
);
jest.mock('../data/guestResult', () => ({
  fetchGuestResultTargets: (...args: unknown[]) => mockGuestTargets(...args),
  sendGuestResult: jest.fn(async () => ({ ok: true, sentTo: 'gina@example.com', mail: 'sent' })),
}));
// #2750: flightvalget går via ruta; her holder det å se kallet og svaret.
jest.mock('../data/joinFlight', () => ({
  joinFlight: jest.fn(async () => ({ ok: true })),
}));
// #2749: «Kopier» på kontingentkortet. Pakka har native kode; her holder det å se kallet.
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
// #2297: profilen bak handicapkortet. Uten et svar (standard) står kortet ikke,
// som før profilen ble lest her.
const mockFetchOwnProfile = jest.fn((..._args: unknown[]): Promise<unknown> => Promise.reject(new Error('ingen profil')));
// Lesingen før lagring gir samme rad som skjermen, til en test sier noe annet.
const mockReadBeforeSave = jest.fn(
  async (...args: unknown[]): Promise<unknown> => ({ ok: true, profile: await mockFetchOwnProfile(...args) }),
);
const mockSaveHandicap = jest.fn((..._args: unknown[]): Promise<unknown> => Promise.resolve({ ok: true }));
jest.mock('../data/profile', () => ({
  fetchOwnProfile: (...args: unknown[]) => mockFetchOwnProfile(...args),
  readBeforeSave: (...args: unknown[]) => mockReadBeforeSave(...args),
  saveHandicap: (...args: unknown[]) => mockSaveHandicap(...args),
}));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
  useIsFocused: () => true,
}));
// #2840 del 3: raden til lagsiden har egne tester (`TeamLink.test.tsx`).
jest.mock('../components/signup/OwnTeamCard', () => ({
  OwnTeamCard: (props: { shortId: string; onOpen: () => void }) => {
    const { Pressable } = require('react-native');
    return <Pressable testID={`stub-own-team-${props.shortId}`} onPress={props.onOpen} />;
  },
}));
jest.mock('../components/signup/TeamLink', () => ({
  TeamLink: (props: { shortId: string; onOpen: () => void }) => {
    const { Pressable } = require('react-native');
    return <Pressable testID={`stub-team-link-${props.shortId}`} onPress={props.onOpen} />;
  },
}));

// Navnet må starte med `mock`: jest.mock-factoryene heises over importene.
const mockState: { bundle: GameBundle | null; scores: unknown[]; front: number[]; frontGuest?: number[]; back?: number[] } = {
  bundle: null,
  scores: [],
  // #3174: hullene jeg har ført i spillet med hull 1–9 på en delt cup-dag.
  front: [],
};

let mockCupRunning = true;

function player(overrides: Partial<BundlePlayer> & { userId: string }): BundlePlayer {
  return {
    name: overrides.userId,
    nickname: null,
    teamNumber: null,
    flightNumber: null,
    courseHandicap: 12,
    teeGender: 'mens',
    acceptedAt: null,
    submittedAt: null,
    approvedAt: null,
    rejectionReason: null,
    withdrawnAt: null,
    withdrawnByUserId: null,
    submittedByUserId: null,
    isGuest: false,
    ...overrides,
  };
}

/** n spillere med slot 1..n, slik `assignRotationSlots` setter dem ved start. */
function rotation(n: number): BundlePlayer[] {
  return Array.from({ length: n }, (_, i) =>
    player({ userId: `p${i + 1}`, name: `Spiller ${i + 1}`, teamNumber: i + 1, flightNumber: i + 1 }),
  );
}

const HIDDEN = { includeHiddenElements: true };

describe('RosterRow', () => {
  it('tegner rotasjons-plassen som hull i wolf, ingenting i round robin, og lag som før', async () => {
    // 1. Wolf: hullene plassen gir Wolf-rollen på — og INGEN Flight/Lag.
    const four = rotation(4);
    const { rerender } = await render(
      <RosterRow player={four[2]} isMe={false} gameMode="wolf" players={four} />,
    );
    expect(screen.getByTestId('roster-marks-p3')).toHaveTextContent(
      'Wolf på hull 3, 7, 11 og 15',
    );
    expect(screen.queryByText(/Flight/)).toBeNull();
    expect(screen.queryByText(/Lag/)).toBeNull();

    // 2. Den lengste merkelappen som finnes står hel, og raden lar den krympe
    //    i stedet for å la den renne ut av kanten.
    const three = rotation(3);
    await rerender(
      <RosterRow player={three[2]} isMe={false} gameMode="wolf" players={three} />,
    );
    const longest = screen.getByTestId('roster-marks-p3');
    expect(longest).toHaveTextContent('Wolf på hull 3, 6, 9, 12, 15 og 18');
    expect(longest).toHaveStyle({ flexShrink: 1 });

    // 3. Round robin: rekkefølgen er rent kosmetisk for poengene, og nettsiden
    //    viser heller ingenting. Ingen merkelapp i det hele tatt.
    await rerender(
      <RosterRow player={four[1]} isMe={false} gameMode="round_robin" players={four} />,
    );
    expect(screen.getByTestId('roster-row-p2')).toBeTruthy();
    expect(screen.queryByTestId('roster-marks-p2')).toBeNull();

    // 4. Lag-formatene er urørt av denne slicen.
    const teamPlayer = player({
      userId: 'a',
      name: 'Anna',
      teamNumber: 1,
      flightNumber: 2,
    });
    await rerender(
      <RosterRow player={teamPlayer} isMe gameMode="best_ball" players={[teamPlayer]} />,
    );
    expect(screen.getByTestId('roster-marks-a')).toHaveTextContent('Flight 2 · Lag 1');
    // #2479: a named team stands with its name.
    await rerender(
      <RosterRow player={teamPlayer} isMe gameMode="best_ball" players={[teamPlayer]} teamNames={{ 1: 'Slicerne' }} />,
    );
    expect(screen.getByTestId('roster-marks-a')).toHaveTextContent('Flight 2 · Slicerne');
    expect(screen.getByTestId('roster-row-a')).toHaveTextContent(/Anna \(deg\)/);
  });

  it('statusen står med hake for levert og godkjent, som ord alene for trukket (#1879)', async () => {
    const submitted = player({
      userId: 's',
      flightNumber: 1,
      submittedAt: '2026-09-01T09:00:00.000Z',
    });
    const { rerender } = await render(
      <RosterRow player={submitted} isMe={false} gameMode="solo_strokeplay" players={[submitted]} />,
    );
    expect(screen.getByTestId('roster-marks-s')).toHaveTextContent('Flight 1');
    expect(screen.getByTestId('roster-status-s')).toHaveTextContent('Levert');
    // #3044, jest står på stor skrift: statusen går under navnet.
    expect(screen.getByTestId('roster-row-s')).toHaveStyle({ flexWrap: 'wrap', rowGap: 2 });
    expect(screen.getByTestId('roster-name-s')).toHaveStyle({ flexGrow: 1, flexShrink: 0, flexBasis: '70%' });
    // Haken er dekor — ordet bærer meningen — så skjermleseren ser den ikke.
    expect(screen.queryByTestId('roster-status-check-s')).toBeNull();
    expect(screen.getByTestId('roster-status-check-s', HIDDEN)).toBeTruthy();

    const approved = { ...submitted, approvedAt: '2026-09-01T10:00:00.000Z' };
    await rerender(
      <RosterRow player={approved} isMe={false} gameMode="solo_strokeplay" players={[approved]} />,
    );
    expect(screen.getByTestId('roster-status-s')).toHaveTextContent('Godkjent');
    expect(screen.getByTestId('roster-status-check-s', HIDDEN)).toBeTruthy();

    const withdrawn = { ...approved, withdrawnAt: '2026-09-01T11:00:00.000Z' };
    await rerender(
      <RosterRow player={withdrawn} isMe={false} gameMode="solo_strokeplay" players={[withdrawn]} />,
    );
    expect(screen.getByTestId('roster-status-s')).toHaveTextContent('Trukket');
    expect(screen.queryByTestId('roster-status-check-s', HIDDEN)).toBeNull();
  });
});

describe('GameHome', () => {
  // #1954 D3: med tre knapper på Android ligger navigasjonslinja over bunnen av
  // skjermen. Innholdet skal ende over den, med samme luft som før.
  it('legger systemlinja til bunnluften', async () => {
    setBottomInset(48);
    try {
      mockState.bundle = homeBundle({
        game: { id: 'game-1', modeConfig: { kind: 'stableford', team_size: 1 } },
        players: [homePlayer({ userId: 'me' }), homePlayer({ userId: 'ola' })],
      });
      mockState.scores = [];
      await render(
        <GameHome
          {...({
            route: { params: { gameId: 'game-1' } },
            navigation: { navigate: jest.fn(), setOptions: jest.fn() },
          } as unknown as ScreenProps<'GameHome'>)}
        />,
      );
      await screen.findByTestId('game-ticket');
      expect(bottomPadding('game-home-screen')).toBe(20 + 48);
    } finally {
      setBottomInset(0);
    }
  });

  it('med eget kort levert og et makkerkort klart, går «Lever kortet du har ført» til scorekortet (#2200)', async () => {
    const game: BundleGame = {
      id: 'game-1',
      name: 'Testrunden',
      status: 'active',
      gameMode: 'stableford',
      modeConfig: { kind: 'stableford', team_size: 1, points_table: 'standard' },
      courseId: 'course-1',
      teeBoxId: 'tee-1',
      requirePeerApproval: true,
      scheduledTeeOffAt: null,
      holeRange: { from: 1, to: 18 },
      sourceGameId: null,
      createdBy: 'other',
      scoreVisibility: 'live',
      tournamentId: null,
      leagueRoundId: null,
      foursomesSide1TeeStarterUserId: null,
      foursomesSide2TeeStarterUserId: null,
      sideTournamentEnabled: false,
      sideLdCount: 0,
      sideCtpCount: 0,
      sideDisabledCategories: [],
    } as BundleGame;
    const at = '2026-09-17T08:00:00.000Z';
    mockState.bundle = {
      game,
      players: [
        player({ userId: 'me', acceptedAt: at, submittedAt: at, submittedByUserId: 'me' }),
        player({ userId: 'ola', acceptedAt: at }),
        player({ userId: 'other', acceptedAt: at }),
      ],
      courseName: 'Testbanen',
      teeBoxName: 'Gul',
      holes: Array.from({ length: 18 }, (_, i) => ({
        holeNumber: i + 1,
        parMens: 4,
        parLadies: 5,
        parJuniors: 4,
        strokeIndex: i + 1,
      })),
      fetchedAt: at,
    };
    // I førte alle 18 hullene for meg selv og for Ola.
    mockState.scores = ['me', 'ola'].flatMap((userId) =>
      Array.from({ length: 18 }, (_, i) => ({
        id: `game-1#${userId}#${i + 1}`,
        gameId: 'game-1',
        userId,
        holeNumber: i + 1,
        strokes: 4,
        putts: null,
        enteredBy: 'me',
        clientUpdatedAt: at,
        serverUpdatedAt: null,
      })),
    );
    const navigation = { navigate: jest.fn(), setOptions: jest.fn() };

    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation,
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );

    await waitFor(async () => {
      await fireEvent.press(screen.getByTestId('deliver-flight-cta'));
      expect(navigation.navigate).toHaveBeenLastCalledWith('Scorecard', { gameId: 'game-1' });
    });
    expect(screen.getByTestId('submitted-banner')).toBeTruthy();

    // #2228: appen kom i forgrunnen. Slagene hentes på nytt, ikke bare spillet.
    const { seedGameScores } = require('../data/seedScores') as { seedGameScores: jest.Mock };
    const { refreshGameBundle } = require('../data/gameBundle') as {
      refreshGameBundle: jest.Mock;
    };
    const seeds = seedGameScores.mock.calls.length;
    const bundles = refreshGameBundle.mock.calls.length;
    await act(async () => {
      fireForeground();
    });
    expect(seedGameScores).toHaveBeenCalledTimes(seeds + 1);
    expect(refreshGameBundle).toHaveBeenCalledTimes(bundles + 1);
  });

  it('venterommet teller ned og åpner seg når runden starter (#2219); kapteinen har slettet kontoen: 9 hull på kapteinen og 9 på makkeren gir lever-knappen (#2067)', async () => {
    const game: BundleGame = {
      id: 'game-1',
      name: 'Testrunden',
      status: 'active',
      gameMode: 'texas_scramble',
      modeConfig: {
        kind: 'texas_scramble',
        team_size: 2,
        teams_count: 2,
        team_handicap_pct: 25,
      },
      courseId: 'course-1',
      teeBoxId: 'tee-1',
      requirePeerApproval: false,
      scheduledTeeOffAt: null,
      holeRange: { from: 1, to: 18 },
      sourceGameId: null,
      createdBy: 'rival-a',
      scoreVisibility: 'live',
      tournamentId: null,
      leagueRoundId: null,
      foursomesSide1TeeStarterUserId: null,
      foursomesSide2TeeStarterUserId: null,
      sideTournamentEnabled: false,
      sideLdCount: 0,
      sideCtpCount: 0,
      sideDisabledCategories: [],
    };
    const accepted = '2026-09-17T08:00:00.000Z';
    const active: GameBundle = {
      game,
      players: [
        // «makker» er lex-min og var kaptein; kontoen er slettet etter hull 9.
        player({
          userId: 'makker',
          teamNumber: 1,
          acceptedAt: accepted,
          withdrawnAt: '2026-09-17T10:00:00.000Z',
        }),
        player({ userId: 'me', teamNumber: 1, acceptedAt: accepted }),
        player({ userId: 'rival-a', teamNumber: 2, acceptedAt: accepted }),
        player({ userId: 'rival-b', teamNumber: 2, acceptedAt: accepted }),
      ],
      courseName: 'Testbanen',
      teeBoxName: 'Gul',
      holes: Array.from({ length: 18 }, (_, i) => ({
        holeNumber: i + 1,
        parMens: 4,
        parLadies: 5,
        parJuniors: 4,
        strokeIndex: i + 1,
      })),
      fetchedAt: '2026-09-17T08:00:00.000Z',
    };
    // #2219: spilleren står på spill-hjem før tee-off.
    mockState.bundle = {
      ...active,
      game: {
        ...game,
        status: 'scheduled',
        scheduledTeeOffAt: new Date(Date.now() + 12 * 60_000).toISOString(),
      },
    };
    mockState.scores = Array.from({ length: 18 }, (_, i) => {
      const holeNumber = i + 1;
      const userId = holeNumber <= 9 ? 'makker' : 'me';
      return {
        id: `game-1#${userId}#${holeNumber}`,
        gameId: 'game-1',
        userId,
        holeNumber,
        strokes: 4,
        putts: null,
        enteredBy: userId,
        clientUpdatedAt: '2026-09-17T09:00:00.000Z',
        serverUpdatedAt: null,
      };
    });
    const navigation = { navigate: jest.fn(), setOptions: jest.fn() };

    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation,
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );

    // Venterommet teller ned til tee-off.
    await waitFor(() => {
      expect(screen.getByTestId('waiting-room-countdown')).toBeTruthy();
    });
    expect(screen.getByTestId('waiting-room')).toBeTruthy();
    expect(screen.queryByTestId('primary-cta')).toBeNull();

    // Runden starter (cron ved tee-off eller arrangøren). Realtime melder det,
    // og skjermen henter spillet uten at spilleren går ut og inn.
    const { subscribeGameStatus } = require('../data/realtime') as {
      subscribeGameStatus: jest.Mock;
    };
    mockState.bundle = active;
    await act(async () => {
      subscribeGameStatus.mock.calls.at(-1)![1].onUpdate({ id: 'game-1', status: 'active' });
    });

    await waitFor(() => {
      expect(screen.getByTestId('primary-cta')).toBeTruthy();
    });
    expect(screen.queryByTestId('waiting-room')).toBeNull();
    // Leveringen går via scorekortet; en runde med hull igjen peker på neste
    // hull. Trykket står inne i waitFor fordi bundelen og slagene lastes hver
    // for seg: CTA-en finnes før slagene har landet.
    await waitFor(async () => {
      await fireEvent.press(screen.getByTestId('primary-cta'));
      expect(navigation.navigate).toHaveBeenLastCalledWith('Scorecard', { gameId: 'game-1' });
    });
  });
});

// #2358: angre-knappen står bare hos den som trakk seg selv. Et trekk
// arrangøren satte, er arrangørens å angre — serveren nekter uansett.
describe('GameHome — trukket-banneret (#2358)', () => {
  it.each([
    ['meg selv', 'me', true],
    ['arrangøren', 'other', false],
  ])('trukket av %s: angre-knappen vises=%s', async (_who, by, showsUndo) => {
    const at = '2026-09-17T08:00:00.000Z';
    mockState.bundle = {
      game: {
        id: 'game-1',
        name: 'Testrunden',
        status: 'active',
        gameMode: 'stableford',
        modeConfig: { kind: 'stableford', team_size: 1, points_table: 'standard' },
        courseId: 'course-1',
        teeBoxId: 'tee-1',
        requirePeerApproval: false,
        scheduledTeeOffAt: null,
        holeRange: { from: 1, to: 18 },
        sourceGameId: null,
        createdBy: 'other',
        scoreVisibility: 'live',
        tournamentId: null,
        leagueRoundId: null,
        foursomesSide1TeeStarterUserId: null,
        foursomesSide2TeeStarterUserId: null,
        sideTournamentEnabled: false,
        sideLdCount: 0,
        sideCtpCount: 0,
        sideDisabledCategories: [],
      } as BundleGame,
      players: [
        player({ userId: 'me', acceptedAt: at, withdrawnAt: at, withdrawnByUserId: by }),
        player({ userId: 'other', acceptedAt: at }),
      ],
      courseName: 'Testbanen',
      teeBoxName: 'Gul',
      holes: Array.from({ length: 18 }, (_, i) => ({
        holeNumber: i + 1,
        parMens: 4,
        parLadies: 5,
        parJuniors: 4,
        strokeIndex: i + 1,
      })),
      fetchedAt: at,
    };
    mockState.scores = [];

    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation: { navigate: jest.fn(), setOptions: jest.fn() },
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('withdrawn-banner')).toBeTruthy());
    expect(screen.queryByTestId('withdrawn-undo') !== null).toBe(showsUndo);
  });
});

// #2255: spillets side er én startbillett. Rekkefølgen og hva som står per
// status låses her; hva billetten og stubben SIER, er låst i sine egne tester.
describe('GameHome — startbilletten (#2255)', () => {
  /** testID-ene på skjermen, i den rekkefølgen de tegnes. */
  function testIdsInOrder(): string[] {
    const ids: string[] = [];
    const walk = (node: unknown): void => {
      if (node == null || typeof node !== 'object') return;
      if (Array.isArray(node)) return node.forEach(walk);
      const element = node as { props?: { testID?: string }; children?: unknown };
      if (element.props?.testID) ids.push(element.props.testID);
      walk(element.children);
    };
    walk(screen.toJSON());
    return ids;
  }

  const SECTIONS = ['game-ticket', 'game-tiles', 'roster', 'rules-section'];

  it.each([
    ['planlagt', { status: 'scheduled' }, ['game-ticket', 'roster', 'rules-section'], 'waiting-room'],
    ['utkast', { status: 'draft' }, ['game-ticket', 'roster', 'rules-section'], 'ticket-draft'],
    ['pågår', { status: 'active' }, ['game-ticket', 'game-tiles', 'rules-section'], 'primary-cta'],
    ['avsluttet', { status: 'finished' }, ['game-ticket', 'game-tiles', 'rules-section'], 'finished-banner'],
  ])('%s: seksjonene i riktig rekkefølge', async (_case, game, expected, stubId) => {
    mockState.bundle = homeBundle({
      game: { id: 'game-1', modeConfig: { kind: 'stableford', team_size: 1 }, ...game },
      players: [homePlayer({ userId: 'me' }), homePlayer({ userId: 'ola' })],
    });
    mockState.scores = [];

    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation: { navigate: jest.fn(), setOptions: jest.fn() },
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('game-ticket')).toBeTruthy());
    expect(screen.getByTestId(stubId)).toBeTruthy();
    expect(testIdsInOrder().filter((id) => SECTIONS.includes(id))).toEqual(expected);
    expect(screen.getByTestId('rules-heading')).toHaveTextContent('Regler: Stableford');
  });

  it('pågående runde: Tavla og Scorekort går til sine skjermer, og Regler står', async () => {
    mockState.bundle = homeBundle({
      game: { id: 'game-1', modeConfig: { kind: 'stableford', team_size: 1 } },
      players: [homePlayer({ userId: 'me' })],
    });
    mockState.scores = [];
    const navigation = { navigate: jest.fn(), setOptions: jest.fn() };

    await render(
      <GameHome
        {...({ route: { params: { gameId: 'game-1' } }, navigation } as unknown as ScreenProps<'GameHome'>)}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('game-tiles')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('open-leaderboard'));
    expect(navigation.navigate).toHaveBeenLastCalledWith('Leaderboard', { gameId: 'game-1' });
    await fireEvent.press(screen.getByTestId('open-scorecard'));
    expect(navigation.navigate).toHaveBeenLastCalledWith('Scorecard', { gameId: 'game-1' });
    // «Regler» navigerer ikke: den ruller ned til seksjonen, uten animasjon,
    // og gir overskriften fokus for skjermleseren.
    const scrollTo = ScrollView.prototype.scrollTo as jest.Mock;
    scrollTo.mockClear();
    const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => undefined);
    await fireEvent(screen.getByTestId('rules-section'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 640, width: 350, height: 300 } },
    });
    await fireEvent.press(screen.getByTestId('open-rules'));
    expect(navigation.navigate).toHaveBeenCalledTimes(2);
    expect(scrollTo).toHaveBeenCalledWith({ y: 640, animated: false });
    expect(focus).toHaveBeenCalledWith(expect.anything(), 'focus');
    focus.mockRestore();
  });

  it('et valg som ikke ble lagret, står øverst på rundens side, og knappen går til hullet', async () => {
    startChoiceSave({ gameId: 'game-1', holeNumber: 7, keys: ['wolf'], what: 'Wolf-valget' }).failed('nett');
    mockState.bundle = homeBundle({
      game: { id: 'game-1', modeConfig: { kind: 'stableford', team_size: 1 } },
      players: [homePlayer({ userId: 'me' })],
    });
    mockState.scores = [];
    const navigation = { ...stackNavigation([{ name: 'GameHome', params: { gameId: 'game-1' } }]), setOptions: jest.fn() };
    await render(
      <GameHome
        {...({ route: { params: { gameId: 'game-1' } }, navigation } as unknown as ScreenProps<'GameHome'>)}
      />,
    );
    await screen.findByText('Hull 7: Wolf-valget ble ikke lagret.');
    await fireEvent.press(screen.getByTestId('unsaved-hole-7-open'));
    expect(navigation.navigate).toHaveBeenCalledWith('Hole', expect.objectContaining({ gameId: 'game-1', holeNumber: 7 }));
    await act(async () => clearUnsavedChoices());
  });

  // #3113: etter runden åpner «Scorekort» kortene til alle i runden. En som
  // ikke spilte (arrangøren), får eget kort-skjermen som før. #3042 K16-4: en
  // admin som ikke spilte, får kortene, og mens adminsvaret hentes, venter
  // kortskjermen på det.
  const spilte = [homePlayer({ userId: 'me' }), homePlayer({ userId: 'ola' })];
  const ikkeMed = [homePlayer({ userId: 'ola' }), homePlayer({ userId: 'kari' })];
  it.each([
    ['deltaker i en avsluttet runde', 'RoundCard', spilte, null],
    ['arrangør som ikke spilte', 'Scorecard', ikkeMed, false],
    ['admin som ikke spilte', 'RoundCard', ikkeMed, true],
    ['en som ikke spilte, mens adminsvaret hentes', 'RoundCard', ikkeMed, 'venter'],
  ] as const)('%s: «Scorekort» går til %s', async (_case, target, players, admin) => {
    mockFetchOwnProfile.mockClear();
    if (admin === true) mockFetchOwnProfile.mockImplementationOnce(() => Promise.resolve({ isAdmin: true }));
    if (admin === 'venter') mockFetchOwnProfile.mockImplementationOnce(() => new Promise(() => undefined));
    mockState.bundle = homeBundle({
      game: { id: 'game-1', status: 'finished', modeConfig: { kind: 'stableford', team_size: 1 }, createdBy: 'me' },
      players,
    });
    mockState.scores = [];
    const navigation = { ...stackNavigation([{ name: 'Home' }, { name: 'GameHome', params: { gameId: 'game-1' } }]), setOptions: jest.fn() };

    await render(
      <GameHome
        {...({ route: { params: { gameId: 'game-1' } }, navigation } as unknown as ScreenProps<'GameHome'>)}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('game-tiles')).toBeTruthy());
    // Adminsvaret hentes bare for en som ikke spilte, og må ha landet før trykket.
    if (admin === null) expect(mockFetchOwnProfile).not.toHaveBeenCalled();
    else await waitFor(() => expect(mockFetchOwnProfile).toHaveBeenCalled());
    await act(async () => undefined);
    await fireEvent.press(screen.getByTestId('open-scorecard'));
    expect(navigation.navigate).toHaveBeenLastCalledWith(target, { gameId: 'game-1' });
  });

  // K7-5 (#3042): billetten viser når runden ble startet, ikke planen.
  it.each([
    ['en startet runde viser starttidspunktet', new Date(2026, 11, 3, 10, 30).toISOString(), '10:30'],
    ['en runde uten started_at viser planen', null, '00:00'],
  ])('%s', async (_case, startedAt, clock) => {
    mockState.bundle = homeBundle({
      game: {
        id: 'game-1',
        status: 'active',
        modeConfig: { kind: 'stableford', team_size: 1 },
        scheduledTeeOffAt: new Date(2026, 11, 4, 0, 0).toISOString(),
        startedAt,
      },
      players: [homePlayer({ userId: 'me' })],
    });
    mockState.scores = [];

    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation: { navigate: jest.fn(), setOptions: jest.fn() },
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('ticket-start')).toBeTruthy());
    expect(screen.getByTestId('ticket-start')).toHaveTextContent(new RegExp(`^Start${clock}`));
  });

  it('#3099: en Dubai-runde viser startklokka på rundens klokke, med «lokal tid» under', async () => {
    // Faste klokkeslett (06:00Z = 10:00 i Dubai, UTC+4 uten sommertid), men
    // datoen må holde seg i fremtiden slik at «i dag»-logikken (gameTicket.ts)
    // ikke slår om til «Lokal tid» med stor forbokstav når ekte «i dag» en
    // gang tar igjen en hardkodet dato (skjedde 2026-12-20, CI-vakt #3148).
    const dubaiTeeOff = new Date(Date.now() + 2 * 86_400_000);
    dubaiTeeOff.setUTCHours(6, 0, 0, 0);
    mockState.bundle = homeBundle({
      game: {
        id: 'game-1',
        status: 'active',
        modeConfig: { kind: 'stableford', team_size: 1 },
        scheduledTeeOffAt: dubaiTeeOff.toISOString(),
        startedAt: null,
        timezone: 'Asia/Dubai',
      },
      players: [homePlayer({ userId: 'me' })],
    });
    mockState.scores = [];

    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation: { navigate: jest.fn(), setOptions: jest.fn() },
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('ticket-start')).toBeTruthy());
    expect(screen.getByTestId('ticket-start')).toHaveTextContent(/^Start10:00.*lokal tid/);
  });

  // #2752: halve dager og avledede kamper.
  describe('delt cup-dag', () => {
    const players = [homePlayer({ userId: 'me', teamNumber: 1 }), homePlayer({ userId: 'ola', teamNumber: 2 })];
    const open = async (navigation: Record<string, unknown>) => {
      await render(
        <GameHome
          {...({
            route: { params: { gameId: 'game-1' } },
            navigation: { navigate: jest.fn(), setOptions: jest.fn(), ...navigation },
          } as unknown as ScreenProps<'GameHome'>)}
        />,
      );
      await waitFor(() => expect(screen.getByTestId('game-tiles')).toBeTruthy());
    };
    const scoresOn = (from: number, to: number) =>
      holeScores('game-1', 'me', to - from + 1, 4).map((score, index) => ({
        ...score,
        holeNumber: from + index,
      }));

    it('en avledet kamp i gang: ingen føring, tavla står, og knappen går til kampen slagene føres i', async () => {
      mockState.bundle = {
        ...homeBundle({
          game: { id: 'game-1', gameMode: 'singles_matchplay', holeRange: { from: 10, to: 18 }, sourceGameId: 'host-1' },
          players,
        }),
        sourceGameName: 'Best ball, flight 1',
      };
      mockState.scores = [];
      const nav = {
        ...stackNavigation([{ name: 'Home' }, { name: 'GameHome', params: { gameId: 'game-1' } }]),
        push: jest.fn(),
      };

      await open(nav);

      expect(screen.getByTestId('derived-notice')).toHaveTextContent(
        /Ingen egne slag her.*Denne matchen henter scorene fra Best ball, flight 1\..*Til Best ball, flight 1/,
      );
      expect(screen.getByTestId('open-leaderboard')).toBeTruthy();
      expect(screen.queryByTestId('open-scorecard')).toBeNull();

      await fireEvent.press(screen.getByTestId('derived-open-host'));
      expect(nav.push).toHaveBeenCalledWith('GameHome', { gameId: 'host-1' });
      expect(nav.navigate).not.toHaveBeenCalled();
    });

    it('første halvdel ført ferdig: broen til hull 10 i stedet for levering', async () => {
      mockState.bundle = {
        ...homeBundle({ game: { id: 'game-1', gameMode: 'best_ball', holeRange: { from: 1, to: 9 } }, players }),
        segmentSibling: {
          gameId: 'back9-game',
          gameMode: 'best_ball',
          holeSegment: 'back9',
          mySubmittedAt: null,
          myTeamNumber: 1,
        },
      };
      mockState.scores = scoresOn(1, 9);
      const navigate = jest.fn();

      await open({ navigate });

      expect(screen.getByTestId('ticket-played')).toHaveTextContent(/9 av 9/);
      await fireEvent.press(screen.getByText('Gå til hull 10'));
      expect(navigate).toHaveBeenCalledWith('Hole', { gameId: 'back9-game', holeNumber: 10 });
      expect(screen.queryByText('Gjennomgå og lever')).toBeNull();
    });

    // #3174: gruppa gikk ut på hull 10. Leveringen står i spillet med hull 10–18.
    it.each<[string, number[], string, unknown[], string | null]>([
      ['hull 12 er neste', [10, 11], 'Gå til hull 12', ['Hole', { gameId: 'back9-game', holeNumber: 12 }], null],
      ['alt er ført', [10, 11, 12, 13, 14, 15, 16, 17, 18], 'Gjennomgå og lever', ['Scorecard', { gameId: 'back9-game' }], null],
      ['alt er ført, og 1–9 levert alene', [10, 11, 12, 13, 14, 15, 16, 17, 18], 'Gjennomgå og lever', ['Scorecard', { gameId: 'back9-game' }], '2026-09-01T12:00:00.000Z'],
    ])('første halvdel ført ferdig, %s: knappen', async (_what, back, label, target, submittedAt) => {
      mockState.back = back;
      mockState.bundle = {
        ...homeBundle({
          game: { id: 'game-1', gameMode: 'greensome_matchplay', holeRange: { from: 1, to: 9 } },
          players: players.map((p) => ({ ...p, submittedAt: p.userId === 'me' ? submittedAt : null })),
        }),
        segmentSibling: { gameId: 'back9-game', gameMode: 'best_ball', holeSegment: 'back9', mySubmittedAt: null, myTeamNumber: 1 },
      };
      mockState.scores = scoresOn(1, 9);
      const navigate = jest.fn();
      await open({ navigate });
      await fireEvent.press(await screen.findByText(label));
      expect(navigate).toHaveBeenCalledWith(...target);
      mockState.back = undefined;
    });

    // #3174: gruppa gikk ut på hull 10, og hull 1–9 ligger i det andre spillet.
    const { seedGameScores } = require('../data/seedScores') as { seedGameScores: jest.Mock };
    const back9Full = (front: number[]) => {
      mockState.front = front;
      mockState.bundle = {
        ...homeBundle({ game: { id: 'game-1', gameMode: 'best_ball', holeRange: { from: 10, to: 18 } }, players }),
        segmentSibling: { gameId: 'front9-game', gameMode: 'best_ball', holeSegment: 'front9', mySubmittedAt: null, myTeamNumber: 1 },
      };
      mockState.scores = scoresOn(10, 18);
    };

    // #3174: samme knapp som på nettets spill-hjem. Regelen er `flightCardsFor` (roster.ts).
    it.each<[string, number[], string | null]>([
      ['alle 18 hullene til gjesten er ført', [1, 2, 3, 4, 5, 6, 7, 8, 9], 'Lever kortet du har ført'],
      ['gjesten mangler hull 9', [1, 2, 3, 4, 5, 6, 7, 8], null],
    ])('kortet mitt er levert, %s: knappen', async (_what, frontGuest, label) => {
      const at = '2026-09-01T12:00:00.000Z';
      mockState.front = [1, 2, 3, 4, 5, 6, 7, 8, 9];
      mockState.frontGuest = frontGuest;
      mockState.bundle = {
        ...homeBundle({
          game: { id: 'game-1', gameMode: 'best_ball', holeRange: { from: 10, to: 18 }, tournamentId: 'cup-1' },
          players: [homePlayer({ userId: 'me', teamNumber: 1, submittedAt: at }), homePlayer({ userId: 'ola', teamNumber: 2, isGuest: true })],
        }),
        segmentSibling: { gameId: 'front9-game', gameMode: 'best_ball', holeSegment: 'front9', mySubmittedAt: at, myTeamNumber: 1 },
      };
      mockState.scores = [...scoresOn(10, 18), ...scoresOn(10, 18).map((s) => ({ ...s, userId: 'ola' }))];
      const navigate = jest.fn();
      await open({ navigate });
      if (label === null) {
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
        expect(screen.queryByTestId('deliver-flight-cta')).toBeNull();
      } else {
        await fireEvent.press(await screen.findByText(label));
        expect(navigate).toHaveBeenCalledWith('Scorecard', { gameId: 'game-1' });
      }
      mockState.frontGuest = undefined;
    });

    it('andre halvdel ført ferdig, første halvdel ikke begynt: hull 1, med leveringen under', async () => {
      back9Full([]);
      const navigate = jest.fn();
      await open({ navigate });
      await fireEvent.press(await screen.findByText('Gå til hull 1'));
      await fireEvent.press(screen.getByText('Gjennomgå og lever'));
      expect(navigate.mock.calls).toEqual([
        ['Hole', { gameId: 'front9-game', holeNumber: 1 }],
        ['Scorecard', { gameId: 'game-1' }],
      ]);
    });

    it.each<[string, number[], boolean]>([
      ['begynt', [1, 2, 3, 4], true],
      ['ferdig', [1, 2, 3, 4, 5, 6, 7, 8, 9], true],
      ['ikke hentet', [], false],
    ])('andre halvdel ført ferdig, første halvdel %s: leveringen', async (_what, front, online) => {
      if (!online) seedGameScores.mockImplementation((id: string) => (id === 'front9-game' ? Promise.reject(new Error('uten nett')) : Promise.resolve(0)));
      back9Full(front);
      const navigate = jest.fn();
      await open({ navigate });
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
      expect(screen.queryByText(/^Gå til hull/)).toBeNull();
      await fireEvent.press(screen.getByText('Gjennomgå og lever'));
      expect(navigate).toHaveBeenCalledWith('Scorecard', { gameId: 'game-1' });
      seedGameScores.mockImplementation(async () => 0);
    });

    it('andre halvdel starter på hull 10', async () => {
      mockState.bundle = homeBundle({
        game: { id: 'game-1', gameMode: 'best_ball', holeRange: { from: 10, to: 18 } },
        players,
      });
      mockState.scores = scoresOn(10, 12);

      await open({});

      expect(screen.getByTestId('ticket-played')).toHaveTextContent(/3 av 9/);
      expect(screen.getByText('Fortsett på hull 13')).toBeTruthy();
    });
  });

  // #2751: porten er åpen, og makkerens levering stempler ikke mitt kort.
  it('Patsome: føring, ikke nettsiden, og kortet mitt er ulevert når makkeren har levert', async () => {
    mockState.bundle = homeBundle({
      game: { gameMode: 'patsome', modeConfig: { kind: 'patsome', team_size: 2, teams_count: 2, patsome_scoring: 'net' } },
      players: [
        homePlayer({ userId: 'a-makker', teamNumber: 1, submittedAt: '2026-09-29T12:00:00.000Z' }),
        homePlayer({ userId: 'me', teamNumber: 1 }),
      ],
    });
    mockState.scores = [];
    await render(
      <GameHome
        {...({
          route: { params: { gameId: mockState.bundle.game.id } },
          navigation: { navigate: jest.fn(), setOptions: jest.fn() },
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('primary-cta')).toBeTruthy());
    expect(screen.queryByTestId('format-gate-link')).toBeNull();
    expect(screen.queryByTestId('format-gate')).toBeNull();
  });

  it('pågående runde: tavlas tall står til høyre for fremdriften, fra samme modell som helten på Hjem', async () => {
    // Samme oppsett som heltens test (`homeHero.test.ts`): 7 hull på par med
    // handicap 0 er 14 poeng.
    mockState.bundle = homeBundle({
      players: [homePlayer({ userId: 'me' }), homePlayer({ userId: 'leader' })],
    });
    mockState.scores = [...holeScores('g-live', 'me', 7, 4), ...holeScores('g-live', 'leader', 7, 3)];

    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'g-live' } },
          navigation: { navigate: jest.fn(), setOptions: jest.fn() },
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('ticket-total')).toBeTruthy());
    expect(screen.getByTestId('ticket-total').props.children).toBe('14\u00A0p');
  });

  it.each([
    ['en planlagt lagrunde: raden står og åpner lagsiden', { status: 'scheduled', registrationType: 'team' }, true],
    ['runden er i gang: ingen rad', { status: 'active', registrationType: 'team' }, false],
    ['påmelding alene: ingen rad', { status: 'scheduled', registrationType: 'solo' }, false],
  ] as const)('#2840 del 3: %s', async (_label, game, shown) => {
    mockState.bundle = homeBundle({
      game: { id: 'game-1', modeConfig: { kind: 'stableford', team_size: 1 }, shortId: 'abcd2345', ...game },
      players: [homePlayer({ userId: 'me' }), homePlayer({ userId: 'ola' })],
    });
    mockState.scores = [];
    const navigation = { ...stackNavigation([{ name: 'Home' }, { name: 'GameHome', params: { gameId: 'game-1' } }]), setOptions: jest.fn() };
    await render(
      <GameHome {...({ route: { params: { gameId: 'game-1' } }, navigation } as unknown as ScreenProps<'GameHome'>)} />,
    );
    await screen.findByTestId('game-ticket');
    if (!shown) {
      expect(screen.queryByTestId('stub-team-link-abcd2345')).toBeNull();
      return;
    }
    await fireEvent.press(screen.getByTestId('stub-team-link-abcd2345'));
    expect(navigation.navigate).toHaveBeenCalledWith('TeamPage', { shortId: 'abcd2345' });
  });

  it.each([
    ['arrangøren uten plass på lista, åpen påmelding: kortet og raden står', { createdBy: 'me' }, ['ola'], true, true],
    ['med godkjenning: kortet står', { createdBy: 'me', registrationMode: 'manual_approval' }, ['ola'], true, true],
    ['arrangøren står på lista: ingen kort', { createdBy: 'me' }, ['me', 'ola'], false, true],
    ['«Jeg velger dem nå»: ingen kort', { createdBy: 'me', registrationMode: 'invite_only' }, ['ola'], false, true],
    ['påmelding alene: ingen kort', { createdBy: 'me', registrationType: 'solo' }, ['ola'], false, false],
    ['runden er i gang: ingen kort', { createdBy: 'me', status: 'active' }, ['ola'], false, false],
  ] as const)('#2840 del 4: %s', async (_label, game, roster, card, row) => {
    mockState.bundle = homeBundle({
      game: {
        id: 'game-1',
        status: 'scheduled',
        registrationType: 'team',
        registrationMode: 'open',
        modeConfig: { kind: 'stableford', team_size: 1 },
        shortId: 'abcd2345',
        ...game,
      },
      players: roster.map((userId) => homePlayer({ userId })),
    });
    mockState.scores = [];
    const navigation = { ...stackNavigation([{ name: 'Home' }, { name: 'GameHome', params: { gameId: 'game-1' } }]), setOptions: jest.fn() };
    await render(
      <GameHome {...({ route: { params: { gameId: 'game-1' } }, navigation } as unknown as ScreenProps<'GameHome'>)} />,
    );
    await screen.findByTestId('game-ticket');
    expect(screen.queryByTestId('stub-team-link-abcd2345') !== null).toBe(row);
    if (!card) {
      expect(screen.queryByTestId('stub-own-team-abcd2345')).toBeNull();
      return;
    }
    await fireEvent.press(screen.getByTestId('stub-own-team-abcd2345'));
    expect(navigation.navigate).toHaveBeenCalledWith('RoundInvite', { shortId: 'abcd2345', src: null });
  });

  it('en cup som ikke er i gang: ingen lenke, for den ville vært en blindvei (#2752)', async () => {
    mockCupRunning = false;
    mockState.bundle = homeBundle({
      game: { id: 'game-1', status: 'scheduled', modeConfig: { kind: 'stableford', team_size: 1 }, tournamentId: 'cup-1' },
      players: [homePlayer({ userId: 'me' }), homePlayer({ userId: 'ola' })],
    });
    mockState.scores = [];
    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation: { navigate: jest.fn(), setOptions: jest.fn() },
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );
    await screen.findByTestId('game-ticket');
    await act(async () => {});
    expect(screen.queryByTestId('player-withdraw')).toBeNull();
    mockCupRunning = true;
  });

  it.each([
    ['cup-1', undefined, /^Lag\s2$/, 'Lag: 1'], // #3199: flighten er 1 for alle gruppene i cupen
    ['cup-1', { 1: 'Rød', 2: 'Blå' }, /^Blå$/, 'Lag: Rød'], // cupens egne lagnavn
    [null, undefined, /^Flight\s1 · Lag\s2$/, 'Lag: 1'],
  ])('før start viser spillerlista flighten bare utenfor en cup (%s, %s)', async (tournamentId, cupTeamNames, marks, myTeam) => {
    mockState.bundle = homeBundle({
      game: { id: 'game-1', status: 'scheduled', gameMode: 'best_ball', modeConfig: { kind: 'best_ball', team_size: 2, teams_count: 2 }, tournamentId, cupTeamNames },
      players: [homePlayer({ userId: 'me', teamNumber: 1, flightNumber: 1 }), homePlayer({ userId: 'ola', teamNumber: 2, flightNumber: 1 })],
    });
    mockState.scores = [];
    const navigation = { navigate: jest.fn(), setOptions: jest.fn() };
    await render(
      <GameHome {...({ route: { params: { gameId: 'game-1' } }, navigation } as unknown as ScreenProps<'GameHome'>)} />,
    );
    await screen.findByTestId('game-ticket');
    expect(screen.getByTestId('roster-marks-ola')).toHaveTextContent(marks);
    expect(screen.getByTestId('ticket-slot').props.accessibilityLabel).toBe(myTeam);
  });

  it('før start i en cup-kamp går «Trekk meg fra cupen» til cupens egen skjerm, også fra en avledet (#2752)', async () => {
    const navigate = jest.fn();
    const navigation = {
      navigate,
      setOptions: jest.fn(),
      getState: () => ({ index: 1, routes: [{ name: 'Home' }, { name: 'GameHome', params: { gameId: 'game-1' } }] }),
    };
    for (const sourceGameId of [null, 'verten']) {
      mockState.bundle = homeBundle({
        game: {
          id: 'game-1',
          status: 'scheduled',
          modeConfig: { kind: 'stableford', team_size: 1 },
          tournamentId: 'cup-1',
          sourceGameId,
        },
        players: [homePlayer({ userId: 'me' }), homePlayer({ userId: 'ola' })],
      });
      mockState.scores = [];
      const view = await render(
        <GameHome
          {...({ route: { params: { gameId: 'game-1' } }, navigation } as unknown as ScreenProps<'GameHome'>)}
        />,
      );
      const link = await screen.findByTestId('player-withdraw');
      expect(link).toHaveTextContent('Trekk meg fra cupen');
      navigate.mockClear();
      await fireEvent.press(link);
      expect(navigate).toHaveBeenCalledWith('CupWithdraw', { cupId: 'cup-1' });
      await view.unmount();
    }
  });

  it('et cup-spill har «Se cupen» som åpner rommet, et vanlig spill har den ikke (#2752)', async () => {
    const navigate = jest.fn();
    const navigation = {
      navigate,
      setOptions: jest.fn(),
      getState: () => ({ index: 1, routes: [{ name: 'Home' }, { name: 'GameHome', params: { gameId: 'game-1' } }] }),
    };
    mockState.bundle = homeBundle({
      game: { id: 'game-1', status: 'active', modeConfig: { kind: 'stableford', team_size: 1 }, tournamentId: 'cup-1' },
      players: [homePlayer({ userId: 'me' }), homePlayer({ userId: 'ola' })],
    });
    mockState.scores = [];
    const first = await render(
      <GameHome
        {...({ route: { params: { gameId: 'game-1' } }, navigation } as unknown as ScreenProps<'GameHome'>)}
      />,
    );
    await fireEvent.press(await screen.findByTestId('open-cup'));
    expect(navigate).toHaveBeenCalledWith('Cup', { cupId: 'cup-1' });
    await first.unmount();

    mockState.bundle = homeBundle({
      game: { id: 'game-1', status: 'active', modeConfig: { kind: 'stableford', team_size: 1 } },
      players: [homePlayer({ userId: 'me' }), homePlayer({ userId: 'ola' })],
    });
    await render(
      <GameHome
        {...({ route: { params: { gameId: 'game-1' } }, navigation } as unknown as ScreenProps<'GameHome'>)}
      />,
    );
    await screen.findByTestId('game-ticket');
    expect(screen.queryByTestId('open-cup')).toBeNull();
  });

  it('Del-knappen står øverst når arrangøren har slått på live-følging, og deler lenka', async () => {
    const { shareLiveFollow } = require('../lib/shareLive') as { shareLiveFollow: jest.Mock };
    shareLiveFollow.mockClear();
    mockState.bundle = homeBundle({
      game: { spectateToken: 'tok-123' },
      players: [homePlayer({ userId: 'me' })],
    });
    mockState.scores = [];
    const navigation = { navigate: jest.fn(), setOptions: jest.fn() };

    await render(
      <GameHome
        {...({ route: { params: { gameId: 'g-live' } }, navigation } as unknown as ScreenProps<'GameHome'>)}
      />,
    );
    await waitFor(() => expect(screen.getByTestId('game-ticket')).toBeTruthy());

    const { headerRight } = navigation.setOptions.mock.lastCall![0] as {
      headerRight?: () => ReactElement;
    };
    expect(headerRight).toBeDefined();
    await render(headerRight!());
    const button = screen.getByTestId('share-live');
    expect(button.props.accessibilityLabel).toBe(TICKET_TEXT.share);
    await fireEvent.press(button);
    expect(shareLiveFollow).toHaveBeenCalledWith('tok-123');
  });

  it('uten live-følging står ingen Del-knapp', async () => {
    mockState.bundle = homeBundle({
      game: { spectateToken: null },
      players: [homePlayer({ userId: 'me' })],
    });
    mockState.scores = [];
    const navigation = { navigate: jest.fn(), setOptions: jest.fn() };

    await render(
      <GameHome
        {...({ route: { params: { gameId: 'g-live' } }, navigation } as unknown as ScreenProps<'GameHome'>)}
      />,
    );
    await waitFor(() => expect(screen.getByTestId('game-ticket')).toBeTruthy());

    expect(navigation.setOptions).toHaveBeenLastCalledWith({ headerRight: undefined });
  });
  it('lagformat: ingen tall ved fremdriften, som helten på Hjem', async () => {
    mockState.bundle = homeBundle({
      game: { gameMode: 'texas_scramble', modeConfig: {} },
      players: [
        homePlayer({ userId: 'me', teamNumber: 1 }),
        homePlayer({ userId: 'ola', teamNumber: 1 }),
      ],
    });
    mockState.scores = holeScores('g-live', 'me', 7, 4);

    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'g-live' } },
          navigation: { navigate: jest.fn(), setOptions: jest.fn() },
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('ticket-played')).toBeTruthy());
    expect(screen.queryByTestId('ticket-total')).toBeNull();
  });

  it('Del-knappen: en delingsfeil gir en melding', async () => {
    const mod = require('../lib/shareLive') as { shareLiveFollow: jest.Mock };
    mod.shareLiveFollow.mockResolvedValueOnce({ ok: false, reason: 'failed' });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mockState.bundle = homeBundle({
      game: { spectateToken: 'tok-123' },
      players: [homePlayer({ userId: 'me' })],
    });
    mockState.scores = [];
    const navigation = { navigate: jest.fn(), setOptions: jest.fn() };

    await render(
      <GameHome
        {...({ route: { params: { gameId: 'g-live' } }, navigation } as unknown as ScreenProps<'GameHome'>)}
      />,
    );
    await waitFor(() => expect(screen.getByTestId('game-ticket')).toBeTruthy());
    const { headerRight } = navigation.setOptions.mock.lastCall![0] as {
      headerRight?: () => ReactElement;
    };
    await render(headerRight!());
    await fireEvent.press(screen.getByTestId('share-live'));
    await waitFor(() => expect(alert).toHaveBeenCalledWith(TICKET_TEXT.shareFailed));
    alert.mockRestore();
  });

  it('Del-knappen: uten nettadresse i bygget står ingen knapp, selv med live-følging på', async () => {
    const mod = require('../lib/shareLive') as { canShareLiveFollow: jest.Mock };
    // Hvert trykk ville feilet uten adressen (`canShareLiveFollow` er låst i shareLive.test).
    mod.canShareLiveFollow.mockReturnValue(false);
    mockState.bundle = homeBundle({
      game: { spectateToken: 'tok-123' },
      players: [homePlayer({ userId: 'me' })],
    });
    mockState.scores = [];
    const navigation = { navigate: jest.fn(), setOptions: jest.fn() };

    try {
      await render(
        <GameHome
          {...({ route: { params: { gameId: 'g-live' } }, navigation } as unknown as ScreenProps<'GameHome'>)}
        />,
      );
      await waitFor(() => expect(screen.getByTestId('game-ticket')).toBeTruthy());
      expect(navigation.setOptions).toHaveBeenLastCalledWith({ headerRight: undefined });
    } finally {
      mod.canShareLiveFollow.mockImplementation((token: string | null) => token !== null);
    }
  });
});

// #2255 PR 3a: når runden er avsluttet og formatet har «Hull for hull» i
// appen, bytter den første flisa fra Tavla til Hull for hull.
describe('GameHome — «Hull for hull»-flisa (#2255 PR 3a)', () => {
  it.each([
    ['avsluttet solo stableford', 'finished', 'stableford', { kind: 'stableford', team_size: 1 }, 'open-hole-by-hole', 'HoleByHole'],
    ['pågående solo stableford', 'active', 'stableford', { kind: 'stableford', team_size: 1 }, 'open-leaderboard', 'Leaderboard'],
    ['avsluttet lag-stableford (ingen visning på webben heller)', 'finished', 'stableford', { kind: 'stableford', team_size: 2 }, 'open-leaderboard', 'Leaderboard'],
    ['avsluttet wolf (PR 3b)', 'finished', 'wolf', { kind: 'wolf', team_size: 1, teams_count: 4, wolf_scoring: 'net' }, 'open-hole-by-hole', 'HoleByHole'],
    ['avsluttet nines (PR 3c)', 'finished', 'nines', { kind: 'nines', team_size: 1, nines_variant: 'nines', nines_scoring: 'net' }, 'open-hole-by-hole', 'HoleByHole'],
    ['avsluttet round robin (PR 3c)', 'finished', 'round_robin', { kind: 'round_robin', team_size: 1, teams_count: 4, allowance_pct: 85 }, 'open-hole-by-hole', 'HoleByHole'],
    ['avsluttet acey deucey (PR 3c)', 'finished', 'acey_deucey', { kind: 'acey_deucey', team_size: 1, acey_deucey_scoring: 'net' }, 'open-hole-by-hole', 'HoleByHole'],
    ['avsluttet bingo bango bongo (PR 3c)', 'finished', 'bingo_bango_bongo', { kind: 'bingo_bango_bongo', team_size: 1 }, 'open-hole-by-hole', 'HoleByHole'],
    ['avsluttet skins (bygges etter tegningen, #2317)', 'finished', 'skins', { kind: 'skins' }, 'open-leaderboard', 'Leaderboard'],
    ['avsluttet nassau (B3, #2755)', 'finished', 'nassau', { kind: 'nassau', team_size: 1, nassau_scoring: 'net' }, 'open-hole-by-hole', 'HoleByHole'],
    ['pågående nassau (#2755)', 'active', 'nassau', { kind: 'nassau', team_size: 1, nassau_scoring: 'net' }, 'open-leaderboard', 'Leaderboard'],
  ])('%s → %s', async (_case, status, gameMode, modeConfig, tileId, route) => {
    mockState.bundle = homeBundle({
      game: { id: 'game-1', status, gameMode, modeConfig },
      players: [homePlayer({ userId: 'me', teamNumber: gameMode === 'stableford' && (modeConfig as { team_size: number }).team_size === 2 ? 1 : null })],
    });
    mockState.scores = [];
    const navigation = { navigate: jest.fn(), setOptions: jest.fn() };

    await render(
      <GameHome
        {...({ route: { params: { gameId: 'game-1' } }, navigation } as unknown as ScreenProps<'GameHome'>)}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('game-tiles')).toBeTruthy());
    await fireEvent.press(screen.getByTestId(tileId));
    // «Hull for hull» får spillnavnet med til toppen (kicker, som på webben).
    expect(navigation.navigate).toHaveBeenLastCalledWith(
      route,
      route === 'HoleByHole' ? { gameId: 'game-1', gameName: mockState.bundle!.game.name } : { gameId: 'game-1' },
    );
  });
});

describe('GameHome — en spiller trekker seg (#1954 A1)', () => {
  it('før start: lenka spør med webbens ord, trekker spilleren via ruta og går til Hjem', async () => {
    mockState.bundle = homeBundle({
      game: { id: 'game-1', status: 'scheduled', modeConfig: { kind: 'stableford', team_size: 1 } },
      players: [homePlayer({ userId: 'me' }), homePlayer({ userId: 'ola' })],
    });
    mockState.scores = [];
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    // #2746: spillet ble åpnet fra Hjem, så Hjem ligger under.
    const navigation = {
      ...stackNavigation([{ name: 'Home' }, { name: 'GameHome', params: { gameId: 'game-1' } }]),
      setOptions: jest.fn(),
    };
    const { withdrawSelf } = require('../data/withdrawSelf') as { withdrawSelf: jest.Mock };
    // Før start slettes påmeldingen (`kept: false`): spilleren har ingen side å bli på.
    withdrawSelf.mockResolvedValueOnce({ ok: true, kept: false });

    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation,
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('player-withdraw')).toHaveTextContent('Trekk deg fra spillet'));
    await fireEvent.press(screen.getByTestId('player-withdraw'));
    expect(alert).toHaveBeenCalledWith(
      'Trekk deg fra «Torsdagsrunden»?',
      'Du forsvinner fra påmeldingslista og scorekortet åpner ikke for deg ved tee-off. Arrangøren får automatisk beskjed hvis du var på lag.',
      expect.any(Array),
    );
    expect(withdrawSelf).not.toHaveBeenCalled();

    const buttons = alert.mock.calls[0]![2] as { text: string; onPress?: () => void }[];
    await act(async () => {
      buttons.find((b) => b.text === 'Trekk meg fra spillet')!.onPress!();
    });
    // Tilbake til Hjem som ligger under, ikke en ny Hjem oppå spillet du
    // forlot (#2746).
    await waitFor(() => expect(navigation.popTo).toHaveBeenCalledWith('Home', undefined));
    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(withdrawSelf).toHaveBeenCalledWith('game-1');
    alert.mockRestore();
  });

  // #3209: poengene som er vunnet, står. Uten nett kan telefonen mangle slag de
  // andre har ført, og da nevnes ingen hull.
  describe('trekk i Byttelag', () => {
    const open = async (over: { createdBy: string; offline?: boolean }) => {
      const { seedGameScores } = require('../data/seedScores') as { seedGameScores: jest.Mock };
      if (over.offline) seedGameScores.mockRejectedValueOnce(new Error('offline'));
      const four = ['me', 'ola', 'kari', 'nina'];
      mockState.bundle = homeBundle({
        game: { id: 'game-1', status: 'active', createdBy: over.createdBy, gameMode: 'mixed_round', modeConfig: THREE_BY_SIX },
        players: four.map((userId, i) => homePlayer({ userId, teamNumber: i + 1 })),
      });
      mockState.scores = holeScores('game-1', 'ola', 3, 4);
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      alert.mockClear();
      const reads = (require('../data/db') as { listScoresForGame: jest.Mock }).listScoresForGame;
      reads.mockClear();
      await render(
        <GameHome
          {...({
            route: { params: { gameId: 'game-1' } },
            navigation: { navigate: jest.fn(), setOptions: jest.fn() },
          } as unknown as ScreenProps<'GameHome'>)}
        />,
      );
      // Ved åpning, og en gang til når hentingen har svart.
      await waitFor(() => expect(reads.mock.calls.length).toBeGreaterThan(1));
      return alert;
    };
    afterEach(() => {
      jest.restoreAllMocks();
      mockState.scores = [];
    });

    it.each([
      // Ola har score på hull 1–3, og «me» på ingen.
      [false, true, 'Du får ingen plassering. Poengene i runden faller bort for deg.'],
      [true, false, 'Du får ingen plassering. Poengene til og med det siste hullet du har score på, står.'],
    ])('spilleren selv (uten nett: %s): hull nevnes: %s', async (offline, named, points) => {
      const alert = await open({ createdBy: 'ola', offline });
      await fireEvent.press(await screen.findByTestId('player-withdraw'));
      const body = alert.mock.calls[0]![1] as string;
      expect(body).toContain(points);
      expect(body).not.toContain('teller ikke');
      expect(body.includes('mangler score på hull')).toBe(named);
    });

    it('arrangøren uten nett: hullene nevnes ikke', async () => {
      const alert = await open({ createdBy: 'me', offline: true });
      await fireEvent.press(await screen.findByTestId('organiser-line-kari'));
      await fireEvent.press(await screen.findByTestId('organiser-withdraw-kari'));
      const body = alert.mock.calls[0]![1] as string;
      expect(body).toContain('Poengene til og med det siste hullet kari har score på, står.');
      expect(body).not.toContain('mangler score');
    });
  });

  it('under runden: advarselen for et pågående spill, og spilleren blir på siden', async () => {
    mockState.bundle = homeBundle({
      game: { id: 'game-1', status: 'active', modeConfig: { kind: 'stableford', team_size: 1 } },
      players: [homePlayer({ userId: 'me' }), homePlayer({ userId: 'ola' })],
    });
    mockState.scores = [];
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const navigation = { navigate: jest.fn(), setOptions: jest.fn() };
    const { withdrawSelf } = require('../data/withdrawSelf') as { withdrawSelf: jest.Mock };
    const { refreshGameBundle } = require('../data/gameBundle') as { refreshGameBundle: jest.Mock };
    withdrawSelf.mockClear();

    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation,
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('player-withdraw')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('player-withdraw'));
    expect(alert.mock.calls[0]![1]).toBe(
      'Du trekker deg fra et pågående spill. Scorene dine teller ikke i resultatet, og scorekortet ditt låses. Du kan angre så lenge spillet pågår.',
    );
    const fetchesBefore = refreshGameBundle.mock.calls.length;
    const buttons = alert.mock.calls[0]![2] as { text: string; onPress?: () => void }[];
    await act(async () => {
      buttons.find((b) => b.text === 'Trekk meg fra spillet')!.onPress!();
    });
    await waitFor(() => expect(withdrawSelf).toHaveBeenCalledWith('game-1'));
    // Bundelen hentes på nytt (banneret tar over), og appen blir på siden.
    await waitFor(() => expect(refreshGameBundle.mock.calls.length).toBeGreaterThan(fetchesBefore));
    expect(navigation.navigate).not.toHaveBeenCalledWith('Home');
    alert.mockRestore();
  });

  it('runden startet mens siden sto åpen: serveren beholdt raden (kept), og spilleren blir på siden', async () => {
    // Lenka ble tegnet før start, men trekket ble det myke: landingen følger
    // svaret, ikke det skjermen trodde da den ble tegnet.
    mockState.bundle = homeBundle({
      game: { id: 'game-1', status: 'scheduled', modeConfig: { kind: 'stableford', team_size: 1 } },
      players: [homePlayer({ userId: 'me' }), homePlayer({ userId: 'ola' })],
    });
    mockState.scores = [];
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const navigation = { navigate: jest.fn(), setOptions: jest.fn() };
    const { withdrawSelf } = require('../data/withdrawSelf') as { withdrawSelf: jest.Mock };
    withdrawSelf.mockResolvedValueOnce({ ok: true, kept: true });

    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation,
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('player-withdraw')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('player-withdraw'));
    const buttons = alert.mock.calls[0]![2] as { text: string; onPress?: () => void }[];
    await act(async () => {
      buttons.find((b) => b.text === 'Trekk meg fra spillet')!.onPress!();
    });
    await waitFor(() => expect(withdrawSelf).toHaveBeenCalledWith('game-1'));
    expect(navigation.navigate).not.toHaveBeenCalledWith('Home');
    alert.mockRestore();
  });

  it.each([
    ['game_locked', 'Spillet er i gang eller ferdig. Du kan ikke trekke deg nå.'],
    ['withdraw_failed', null], // «Prøv igjen» uten noe å trykke på
  ])('minicupen startet imens (%s): bare «for sent» står når lenka er borte (#3199)', async (reason, text) => {
    const minicup = (status: 'scheduled' | 'active') =>
      homeBundle({
        game: { id: 'game-1', status, gameMode: 'mini_cup', modeConfig: { kind: 'mini_cup' } },
        players: ['me', 'ola', 'kari', 'nina'].map((userId, i) =>
          homePlayer({ userId, teamNumber: i + 1, flightNumber: 1 }),
        ),
      });
    mockState.bundle = minicup('scheduled');
    mockState.scores = [];
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const { withdrawSelf } = require('../data/withdrawSelf') as { withdrawSelf: jest.Mock };
    withdrawSelf.mockImplementationOnce(async () => {
      mockState.bundle = minicup('active');
      return { ok: false, reason };
    });

    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation: { navigate: jest.fn(), setOptions: jest.fn() },
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );
    await waitFor(() => expect(screen.getByTestId('player-withdraw')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('player-withdraw'));
    const buttons = alert.mock.calls[0]![2] as { text: string; onPress?: () => void }[];
    await act(async () => {
      buttons.find((b) => b.text === 'Trekk meg fra spillet')!.onPress!();
    });

    await waitFor(() => expect(screen.queryByTestId('player-withdraw')).toBeNull());
    expect(screen.queryByTestId('player-withdraw-notice')?.props.children ?? null).toBe(text);
    alert.mockRestore();
  });

  it('før start: et avslag fra serveren gir webbens feiltekst, ingen navigering, og lenka kan trykkes igjen', async () => {
    mockState.bundle = homeBundle({
      game: { id: 'game-1', status: 'scheduled', modeConfig: { kind: 'stableford', team_size: 1 } },
      players: [homePlayer({ userId: 'me' }), homePlayer({ userId: 'ola' })],
    });
    mockState.scores = [];
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const navigation = { navigate: jest.fn(), setOptions: jest.fn() };
    const { withdrawSelf } = require('../data/withdrawSelf') as { withdrawSelf: jest.Mock };
    withdrawSelf.mockResolvedValueOnce({ ok: false, reason: 'withdraw_failed' });

    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation,
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('player-withdraw')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('player-withdraw'));
    const buttons = alert.mock.calls[0]![2] as { text: string; onPress?: () => void }[];
    await act(async () => {
      buttons.find((b) => b.text === 'Trekk meg fra spillet')!.onPress!();
    });

    await waitFor(() =>
      expect(screen.getByTestId('player-withdraw-notice')).toHaveTextContent(
        'Klarte ikke å trekke deg fra spillet. Prøv igjen, eller si fra til arrangøren.',
      ),
    );
    expect(navigation.navigate).not.toHaveBeenCalledWith('Home');
    expect(screen.getByTestId('player-withdraw')).not.toBeDisabled();
    await fireEvent.press(screen.getByTestId('player-withdraw'));
    expect(alert).toHaveBeenCalledTimes(2);
    alert.mockRestore();
  });
});

describe('GameHome — flightvelgeren (#2750)', () => {
  const STOCKS = { courseHandicap: null, acceptedAt: '2026-10-01T08:00:00.000Z' };

  function scheduled(
    myFlight: number | null,
    game: Partial<BundleGame> = {},
    mates: BundlePlayer[] = [
      homePlayer({ userId: 'a', name: 'Marte Lien', flightNumber: 1, ...STOCKS }),
      homePlayer({ userId: 'b', name: 'Jonas Berg', flightNumber: 1, ...STOCKS }),
      homePlayer({ userId: 'c', name: 'Anders Moe', flightNumber: 2, ...STOCKS }),
      homePlayer({ userId: 'd', name: 'Eirik Dahl', flightNumber: 2, ...STOCKS }),
    ],
  ): GameBundle {
    return homeBundle({
      game: {
        id: 'game-1',
        status: 'scheduled',
        modeConfig: { kind: 'stableford', team_size: 1 },
        scheduledTeeOffAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
        ...game,
      },
      players: [homePlayer({ userId: 'me', flightNumber: myFlight, ...STOCKS }), ...mates],
    });
  }

  const renderHome = () =>
    render(
      <GameHome
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation: { navigate: jest.fn(), setOptions: jest.fn() },
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );

  it('et valg oppdaterer raden, feltet FLIGHT og avatarene uten at du går ut og inn', async () => {
    const { joinFlight } = require('../data/joinFlight') as {
      joinFlight: jest.Mock;
    };
    joinFlight.mockClear();
    mockState.bundle = scheduled(null);
    mockState.scores = [];

    await renderHome();

    expect(await screen.findByTestId('flight-row-sub')).toHaveTextContent(
      'Du er ikke plassert i en flight ennå.',
    );
    // Uten flight teller billetten spillerne.
    expect(screen.getByTestId('ticket-slot')).toHaveTextContent(/Spillere/);

    await fireEvent.press(screen.getByTestId('flight-row'));
    // Serveren har nå meg i flight 2.
    mockState.bundle = scheduled(2);
    await fireEvent.press(await screen.findByTestId('flight-option-2'));

    await waitFor(() => expect(joinFlight).toHaveBeenCalledTimes(1));
    expect(joinFlight).toHaveBeenCalledWith('game-1', 2);
    await waitFor(() =>
      expect(screen.getByTestId('flight-row-sub')).toHaveTextContent('Du står i flight 2.'),
    );
    expect(screen.queryByTestId('flight-sheet')).toBeNull();
    // Feltet på billetten er flighten, og navnelista er de i den.
    expect(screen.getByTestId('ticket-slot')).toHaveTextContent(/Flight/);
    expect(screen.getByTestId('ticket-slot')).toHaveTextContent(/2 av 2/);
    expect(screen.getByTestId('game-ticket')).toHaveTextContent(/Du, Anders og Eirik/);
  });

  it('runden sitter fast etter tee-off fordi noen mangler flight: raden står (#2204)', async () => {
    mockState.bundle = scheduled(null, {
      scheduledTeeOffAt: new Date(Date.now() - 10 * 60_000).toISOString(),
    });
    mockState.scores = [];

    await renderHome();

    expect(await screen.findByTestId('flight-row')).toBeTruthy();
  });

  it('fire aktive: ingen rad', async () => {
    mockState.bundle = scheduled(null, {}, [
      homePlayer({ userId: 'a', name: 'Marte Lien', flightNumber: null, ...STOCKS }),
      homePlayer({ userId: 'b', name: 'Jonas Berg', flightNumber: null, ...STOCKS }),
      homePlayer({ userId: 'c', name: 'Anders Moe', flightNumber: null, ...STOCKS }),
    ]);
    mockState.scores = [];

    await renderHome();

    await screen.findByTestId('game-ticket');
    expect(screen.queryByTestId('flight-row')).toBeNull();
  });
});

// #1954 Del B: et spill som mangler eller er skjult av RLS er ikke en nettfeil.
// Nettsiden svarer 404 («Denne havnet utenfor banen»), og appen skal si at
// spillet ikke finnes i stedet for å be om å sjekke nettet.
describe('GameHome — spillet finnes ikke', () => {
  function renderMissing() {
    return render(
      <GameHome
        {...({
          route: { params: { gameId: 'borte' } },
          navigation: { navigate: jest.fn(), setOptions: jest.fn() },
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );
  }

  it('et spill du ikke kan se, sier at det ikke finnes', async () => {
    const { refreshGameBundle } = require('../data/gameBundle') as { refreshGameBundle: jest.Mock };
    const { GameNotFoundError } = require('../data/gameNotFound') as typeof import('../data/gameNotFound');
    mockState.bundle = null;
    refreshGameBundle.mockRejectedValueOnce(new GameNotFoundError('borte'));
    await renderMissing();
    await waitFor(() => expect(screen.getByTestId('game-not-found')).toBeTruthy());
    expect(screen.queryByTestId('game-error')).toBeNull();
  });

  it('et spill som er borte, er borte også når en eldre kopi ligger lagret', async () => {
    const { refreshGameBundle } = require('../data/gameBundle') as { refreshGameBundle: jest.Mock };
    const { GameNotFoundError } = require('../data/gameNotFound') as typeof import('../data/gameNotFound');
    mockState.bundle = homeBundle({ players: [] });
    refreshGameBundle.mockRejectedValueOnce(new GameNotFoundError('borte'));
    await renderMissing();
    await waitFor(() => expect(screen.getByTestId('game-not-found')).toBeTruthy());
    expect(screen.queryByTestId('game-stale')).toBeNull();
    expect(screen.queryByTestId('game-ticket')).toBeNull();
  });

  it('«Prøv igjen» henter spillet på nytt etter en nettfeil', async () => {
    isDeviceOnline.mockReturnValueOnce(false); // ellers prøver siden én gang til av seg selv
    const { refreshGameBundle } = require('../data/gameBundle') as { refreshGameBundle: jest.Mock };
    mockState.bundle = null;
    refreshGameBundle.mockRejectedValueOnce(new TypeError('Network request failed'));
    await renderMissing();
    await waitFor(() => expect(screen.getByTestId('game-error')).toBeTruthy());
    const before = refreshGameBundle.mock.calls.length;
    await fireEvent.press(screen.getByTestId('game-retry'));
    expect(refreshGameBundle.mock.calls.length).toBe(before + 1);
  });

  it('en nettfeil ber fortsatt om å sjekke nettet', async () => {
    isDeviceOnline.mockReturnValueOnce(false); // ellers prøver siden én gang til av seg selv
    const { refreshGameBundle } = require('../data/gameBundle') as { refreshGameBundle: jest.Mock };
    mockState.bundle = null;
    refreshGameBundle.mockRejectedValueOnce(new TypeError('Network request failed'));
    await renderMissing();
    await waitFor(() => expect(screen.getByTestId('game-error')).toBeTruthy());
    expect(screen.queryByTestId('game-not-found')).toBeNull();
  });
});

// #2688: den som starter en ligaflight er `created_by`, men ikke arrangør.
describe('GameHome i en ligaflight (#2688)', () => {
  async function renderFlight(game: Partial<BundleGame>, mePlayer: Partial<BundlePlayer> = {}, mate: Partial<BundlePlayer> = {}) {
    mockState.bundle = homeBundle({
      game: { createdBy: 'me', ...game },
      players: [homePlayer({ userId: 'me', ...mePlayer }), homePlayer({ userId: 'ola', ...mate })],
    });
    mockState.scores = [];
    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'g-live' } },
          navigation: { navigate: jest.fn(), setOptions: jest.fn() },
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );
    await screen.findByTestId('game-ticket');
  }

  it('viser arrangørseksjonen for den som opprettet et vanlig spill', async () => {
    await renderFlight({});
    expect(screen.getByTestId('organiser-section')).toBeTruthy();
  });

  // #3097 PR 5: RLS «game_players creator update» slipper bare `created_by` til, og
  // nettets «Styr spillere» og «Rediger spill» sender alle andre enn admin og
  // oppretteren bort (`requireAdminOrCreator`). Appen viser dem da verken
  // «Styr spillere» eller «Endre tee».
  it('viser verken «Styr spillere» eller «Endre tee» til en spiller som ikke opprettet runden', async () => {
    await renderFlight({ createdBy: 'ola', status: 'scheduled' });
    expect(screen.queryByTestId('organiser-section')).toBeNull();
    expect(screen.queryByTestId('organiser-tee-me')).toBeNull();
    expect(screen.queryByTestId('organiser-tee-ola')).toBeNull();
  });

  it('viser «Endre tee» til den som opprettet en planlagt runde', async () => {
    await renderFlight({ status: 'scheduled' });
    // #3097: spillerlinjene er lukket til de trykkes.
    await fireEvent.press(screen.getByTestId('organiser-line-ola'));
    expect(screen.getByTestId('organiser-tee-ola')).toBeTruthy();
  });

  it('viser ingen arrangørseksjon for den som startet en simulatorligaflight', async () => {
    await renderFlight({ leagueRoundId: 'round-1', requirePeerApproval: true });
    expect(screen.queryByTestId('organiser-section')).toBeNull();
  });

  // Eierens valg 30.10: en vanlig ligaflight avsluttes av den som startet den.
  it('beholder arrangørseksjonen for den som startet en vanlig ligaflight', async () => {
    await renderFlight({ leagueRoundId: 'round-1', requirePeerApproval: false });
    expect(screen.getByTestId('organiser-section')).toBeTruthy();
  });

  // #3174: en ligaflight fra simulatoren har ingen arrangør, heller ikke på billetten.
  it('viser ikke «Avslutt runden» på billetten til den som startet en simulatorligaflight', async () => {
    const at = '2026-09-29T09:00:00.000Z';
    await renderFlight({ leagueRoundId: 'round-1', requirePeerApproval: true }, { submittedAt: at, approvedAt: at });
    expect(screen.queryByTestId('ticket-finish')).toBeNull();
  });

  it('sier «markøren» når kortet er levert og venter i en ligaflight', async () => {
    const at = '2026-09-29T09:00:00.000Z';
    const delivered = { submittedAt: at, submittedByUserId: 'me' };
    await renderFlight({ requirePeerApproval: true, leagueRoundId: 'round-1' }, delivered);
    expect(screen.getByTestId('submitted-banner')).toHaveTextContent('Kortet er levert. Nå venter det på markøren.');
  });

  it('sier «en makker» for det samme kortet i et vanlig spill', async () => {
    const at = '2026-09-29T09:00:00.000Z';
    const delivered = { submittedAt: at, submittedByUserId: 'me' };
    await renderFlight({ requirePeerApproval: true }, delivered);
    expect(screen.getByTestId('submitted-banner')).toHaveTextContent('Kortet er levert. Nå venter det på en makker.');
  });

  // #3174: en gjest godkjenner aldri, så kortet venter ikke på en makker.
  it('sier bare «godkjenning» når de andre i gruppa er gjester', async () => {
    const at = '2026-09-29T09:00:00.000Z';
    const delivered = { submittedAt: at, submittedByUserId: 'me' };
    await renderFlight({ requirePeerApproval: true }, delivered, { isGuest: true });
    expect(screen.getByTestId('submitted-banner')).toHaveTextContent('Kortet er levert. Nå venter det på godkjenning.');
  });
});

describe('GameHome — kontingent og premiebord (#2749)', () => {
  const PRIZES = [
    { category: 'placement', position: 1, description: 'Middag for to på klubbhuset', sponsor: 'Byneset Sport', sponsorLogoPath: null },
    { category: 'placement', position: 2, description: 'Tolv baller', sponsor: null, sponsorLogoPath: null },
    // Bare logo, uten navn: ingen sponsorlinje i appen (logoer vises ikke).
    { category: 'placement', position: 3, description: 'Greenfee på Byneset', sponsor: null, sponsorLogoPath: 'u/logo.webp' },
    { category: 'longest_drive', position: 1, description: 'Ny hanske', sponsor: null, sponsorLogoPath: null },
    { category: 'closest_to_pin', position: 1, description: 'En flaske vin', sponsor: 'Kafé Fjorden', sponsorLogoPath: null },
  ] as BundleGame['prizes'];

  function setBundle(game: Partial<BundleGame>, myPaidAt: string | null = null): void {
    mockState.bundle = {
      ...homeBundle({
        game: {
          id: 'game-1',
          status: 'scheduled',
          modeConfig: { kind: 'stableford', team_size: 1 },
          scheduledTeeOffAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
          ...game,
        },
        players: [homePlayer({ userId: 'me' }), homePlayer({ userId: 'ola' })],
      }),
      myPaidAt,
    };
    mockState.scores = [];
  }

  const renderHome = async () => {
    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation: { navigate: jest.fn(), setOptions: jest.fn() },
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );
    await waitFor(() => expect(screen.getByTestId('game-ticket')).toBeTruthy());
  };

  function testIdsInOrder(): string[] {
    const ids: string[] = [];
    const walk = (node: unknown): void => {
      if (node == null || typeof node !== 'object') return;
      if (Array.isArray(node)) return node.forEach(walk);
      const element = node as { props?: { testID?: string }; children?: unknown };
      if (element.props?.testID) ids.push(element.props.testID);
      walk(element.children);
    };
    walk(screen.toJSON());
    return ids;
  }

  it('betalingslenke: beløpet og «Betal her», som åpner lenka, rett under billetten', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    setBundle({ entryFeeKr: 200, paymentLink: 'https://vipps.no/betal', prizes: PRIZES });
    await renderHome();

    const card = screen.getByTestId('payment-card-link');
    expect(card).toHaveTextContent('Startkontingent200 krBetal her');
    await fireEvent.press(screen.getByTestId('payment-pay'));
    expect(open).toHaveBeenCalledWith('https://vipps.no/betal');
    const order = testIdsInOrder().filter((id) => ['game-ticket', 'payment-card-link', 'prize-table', 'roster'].includes(id));
    expect(order).toEqual(['game-ticket', 'payment-card-link', 'prize-table', 'roster']);
    // #3044, jest står på stor skrift: mer luft mellom spillerne enn mellom et navn og statusen under.
    expect(screen.getByTestId('roster')).toHaveStyle({ gap: 16 });
    open.mockRestore();
  });

  it('Vipps-nummer: «Kopier» legger nummeret på utklippstavla og sier «Kopiert»', async () => {
    (Clipboard.setStringAsync as jest.Mock).mockClear();
    setBundle({ entryFeeKr: 200, paymentLink: '12345' });
    await renderHome();

    expect(screen.getByTestId('payment-card-vipps')).toHaveTextContent('Startkontingent200 krVipps til 12345Kopier');
    expect(screen.getByTestId('payment-copy')).toHaveTextContent('Kopier');
    await fireEvent.press(screen.getByTestId('payment-copy'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('12345');
    await waitFor(() => expect(screen.getByTestId('payment-copy')).toHaveTextContent('Kopiert'));
  });

  it('ingen lenke: beløpet og «Avtal betaling med arrangøren.»', async () => {
    setBundle({ entryFeeKr: 200, paymentLink: null });
    await renderHome();

    expect(screen.getByTestId('payment-card-arrange')).toHaveTextContent(
      'Startkontingent200 krAvtal betaling med arrangøren.',
    );
  });

  it('betalt: «Startkontingent betalt» i stedet for betal-knappen', async () => {
    setBundle({ entryFeeKr: 200, paymentLink: 'https://vipps.no/betal' }, '2026-11-01T10:00:00.000Z');
    await renderHome();

    expect(screen.getByTestId('payment-card-paid')).toHaveTextContent('Startkontingent betalt');
    expect(screen.queryByTestId('payment-pay')).toBeNull();
  });

  it('ingen kontingent: ikke noe kort, og uten premier ingen premierad', async () => {
    setBundle({ entryFeeKr: 0, paymentLink: '12345', prizes: [] });
    await renderHome();

    expect(screen.queryByTestId(/^payment-card/)).toBeNull();
    expect(screen.queryByTestId('prize-table')).toBeNull();
  });

  it('premiebordet er lukket med «5 premier», og et trykk åpner lista med sponsorene', async () => {
    setBundle({ entryFeeKr: 200, prizes: PRIZES });
    await renderHome();

    const toggle = screen.getByTestId('prize-table-toggle');
    expect(toggle).toHaveTextContent('Premiebord5 premier');
    expect(toggle.props.accessibilityState).toMatchObject({ expanded: false });
    expect(screen.queryByTestId('prize-table-list')).toBeNull();
    expect(screen.queryByText(/Sponset av/)).toBeNull();

    await fireEvent.press(toggle);

    expect(screen.getByTestId('prize-table-toggle').props.accessibilityState).toMatchObject({ expanded: true });
    expect(screen.getByTestId('prize-placement-1')).toHaveTextContent(
      // Uten prikken: jest står på stor skrift, og da går premien ned på egen linje (#3044).
      '11. plassMiddag for to på klubbhusetSponset av Byneset Sport',
    );
    expect(screen.getByTestId('prize-placement-1-sponsor')).toHaveTextContent('Sponset av Byneset Sport');
    expect(screen.queryByTestId('prize-placement-2-sponsor')).toBeNull();
    expect(screen.queryByTestId('prize-placement-3-sponsor')).toBeNull();
    expect(screen.getByTestId('prize-closest_to_pin-1-sponsor')).toHaveTextContent('Sponset av Kafé Fjorden');
    expect(
      testIdsInOrder().filter((id) => /^prize-[a-z_]+-\d$/.test(id)),
    ).toEqual([
      'prize-placement-1',
      'prize-placement-2',
      'prize-placement-3',
      'prize-longest_drive-1',
      'prize-closest_to_pin-1',
    ]);

    await fireEvent.press(screen.getByTestId('prize-table-toggle'));
    expect(screen.queryByText(/Sponset av/)).toBeNull();
  });

  it('under runden: bare premiebordet, under flisene, og ingen kontingent', async () => {
    setBundle({ status: 'active', entryFeeKr: 200, paymentLink: '12345', prizes: PRIZES });
    await renderHome();

    expect(screen.queryByTestId(/^payment-card/)).toBeNull();
    const order = testIdsInOrder().filter((id) => ['game-ticket', 'game-tiles', 'prize-table'].includes(id));
    expect(order).toEqual(['game-ticket', 'game-tiles', 'prize-table']);
  });
});

describe('GameHome — handicapkortet før runden (#2297)', () => {
  const DAY = 86_400_000;
  // Slope 113 og CR lik par: banehandicapet er handicapet rundet (14,2 → 14).
  const RATINGS = {
    lengthMeters: null,
    slopeMens: 113,
    courseRatingMens: 72,
    parTotalMens: 72,
    slopeLadies: null,
    courseRatingLadies: null,
    parTotalLadies: null,
    slopeJuniors: null,
    courseRatingJuniors: null,
    parTotalJuniors: null,
  };

  function ownProfile(ageDays: number, hcpIndex = 14.2) {
    return {
      name: 'Meg Selv',
      nickname: null,
      hcpIndex,
      handicapUpdatedAt: new Date(Date.now() - ageDays * DAY).toISOString(),
      gender: 'mens',
      level: 'normal',
      isAdmin: false,
      profileCompletedAt: '2026-08-01T10:00:00.000Z',
      createdAt: '2026-04-12T18:00:00.000Z',
    };
  }

  function setBundle(status: string, meOnRoster = true): void {
    mockState.bundle = {
      ...homeBundle({
        game: {
          id: 'game-1',
          status,
          modeConfig: { kind: 'stableford', team_size: 1 },
          scheduledTeeOffAt: new Date(Date.now() + 2 * DAY).toISOString(),
        },
        players: [
          ...(meOnRoster ? [homePlayer({ userId: 'me', courseHandicap: null })] : []),
          homePlayer({ userId: 'ola', courseHandicap: null }),
        ],
      }),
      teeRatings: RATINGS,
    };
    mockState.scores = [];
  }

  const renderHome = async () => {
    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation: { navigate: jest.fn(), setOptions: jest.fn() },
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );
    await waitFor(() => expect(screen.getByTestId('game-ticket')).toBeTruthy());
  };

  beforeEach(() => {
    mockFetchOwnProfile.mockReset();
    mockSaveHandicap.mockReset();
    mockSaveHandicap.mockResolvedValue({ ok: true });
  });

  it('står over billetten i et planlagt spill med fire uker gammelt handicap', async () => {
    mockFetchOwnProfile.mockResolvedValue(ownProfile(29));
    setBundle('scheduled');
    await renderHome();
    expect(await screen.findByTestId('hcp-card')).toBeTruthy();
    expect(screen.getByText('Sjekk handicapet ditt')).toBeTruthy();
    expect(screen.getByTestId('hcp-card-body')).toHaveTextContent(
      'Handicapet ditt er 14,2, sist oppdatert for 4 uker siden. Stemmer det?',
    );
    const ids: string[] = [];
    const walk = (node: unknown): void => {
      if (node == null || typeof node !== 'object') return;
      if (Array.isArray(node)) return node.forEach(walk);
      const element = node as { props?: { testID?: string }; children?: unknown };
      if (element.props?.testID) ids.push(element.props.testID);
      walk(element.children);
    };
    walk(screen.toJSON());
    expect(ids.filter((id) => id === 'hcp-card' || id === 'game-ticket')).toEqual(['hcp-card', 'game-ticket']);
  });

  it.each([
    ['ferskt handicap', 'scheduled', true, 20],
    ['runden er i gang', 'active', true, 60],
    ['du står ikke på lista', 'scheduled', false, 60],
  ])('står ikke når %s', async (_label, status, meOnRoster, ageDays) => {
    mockFetchOwnProfile.mockResolvedValue(ownProfile(ageDays));
    setBundle(status, meOnRoster);
    await renderHome();
    // La profilen komme fram før vi ser etter.
    await act(async () => undefined);
    expect(screen.queryByTestId('hcp-card')).toBeNull();
  });

  it('lagring fra arket gir kvitteringen, tar bort kortet og gir nye slag', async () => {
    mockFetchOwnProfile.mockResolvedValue(ownProfile(35));
    setBundle('scheduled');
    await renderHome();
    await waitFor(() => expect(screen.getByTestId('ticket-strokes')).toHaveTextContent(/14/));

    // Et ark som åpnes mens tastaturet er oppe, løftes ikke over det.
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    await fireEvent.press(await screen.findByTestId('hcp-card-update'));
    expect(dismiss).toHaveBeenCalledTimes(1);
    dismiss.mockRestore();
    expect(screen.getByTestId('hcp-sheet')).toBeTruthy();
    for (let i = 0; i < 8; i += 1) {
      await fireEvent(screen.getByTestId('hcp-ruler'), 'accessibilityAction', {
        nativeEvent: { actionName: 'decrement' },
      });
    }
    // Serveren har lagret 13,4 når profilen hentes på nytt.
    mockFetchOwnProfile.mockResolvedValue(ownProfile(0, 13.4));
    await fireEvent.press(screen.getByText('Lagre 13,4'));

    expect(mockSaveHandicap).toHaveBeenCalledWith(expect.objectContaining({ name: 'Meg Selv' }), 13.4);
    expect(await screen.findByTestId('hcp-receipt')).toHaveTextContent('Handicapet ditt er oppdatert.');
    expect(screen.queryByTestId('hcp-card')).toBeNull();
    expect(screen.getByTestId('ticket-strokes')).toHaveTextContent(/13/);
    // Ved åpning, rett før lagringen og etter den.
    await waitFor(() => expect(mockFetchOwnProfile).toHaveBeenCalledTimes(3));
  });

  // #3105: billetten regner og navngir fra teen spilleren selv spiller fra.
  it('en spiller fra egen tee ser den teen og slagene derfra, ikke rundens', async () => {
    mockFetchOwnProfile.mockResolvedValue(ownProfile(20));
    setBundle('scheduled');
    const round = mockState.bundle!;
    // Rød: slope 120, CR 70, par 72. 14,2 × 120/113 + (70 − 72) = 13,08 → 13 (runden: 14).
    mockState.bundle = {
      ...round,
      teeBoxName: 'Gul',
      players: round.players.map((p) =>
        p.userId === 'me'
          ? { ...p, teeBoxId: 'tee-red', teeBoxName: 'Rød', teeRatings: { ...RATINGS, slopeMens: 120, courseRatingMens: 70 } }
          : p,
      ),
    };

    await renderHome();

    await waitFor(() => expect(screen.getByTestId('ticket-strokes')).toHaveTextContent(/13/));
    expect(screen.getByTestId('game-ticket-line')).toHaveTextContent(/^Rød tee/);
  });

  it('«Ja, stemmer» lagrer samme tall og tar bort kortet uten kvittering', async () => {
    mockFetchOwnProfile.mockResolvedValue(ownProfile(35));
    setBundle('scheduled');
    await renderHome();
    // Ruta stempler tidspunktet: profilen som hentes på nytt, er fersk.
    mockFetchOwnProfile.mockResolvedValue(ownProfile(0));
    await fireEvent.press(await screen.findByTestId('hcp-card-confirm'));
    expect(mockSaveHandicap).toHaveBeenCalledWith(expect.objectContaining({ hcpIndex: 14.2 }), 14.2);
    await waitFor(() => expect(screen.queryByTestId('hcp-card')).toBeNull());
    expect(screen.queryByTestId('hcp-receipt')).toBeNull();
  });

  // Handicapet er endret et annet sted mens runden sto åpen, og ruta skriver hele raden.
  it('kortet går bort når appen våkner og handicapet er endret', async () => {
    mockFetchOwnProfile.mockResolvedValue(ownProfile(35));
    setBundle('scheduled');
    await renderHome();
    await screen.findByTestId('hcp-card');
    mockFetchOwnProfile.mockResolvedValue(ownProfile(0, 11.1));
    await act(async () => fireForeground());
    expect(screen.queryByTestId('hcp-card')).toBeNull();
    expect(screen.getByTestId('ticket-strokes')).toHaveTextContent(/11/);
  });

  it('«Ja, stemmer» lagrer ikke et tall som er endret siden, men viser det nye', async () => {
    mockFetchOwnProfile.mockResolvedValue(ownProfile(35));
    setBundle('scheduled');
    await renderHome();
    await screen.findByTestId('hcp-card');
    mockFetchOwnProfile.mockResolvedValue(ownProfile(30, 11.1));
    await fireEvent.press(screen.getByTestId('hcp-card-confirm'));
    await waitFor(() => expect(screen.getByTestId('hcp-card-body')).toHaveTextContent(/11,1/));
    expect(screen.queryByTestId('hcp-receipt')).toBeNull();
    expect(mockSaveHandicap).not.toHaveBeenCalled();
    // Knappen er ikke låst: spilleren kan svare på det nye tallet.
    await fireEvent.press(screen.getByTestId('hcp-card-confirm'));
    await waitFor(() => expect(mockSaveHandicap).toHaveBeenCalledWith(expect.anything(), 11.1));
  });

  // Lagringen et annet sted flyttet datoen også, så kortet har ingenting å spørre om lenger.
  it('«Ja, stemmer» når tallet nettopp er endret et annet sted: kortet går bort, og det nye tallet står der', async () => {
    mockFetchOwnProfile.mockResolvedValue(ownProfile(35));
    setBundle('scheduled');
    await renderHome();
    await screen.findByTestId('hcp-card');
    mockFetchOwnProfile.mockResolvedValue(ownProfile(0, 15));
    // iOS har ingen live region: linja leses opp med en kunngjøring.
    const spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    spoken.mockClear();
    await fireEvent.press(screen.getByTestId('hcp-card-confirm'));
    expect(await screen.findByTestId('hcp-receipt')).toHaveTextContent('Handicapet ditt er nå 15,0.');
    expect(spoken.mock.calls).toEqual([['Handicapet ditt er nå 15,0.']]);
    spoken.mockRestore();
    expect(screen.queryByTestId('hcp-card')).toBeNull();
    expect(mockSaveHandicap).not.toHaveBeenCalled();
    // Endres det en gang til, følger linja med.
    mockFetchOwnProfile.mockResolvedValue(ownProfile(0, -1.2));
    await act(async () => fireForeground());
    expect(screen.getByTestId('hcp-receipt')).toHaveTextContent('Handicapet ditt er nå +1,2.');
  });

  it('en eldre henting som svarer sent, legger ikke det gamle tallet tilbake på kortet', async () => {
    mockFetchOwnProfile.mockResolvedValue(ownProfile(35));
    setBundle('scheduled');
    await renderHome();
    await screen.findByTestId('hcp-card');
    let late = (_: unknown) => {};
    mockFetchOwnProfile.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    await act(async () => fireForeground());
    mockReadBeforeSave.mockResolvedValueOnce({ ok: true, profile: ownProfile(30, 11.1) });
    await fireEvent.press(screen.getByTestId('hcp-card-confirm'));
    await act(async () => late(ownProfile(35)));
    expect(screen.getByTestId('hcp-card-body')).toHaveTextContent(/11,1/);
  });

  it('«Ja, stemmer» uten nett til å lese: ingenting lagres, og knappen kan trykkes igjen', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mockFetchOwnProfile.mockResolvedValue(ownProfile(35));
    setBundle('scheduled');
    await renderHome();
    await screen.findByTestId('hcp-card');
    mockReadBeforeSave.mockResolvedValueOnce({ ok: false, reason: 'offline' });
    await fireEvent.press(screen.getByTestId('hcp-card-confirm'));
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    expect(mockSaveHandicap).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('hcp-card-confirm'));
    await waitFor(() => expect(mockSaveHandicap).toHaveBeenCalledTimes(1));
    alert.mockRestore();
  });

  it('arket sender resten av profilen slik den står nå', async () => {
    mockFetchOwnProfile.mockResolvedValue(ownProfile(35));
    setBundle('scheduled');
    await renderHome();
    await fireEvent.press(await screen.findByTestId('hcp-card-update'));
    await fireEvent(screen.getByTestId('hcp-ruler'), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    mockFetchOwnProfile.mockResolvedValue({ ...ownProfile(35), name: 'Nytt Navn' });
    await fireEvent.press(screen.getByText('Lagre 14,1'));
    await waitFor(() => expect(mockSaveHandicap).toHaveBeenCalledWith(expect.objectContaining({ name: 'Nytt Navn' }), 14.1));
  });

  describe('arket står åpent mens handicapet endres et annet sted', () => {
    const openSheet = async () => {
      mockFetchOwnProfile.mockResolvedValue(ownProfile(35));
      setBundle('scheduled');
      await renderHome();
      await fireEvent.press(await screen.findByTestId('hcp-card-update'));
    };
    const touch = () =>
      fireEvent(screen.getByTestId('hcp-ruler'), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });

    it('et urørt tall lagres ikke tilbake: det nye står, og neste trykk lagrer det', async () => {
      await openSheet();
      mockFetchOwnProfile.mockResolvedValue(ownProfile(35, 11.1));
      await fireEvent.press(screen.getByText('Lagre 14,2'));
      expect(await screen.findByText('Lagre 11,1')).toBeTruthy();
      expect(mockSaveHandicap).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByText('Lagre 11,1'));
      await waitFor(() => expect(mockSaveHandicap).toHaveBeenCalledWith(expect.anything(), 11.1));
    });

    it('uten nett til å lese: arket sier det, og tallet står', async () => {
      await openSheet();
      await touch();
      mockReadBeforeSave.mockResolvedValueOnce({ ok: false, reason: 'offline' });
      await fireEvent.press(screen.getByText('Lagre 14,1'));
      expect(await screen.findByTestId('hcp-sheet-error')).toHaveTextContent('Du trenger nett for å lagre.');
      expect(mockSaveHandicap).not.toHaveBeenCalled();
      expect(screen.getByText('Lagre 14,1')).toBeTruthy();
    });

    it('appen våkner: et urørt tall følger med', async () => {
      await openSheet();
      mockFetchOwnProfile.mockResolvedValue(ownProfile(0, 11.1));
      await act(async () => fireForeground());
      expect(screen.getByText('Lagre 11,1')).toBeTruthy();
      // Linjalen starter på det nye tallet, ikke på det gamle.
      await touch();
      expect(screen.getByText('Lagre 11,0')).toBeTruthy();
    });

    it('appen våkner: tallet du har valgt, står og lagres', async () => {
      await openSheet();
      await touch();
      mockFetchOwnProfile.mockResolvedValue(ownProfile(0, 11.1));
      await act(async () => fireForeground());
      await fireEvent.press(screen.getByText('Lagre 14,1'));
      await waitFor(() => expect(mockSaveHandicap).toHaveBeenCalledWith(expect.anything(), 14.1));
    });

    it('feltet er åpnet, men ikke skrevet i: også det følger med', async () => {
      await openSheet();
      await fireEvent.press(screen.getByTestId('hcp-sheet-type'));
      mockFetchOwnProfile.mockResolvedValue(ownProfile(0, 11.1));
      await act(async () => fireForeground());
      expect(screen.getByTestId('hcp-sheet-field').props.value).toBe('11,1');
    });
  });

  it('«Ja, stemmer» som feiler, sier hvorfor og lar kortet stå', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mockFetchOwnProfile.mockResolvedValue(ownProfile(35));
    mockSaveHandicap.mockResolvedValue({ ok: false, reason: 'offline' });
    setBundle('scheduled');
    await renderHome();
    await fireEvent.press(await screen.findByTestId('hcp-card-confirm'));
    await waitFor(() => expect(alert).toHaveBeenCalledWith('Du trenger nett for å lagre.'));
    expect(screen.getByTestId('hcp-card')).toBeTruthy();
    alert.mockRestore();
  });

  it('lukket uten lagring står kortet som før', async () => {
    mockFetchOwnProfile.mockResolvedValue(ownProfile(35));
    setBundle('scheduled');
    await renderHome();
    await fireEvent.press(await screen.findByTestId('hcp-card-update'));
    await fireEvent.press(screen.getByLabelText('Lukk'));
    expect(mockSaveHandicap).not.toHaveBeenCalled();
    expect(screen.getByTestId('hcp-card')).toBeTruthy();
    expect(screen.queryByTestId('hcp-receipt')).toBeNull();
  });
});

// #3019 (tegning 9 og 10): «Rapporter eller blokker» under reglene. Arket viser
// runden og spillerne med konto; deg selv og gjestene står ikke der. Med bare
// gjester rundt deg går lenka rett til rapporten om runden.
describe('GameHome — rapporter eller blokker (#3019)', () => {
  async function renderHome(players: BundlePlayer[], game: Partial<BundleGame> = {}) {
    mockState.bundle = homeBundle({
      game: {
        id: 'game-1',
        name: 'Lørdagsrunden',
        status: 'scheduled',
        modeConfig: { kind: 'stableford', team_size: 1 },
        // Standard: du er arrangøren (som i en runde du har laget), så ingen
        // arrangør står i arket uten at testen ber om det.
        createdBy: 'me',
        ...game,
      },
      players,
    });
    mockState.scores = [];
    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation: { navigate: jest.fn(), setOptions: jest.fn() },
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );
    await screen.findByTestId('game-ticket');
  }

  it('lenka står under reglene og åpner valget mellom runden og spillerne med konto', async () => {
    await renderHome([
      homePlayer({ userId: 'me', name: 'Sara Aune' }),
      homePlayer({ userId: 'marte', name: 'Marte Lien' }),
      homePlayer({ userId: 'emma', name: 'Emma', isGuest: true }),
    ]);

    const link = screen.getByTestId('game-home-moderation');
    expect(link).toHaveTextContent('Rapporter eller blokker');
    const ids: string[] = [];
    const walk = (node: unknown): void => {
      if (node == null || typeof node !== 'object') return;
      if (Array.isArray(node)) return node.forEach(walk);
      const element = node as { props?: { testID?: string }; children?: unknown };
      if (element.props?.testID) ids.push(element.props.testID);
      walk(element.children);
    };
    walk(screen.toJSON());
    expect(ids.indexOf('game-home-moderation')).toBeGreaterThan(ids.indexOf('rules-section'));
    await fireEvent.press(link);

    expect(screen.getByTestId('moderation-sheet-title')).toHaveTextContent('Hva vil du si fra om?');
    expect(screen.getByTestId('moderation-sheet-subtitle')).toHaveTextContent('Lørdagsrunden');
    expect(screen.getByTestId('moderation-pick-round')).toBeTruthy();
    expect(screen.getByTestId('moderation-pick-marte')).toHaveTextContent(/Marte Lien/);
    expect(screen.queryByTestId('moderation-pick-me')).toBeNull();
    expect(screen.queryByTestId('moderation-pick-emma')).toBeNull();
  });

  it('bare gjester rundt deg: lenka heter «Rapporter runden» og går rett til rapporten', async () => {
    await renderHome([homePlayer({ userId: 'me' }), homePlayer({ userId: 'emma', name: 'Emma', isGuest: true })]);

    const link = screen.getByTestId('game-home-moderation');
    expect(link).toHaveTextContent('Rapporter runden');
    await fireEvent.press(link);
    expect(screen.getByTestId('moderation-sheet-title')).toHaveTextContent('Rapporter runden');
    expect(screen.getByTestId('moderation-send')).toBeTruthy();
  });

  // #3030: en arrangør som ikke spiller, kan blokkeres fra runden. Navnet kan
  // ikke leses i appen, så raden heter «Arrangøren».
  describe('arrangøren som ikke spiller (#3030)', () => {
    const others = () => [homePlayer({ userId: 'me', name: 'Sara Aune' }), homePlayer({ userId: 'marte', name: 'Marte Lien' })];

    it('står i valget som «Arrangøren», etter spillerne, og kan blokkeres på id-en', async () => {
      await renderHome(others(), { createdBy: 'org-1' });

      const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
      await fireEvent.press(screen.getByTestId('game-home-moderation'));
      expect(dismiss).toHaveBeenCalledTimes(1);
      dismiss.mockRestore();
      expect(screen.getByTestId('moderation-pick-marte')).toBeTruthy();
      const row = screen.getByTestId('moderation-pick-org-1');
      expect(row).toHaveTextContent(/Arrangøren/);

      await fireEvent.press(row);
      expect(screen.getByTestId('moderation-choose-block')).toHaveTextContent(/Blokker arrangøren/);
      expect(screen.getByTestId('moderation-choose-report')).toHaveTextContent(/Rapporter arrangøren/);
      expect(screen.getByTestId('moderation-sheet-subtitle')).toHaveTextContent(/^Arrangøren$/);
    });

    it('med bare gjester rundt deg og en arrangør som ikke spiller, står lenka som «Rapporter eller blokker»', async () => {
      await renderHome([homePlayer({ userId: 'me' }), homePlayer({ userId: 'emma', name: 'Emma', isGuest: true })], {
        createdBy: 'org-1',
      });

      expect(screen.getByTestId('game-home-moderation')).toHaveTextContent('Rapporter eller blokker');
    });

    it('en arrangør som spiller, står med navn og bare én gang', async () => {
      await renderHome([...others(), homePlayer({ userId: 'org-1', name: 'Ola Nordmann' })], { createdBy: 'org-1' });

      await fireEvent.press(screen.getByTestId('game-home-moderation'));
      expect(screen.getByTestId('moderation-pick-org-1')).toHaveTextContent(/Ola Nordmann/);
      expect(screen.getAllByTestId('moderation-pick-org-1')).toHaveLength(1);
    });

    it('du ser deg ikke selv som arrangør: er du arrangøren og ikke på lista, står ingen rad for deg', async () => {
      await renderHome(others().slice(1), { createdBy: 'me' });

      await fireEvent.press(screen.getByTestId('game-home-moderation'));
      expect(screen.getByTestId('moderation-pick-marte')).toBeTruthy();
      expect(screen.queryByTestId('moderation-pick-me')).toBeNull();
      expect(screen.queryByText('Arrangøren')).toBeNull();
    });

    it('en ligaflight har ingen arrangør å blokkere', async () => {
      await renderHome(others(), { createdBy: 'org-1', leagueRoundId: 'league-round-1' });

      await fireEvent.press(screen.getByTestId('game-home-moderation'));
      expect(screen.queryByTestId('moderation-pick-org-1')).toBeNull();
    });

    it('en runde uten registrert arrangør (created_by null) har ingen rad', async () => {
      await renderHome(others(), { createdBy: null });

      await fireEvent.press(screen.getByTestId('game-home-moderation'));
      expect(screen.queryByText('Arrangøren')).toBeNull();
    });
  });
});

describe('GameHome — «Send resultatet til gjesten» (#3138)', () => {
  async function renderWith(game: Partial<BundleGame>, players: BundlePlayer[]) {
    mockState.bundle = homeBundle({ game: { id: 'game-1', createdBy: 'ola', ...game }, players });
    mockState.scores = [];
    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation: { navigate: jest.fn(), setOptions: jest.fn() },
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );
    await screen.findByTestId('game-ticket');
  }

  const withGuest = () => [
    homePlayer({ userId: 'me' }),
    homePlayer({ userId: 'gjest', name: 'Gina Gjest', isGuest: true }),
  ];

  beforeEach(() => mockGuestTargets.mockClear());

  it('en ferdig runde med gjest: verten ser seksjonen, også uten å være arrangør', async () => {
    await renderWith({ status: 'finished' }, withGuest());
    expect(await screen.findByTestId('guest-result-section')).toBeTruthy();
    expect(mockGuestTargets).toHaveBeenCalledWith('game-1');
    expect(screen.getByTestId('guest-result-gjest')).toHaveTextContent(/Gina Gjest/);
    expect(screen.queryByTestId('organiser-section')).toBeNull();
  });

  it('en ferdig runde uten gjest gjør ikke kallet', async () => {
    await renderWith({ status: 'finished' }, [homePlayer({ userId: 'me' }), homePlayer({ userId: 'ola' })]);
    expect(mockGuestTargets).not.toHaveBeenCalled();
    expect(screen.queryByTestId('guest-result-section')).toBeNull();
  });

  it('før runden er ferdig: ingen kall og ingen seksjon', async () => {
    await renderWith({ status: 'active' }, withGuest());
    expect(mockGuestTargets).not.toHaveBeenCalled();
    expect(screen.queryByTestId('guest-result-section')).toBeNull();
  });

  it('ruta svarer med en tom liste (en spiller uten gjest): ingen seksjon', async () => {
    mockGuestTargets.mockResolvedValueOnce([]);
    await renderWith({ status: 'finished' }, withGuest());
    await waitFor(() => expect(mockGuestTargets).toHaveBeenCalled());
    expect(screen.queryByTestId('guest-result-section')).toBeNull();
  });
});

// #3042 K17: «Se alle» på billetten og arket «Slag i gruppa» (Type C). Tallene
// regnes i `groupStrokes.test.ts`; her låses koblingen.
describe('slag i gruppa (#3042 K17)', () => {
  const players = [
    homePlayer({ userId: 'me', name: 'Selma Vik', courseHandicap: 12 }),
    homePlayer({ userId: 'even', name: 'Even Moe', courseHandicap: 24, isGuest: true }),
  ];

  async function mount(game: Partial<BundleGame> = {}, roster = players) {
    mockState.bundle = homeBundle({
      game: { id: 'game-1', status: 'active', modeConfig: {}, createdBy: 'me', ...game },
      players: roster,
    });
    mockState.scores = [];
    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation: { navigate: jest.fn(), setOptions: jest.fn() },
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );
    await waitFor(() => expect(screen.getByTestId('ticket-strokes')).toBeTruthy());
  }

  it('«Se alle» åpner arket med summen for alle, også gjesten', async () => {
    await mount();
    const field = screen.getByTestId('ticket-strokes');
    expect(field).toHaveTextContent(/12.*Se alle/);
    expect(field.props.accessibilityLabel).toBe('Dine slag: 12. Se alle');

    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    await fireEvent.press(field);
    expect(dismiss).toHaveBeenCalledTimes(1);
    dismiss.mockRestore();
    expect(screen.getByText('Slag i gruppa')).toBeTruthy();
    expect(screen.getByTestId('group-strokes-intro')).toHaveTextContent('Så mange slag får hver spiller på runden.');
    expect(screen.getByTestId('group-strokes-row-me')).toHaveTextContent(/Selma Vik \(deg\).*1 slag på indeks 1–12.*12/);
    expect(screen.getByTestId('group-strokes-row-even')).toHaveTextContent(/Gjest.*1 ekstra på indeks 1–6.*24/);

    await fireEvent.press(screen.getByTestId('group-strokes-close'));
    expect(screen.queryByTestId('group-strokes-sheet')).toBeNull();
  });

  it('matchspill med forskjell: den laveste viser 0, også på billetten', async () => {
    await mount(
      { gameMode: 'singles_matchplay', modeConfig: { kind: 'singles_matchplay', match_strokes: 'difference' } },
      [{ ...players[0]!, teamNumber: 1 }, { ...players[1]!, teamNumber: 2 }],
    );
    expect(screen.getByTestId('ticket-strokes')).toHaveTextContent(/Dine slag0Se alle/);

    await fireEvent.press(screen.getByTestId('ticket-strokes'));
    expect(screen.getByText('Slag i matchen')).toBeTruthy();
    expect(screen.getByTestId('group-strokes-intro')).toHaveTextContent(
      'Den som har færrest slag, får ingen. Den andre får forskjellen.',
    );
    expect(screen.getByTestId('group-strokes-line-me')).toHaveTextContent('Færrest slag i matchen');
    expect(screen.getByTestId('group-strokes-total-even')).toHaveTextContent('12');
  });

  it('før start: ingen «Se alle» og ingen andres sum', async () => {
    await mount({ status: 'scheduled' });
    expect(screen.queryByText('Se alle')).toBeNull();
  });

  it('blind runde som pågår: tallet er skjult, og ingen «Se alle»', async () => {
    await mount({ scoreVisibility: 'reveal' });
    expect(screen.getByTestId('ticket-strokes')).toHaveTextContent(/—/);
    expect(screen.queryByText('Se alle')).toBeNull();
  });
});

// #3174: spillets side for et rundekort. Hva radene SIER er dekket i
// `roundMatches.test.ts`; her er det skjermens valg mellom få og mange.
describe('GameHome på et rundekort', () => {
  const mount = async (matches: ReturnType<typeof roundMatch>[]) => {
    const base = homeBundle({
      game: { id: 'game-1', name: 'Gruppe 1', gameMode: 'solo_strokeplay', tournamentId: 'cup-1', isRoundCard: true },
      players: [homePlayer({ userId: 'me', name: 'Meg' }), homePlayer({ userId: 'tuva', name: 'Tuva' })],
    });
    mockState.bundle = { ...base, roundMatches: { cupName: 'Vårcupen', matches } };
    mockState.scores = [...holeScores('game-1', 'me', 10, 4), ...holeScores('game-1', 'tuva', 10, 5)];
    const navigation = { ...stackNavigation([{ name: 'GameHome', params: { gameId: 'game-1' } }]), setOptions: jest.fn() };
    await render(
      <GameHome {...({ route: { params: { gameId: 'game-1' } }, navigation } as unknown as ScreenProps<'GameHome'>)} />,
    );
    await waitFor(() => expect(screen.getByTestId('own-matches')).toBeTruthy());
    return navigation;
  };
  const single = (from: number, to: number) => roundMatch('singles_matchplay', from, to, ['me'], ['tuva']);

  it('få matcher: billetten med slagene mine, og en rad som åpner matchen', async () => {
    const navigation = await mount([single(10, 18), single(1, 9)]);
    expect(screen.getByTestId('ticket-total')).toHaveTextContent('40 slag');
    expect(screen.getByTestId('primary-cta')).toHaveTextContent('Fortsett på hull 11');
    expect(screen.getByTestId('own-match-singles_matchplay-10-18-tuva')).toHaveTextContent(/hull 10–18.*Mot Tuva.*1 opp/);
    expect(screen.queryByTestId('open-leaderboard')).toBeNull();

    await fireEvent.press(screen.getByTestId('own-match-singles_matchplay-10-18-tuva'));
    expect(navigation.navigate).toHaveBeenCalledWith('Leaderboard', { gameId: 'singles_matchplay-10-18-tuva' });
  });

  // Et trykk på et varsel gir den samme skjermen et nytt spill.
  it('mange matcher: cupens navn står i toppen, og «Startbillett» i det neste spillet', async () => {
    const navigation = await mount(Array.from({ length: 8 }, (_, i) => single(i + 1, i + 1)));
    const title = () => navigation.setOptions.mock.calls.map(([options]) => options.title).filter(Boolean).at(-1);
    expect(title()).toBe('Vårcupen');

    mockState.bundle = homeBundle({ game: { id: 'game-2' }, players: [homePlayer({ userId: 'me' })] });
    await screen.rerender(
      <GameHome {...({ route: { params: { gameId: 'game-2' } }, navigation } as unknown as ScreenProps<'GameHome'>)} />,
    );
    await waitFor(() => expect(screen.getByTestId('game-ticket')).toBeTruthy());
    expect(title()).toBe('Startbillett');
  });

  it('lagball: makkeren til kapteinen ser lagets slag i sin egen sum', async () => {
    const base = homeBundle({
      game: {
        id: 'game-1',
        name: 'Gruppe 1',
        gameMode: 'solo_strokeplay',
        tournamentId: 'cup-1',
        isRoundCard: true,
        modeConfig: { kind: 'solo_strokeplay', team_size: 1, team_ball: [{ from: 1, to: 9, format: 'greensome_matchplay' }] },
      },
      players: [homePlayer({ userId: 'a-makker', teamNumber: 1 }), homePlayer({ userId: 'me', teamNumber: 1 })],
    });
    mockState.bundle = { ...base, roundMatches: { cupName: 'Vårcupen', matches: [single(10, 18)] } };
    // Kapteinen (lavest id) eier lagets rad på 1–9. Hull 10 har begge spilt med egen ball.
    mockState.scores = [
      ...holeScores('game-1', 'a-makker', 10, 4),
      ...holeScores('game-1', 'me', 10, 5).filter((score) => score.holeNumber === 10),
    ];
    const navigation = { ...stackNavigation([{ name: 'GameHome', params: { gameId: 'game-1' } }]), setOptions: jest.fn() };
    await render(
      <GameHome {...({ route: { params: { gameId: 'game-1' } }, navigation } as unknown as ScreenProps<'GameHome'>)} />,
    );
    await waitFor(() => expect(screen.getByTestId('own-matches')).toBeTruthy());
    expect(screen.getByTestId('ticket-total')).toHaveTextContent('41 slag');
    expect(screen.getByTestId('primary-cta')).toHaveTextContent('Fortsett på hull 11');
  });

  it('cupen er slettet: kortet står igjen med scorekortet, uten tavle, plassering og slagspillregler', async () => {
    mockState.bundle = homeBundle({
      game: {
        id: 'game-1',
        name: 'Gruppe 1',
        status: 'finished',
        gameMode: 'solo_strokeplay',
        tournamentId: null,
        isRoundCard: false,
        modeConfig: { kind: 'solo_strokeplay', team_size: 1, team_ball: [{ from: 1, to: 9, format: 'greensome_matchplay' }] },
      },
      players: [homePlayer({ userId: 'me', name: 'Meg', teamNumber: 1 }), homePlayer({ userId: 'tuva', name: 'Tuva', teamNumber: 2 })],
    });
    mockState.scores = holeScores('game-1', 'me', 18, 4);
    const navigation = { ...stackNavigation([{ name: 'GameHome', params: { gameId: 'game-1' } }]), setOptions: jest.fn() };
    await render(
      <GameHome {...({ route: { params: { gameId: 'game-1' } }, navigation } as unknown as ScreenProps<'GameHome'>)} />,
    );
    await waitFor(() => expect(screen.getByTestId('open-scorecard')).toBeTruthy());
    for (const id of ['open-hole-by-hole', 'open-leaderboard', 'open-rules', 'rules-section']) expect(screen.queryByTestId(id)).toBeNull();
  });

  it('mange matcher: et enkelt kort, og de ferdige er foldet til de åpnes', async () => {
    await mount([...Array.from({ length: 8 }, (_, i) => single(i + 1, i + 1)), single(10, 18), single(16, 18)]);
    expect(screen.getByTestId('round-card-summary')).toHaveTextContent(/10 av 18 hull spilt.*40 slag/);
    expect(screen.getByTestId('own-matches-finished')).toHaveTextContent(/8 ferdige.*Vant 8.*8/);
    expect(screen.getByTestId('own-matches-waiting')).toHaveTextContent(/1 som ikke har startet.*Neste på hull 16/);
    expect(screen.queryByTestId('own-match-singles_matchplay-1-1-tuva')).toBeNull();

    await fireEvent.press(screen.getByTestId('own-matches-finished'));
    expect(screen.getByTestId('own-match-singles_matchplay-1-1-tuva')).toBeTruthy();
  });
});

// #3174: etter leveringen ser arrangøren veien videre på første skjerm.
describe('«Avslutt runden» på billetten (#3174)', () => {
  const at = '2026-09-29T09:00:00.000Z';
  async function renderRound({
    game = {},
    me = {},
    mate = {},
    sourceRound = null,
    segmentSibling,
  }: {
    segmentSibling?: GameBundle['segmentSibling'];
    game?: Partial<BundleGame>;
    me?: Partial<BundlePlayer>;
    mate?: Partial<BundlePlayer>;
    sourceRound?: GameBundle['sourceRound'];
  } = {}) {
    const navigate = jest.fn();
    mockState.bundle = {
      ...homeBundle({
        game: { createdBy: 'me', ...game },
        players: [
          homePlayer({ userId: 'me', submittedAt: at, ...me }),
          homePlayer({ userId: 'ola', submittedAt: at, ...mate }),
        ],
      }),
      sourceRound,
      segmentSibling,
    };
    mockState.scores = [];
    await render(
      <GameHome
        {...({
          route: { params: { gameId: 'g-live' } },
          navigation: { navigate, setOptions: jest.fn() },
        } as unknown as ScreenProps<'GameHome'>)}
      />,
    );
    await screen.findByTestId('game-ticket');
    return navigate;
  }

  it('alle har levert: billetten har knappen, og den nederst er borte', async () => {
    const navigate = await renderRound();
    expect(screen.getByTestId('submitted-banner')).toHaveTextContent('Alle har levert.');
    expect(screen.queryByTestId('organiser-finish')).toBeNull();
    await fireEvent.press(screen.getByTestId('ticket-finish'));
    expect(navigate).toHaveBeenCalledWith('EndGame', { gameId: 'g-live' });
  });

  it('en som har trukket seg, holder ikke knappen igjen', async () => {
    await renderRound({ mate: { submittedAt: null, withdrawnAt: at } });
    expect(screen.getByTestId('ticket-finish')).toBeTruthy();
  });

  it.each<[string, Parameters<typeof renderRound>[0]]>([
    ['et kort mangler', { mate: { submittedAt: null } }],
    [
      'et kort venter på godkjenning',
      { game: { requirePeerApproval: true }, me: { approvedAt: at }, mate: { approvedAt: null } },
    ],
    ['en premie skal kåres', { game: { sideTournamentEnabled: true, sideLdCount: 1 } }],
  ])('%s: billetten er som før, og knappen står nederst', async (_case, round) => {
    await renderRound(round);
    expect(screen.getByTestId('submitted-banner')).toHaveTextContent('Kortet er levert og godkjent.');
    expect(screen.queryByTestId('ticket-finish')).toBeNull();
    expect(screen.getByTestId('organiser-finish')).toBeTruthy();
  });

  // Hull 1–9 av en delt cupdag: runden går videre, så billetten ber ingen avslutte.
  it('veien går videre til hull 10–18: billetten viser bare den', async () => {
    await renderRound({
      game: { tournamentId: 'cup-1', holeRange: { from: 1, to: 9 } },
      segmentSibling: { gameId: 'back9-game', gameMode: 'best_ball', holeSegment: 'back9', mySubmittedAt: null, myTeamNumber: 1 },
    });
    expect(screen.getByTestId('ticket-bridge')).toBeTruthy();
    expect(screen.queryByTestId('ticket-finish')).toBeNull();
    expect(screen.getByTestId('organiser-finish')).toBeTruthy();
  });

  it('en spiller som ikke er arrangør, ser ikke knappen', async () => {
    await renderRound({ game: { createdBy: 'ola' } });
    expect(screen.getByTestId('submitted-banner')).toHaveTextContent('Kortet er levert og godkjent.');
    expect(screen.queryByTestId('ticket-finish')).toBeNull();
    expect(screen.queryByTestId('organiser-finish')).toBeNull();
  });

  it('arrangøren har trukket seg: knappen står nederst', async () => {
    await renderRound({ me: { submittedAt: null, withdrawnAt: at } });
    expect(screen.queryByTestId('ticket-finish')).toBeNull();
    expect(screen.getByTestId('organiser-finish')).toBeTruthy();
  });
});
