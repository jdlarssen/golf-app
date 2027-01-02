// Native N3 (#1825), utvidet i N4 (#1828): den ene render-testen (Type C) på
// spillerskjermene.
//
// Den svarer på det ingen ren funksjon kan svare på: at radene og skinna
// (#2252) faktisk tegnes, og at et trykk havner i N2-datalaget med RIKTIGE
// argumenter. To varianter av samme spørsmål, og begge kan gå galt uten at noen
// Type A-test ser det:
//
//  1. **Solo:** `userId` = makkeren, `enteredBy` = meg. Bytter de to plass,
//     skriver appen stille i feil rad.
//  2. **Lag (greensome):** hele laget deler kapteinens rad, så `userId` skal
//     være KAPTEINEN selv når det er jeg som taster. Her er feilen enda
//     stillere: begge id-ene finnes i spillet, og RLS slipper begge gjennom.
//
// Alt utenfor skjermen er mocket (nett, SQLite, realtime); flight-regelen,
// kaptein-regelen, par-oppslaget og lag-handicapet er ekte delt kode.
//
// ÉN render-test per skjerm (docs/test-discipline.md, Type C) — tallene og
// reglene er dekket av Type A-testene, så det som står igjen her er koblingen.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { NativeStackHeaderProps } from '@react-navigation/native-stack';
import { rememberFinals } from '../lib/seenFinals';
import { ballSetup, cupBundle, cupScores, UNKNOWN_SETUP } from '../test/miniCupFixtures';
import { mixedBundle, THREE_BY_SIX, UNKNOWN_MIXED_SETUP } from '../test/mixedRoundFixtures';
import { roundMatch } from '../test/roundCardFixtures';
import { useMemo, useState, type ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { clearUnsavedChoices, startChoiceSave } from '../../../../lib/choices/unsavedChoices';
import { bottomPadding, setBottomInset } from '../test/safeAreaMock';
import { AccessibilityInfo } from 'react-native';
import { HOLE_TEXT_CAP } from '../components/hole/holeTextCap';
import { drainQueue } from '../data/syncWorker';
import { writeScore } from '../data/writeScore';
import { writeTeeShot } from '../data/writeTeeShot';
import { writeTeeStarter } from '../data/writeTeeStarter';
import { LOCAL_SAVE_FAILED } from '../lib/actionFeedback';
import { loadSunlight, setSunlight } from '../lib/sunlight';
import type { ScreenProps } from '../navigation';
import { stackNavigation } from '../test/stackNavigation';
import { strokesLine } from '../components/hole/FlightRow';
import { fireForeground, fireOnline, isDeviceOnline } from '../test/syncTriggersMock';
import { Hole } from './Hole';
import { rangeForSegment, type NamedSegment } from '../../../../lib/scoring/holeSegment';

const GAME_ID = 'game-1';

const HOLES = Array.from({ length: 18 }, (_, i) => ({
  holeNumber: i + 1,
  parMens: 4,
  parLadies: 5,
  parJuniors: 4,
  strokeIndex: i + 1,
}));

const GAME_BASE = {
  id: GAME_ID,
  name: 'Testrunden',
  status: 'active',
  modeConfig: null as unknown,
  courseId: 'course-1',
  teeBoxId: 'tee-1',
  requirePeerApproval: true,
  scheduledTeeOffAt: null,
  holeRange: { from: 1, to: 18 },
  sourceGameId: null,
  createdBy: 'me',
  scoreVisibility: 'live',
  tournamentId: null,
  foursomesSide1TeeStarterUserId: null,
  foursomesSide2TeeStarterUserId: null,
};

const PLAYER_BASE = {
  nickname: null,
  teamNumber: null as number | null,
  flightNumber: null as number | null,
  teeGender: 'mens',
  submittedAt: null,
  approvedAt: null,
  rejectionReason: null,
  withdrawnAt: null,
};

const mockSoloBundle = {
  game: { ...GAME_BASE, gameMode: 'solo_strokeplay' },
  players: [
    { ...PLAYER_BASE, userId: 'me', name: 'Meg Selv', courseHandicap: 18 },
    { ...PLAYER_BASE, userId: 'mate', name: 'Makker Makkersen', courseHandicap: 9 },
  ],
  courseName: 'Testbanen',
  teeBoxName: 'Gul',
  holes: HOLES,
  fetchedAt: '2026-08-30T10:00:00.000Z',
};

// Greensome: 2v2 alternate shot. Lag 1 er «makker» + «me» — kapteinen er
// lex-min, altså «makker», og det er DEN raden begge taster i.
// Side-handicap 60/40 gir lag 1 = 20 og lag 2 = 0; allowance 50 % gir høysiden
// 10 slag, altså ett ekstra slag på SI 1.
const mockTeamBundle = {
  game: {
    ...GAME_BASE,
    gameMode: 'greensome_matchplay',
    modeConfig: {
      kind: 'greensome_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 50,
    },
  },
  players: [
    { ...PLAYER_BASE, userId: 'me', name: 'Meg Selv', teamNumber: 1, courseHandicap: 20 },
    {
      ...PLAYER_BASE,
      userId: 'makker',
      name: 'Makker Makkersen',
      teamNumber: 1,
      courseHandicap: 20,
    },
    { ...PLAYER_BASE, userId: 'rival-a', name: 'Rival Ravn', teamNumber: 2, courseHandicap: 0 },
    { ...PLAYER_BASE, userId: 'rival-b', name: 'Rita Rask', teamNumber: 2, courseHandicap: 0 },
  ],
  courseName: 'Testbanen',
  teeBoxName: 'Gul',
  holes: HOLES,
  fetchedAt: '2026-08-30T10:00:00.000Z',
};

/** En ferdig ført rad, slik SQLite ville gitt den tilbake. */
function localScore(
  userId: string,
  strokes: number | null,
  putts: number | null,
  holeNumber = 1,
) {
  return {
    id: `${GAME_ID}#${userId}#${holeNumber}`,
    gameId: GAME_ID,
    userId,
    holeNumber,
    strokes,
    putts,
    enteredBy: 'me',
    clientUpdatedAt: '2026-08-30T10:00:00.000Z',
    serverUpdatedAt: null,
  };
}

/** Alle 18 hull for begge spillerne, ført i rekkefølgen gruppa gikk: fra hull `start` og rundt. */
function roundFrom(start: number) {
  return Array.from({ length: 18 }, (_, i) => ((start - 1 + i) % 18) + 1).flatMap((n, i) =>
    ['me', 'mate'].map((id) => ({
      ...localScore(id, 4, null, n),
      clientUpdatedAt: new Date(Date.UTC(2026, 7, 30, 10, i * 10)).toISOString(),
    })),
  );
}

// #2067: texas scramble der kapteinen («makker», lex-min) har slettet kontoen
// etter ni hull. Raden hans er trukket, og «me» eier lagets rader nå.
const mockWithdrawnCaptainBundle = {
  ...mockTeamBundle,
  game: {
    ...GAME_BASE,
    gameMode: 'texas_scramble',
    modeConfig: {
      kind: 'texas_scramble',
      team_size: 2,
      teams_count: 2,
      team_handicap_pct: 25,
    },
  },
  players: mockTeamBundle.players.map((p) =>
    p.userId === 'makker' ? { ...p, withdrawnAt: '2026-09-17T10:00:00.000Z' } : p,
  ),
};

// Hvilken bundel skjermen får, satt per test. Navnet må starte med `mock` —
// jest.mock-factoryene heises over importene og ser bare slike variabler.
const mockState: {
  bundle: unknown;
  scores: unknown[];
  teeShots: unknown[];
  teeShotQueue: unknown[];
  teeStarters: unknown[];
  /** #2348: slagkøen lagringsbrikka leser. */
  queue: unknown[];
  /** #3174: hullene jeg har ført i spillet med hull 1–9 på en delt cup-dag. */
  front: number[];
  /** Hull 10–18 i `back9-game`. Uten: som `scores`. */
  back?: number[];
} = {
  bundle: mockSoloBundle,
  scores: [],
  teeShots: [],
  teeShotQueue: [],
  teeStarters: [],
  queue: [],
  front: [1, 2, 3, 4, 5, 6, 7, 8, 9],
};

// #2751: Patsome, 2 lag à 2. «makker» er lex-min og kaptein på lag 1. Lag 1 har
// 20 + 20: greensome 20 og foursomes 20, altså ett slag på SI 1–18.
const mockPatsomeBundle = {
  ...mockTeamBundle,
  game: {
    ...GAME_BASE,
    gameMode: 'patsome',
    modeConfig: { kind: 'patsome', team_size: 2, teams_count: 2, patsome_scoring: 'net' },
    patsomeTeeStarters: [] as { teamNumber: number; teeStarterUserId: string }[],
  },
};

const mockFoursomesBundle = {
  ...mockTeamBundle,
  game: {
    ...GAME_BASE,
    gameMode: 'foursomes_matchplay',
    modeConfig: { kind: 'foursomes_matchplay', team_size: 2, teams_count: 2, allowance_pct: 50 },
    foursomesSide1TeeStarterUserId: null as string | null,
  },
};

// #2580: Texas med firemannslag og minst 4 hver. Id-ene står i en annen
// rekkefølge enn navnene (a-per, me, x-marte, z-jonas mot Jonas, Marte, Meg,
// Per), så en test av utslagsrekkefølgen biter. Kapteinen er lex-min: a-per.
const mockTeeShotBundle = {
  ...mockTeamBundle,
  game: {
    ...GAME_BASE,
    gameMode: 'texas_scramble',
    modeConfig: { kind: 'texas_scramble', team_size: 4, min_tee_shots: 4 },
  },
  players: [
    { ...PLAYER_BASE, userId: 'me', name: 'Meg Selv', teamNumber: 1, courseHandicap: 20 },
    { ...PLAYER_BASE, userId: 'x-marte', name: 'Marte Moe', teamNumber: 1, courseHandicap: 10 },
    { ...PLAYER_BASE, userId: 'z-jonas', name: 'Jonas Berg', teamNumber: 1, courseHandicap: 12 },
    { ...PLAYER_BASE, userId: 'a-per', name: 'Per Hauge', teamNumber: 1, courseHandicap: 30 },
  ],
};

jest.mock('../supabase', () => require('../test/supabaseMock'));
// #2201: merk-lest har sin egen test; manuell mock i lib/__mocks__/.
jest.mock('../lib/useMarkVisitRead');
// Telefonens lys/mørk, satt per test. Sollys (#2252) skal slå den på hullsiden.
const mockScheme: { value: 'light' | 'dark' } = { value: 'light' };
const mockFocus = { value: true };
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockScheme.value,
}));
// Skinna står over hjem-indikatoren. Uten navigatorens SafeAreaProvider gir
// den delte mocken innfelling 0, til testen setter en (#1954 D3).
jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
// Putt-bryteren (#2000) bor i AsyncStorage. Pakkens egen jest-mock er et lager
// i minnet — hver test starter med bryteren av, som på en fersk telefon.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest'),
);
jest.mock('../data/writeScore', () => ({
  writeScore: jest.fn(async () => undefined),
}));
jest.mock('../data/writeTeeShot', () => ({
  writeTeeShot: jest.fn(async () => undefined),
}));
jest.mock('../data/writeTeeStarter', () => ({
  writeTeeStarter: jest.fn(async () => undefined),
}));
jest.mock('../data/gameBundle', () => ({
  loadGameBundle: jest.fn(async () => mockState.bundle),
  refreshGameBundle: jest.fn(async () => mockState.bundle),
}));
jest.mock('../data/seedScores', () => ({
  seedGameScores: jest.fn(async () => 0),
  seedGameTeeShots: jest.fn(async () => 0),
}));
jest.mock('../data/realtime', () => ({
  subscribeGameScores: jest.fn(() => () => undefined),
  subscribeGameTeeShots: jest.fn(() => () => undefined),
}));
jest.mock('../data/syncWorker', () => ({
  drainQueue: jest.fn(async () => ({ pushed: 0, rejected: 0, errored: 0, abandoned: 0 })),
}));
jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));
// #2283: innmeldingene på hullet. Ingen har meldt inn ennå.
jest.mock('../data/sideClaims', () => ({
  fetchSideClaims: jest.fn(async () => []),
  fetchGirClaims: jest.fn(async () => []),
  recordSideClaim: jest.fn(async () => ({ ok: true })),
  recordGirClaims: jest.fn(async () => ({ ok: true })),
}));
jest.mock('../data/db', () => ({
  getDb: jest.fn(async () => ({})),
  listScoresForGame: jest.fn(async (_db: unknown, gameId: string) =>
    gameId === 'front9-game'
      ? mockState.front.map((holeNumber) => ({ gameId: 'front9-game', userId: 'me', holeNumber, strokes: 4 }))
      : gameId === 'back9-game' && mockState.back
        ? mockState.back.map((holeNumber) => ({ gameId: 'back9-game', userId: 'me', holeNumber, strokes: 4, clientUpdatedAt: '2026-08-30T08:00:00.000Z' }))
        : mockState.scores,
  ),
  listTeeShotsForGame: jest.fn(async () => mockState.teeShots),
  listTeeShotQueue: jest.fn(async () => mockState.teeShotQueue),
  listQueue: jest.fn(async () => mockState.queue),
  listTeeStartersForGame: jest.fn(async () => mockState.teeStarters),
}));
jest.mock('../session', () => ({
  useSession: () => ({ userId: 'me', email: 'meg@example.test' }),
}));
// Skjermene henter fokus-refetchen fra navigasjonen. Å dra inn en hel
// NavigationContainer for én render-test er mer rigg enn testen er verdt —
// effekten er den samme: kjør callbacken når skjermen står på skjermen.
jest.mock('@react-navigation/native', () => ({
   
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
  // Står hullsiden øverst? Tavla og scorekortet legges oppå den (#2252).
  useIsFocused: () => mockFocus.value,
}));
// Statuslinja er appens, ikke skjermens: en merket stand-in viser om hullsiden
// ber om mørk tekst.
jest.mock('expo-status-bar', () => ({
  StatusBar: ({ style }: { style: string }) =>
    require('react').createElement(require('react-native').View, {
      testID: `status-bar-${style}`,
    }),
}));

// RNTL 14 er asynkron hele veien: både `render` og `fireEvent` returnerer
// løfter (de wrapper act selv). Uten await settes aldri `screen`.
type TestNavigation = {
  setParams: jest.Mock;
  navigate: jest.Mock;
  setOptions: jest.Mock;
  replace?: jest.Mock;
  popTo?: jest.Mock;
};
type HeaderOptions = NativeStackHeaderProps['options'];

/**
 * Hullsiden med toppen den setter (#2385: den delte raden med Sollys og
 * pokalen). `setOptions` går fortsatt til testens mock, og toppen tegnes over
 * skjermen med navigatorens egne header-props, så testene kan trykke i den.
 */
function HoleWithTop({ holeNumber, navigation, params }: { holeNumber: number; navigation: TestNavigation; params?: object }) {
  const [top, setTop] = useState<ReactNode>(null);
  const nav = useMemo(
    () => ({
      // #2746: spillet under hullet, uten tavle eller kort i stakken, så
      // tavla og kortet åpnes som vanlig (`openOrReturn`).
      getState: stackNavigation([
        { name: 'Home' },
        { name: 'GameHome', params: { gameId: GAME_ID } },
        { name: 'Hole', params: { gameId: GAME_ID, holeNumber: 1 } },
      ]).getState,
      ...navigation,
      goBack: jest.fn(),
      setOptions: (options: HeaderOptions) => {
        navigation.setOptions(options);
        setTop(
          options.header?.({
            back: { title: 'Lørdagsrunden', href: undefined },
            options,
            route: { key: 'hole', name: 'Hole' },
            navigation: nav as unknown as NativeStackHeaderProps['navigation'],
          }) ?? null,
        );
      },
    }),
    [navigation],
  );
  return (
    <>
      {top}
      <Hole
        {...({
          route: { params: { gameId: GAME_ID, holeNumber, ...params } },
          navigation: nav,
        } as unknown as ScreenProps<'Hole'>)}
      />
    </>
  );
}

function holeElement(holeNumber: number, navigation: TestNavigation, params?: object) {
  return <HoleWithTop holeNumber={holeNumber} navigation={navigation} params={params} />;
}

async function renderHole(holeNumber = 1) {
  const navigation = { setParams: jest.fn(), navigate: jest.fn(), replace: jest.fn(), setOptions: jest.fn() };
  await render(holeElement(holeNumber, navigation));
  return navigation;
}

describe('Hole', () => {
  // Spionen på skjermleser-kunngjøringen (#2228) gjenopprettes etter hver
  // test, så den ikke lekker kall eller mock inn i neste.
  let announceSpy: jest.SpyInstance | null = null;
  afterEach(() => {
    announceSpy?.mockRestore();
    announceSpy = null;
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    clearUnsavedChoices();
    mockState.bundle = mockSoloBundle;
    mockState.scores = [];
    mockState.teeShots = [];
    mockState.teeShotQueue = [];
    mockState.teeStarters = [];
    mockState.queue = [];
    // #2348: en test kan la lesingen av køen henge; neste test leser som vanlig.
    (require('../data/db') as { listQueue: jest.Mock }).listQueue.mockImplementation(async () => mockState.queue);
    mockScheme.value = 'light';
    mockFocus.value = true;
    // Sollys bor i minnet for hele appen: hver test starter med det av.
    await AsyncStorage.clear();
    await loadSunlight();
  });

  it('henter slagene på nytt når kanalen er tilbake etter et brudd (#2093)', async () => {
    await renderHole();
    const { subscribeGameScores } = require('../data/realtime') as {
      subscribeGameScores: jest.Mock;
    };
    const { seedGameScores } = require('../data/seedScores') as {
      seedGameScores: jest.Mock;
    };
    await waitFor(() => {
      expect(seedGameScores).toHaveBeenCalledTimes(1);
    });

    // Det som ble ført mens kanalen lå nede, kommer aldri som en hendelse.
    await act(async () => {
      subscribeGameScores.mock.calls[0]![1].onResubscribed();
    });

    expect(seedGameScores).toHaveBeenCalledTimes(2);
    expect(seedGameScores).toHaveBeenLastCalledWith(GAME_ID);
  });

  // #3174: noen på laget kan ha levert, og da er hullet låst.
  it('henter spillet på nytt når køen har byttet ut et slag i runden', async () => {
    const { announceStrokeReplaced } = require('../data/strokeReplaced') as typeof import('../data/strokeReplaced');
    const { refreshGameBundle } = require('../data/gameBundle') as { refreshGameBundle: jest.Mock };
    await render(holeElement(1, { setParams: jest.fn(), navigate: jest.fn(), setOptions: jest.fn() }));
    await waitFor(() => expect(refreshGameBundle).toHaveBeenCalledTimes(1));

    await act(async () => announceStrokeReplaced('et-annet-spill'));
    expect(refreshGameBundle).toHaveBeenCalledTimes(1);
    await act(async () => announceStrokeReplaced(GAME_ID));
    expect(refreshGameBundle).toHaveBeenCalledTimes(2);
  });

  it('henter slagene og spillet på nytt i forgrunnen, ved nett tilbake og ved hullbytte (#1980, #2219)', async () => {
    const navigation = { setParams: jest.fn(), navigate: jest.fn(), setOptions: jest.fn() };
    const { rerender } = await render(holeElement(1, navigation));
    const { subscribeGameScores } = require('../data/realtime') as {
      subscribeGameScores: jest.Mock;
    };
    const { seedGameScores } = require('../data/seedScores') as {
      seedGameScores: jest.Mock;
    };
    const { refreshGameBundle } = require('../data/gameBundle') as {
      refreshGameBundle: jest.Mock;
    };
    await waitFor(() => {
      expect(seedGameScores).toHaveBeenCalledTimes(1);
    });
    // Åpningen henter spillet én gang (fokus), ikke to.
    expect(refreshGameBundle).toHaveBeenCalledTimes(1);

    // Sokkelen overlevde bakgrunnen: ingen resubscribe, men forgrunnen skal
    // likevel hente det makkeren førte i mellomtiden, og spillet på nytt: ble
    // runden avsluttet mens telefonen lå i lomma, låses hullet (#2219).
    await act(async () => {
      fireForeground();
    });
    expect(seedGameScores).toHaveBeenCalledTimes(2);
    expect(refreshGameBundle).toHaveBeenCalledTimes(2);

    // «Neste» bytter bare parameteren og gir ikke nytt fokus. Status leses
    // likevel på nytt, som på nettsiden (#2219).
    await rerender(holeElement(2, navigation));
    await waitFor(() => {
      expect(refreshGameBundle).toHaveBeenCalledTimes(3);
    });

    await act(async () => {
      fireOnline();
    });
    expect(seedGameScores).toHaveBeenCalledTimes(3);
    expect(seedGameScores).toHaveBeenLastCalledWith(GAME_ID);
    // #2228: spillet hentes også på nytt når nettet er tilbake.
    expect(refreshGameBundle).toHaveBeenCalledTimes(4);
    // Ingen ny kanal (#1366).
    expect(subscribeGameScores).toHaveBeenCalledTimes(1);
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
    await render(holeElement(1, { setParams: jest.fn(), navigate: jest.fn(), setOptions: jest.fn() }));
    await waitFor(() =>
      expect(screen.getByTestId('game-retry')).toBeTruthy(),
    );
    await fireEvent.press(screen.getByTestId('game-retry'));
    await waitFor(() => expect(screen.queryByTestId('game-error')).toBeNull());
  });

  // #2252: skinna. Første trykk på en knapp fører scoren for setet skinna står
  // på, og skinna går videre til neste som mangler. Tallene på knappene er
  // dekket av Type A (railPoints, scoreRail); her er det koblingen som testes.
  it('tegner flighten som rader, og ett trykk på skinna fører scoren og går videre', async () => {
    // #2211: en tredje spiller har levert og har ingen score på hullet.
    mockState.bundle = {
      ...mockSoloBundle,
      players: [
        ...mockSoloBundle.players,
        {
          ...PLAYER_BASE,
          userId: 'done',
          name: 'Levert Larsen',
          courseHandicap: 5,
          submittedAt: '2026-08-30T09:30:00.000Z',
        },
      ],
    };
    await renderHole();

    // Alle er i samme flight (≤4 aktive → én gruppe, delt regel).
    await waitFor(() => {
      expect(screen.getByText('Makker Makkersen')).toBeTruthy();
    });
    // Designet (#2385): ingen «(deg)» på skjermen; skjermleseren får det.
    // Navnet står både i raden og øverst i skinna.
    expect(within(screen.getByTestId('flight-row-me')).getByText('Meg Selv')).toBeTruthy();
    expect(screen.getByLabelText('Meg Selv (deg): ingen score ennå, 18 slag på runden')).toBeTruthy();
    expect(screen.queryByTestId('player-card-me')).toBeNull();

    // Den leverte raden er låst: grå, merket «Levert», og kan ikke velges.
    const doneRow = screen.getByTestId('flight-row-done');
    expect(doneRow).toBeDisabled();
    expect(doneRow).toHaveStyle({ opacity: 0.6 });
    expect(screen.getByTestId('flight-row-done-submitted')).toBeTruthy();

    // Skinna starter på meg. Slagene jeg får på hullet står i overskriften,
    // men knappene sier bare navnet mot hullets par (#2635), også i netto
    // slagspill.
    expect(screen.getByTestId('score-rail-heading').props.children).toBe('Meg Selv');
    expect(screen.getByTestId('rail-option-4-detail').props.children).toBe('Par');
    expect(screen.getByLabelText('Sett 4 slag for Meg Selv: Par')).toBeTruthy();

    // #2228: telefonen fikk ikke lagret det første trykket. En linje sier fra,
    // og skinna står fast på meg, så neste trykk på tallet treffer riktig.
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
    announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    (writeScore as jest.Mock).mockRejectedValueOnce(new Error('SQLITE_FULL'));
    await fireEvent.press(screen.getByTestId('rail-option-4'));
    await waitFor(() => {
      expect(screen.getByTestId('hole-save-error')).toBeTruthy();
    });
    expect(logged).toHaveBeenCalledWith('[Hole] lagring feilet', expect.any(Error));
    logged.mockRestore();
    // Skjermleseren får samme setning som banneret.
    expect(announceSpy).toHaveBeenCalledWith(LOCAL_SAVE_FAILED.strokes);
    expect(writeScore).toHaveBeenCalledWith({
      gameId: GAME_ID,
      userId: 'me',
      holeNumber: 1,
      strokes: 4,
      enteredBy: 'me',
    });
    await waitFor(() => {
      expect(screen.getByTestId('score-rail-heading').props.children).toBe('Meg Selv');
    });

    // Andre trykk blir lagret: linja er borte.
    await fireEvent.press(screen.getByTestId('rail-option-4'));
    await waitFor(() => {
      expect(screen.queryByTestId('hole-save-error')).toBeNull();
    });
    // Videre til makkeren. Den leverte hoppes over.
    await waitFor(() => {
      expect(screen.getByTestId('score-rail-heading').props.children).toBe('Makker Makkersen');
    });
    expect(screen.queryByTestId('score-rail-skip')).toBeNull();

    // #3042 funn 1: putter er skjult. Heller ikke slagspill har bryteren eller
    // putte-valget lenger.
    expect(screen.queryByTestId('rail-putts-toggle')).toBeNull();
    expect(screen.queryByTestId('rail-putts')).toBeNull();
  });

  it.each([
    ['to spillere', false, true],
    ['medspilleren har levert', true, false],
  ])('siste spiller uten tall, %s: tallknappene beholder plassen sin bare når skinna har flere (#3174)', async (_what, delivered, kept) => {
    mockState.bundle = {
      ...mockSoloBundle,
      players: mockSoloBundle.players.map((p) =>
        p.userId === 'mate' && delivered ? { ...p, submittedAt: '2026-08-30T12:00:00.000Z' } : p,
      ),
    };
    mockState.scores = [localScore('mate', 4, null)];
    await renderHole();
    await waitFor(() => expect(screen.getByTestId('score-rail-heading').props.children).toBe('Meg Selv'));
    expect(screen.queryByTestId('score-rail-skip-place', { includeHiddenElements: true }) !== null).toBe(kept);
  });

  it('lag-format: én rad per lag, og trykket havner i KAPTEINENS rad', async () => {
    mockState.bundle = mockTeamBundle;
    await renderHole();

    // Én rad per lag, ikke fire spillerrader. Setet er kapteinens.
    await waitFor(() => {
      expect(screen.getByTestId('flight-row-makker')).toBeTruthy();
    });
    expect(within(screen.getByTestId('flight-row-makker')).getByText('Lag 1 · Makker, Meg')).toBeTruthy();
    expect(screen.getByLabelText(/^Lag 1 · Makker, Meg \(ditt lag\)/)).toBeTruthy();
    expect(screen.getByText('Lag 2 · Rival, Rita')).toBeTruthy();
    expect(screen.queryByTestId('flight-row-me')).toBeNull();

    // Tildelingen er motorens tall: høysiden får 10 slag, altså ett på SI 1.
    // Laget som er på tur, har den øverst i skinna (#2385); lavsiden får
    // ingen, og raden sier «Scratch».
    expect(screen.getByTestId('score-rail-strokes')).toHaveTextContent('Får 1 slag · 10 på runden');
    expect(screen.getByTestId('flight-row-rival-a-note').props.children).toBe(`${strokesLine(0, true)} · venter`);

    // Jeg taster, men raden er kapteinens («makker» er lex-min av laget).
    await fireEvent.press(screen.getByTestId('rail-option-4'));
    expect(writeScore).toHaveBeenCalledWith({
      gameId: GAME_ID,
      userId: 'makker',
      holeNumber: 1,
      strokes: 4,
      enteredBy: 'me',
    });

    // #2000: greensome fanger ikke putter (`formatCapturesPutts`), så hverken
    // bryteren eller putte-valget skal finnes.
    expect(screen.queryByTestId('rail-putts-toggle')).toBeNull();
    expect(screen.queryByTestId('rail-putts')).toBeNull();
  });

  // #2688: alle har score på hullet, og «Neste hull» er veien videre.
  it('når alle har score, tar «Neste hull» deg til neste hull, og siste hull til levering', async () => {
    mockState.scores = [localScore('me', 4, null), localScore('mate', 5, null)];
    const first = await renderHole();
    await waitFor(() => {
      expect(screen.getByTestId('score-rail-all-scored')).toBeTruthy();
    });
    expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Neste hull');
    await fireEvent.press(screen.getByTestId('score-rail-next-hole'));
    expect(first.setParams).toHaveBeenCalledWith({ holeNumber: 2 });
    await screen.unmount();

    mockState.scores = [localScore('me', 4, null, 18), localScore('mate', 5, null, 18)];
    const last = await renderHole(18);
    await waitFor(() => {
      expect(screen.getByTestId('score-rail-all-scored')).toBeTruthy();
    });
    expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Lever scorekort');
    await fireEvent.press(screen.getByTestId('score-rail-next-hole'));
    expect(last.navigate).toHaveBeenCalledWith('Scorecard', { gameId: GAME_ID });
  });

  // #3174: har gruppa begynt på 10–17 og ikke på 1–9, er hull 1 neste. Leveringen står alltid på hull 18.
  describe('hull 18 etter hull 10', () => {
    const strokes = (holes: number[], who = ['me', 'mate']) => holes.flatMap((n) => who.map((id) => localScore(id, 4, null, n)));
    const upTo = (start: number, end: number) => Array.from({ length: end - start + 1 }, (_, i) => start + i);

    it.each([
      [10, 'Neste hull · 1'],
      [15, 'Neste hull · 1'],
      [5, 'Lever scorekort'],
      [1, 'Lever scorekort'],
    ])('start på hull %i: «%s», og leveringen står der', async (start, label) => {
      mockState.scores = strokes(upTo(start, 18));
      const nav = await renderHole(18);
      await waitFor(() => expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent(label));
      // Står leveringen i skinna, står den ikke i lista også.
      expect(screen.queryByTestId('hole-submit')).toBeNull();
      await fireEvent.press(screen.getByTestId(start < 10 ? 'score-rail-next-hole' : 'score-rail-deliver'));
      expect(nav.navigate).toHaveBeenCalledWith('Scorecard', { gameId: GAME_ID });
      if (start < 10) return;
      await fireEvent.press(screen.getByTestId('score-rail-next-hole'));
      expect(nav.setParams).toHaveBeenCalledWith({ holeNumber: 1 });
    });

    it('mens noen mangler tall på hull 18, står tallknappene alene i skinna og leveringen i lista', async () => {
      mockState.scores = [...strokes(upTo(10, 17)), ...strokes([18], ['me'])];
      await renderHole(18);
      await waitFor(() => expect(screen.getByTestId('rail-option-4')).toBeTruthy());
      expect(screen.queryByTestId('score-rail-deliver')).toBeNull();
      expect(screen.getByTestId('hole-submit')).toHaveTextContent('Lever scorekort');
    });

    // Rekkefølgen er gruppas egen, som i hullstripa.
    it.each<[string, 'shotgun' | 'first_tee', () => ReturnType<typeof roundFrom>, string]>([
      ['shotgun fra hull 5', 'shotgun', () => roundFrom(5).slice(0, 28), 'Neste hull · 1'],
      ['shotgun fra hull 5, alt er ført', 'shotgun', () => roundFrom(5), 'Lever scorekort'],
      ['shotgun fra hull 1', 'shotgun', () => roundFrom(1), 'Lever scorekort'],
      ['fra hull 10, tilbake etter hull 2', 'first_tee', () => roundFrom(10).slice(0, 22), 'Neste hull · 1'],
    ])('%s', async (_what, startType, scores, label) => {
      mockState.bundle = { ...mockSoloBundle, game: { ...mockSoloBundle.game, startType } };
      mockState.scores = scores();
      const nav = await renderHole(18);
      await waitFor(() => expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent(label));
      await fireEvent.press(screen.getByTestId('score-rail-next-hole'));
      if (label === 'Lever scorekort') expect(nav.navigate).toHaveBeenCalledWith('Scorecard', { gameId: GAME_ID });
      else expect(nav.setParams).toHaveBeenCalledWith({ holeNumber: 1 });
    });

    // Da bytter ikke knappene plass når det første tallet er ført.
    it.each<[string, 'shotgun' | 'first_tee', boolean]>([
      ['shotgun fra hull 18: «Neste hull · 1» står fra første visning', 'shotgun', true],
      ['en vanlig runde: bare leveringen står', 'first_tee', false],
    ])('ingenting er ført, %s', async (_what, startType, shown) => {
      mockState.bundle = { ...mockSoloBundle, game: { ...mockSoloBundle.game, gameMode: 'bingo_bango_bongo', startType } };
      mockState.scores = [];
      await renderHole(18);
      await waitFor(() => expect(screen.getByTestId('hole-submit')).toBeTruthy());
      expect(screen.queryByTestId('hole-next') !== null).toBe(shown);
    });

    it('et slag makkeren har på hull 1, gir levering', async () => {
      mockState.scores = [...strokes(upTo(10, 18)), ...strokes([1], ['mate'])];
      await renderHole(18);
      await waitFor(() => expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Lever scorekort'));
    });

    it('Bingo Bango Bongo har ingen skinne: «Neste hull · 1» står over leveringen', async () => {
      mockState.bundle = { ...mockSoloBundle, game: { ...GAME_BASE, gameMode: 'bingo_bango_bongo' } };
      mockState.scores = strokes(upTo(10, 18));
      const nav = await renderHole(18);
      await waitFor(() => expect(screen.getByTestId('hole-next')).toHaveTextContent('Neste hull · 1'));
      expect(screen.getByTestId('hole-submit')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('hole-next'));
      expect(nav.setParams).toHaveBeenCalledWith({ holeNumber: 1 });
    });
  });

  // #2746: tavla og kortet som alt ligger under hullet, er det samme du kommer
  // tilbake til. Ingen nye kopier oppå.
  // #3199: en gruppe som startet på hull 10, er ferdig på hull 9. Da leverer hull 9, som hull 18 ellers.
  describe('hull 9 etter hull 10', () => {
    it('alle hullene er ført: den store knappen leverer, og lista har ingen knapp', async () => {
      mockState.scores = roundFrom(10);
      const nav = await renderHole(9);
      await waitFor(() => expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Lever scorekort'));
      expect(screen.queryByTestId('hole-submit')).toBeNull();
      await fireEvent.press(screen.getByTestId('score-rail-next-hole'));
      expect(nav.navigate).toHaveBeenCalledWith('Scorecard', { gameId: GAME_ID });
    });

    it('makkeren mangler slaget på hull 9: tallknappene i skinna og leveringen i lista, som på hull 18', async () => {
      mockState.scores = roundFrom(10).filter((row) => row.userId !== 'mate' || row.holeNumber !== 9);
      await renderHole(9);
      await waitFor(() => expect(screen.getByTestId('rail-option-4')).toBeTruthy());
      expect(screen.getByTestId('hole-submit')).toHaveTextContent('Lever scorekort');
    });

    it.each<[string, () => ReturnType<typeof roundFrom>, number]>([
      ['et hull mangler slag', () => roundFrom(10).filter((row) => row.holeNumber !== 14), 9],
      ['gruppa startet på hull 1', () => roundFrom(1), 9],
      ['hull 8 i en runde fra hull 10', () => roundFrom(10), 8],
    ])('%s: «Neste hull» står', async (_what, scores, holeNumber) => {
      mockState.scores = scores();
      const nav = await renderHole(holeNumber);
      await waitFor(() => expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Neste hull'));
      await fireEvent.press(screen.getByTestId('score-rail-next-hole'));
      expect(nav.setParams).toHaveBeenCalledWith({ holeNumber: holeNumber + 1 });
    });
  });

  // #3174: er alle hullene ført i en shotgun, er leveringen neste, hvor enn gruppa startet.
  describe('siste hull i en shotgun', () => {
    const shotgun = (scores: ReturnType<typeof roundFrom>) => {
      mockState.bundle = { ...mockSoloBundle, game: { ...mockSoloBundle.game, startType: 'shotgun' } };
      mockState.scores = scores;
    };

    it.each<[string, number, number]>([
      ['hull 4 med start på 5', 5, 4],
      ['hull 17 med start på 18', 18, 17],
      ['hull 18 med start på 1', 1, 18],
    ])('%s: den store knappen leverer, og lista har ingen knapp', async (_what, start, last) => {
      shotgun(roundFrom(start));
      const nav = await renderHole(last);
      await waitFor(() => expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Lever scorekort'));
      expect(screen.queryByTestId('hole-submit')).toBeNull();
      await fireEvent.press(screen.getByTestId('score-rail-next-hole'));
      expect(nav.navigate).toHaveBeenCalledWith('Scorecard', { gameId: GAME_ID });
    });

    it('et slag på starthullet er rettet til slutt: hull 4 leverer fortsatt', async () => {
      shotgun(roundFrom(5).map((row) => (row.holeNumber === 5 ? { ...row, clientUpdatedAt: '2026-08-30T20:00:00.000Z' } : row)));
      await renderHole(4);
      await waitFor(() => expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Lever scorekort'));
    });

    it('et hull mangler slag: «Neste hull» står', async () => {
      shotgun(roundFrom(5).filter((row) => row.holeNumber !== 9));
      await renderHole(4);
      await waitFor(() => expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Neste hull'));
    });
  });

  // #3174: stripa følger rekkefølgen gruppa går i (`groupOrder`), ikke hullnumrene.
  describe('hullstripa: hull som mangler score', () => {
    const MISSING = /^Hull \d+ – mangler score$/;
    const missing = () => screen.queryAllByLabelText(MISSING).map((el) => el.props.accessibilityLabel.match(/\d+/)[0]);
    const played = (start: number, count: number, skip: number[] = []) => {
      const walked = roundFrom(start).slice(0, count * 2);
      return walked.filter((row) => !skip.includes(row.holeNumber));
    };
    const otherHalf = (label: string) => fireEvent.press(screen.getByLabelText(label));

    it('fra hull 10: hull 11 er hoppet over, og hull 1–9 gjenstår bare', async () => {
      mockState.scores = played(10, 4, [11]);
      await renderHole(14);
      await waitFor(() => expect(missing()).toEqual(['11']));
      await otherHalf('Vis hull 1–9');
      expect(missing()).toEqual([]);
    });

    it('fra hull 10, på hull 3: hullet som ble hoppet over på de siste ni, mangler', async () => {
      mockState.scores = played(10, 11, [14]);
      await renderHole(3);
      await waitFor(() => expect(screen.getByLabelText('Hull 2 – score ført')).toBeTruthy());
      expect(missing()).toEqual([]);
      await otherHalf('Vis hull 10–18');
      expect(missing()).toEqual(['14']);
    });

    it('ingenting er ført, og du står på hull 10: hull 1–9 mangler ikke', async () => {
      await renderHole(10);
      await otherHalf('Vis hull 1–9');
      expect(missing()).toEqual([]);
    });

    it.each([
      ['hull 2 er hoppet over', () => played(1, 11, [2]), 12, ['2']],
      ['ingenting er ført', () => [], 4, ['1', '2', '3']],
    ])('fra hull 1 er alt som før: %s', async (_what, scores, holeNumber, expected) => {
      mockState.scores = scores();
      await renderHole(holeNumber);
      if (holeNumber > 9) await otherHalf('Vis hull 1–9');
      await waitFor(() => expect(missing()).toEqual(expected));
    });
  });

  describe('skjermer som alt ligger under hullet (#2746)', () => {
    const stack = (under: string) =>
      stackNavigation([
        { name: 'Home' },
        { name: 'GameHome', params: { gameId: GAME_ID } },
        { name: under, params: { gameId: GAME_ID } },
        { name: 'Hole', params: { gameId: GAME_ID, holeNumber: 18 } },
      ]);

    it('pokalen går tilbake til tavla', async () => {
      const nav = stack('Leaderboard');
      await render(holeElement(18, { ...nav, setParams: jest.fn(), setOptions: jest.fn() }));
      await fireEvent.press(await screen.findByTestId('hole-leaderboard'));
      expect(nav.popTo).toHaveBeenCalledWith('Leaderboard', { gameId: GAME_ID });
      expect(nav.navigate).not.toHaveBeenCalled();
    });

    it('«Lever scorekort» går tilbake til kortet', async () => {
      mockState.scores = [localScore('me', 4, null, 18), localScore('mate', 5, null, 18)];
      const nav = stack('Scorecard');
      await render(holeElement(18, { ...nav, setParams: jest.fn(), setOptions: jest.fn() }));
      await fireEvent.press(await screen.findByTestId('score-rail-next-hole'));
      expect(nav.popTo).toHaveBeenCalledWith('Scorecard', { gameId: GAME_ID });
      expect(nav.navigate).not.toHaveBeenCalled();
    });
  });

  // Retting: raden gir skinna til den spilleren, «Angre» skriver eksplisitt
  // `null` (utelatt felt = behold, #939), og «Annet» setter et hvilket som
  // helst tall og går videre som et vanlig trykk.
  it('rad-trykk velger setet, «Angre» nullstiller og lar putterne stå, og «Annet» setter et tall', async () => {
    mockState.scores = [localScore('me', 6, 2)];
    await renderHole();

    // Jeg har score, så skinna står på makkeren.
    await waitFor(() => {
      expect(screen.getByTestId('score-rail-heading').props.children).toBe('Makker Makkersen');
    });
    expect(screen.getByTestId('flight-row-me-score').props.children).toBe(6);

    await fireEvent.press(screen.getByTestId('flight-row-me'));
    expect(screen.getByTestId('score-rail-heading').props.children).toBe('Meg Selv');

    await fireEvent.press(screen.getByTestId('rail-undo'));
    expect(writeScore).toHaveBeenCalledTimes(1);
    expect(writeScore).toHaveBeenCalledWith({
      gameId: GAME_ID,
      userId: 'me',
      holeNumber: 1,
      strokes: null,
      enteredBy: 'me',
    });
    // `putts` er UTELATT, ikke null: mergen i writeScore beholder de 2 puttene.
    expect((writeScore as jest.Mock).mock.calls[0][0]).not.toHaveProperty('putts');

    // Skinna blir stående på meg etter «Angre».
    await fireEvent.press(screen.getByTestId('rail-other'));
    await fireEvent.press(screen.getByTestId('specific-value-9'));
    expect(writeScore).toHaveBeenLastCalledWith({
      gameId: GAME_ID,
      userId: 'me',
      holeNumber: 1,
      strokes: 9,
      enteredBy: 'me',
    });
    expect(screen.queryByTestId('specific-value-sheet')).toBeNull();
  });

  // Et hull i et spill som ikke er aktivt har ingenting å taste: skinna står
  // ikke, og radene kan ikke velges (#2219-låsen).
  it('et låst hull har ingen skinne', async () => {
    mockState.bundle = {
      ...mockSoloBundle,
      game: { ...mockSoloBundle.game, status: 'finished' },
    };
    await renderHole();
    await waitFor(() => {
      expect(screen.getByTestId('hole-locked')).toBeTruthy();
    });
    expect(screen.queryByTestId('score-rail')).toBeNull();
    expect(screen.getByTestId('flight-row-mate')).toBeDisabled();
    // Sollys styrer bare visningen, så bryteren virker på et låst hull.
    await fireEvent.press(screen.getByRole('switch', { name: 'Sollys' }));
    expect(screen.getByRole('switch', { name: 'Sollys' })).toBeChecked();
  });

  // #1954 D3: uten skinne er det innholdet selv som står nederst. Med tre
  // knapper på Android skal det ende over navigasjonslinja, ikke bak den.
  it('et låst hull: innholdet ender over systemlinja', async () => {
    mockState.bundle = {
      ...mockSoloBundle,
      game: { ...mockSoloBundle.game, status: 'finished' },
    };
    setBottomInset(48);
    try {
      await renderHole();
      await waitFor(() => {
        expect(screen.getByTestId('hole-locked')).toBeTruthy();
      });
      expect(bottomPadding('hole-scroll')).toBe(8 + 48);
    } finally {
      setBottomInset(0);
    }
  });

  // #1954 Del B: nettsiden sender et ferdig spill og et levert kort til
  // spillsiden, så hullsiden der har ingen «Lever». Appen viser det låste hullet
  // med forklaringen, men uten knappen å levere med.
  it.each([
    ['ferdig spill', { status: 'finished' }, null],
    ['levert kort', { status: 'active' }, '2026-08-30T09:30:00.000Z'],
  ] as const)('%s: hull 18 er låst og har ingen «Lever scorekort»', async (_case, game, submittedAt) => {
    mockState.bundle = {
      ...mockSoloBundle,
      game: { ...mockSoloBundle.game, ...game },
      players: mockSoloBundle.players.map((p) => (p.userId === 'me' ? { ...p, submittedAt } : p)),
    };
    await renderHole(18);
    await waitFor(() => {
      expect(screen.getByTestId('hole-locked')).toBeTruthy();
    });
    expect(screen.queryByTestId('hole-submit')).toBeNull();
  });

  it('et åpent hull 18 har «Lever scorekort»', async () => {
    await renderHole(18);
    await waitFor(() => {
      expect(screen.getByTestId('hole-submit')).toBeTruthy();
    });
    expect(screen.queryByTestId('hole-locked')).toBeNull();
  });

  // #2752: delt cup-dag. Reglene er `segmentRound.test.ts` sine; her låses at
  // skjermen følger dem og aldri fører på et hull utenfor spillet.
  describe('delt cup-dag', () => {
    const sibling = (gameId: string, holeSegment: string, mySubmittedAt: string | null = null) => ({
      gameId,
      gameMode: 'best_ball',
      holeSegment,
      mySubmittedAt,
      myTeamNumber: null,
    });
    const halfBundle = (segment: NamedSegment, segmentSibling: unknown = null, sourceGameId: string | null = null) => ({
      ...mockSoloBundle,
      game: { ...mockSoloBundle.game, holeRange: rangeForSegment(segment), sourceGameId, tournamentId: 'cup-1' },
      segmentSibling,
    });
    const openOn = async (holeNumber: number) => {
      const nav = {
        ...stackNavigation([
          { name: 'Home' },
          { name: 'GameHome', params: { gameId: GAME_ID } },
          { name: 'Hole', params: { gameId: GAME_ID, holeNumber } },
        ]),
        setParams: jest.fn(),
        setOptions: jest.fn(),
      };
      await render(holeElement(holeNumber, nav));
      return nav;
    };
    const scoredHere = (hole: number) => [localScore('me', 4, null, hole), localScore('mate', 5, null, hole)];

    it('hull 9 på første halvdel: skinna går over til det andre spillet', async () => {
      mockState.bundle = halfBundle('front9', sibling('back9-game', 'back9'));
      mockState.scores = scoredHere(9);

      const nav = await openOn(9);

      await waitFor(() => expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Gå til hull 10'));
      expect(screen.queryByTestId('hole-submit')).toBeNull();

      await fireEvent.press(screen.getByTestId('score-rail-next-hole'));
      expect(nav.replace).toHaveBeenCalledWith(
        'Hole',
        expect.objectContaining({ gameId: 'back9-game', holeNumber: 10 }),
      );
      expect(nav.setParams).not.toHaveBeenCalled();
    });

    // #3174: gruppa gikk ut på hull 10, og slutter dagen på hull 9.
    describe('hull 9 når hull 10–18 er spilt først', () => {
      const back = [10, 11, 12, 13, 14, 15, 16, 17, 18];
      const on9 = async (filled: number[], scores = scoredHere(9)) => {
        mockState.back = filled;
        mockState.bundle = halfBundle('front9', sibling('back9-game', 'back9'));
        mockState.scores = scores;
        return openOn(9);
      };
      afterEach(() => {
        mockState.back = undefined;
      });

      it.each([
        ['skinna når alle har score', scoredHere(9), 'score-rail-next-hole'],
        ['lista mens noen mangler', [localScore('me', 4, null, 9)], 'hole-bridge'],
      ])('10–18 er ført: leveringen i det andre spillet, fra %s', async (_where, scores, button) => {
        const nav = await on9(back, scores);
        await waitFor(() => expect(screen.getByTestId(button)).toHaveTextContent('Lever scorekort'));
        await fireEvent.press(screen.getByTestId(button));
        expect(nav.navigate.mock.calls).toEqual([['Scorecard', { gameId: 'back9-game' }]]);
        expect(nav.replace).not.toHaveBeenCalled();
      });

      it('hullstripa: et tomt hull i den halvdelen mangler score', async () => {
        await on9(back.filter((hole) => hole !== 14));
        await waitFor(() => expect(screen.getByLabelText('Vis hull 10–18')).toBeTruthy());
        await fireEvent.press(screen.getByLabelText('Vis hull 10–18'));
        await waitFor(() => expect(screen.getByLabelText('Hull 14 – mangler score')).toBeTruthy());
      });

      it('hull 14 er tomt: dit', async () => {
        const nav = await on9(back.filter((hole) => hole !== 14));
        await waitFor(() => expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Gå til hull 14'));
        await fireEvent.press(screen.getByTestId('score-rail-next-hole'));
        expect(nav.replace).toHaveBeenCalledWith('Hole', expect.objectContaining({ gameId: 'back9-game', holeNumber: 14 }));
      });
    });

    // #3174: skinna viser knappen når alle har score. Da står den ikke i lista også.
    describe('hull 9: én knapp videre', () => {
      afterEach(() => {
        mockState.back = undefined;
      });

      it.each([
        ['fra hull 1', [], 'Gå til hull 10'],
        ['fra hull 10', [10, 11, 12, 13, 14, 15, 16, 17, 18], 'Lever scorekort'],
      ])('gruppa %s: i skinna når alle har score, i lista mens noen mangler', async (_start, back, label) => {
        mockState.back = back;
        mockState.bundle = halfBundle('front9', sibling('back9-game', 'back9'));
        mockState.scores = scoredHere(9);
        await openOn(9);
        await waitFor(() => expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent(label));
        expect(screen.queryByTestId('hole-bridge')).toBeNull();
        await screen.unmount();

        mockState.scores = [localScore('me', 4, null, 9)];
        await openOn(9);
        await waitFor(() => expect(screen.getByTestId('hole-bridge')).toHaveTextContent(label));
        expect(screen.queryByTestId('score-rail-next-hole')).toBeNull();
      });
    });

    it('hull 9 uten søsken: vanlig levering, som på nettet', async () => {
      mockState.bundle = halfBundle('front9');

      await openOn(9);

      await waitFor(() => expect(screen.getByTestId('hole-submit')).toBeTruthy());
      expect(screen.queryByTestId('hole-bridge')).toBeNull();
    });

    it('hull 18 på andre halvdel leverer hele runden', async () => {
      mockState.bundle = halfBundle('back9', sibling('front9-game', 'front9'));

      await openOn(18);

      await waitFor(() => expect(screen.getByTestId('hole-submit')).toBeTruthy());
    });

    // #3174: en gruppe som gikk ut på hull 10, har hull 1–9 igjen i det andre spillet.
    describe('start på hull 10', () => {
      const back = Array.from({ length: 9 }, (_, i) => scoredHere(10 + i)).flat();
      const on18 = async (front: number[], deliveredAt: string | null = null, hole = 18) => {
        mockState.front = front;
        mockState.bundle = halfBundle('back9', sibling('front9-game', 'front9', deliveredAt));
        mockState.scores = back;
        return openOn(hole);
      };
      afterEach(() => {
        mockState.front = [1, 2, 3, 4, 5, 6, 7, 8, 9];
      });

      it('hull 18 går til hull 1 i det andre spillet, med leveringen under', async () => {
        const nav = await on18([]);
        await waitFor(() => expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Neste hull · 1'));
        await fireEvent.press(screen.getByTestId('score-rail-deliver'));
        expect(nav.navigate).toHaveBeenCalledWith('Scorecard', { gameId: GAME_ID });
        await fireEvent.press(screen.getByTestId('score-rail-next-hole'));
        expect(nav.replace).toHaveBeenCalledWith('Hole', expect.objectContaining({ gameId: 'front9-game', holeNumber: 1 }));
      });

      // Ingen skal måtte finne fram til hull 18 for å levere.
      it('hull 12 når 10–18 er ført: samme to knapper som hull 18', async () => {
        const nav = await on18([], null, 12);
        await waitFor(() => expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Neste hull · 1'));
        await fireEvent.press(screen.getByTestId('score-rail-deliver'));
        expect(nav.navigate).toHaveBeenCalledWith('Scorecard', { gameId: GAME_ID });
        await fireEvent.press(screen.getByTestId('score-rail-next-hole'));
        expect(nav.replace).toHaveBeenCalledWith('Hole', expect.objectContaining({ gameId: 'front9-game', holeNumber: 1 }));
      });

      it('hull 12 når 1–9 er påbegynt: leveringen står', async () => {
        await on18([1, 2, 3], null, 12);
        await act(async () => { await Promise.resolve(); });
        expect(screen.getByTestId('hole-submit')).toHaveTextContent('Lever scorekort');
        expect(screen.getByTestId('score-rail-next-hole')).not.toHaveTextContent(/1$/);
      });

      it('slagene for 1–9 er ikke hentet: hull 18 leverer, som i en vanlig runde', async () => {
        const { seedGameScores } = require('../data/seedScores') as { seedGameScores: jest.Mock };
        seedGameScores.mockImplementation((id: string) => (id === 'front9-game' ? Promise.reject(new Error('uten nett')) : Promise.resolve(0)));
        await on18([]);
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
        expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Lever scorekort');
        seedGameScores.mockImplementation(async () => 0);
      });

      it.each<[string, number[], string | null]>([
        ['hull 1–9 er påbegynt', [1, 2, 3], null],
        ['hull 1–9 er ført', [1, 2, 3, 4, 5, 6, 7, 8, 9], null],
        ['hull 1–9 er levert', [], '2026-09-01T12:00:00.000Z'],
      ])('hull 18 leverer når %s', async (_what, front, deliveredAt) => {
        await on18(front, deliveredAt);
        await act(async () => { await Promise.resolve(); });
        expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Lever scorekort');
        expect(screen.queryByTestId('score-rail-deliver')).toBeNull();
      });
    });

    it('hull 10 har veien tilbake til hull 9, og «Neste hull» blir i spillet', async () => {
      mockState.bundle = halfBundle('back9', sibling('front9-game', 'front9'));
      mockState.scores = scoredHere(10);

      const nav = await openOn(10);

      await fireEvent.press(await screen.findByTestId('hole-boundary-link'));
      expect(nav.replace).toHaveBeenCalledWith(
        'Hole',
        expect.objectContaining({ gameId: 'front9-game', holeNumber: 9 }),
      );

      await fireEvent.press(screen.getByTestId('score-rail-next-hole'));
      expect(nav.setParams).toHaveBeenCalledWith({ holeNumber: 11 });
    });

    it('stripa viser halvdelen du står i, og brikken viser den andre', async () => {
      mockState.bundle = halfBundle('back9', sibling('front9-game', 'front9'));

      const nav = await openOn(12);

      await waitFor(() => expect(screen.getByTestId('hole-strip-12')).toBeTruthy());
      expect(screen.queryByTestId('hole-strip-9')).toBeNull();
      await fireEvent.press(screen.getByTestId('hole-strip-other-half'));
      await fireEvent.press(screen.getByTestId('hole-strip-9'));
      expect(nav.replace).toHaveBeenCalledWith(
        'Hole',
        expect.objectContaining({ gameId: 'front9-game', holeNumber: 9 }),
      );
    });

    it('lagringsarket (#2348) viser bare spillets egne hull, ikke søsterhalvdelens', async () => {
      mockState.bundle = halfBundle('back9', sibling('front9-game', 'front9'));
      mockState.scores = scoredHere(10);

      await openOn(11);

      await waitFor(() => expect(screen.getByTestId('sync-chip')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('sync-chip'));
      expect(screen.getByTestId('sync-cell-10-sent')).toBeTruthy();
      expect(screen.getByTestId('sync-cell-18-empty')).toBeTruthy();
      // Hull 1–9 føres i søsterspillet; arket kjenner ikke køen der og viser dem ikke.
      expect(screen.queryByTestId('sync-cell-1-empty')).toBeNull();
      expect(screen.queryByTestId('sync-cell-9-empty')).toBeNull();
    });

    it('et hull utenfor spillet sender til spillets første hull, uten føring imens', async () => {
      mockState.bundle = halfBundle('back9');

      const nav = await openOn(3);

      await waitFor(() => expect(nav.setParams).toHaveBeenCalledWith({ holeNumber: 10 }));
      expect(screen.queryByTestId('hole-screen')).toBeNull();
    });

    it('en avledet kamp har ingen føring, og går tilbake til spillets side', async () => {
      mockState.bundle = halfBundle('back9', null, 'host-game');

      const nav = await openOn(10);

      await waitFor(() => expect(nav.popTo).toHaveBeenCalledWith('GameHome', { gameId: GAME_ID }));
      expect(screen.queryByTestId('hole-screen')).toBeNull();
    });

    it('et vanlig spill merker ingenting av dette', async () => {
      const nav = await openOn(12);

      await waitFor(() => expect(screen.getByTestId('hole-strip-12')).toBeTruthy());
      expect(screen.queryByTestId('hole-bridge')).toBeNull();
      expect(screen.queryByTestId('hole-boundary-link')).toBeNull();
      expect(nav.setParams).not.toHaveBeenCalled();
      expect(nav.replace).not.toHaveBeenCalled();
    });
  });

  // «Neste» bytter bare parameteren. Skinnas valg hører til ett hull: en rad
  // du valgte på hull 1, skal ikke stå valgt på hull 2.
  it('et nytt hull starter skinna på meg igjen', async () => {
    const navigation = { setParams: jest.fn(), navigate: jest.fn(), setOptions: jest.fn() };
    const { rerender } = await render(holeElement(1, navigation));
    await waitFor(() => {
      expect(screen.getByTestId('flight-row-mate')).toBeTruthy();
    });
    await fireEvent.press(screen.getByTestId('flight-row-mate'));
    expect(screen.getByTestId('score-rail-heading').props.children).toBe('Makker Makkersen');

    await rerender(holeElement(2, navigation));
    expect(screen.getByTestId('score-rail-heading').props.children).toBe('Meg Selv');
  });

  // #2252 del 2: sollys. Med telefonen i mørk modus blir hullsiden hvit og svart
  // når bryteren er på, valget ligger på telefonen, og det står gjennom
  // hullbytte. Skjermroten, headeren og hullnummeret viser det.
  // Stor skrift: radene, skinna og pillene har faste mål fra designet. Hver
  // tekst på hullsiden har et tak, så ingenting flyter ut av boksen sin, og
  // skinna kan ikke vokse over flighten.
  it('setter et tak på tekstskaleringen i hver tekst på hullsiden', async () => {
    mockState.bundle = mockSoloBundle;
    await renderHole();
    await waitFor(() => {
      expect(screen.getByTestId('rail-dock')).toBeTruthy();
    });

    const uncapped = screen
      .getAllByText(/./, { includeHiddenElements: true })
      .filter((node) => {
        const cap = node.props.maxFontSizeMultiplier;
        return !(typeof cap === 'number' && cap >= 1 && cap <= HOLE_TEXT_CAP);
      })
      .map((node) => node.props.testID ?? String(node.props.children));
    expect(uncapped).toEqual([]);
  });

  it('sollys gjør hullsiden hvit i mørk modus, huskes og står gjennom hullbytte', async () => {
    mockScheme.value = 'dark';
    const navigation = { setParams: jest.fn(), navigate: jest.fn(), setOptions: jest.fn() };
    const { rerender, unmount } = await render(holeElement(1, navigation));
    await waitFor(() => {
      expect(screen.getByTestId('hole-hero')).toBeTruthy();
    });
    expect(screen.getByTestId('hole-screen')).toHaveStyle({ backgroundColor: '#14201A' });

    const toggle = screen.getByRole('switch', { name: 'Sollys' });
    expect(toggle).not.toBeChecked();
    await fireEvent.press(toggle);
    expect(screen.getByRole('switch', { name: 'Sollys' })).toBeChecked();
    expect(screen.getByTestId('hole-screen')).toHaveStyle({ backgroundColor: '#FFFFFF' });
    expect(screen.getByTestId('hole-hero-number')).toHaveStyle({ fontSize: 132 });
    // Hull-sollys (#2385): knappene er 84 med kant på 3, og før noen score står
    // er par fylt svart. Raden på tur er en svart flate, og det er ingen stripe.
    expect(screen.getByTestId('rail-option-5')).toHaveStyle({ minHeight: 84, borderWidth: 3 });
    expect(screen.getByTestId('rail-option-4')).toHaveStyle({ backgroundColor: '#000000' });
    expect(screen.getByTestId('flight-row-me')).toHaveStyle({ backgroundColor: '#000000' });
    expect(screen.queryByTestId('hole-strip')).toBeNull();
    // Mørk tekst i statuslinja mens hullsiden står øverst, men ikke når tavla
    // eller scorekortet er lagt oppå den.
    expect(screen.getByTestId('status-bar-dark')).toBeTruthy();
    mockFocus.value = false;
    await rerender(holeElement(1, navigation));
    expect(screen.queryByTestId('status-bar-dark')).toBeNull();
    mockFocus.value = true;
    await rerender(holeElement(1, navigation));
    expect(screen.getByTestId('status-bar-dark')).toBeTruthy();
    // Toppen er den delte raden, og den er hvit i sollys også.
    expect(screen.getByTestId('kicker-top-bar')).toHaveStyle({ backgroundColor: '#FFFFFF' });
    await waitFor(async () => {
      expect(await AsyncStorage.getItem('torny-sunlight')).toBe('1');
    });

    // «Neste» bytter bare parameteren: sollys står.
    await rerender(holeElement(2, navigation));
    expect(screen.getByTestId('hole-screen')).toHaveStyle({ backgroundColor: '#FFFFFF' });

    // Appen startet på nytt: valget leses fra telefonen, og siden er hvit fra
    // første bilde, også mens spillet lastes.
    await unmount();
    await act(async () => {
      await loadSunlight();
    });
    mockState.bundle = null;
    await render(holeElement(1, navigation));
    expect(screen.getByTestId('hole-loading')).toHaveStyle({ backgroundColor: '#FFFFFF' });
    mockState.bundle = mockSoloBundle;

    // Av igjen: hullsiden og headeren følger telefonen, og nøkkelen er borte.
    await act(async () => setSunlight(false));
    expect(screen.getByTestId('hole-loading')).toHaveStyle({ backgroundColor: '#14201A' });
    expect(screen.getByTestId('kicker-top-bar')).toHaveStyle({ backgroundColor: '#14201A' });
    await waitFor(async () => {
      expect(await AsyncStorage.getItem('torny-sunlight')).toBeNull();
    });
  });

  // #2385 (eierens svar): sollys har ingen hullstripe. Man bytter hull ved å
  // sveipe på hullnummeret (VoiceOver: handlingene), og når alle i flighten
  // har fått score, går siden selv til neste hull.
  it('sollys: VoiceOver-handlingene bytter hull, og bare de som finnes tilbys', async () => {
    await act(async () => setSunlight(true));
    const navigation = await renderHole(2);
    await waitFor(() => {
      expect(screen.getByTestId('hole-hero-swipe')).toBeTruthy();
    });
    const hero = screen.getByTestId('hole-hero-swipe');
    expect(hero.props.accessibilityLabel).toMatch(/^Hull 2 av 18, par \d, indeks \d+$/);

    // RNTL sin `fireEvent` regner en flate med PanResponder som avslått for
    // alle hendelser (den svarer nei på berøringsstart), så handlingen kalles
    // direkte, slik VoiceOver gjør.
    const a11yAction = (actionName: string) =>
      act(async () => hero.props.onAccessibilityAction({ nativeEvent: { actionName } }));
    await a11yAction('nextHole');
    expect(navigation.setParams).toHaveBeenLastCalledWith({ holeNumber: 3 });
    await a11yAction('previousHole');
    expect(navigation.setParams).toHaveBeenLastCalledWith({ holeNumber: 1 });

    // På hull 1 finnes ikke «Forrige hull».
    await render(holeElement(1, navigation));
    const names = screen
      .getByTestId('hole-hero-swipe')
      .props.accessibilityActions.map((action: { name: string }) => action.name);
    expect(names).toEqual(['nextHole']);
  });

  // #2929: siden sier fra i 2 sekunder før den går videre, og kan stoppes.
  async function lastScoreInSunlight(holeNumber = 2, whole?: ReturnType<typeof roundFrom>) {
    await act(async () => setSunlight(true));
    mockState.scores = whole?.filter((row) => row.userId !== 'me' || row.holeNumber !== holeNumber) ?? [
      localScore('mate', 4, null, holeNumber),
    ];
    const navigation = await renderHole(holeNumber);
    await waitFor(() => {
      expect(screen.getByTestId('rail-option-4')).toBeTruthy();
    });
    mockState.scores = whole ?? [
      localScore('mate', 4, null, holeNumber),
      localScore('me', 4, null, holeNumber),
    ];
    await fireEvent.press(screen.getByTestId('rail-option-4'));
    return navigation;
  }
  const wait = (ms: number) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));

  it('sollys: siste score i flighten viser «Går til hull 3 …» og går videre etter 2 sekunder', async () => {
    const navigation = await lastScoreInSunlight();
    await waitFor(() => {
      expect(screen.getByTestId('score-rail-countdown-text')).toHaveTextContent('Går til hull 3 …');
    });
    expect(screen.getByTestId('score-rail-stay')).toBeTruthy();
    expect(navigation.setParams).not.toHaveBeenCalled();
    await waitFor(
      () => {
        expect(navigation.setParams).toHaveBeenCalledWith({ holeNumber: 3 });
      },
      { timeout: 3500 },
    );
  }, 10000);

  // #3174: på en delt cup-dag går siden bare videre til det hullet knappen sier.
  describe('sollys på hull 9 av en delt cup-dag', () => {
    const on9 = (back: number[], front?: ReturnType<typeof roundFrom>) => {
      mockState.back = back;
      mockState.bundle = {
        ...mockSoloBundle,
        game: { ...mockSoloBundle.game, holeRange: rangeForSegment('front9'), tournamentId: 'cup-1' },
        segmentSibling: { gameId: 'back9-game', gameMode: 'best_ball', holeSegment: 'back9', mySubmittedAt: null, myTeamNumber: null },
      };
      return lastScoreInSunlight(9, front);
    };
    afterEach(() => {
      mockState.back = undefined;
    });

    it('10–18 er ikke begynt: siden går til hull 10', async () => {
      const navigation = await on9([]);
      await waitFor(() => expect(screen.getByTestId('score-rail-countdown-text')).toHaveTextContent('Går til hull 10 …'));
      await waitFor(
        () => expect(navigation.replace).toHaveBeenCalledWith('Hole', expect.objectContaining({ gameId: 'back9-game', holeNumber: 10 })),
        { timeout: 3500 },
      );
    }, 10000);

    // #3199: hull 9 er det siste i sitt eget spill, men dagen fortsetter.
    it('1–9 er fulle og 10–18 er ikke begynt: siden går fortsatt til hull 10', async () => {
      await on9([], roundFrom(1).filter((row) => row.holeNumber < 10));
      await waitFor(() => expect(screen.getByTestId('score-rail-countdown-text')).toHaveTextContent('Går til hull 10 …'));
    }, 10000);

    it.each<[string, number[], string]>([
      ['10–18 er ført', [10, 11, 12, 13, 14, 15, 16, 17, 18], 'Lever scorekort'],
      ['hull 14 er tomt', [10, 11, 12, 13, 15, 16, 17, 18], 'Gå til hull 14'],
    ])('%s: siden blir stående, og knappen står', async (_what, back, label) => {
      const navigation = await on9(back);
      await waitFor(() => expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent(label));
      await wait(2300);
      expect(screen.queryByTestId('score-rail-countdown-text')).toBeNull();
      expect(navigation.replace).not.toHaveBeenCalled();
    }, 10000);
  });

  // #3199
  it('sollys: siste slag på hull 9 i en runde fra hull 10 gir levering, ikke et hopp til hull 10', async () => {
    const navigation = await lastScoreInSunlight(9, roundFrom(10));
    await waitFor(() => expect(screen.getByTestId('score-rail-all-scored')).toBeTruthy());
    await wait(2300);
    expect(screen.queryByTestId('score-rail-countdown-text')).toBeNull();
    expect(navigation.setParams).not.toHaveBeenCalled();
    expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Lever scorekort');
  }, 10000);

  it('sollys: siste slag på hull 4 i en shotgun fra hull 5 gir levering, ikke et hopp til hull 5', async () => {
    mockState.bundle = { ...mockSoloBundle, game: { ...mockSoloBundle.game, startType: 'shotgun' } };
    const navigation = await lastScoreInSunlight(4, roundFrom(5));
    await waitFor(() => expect(screen.getByTestId('score-rail-all-scored')).toBeTruthy());
    await wait(2300);
    expect(screen.queryByTestId('score-rail-countdown-text')).toBeNull();
    expect(navigation.setParams).not.toHaveBeenCalled();
    expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Lever scorekort');
  }, 10000);

  it('sollys: hull 9 i en full runde fra hull 1 går til hull 10', async () => {
    await lastScoreInSunlight(9, roundFrom(1));
    await waitFor(() => expect(screen.getByTestId('score-rail-countdown-text')).toHaveTextContent('Går til hull 10 …'));
  }, 10000);

  it('sollys: «Bli her» stopper hoppet, og «Neste hull» går videre etterpå', async () => {
    const navigation = await lastScoreInSunlight();
    await waitFor(() => {
      expect(screen.getByTestId('score-rail-stay')).toBeTruthy();
    });
    await fireEvent.press(screen.getByTestId('score-rail-stay'));
    expect(screen.queryByTestId('score-rail-countdown-text')).toBeNull();
    await wait(2800);
    expect(navigation.setParams).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('score-rail-next-hole'));
    expect(navigation.setParams).toHaveBeenCalledWith({ holeNumber: 3 });
  }, 10000);

  it('sollys: et trykk på et navn under varselet stopper hoppet, og rettingen lander på hull 2', async () => {
    const navigation = await lastScoreInSunlight();
    await waitFor(() => {
      expect(screen.getByTestId('score-rail-countdown-text')).toBeTruthy();
    });
    await fireEvent.press(screen.getByTestId('flight-row-mate'));
    expect(screen.queryByTestId('score-rail-countdown-text')).toBeNull();
    await wait(2800);
    expect(navigation.setParams).not.toHaveBeenCalled();

    (writeScore as jest.Mock).mockClear();
    await fireEvent.press(screen.getByTestId('rail-option-5'));
    expect(writeScore).toHaveBeenCalledWith({
      gameId: GAME_ID,
      userId: 'mate',
      holeNumber: 2,
      strokes: 5,
      enteredBy: 'me',
    });
    // Rettingen er ført, og skinna står uten aktivt sete igjen. Trykket på
    // navnet virket som «Bli her», så varselet kommer ikke tilbake og siden
    // hopper ikke etterpå (skisse A: «Et trykk på et navn virker som «Bli her»»).
    mockState.scores = [
      localScore('mate', 5, null, 2),
      localScore('me', 4, null, 2),
    ];
    await wait(2800);
    expect(screen.queryByTestId('score-rail-countdown-text')).toBeNull();
    expect(navigation.setParams).not.toHaveBeenCalled();
  }, 10000);

  it('sollys med putte-bryteren lagret på: skinna venter ikke på putter, og varselet starter', async () => {
    await AsyncStorage.setItem(`torny:putts:${GAME_ID}`, '1');
    const navigation = await lastScoreInSunlight();
    await waitFor(() => {
      expect(screen.getByTestId('score-rail-countdown-text')).toHaveTextContent('Går til hull 3 …');
    });
    await waitFor(
      () => {
        expect(navigation.setParams).toHaveBeenCalledWith({ holeNumber: 3 });
      },
      { timeout: 3500 },
    );
  }, 10000);

  // #3042 funn 1: putter er skjult. En bryter og putter lagret fra før gir
  // ingen putt-rad, verken i vanlig modus eller i sollys, og et slag sender
  // bare slaget: `putts` er utelatt, så mergen i `writeScore` beholder de 2
  // puttene i basen (#939).
  it('lagret putte-bryter og lagrede putter gir ingen putt-rad, i vanlig modus og i sollys, og et slag sender ikke putter', async () => {
    await AsyncStorage.setItem(`torny:putts:${GAME_ID}`, '1');
    mockState.scores = [localScore('mate', 4, 2, 2)];
    await renderHole(2);
    await waitFor(() => {
      expect(screen.getByTestId('rail-option-4')).toBeTruthy();
    });
    expect(screen.queryByTestId('rail-putts-toggle')).toBeNull();
    expect(screen.queryByTestId('rail-putts')).toBeNull();

    await act(async () => setSunlight(true));
    await waitFor(() => {
      expect(screen.getByTestId('rail-option-4')).toBeTruthy();
    });
    expect(screen.queryByTestId('rail-putts')).toBeNull();

    await fireEvent.press(screen.getByTestId('rail-option-4'));
    expect(writeScore).toHaveBeenCalledTimes(1);
    expect((writeScore as jest.Mock).mock.calls[0][0]).not.toHaveProperty('putts');
  }, 10000);

  it('et hull som ble ferdig i vanlig modus, hopper ikke når sollys slås på etterpå', async () => {
    mockState.scores = [localScore('mate', 4, null, 2)];
    const navigation = await renderHole(2);
    await waitFor(() => {
      expect(screen.getByTestId('rail-option-4')).toBeTruthy();
    });
    mockState.scores = [localScore('mate', 4, null, 2), localScore('me', 4, null, 2)];
    await fireEvent.press(screen.getByTestId('rail-option-4'));
    await act(async () => setSunlight(true));
    await wait(2800);
    expect(screen.queryByTestId('score-rail-countdown-text')).toBeNull();
    expect(navigation.setParams).not.toHaveBeenCalled();
  }, 10000);

  it('sollys med skjermleser på: siden hopper ikke, og «Neste hull» står', async () => {
    // Spionen på RN sin egen jest-mock: `mockRestore` ville tømt den for
    // implementasjon og knekt alle testene etter, så svaret settes tilbake.
    const reader = AccessibilityInfo.isScreenReaderEnabled as jest.Mock;
    reader.mockResolvedValue(true);
    try {
      const navigation = await lastScoreInSunlight();
      await waitFor(() => {
        expect(screen.getByTestId('score-rail-next-hole')).toBeTruthy();
      });
      await wait(2800);
      expect(screen.queryByTestId('score-rail-countdown-text')).toBeNull();
      expect(navigation.setParams).not.toHaveBeenCalled();
    } finally {
      reader.mockResolvedValue(false);
    }
  }, 10000);

  it('uten sollys: ingen varsel og ingen hopp etter siste score', async () => {
    mockState.scores = [localScore('mate', 4, null, 2)];
    const navigation = await renderHole(2);
    await waitFor(() => {
      expect(screen.getByTestId('rail-option-4')).toBeTruthy();
    });
    mockState.scores = [localScore('mate', 4, null, 2), localScore('me', 4, null, 2)];
    await fireEvent.press(screen.getByTestId('rail-option-4'));
    await wait(2800);
    expect(screen.queryByTestId('score-rail-countdown-text')).toBeNull();
    expect(navigation.setParams).not.toHaveBeenCalled();
  }, 10000);

  it('sollys: et hull som alt er ferdig når det åpnes, blir stående', async () => {
    await act(async () => setSunlight(true));
    // Som på telefonen: scorene kommer fra SQLite etter spillet.
    const { listScoresForGame } = jest.requireMock('../data/db') as { listScoresForGame: jest.Mock };
    listScoresForGame.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(mockState.scores), 30)),
    );
    try {
      mockState.scores = [localScore('mate', 4, null, 2), localScore('me', 4, null, 2)];
      const navigation = await renderHole(2);
      await waitFor(() => {
        expect(screen.getByTestId('flight-row-me-score')).toHaveTextContent('4');
      });
      // Lenger enn varselet og hoppet (2000 ms), ellers sjekker testen ingenting.
      await act(async () => new Promise((resolve) => setTimeout(resolve, 2800)));
      expect(screen.queryByTestId('score-rail-countdown-text')).toBeNull();
      expect(navigation.setParams).not.toHaveBeenCalled();
    } finally {
      listScoresForGame.mockImplementation(async () => mockState.scores);
    }
  });

  it('sollys: siste score på hull 18 blir stående, for det finnes ikke noe neste hull', async () => {
    await act(async () => setSunlight(true));
    mockState.scores = [localScore('mate', 4, null, 18)];
    const navigation = await renderHole(18);
    await waitFor(() => {
      expect(screen.getByTestId('rail-option-4')).toBeTruthy();
    });
    mockState.scores = [localScore('mate', 4, null, 18), localScore('me', 4, null, 18)];
    await fireEvent.press(screen.getByTestId('rail-option-4'));
    // Lenger enn varselet og hoppet (2000 ms), ellers sjekker testen ingenting.
    await act(async () => new Promise((resolve) => setTimeout(resolve, 2800)));
    expect(screen.queryByTestId('score-rail-countdown-text')).toBeNull();
    expect(navigation.setParams).not.toHaveBeenCalled();
  }, 10000);

  // #2735 (eierens svar, snur #2635): mens slagene føres, viser hullsiden bare
  // brutto, også i stableford. Ingen poeng på knappene, radene eller «Stryk».
  it('stableford viser ingen poeng på knappene, radene eller «Stryk»', async () => {
    mockState.bundle = {
      ...mockSoloBundle,
      game: { ...GAME_BASE, gameMode: 'stableford' },
    };
    mockState.scores = [localScore('mate', 5, null)];
    await renderHole();

    await waitFor(() => {
      expect(screen.getByTestId('rail-option-4-detail').props.children).toBe('Par');
    });
    expect(screen.getByLabelText('Sett 4 slag for Meg Selv: Par')).toBeTruthy();
    // Slagene er tildelingen og står; poengene er borte.
    expect(screen.getByTestId('flight-row-mate-note').props.children).toBe(`${strokesLine(1, false)} · 9 på runden`);
    await fireEvent.press(screen.getByTestId('rail-other'));
    expect(screen.getByTestId('specific-value-strike')).toHaveTextContent('Stryk');
  });

  // «Scratch» står bare for den som ikke får slag på noe hull i runden. Makker
  // med banehandicap 1 får slaget på SI 1 og ingen på hull 2: ingen linje der.
  it('viser «Scratch» bare for en spiller uten slag på runden', async () => {
    mockState.bundle = {
      ...mockSoloBundle,
      players: [
        { ...PLAYER_BASE, userId: 'me', name: 'Meg Selv', courseHandicap: 18 },
        { ...PLAYER_BASE, userId: 'mate', name: 'Makker Makkersen', courseHandicap: 1 },
        { ...PLAYER_BASE, userId: 'zero', name: 'Null Nilsen', courseHandicap: 0 },
      ],
    };
    await renderHole(2);

    await waitFor(() => {
      expect(screen.getByTestId('flight-row-zero-note').props.children).toBe('Scratch · venter');
    });
    expect(screen.getByTestId('flight-row-mate-note').props.children).toBe('1 slag på runden · venter');
  });

  // #3042 K17: summen står i raden og i skinna, med og uten slag på hullet, og
  // blir stående når scoren er ført. Makker har 9 slag: hull 1–9.
  it.each([
    [1, 'Får 1 slag · 9 på runden', 'får 1 slag på hullet, 9 slag på runden'],
    [12, '9 slag på runden', '9 slag på runden'],
  ])('hull %i: summen for runden i raden og skinna', async (holeNumber, strokes, spoken) => {
    mockState.scores = [localScore('mate', 5, null, holeNumber)];
    await renderHole(holeNumber);

    await waitFor(() => {
      expect(screen.getByTestId('flight-row-mate-note').props.children).toBe(strokes);
    });
    expect(screen.getByTestId('flight-row-mate').props.accessibilityLabel).toBe(
      'Makker Makkersen: 5 slag, 9 slag på runden',
    );

    // Et trykk på raden gir skinna til makker.
    await fireEvent.press(screen.getByTestId('flight-row-mate'));
    expect(screen.getByTestId('score-rail-strokes')).toHaveTextContent(strokes);
    expect(screen.getByTestId('score-rail-strokes').props.accessibilityLabel).toBe(spoken);
  });

  it('singel med forskjell: motstanderens rad viser forskjellen, ikke hele handicapet (#3042 K17)', async () => {
    mockState.bundle = {
      ...mockSoloBundle,
      game: {
        ...mockSoloBundle.game,
        gameMode: 'singles_matchplay',
        modeConfig: { kind: 'singles_matchplay', match_strokes: 'difference' },
      },
      players: mockSoloBundle.players.slice(0, 2).map((player, i) => ({
        ...player,
        teamNumber: i + 1,
        courseHandicap: player.userId === 'me' ? 12 : 24,
      })),
    };
    await renderHole();

    await waitFor(() => {
      expect(screen.getByTestId('flight-row-mate-note')).toHaveTextContent(/12 på runden|12 slag på runden/);
    });
    // Den laveste får ingen: skinna har ingen slaglinje.
    expect(screen.queryByTestId('score-rail-strokes')).toBeNull();
  });

  it('blind runde som pågår: hullsiden viser ingen sum (#3042 K17)', async () => {
    mockState.bundle = {
      ...mockSoloBundle,
      game: { ...mockSoloBundle.game, scoreVisibility: 'reveal' },
    };
    mockState.scores = [localScore('mate', 5, null)];
    await renderHole();

    await waitFor(() => {
      expect(screen.getByTestId('flight-row-mate-note').props.children).toBe(strokesLine(1, false));
    });
    expect(screen.getByTestId('score-rail-strokes')).not.toHaveTextContent(/på runden/);
  });

  // Bingo Bango Bongo er formatet uten skinne (`formatUsesScoreRail`): kortene
  // står som før, og tapp på et tomt kort fører par.
  it('bingo bango bongo beholder kortene', async () => {
    mockState.bundle = {
      ...mockSoloBundle,
      game: { ...GAME_BASE, gameMode: 'bingo_bango_bongo' },
    };
    await renderHole();

    await waitFor(() => {
      expect(screen.getByTestId('player-card-me')).toBeTruthy();
    });
    expect(screen.queryByTestId('score-rail')).toBeNull();
    expect(screen.queryByTestId('flight-list')).toBeNull();

    await fireEvent.press(screen.getByTestId('player-card-me'));
    expect(writeScore).toHaveBeenCalledWith({
      gameId: GAME_ID,
      userId: 'me',
      holeNumber: 1,
      strokes: 4,
      enteredBy: 'me',
    });
  });

  // Revisjonen 20.11 (p18): «+» sendte et ferdig tall regnet fra skjermens
  // tilstand, som henger etter til neste lesing. To raske trykk sendte begge 5.
  // Nå sender hvert trykk et steg som writeScore regner ut fra den lagrede raden.
  it('bingo bango bongo: to raske trykk på pluss gir to slag', async () => {
    mockState.bundle = {
      ...mockSoloBundle,
      game: { ...GAME_BASE, gameMode: 'bingo_bango_bongo' },
    };
    await renderHole();
    await waitFor(() => expect(screen.getByTestId('player-me-plus')).toBeTruthy());
    (writeScore as jest.Mock).mockClear();

    await fireEvent.press(screen.getByTestId('player-me-plus'));
    await fireEvent.press(screen.getByTestId('player-me-plus'));

    expect(writeScore).toHaveBeenCalledTimes(2);
    const calls = (writeScore as jest.Mock).mock.calls.map(
      (c) => c[0] as { strokes?: number | null; strokesFrom?: (n: number | null) => number | null },
    );
    // Ingen av trykkene sender et ferdig tall …
    expect(calls.every((c) => c.strokes === undefined)).toBe(true);
    // … og stegene, brukt etter hverandre på det lagrede tallet, gir to slag.
    const stored = 4;
    const after = calls.reduce<number | null>((n, c) => c.strokesFrom!(n), stored);
    expect(after).toBe(6);
  });

  it('sidekonkurransen (#2283): raden står bare på konkurransehullene, under hullhodet og over flighten', async () => {
    mockState.bundle = {
      ...mockSoloBundle,
      game: {
        ...mockSoloBundle.game,
        sideTournamentEnabled: true,
        sideCtpCount: 1,
        sideLdCount: 1,
        sideCtpHoles: [7],
        sideLdHoles: [9],
      },
    };
    const { fetchSideClaims } = require('../data/sideClaims') as { fetchSideClaims: jest.Mock };

    await renderHole(7);
    await waitFor(() => expect(screen.getByTestId('side-contest-closest_to_pin')).toBeTruthy());
    expect(screen.queryByTestId('side-contest-longest_drive')).toBeNull();
    expect(fetchSideClaims).toHaveBeenCalledWith(GAME_ID, 7);
    // Raden står i hullsidens rullefelt (rekkefølgen er målt i simulatoren).
    expect(within(screen.getByTestId('hole-scroll')).getByTestId('side-contests')).toBeTruthy();
    await screen.unmount();

    await renderHole(9);
    await waitFor(() => expect(screen.getByTestId('side-contest-longest_drive')).toBeTruthy());
    await screen.unmount();

    fetchSideClaims.mockClear();
    await renderHole(6);
    await waitFor(() => expect(screen.getByTestId('flight-count')).toBeTruthy());
    expect(screen.queryByTestId('side-contests')).toBeNull();
    expect(fetchSideClaims).not.toHaveBeenCalled();
  });

  it('kapteinen har slettet kontoen: hullet viser verdien hans, og «+» skriver til den nye eieren', async () => {
    mockState.bundle = mockWithdrawnCaptainBundle;
    mockState.scores = Array.from({ length: 9 }, (_, i) =>
      localScore('makker', i === 4 ? 6 : 5, null, i + 1),
    );
    await renderHole(5);

    // Hull 5 ble ført av kapteinen før slettingen. Raden er nå «me» sin.
    await waitFor(() => {
      expect(screen.getByTestId('flight-row-me-score').props.children).toBe(6);
    });

    await fireEvent.press(screen.getByTestId('flight-row-me'));
    await fireEvent.press(screen.getByTestId('rail-step-up'));

    await waitFor(() => {
      expect(writeScore).toHaveBeenCalledWith({
        gameId: GAME_ID,
        userId: 'me',
        holeNumber: 5,
        strokesFrom: expect.any(Function),
        enteredBy: 'me',
      });
    });
    // «me» har ingen egen rad på hullet ennå, så «+» regner fra tallet på
    // skjermen (6). Står det et tall på raden hans, gjelder det.
    const { strokesFrom } = (writeScore as jest.Mock).mock.calls[0][0];
    expect([strokesFrom(null), strokesFrom(7)]).toEqual([7, 8]);
    // Den trukne raden kan ikke skrives til, og skal ikke prøves.
    expect(
      (writeScore as jest.Mock).mock.calls.map(([args]) => args.userId),
    ).toEqual(['me']);
  });
  // #2580: velgeren står under flighten, lagkortets navnelinje følger
  // knappenes rekkefølge, og et trykk går til `writeTeeShot` (aldri
  // `writeScore`) og så ut med drainen.
  it('«Hvem sitt utslag»: velgeren står under flighten i navnerekkefølgen, og et trykk skriver lagets valg', async () => {
    mockState.bundle = mockTeeShotBundle;
    await renderHole(7);

    await waitFor(() => {
      expect(screen.getByTestId('tee-shot-picker')).toBeTruthy();
    });
    // Knappene og lagkortets navnelinje i navnerekkefølgen, ikke id-ens.
    expect(
      screen.getAllByTestId(/^tee-shot-(me|x-marte|z-jonas|a-per)$/).map((b) => b.props.testID),
    ).toEqual(['tee-shot-z-jonas', 'tee-shot-x-marte', 'tee-shot-me', 'tee-shot-a-per']);
    expect(within(screen.getByTestId('flight-row-a-per')).getByText('Lag 1 · Jonas, Marte, Meg, Per')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('tee-shot-a-per'));
    await waitFor(() => {
      expect(drainQueue).toHaveBeenCalledWith('utslag');
    });
    expect(writeTeeShot).toHaveBeenCalledWith({
      gameId: GAME_ID,
      teamNumber: 1,
      holeNumber: 7,
      teeShotBy: 'a-per',
      enteredBy: 'me',
    });
    expect(writeScore).not.toHaveBeenCalled();
  });

  it('valg som ikke ble lagret: varslene ruller med siden, så hullet og tallrekka kan nås, og knappen bytter hull', async () => {
    for (const [holeNumber, what] of [[7, 'Bingo til Nina'], [8, 'Nærmest pinnen'], [9, 'Lengste drive'], [10, 'GIR']] as const) {
      startChoiceSave({ gameId: GAME_ID, holeNumber, keys: ['x'], what }).failed('nett');
    }
    mockState.bundle = mockSoloBundle;
    const navigation = await renderHole(10);
    await waitFor(() => expect(screen.getByTestId('unsaved-choices')).toBeTruthy());

    // Tre varsler, og ikke ett om hullet på skjermen.
    const scroll = within(screen.getByTestId('hole-scroll'));
    expect(scroll.getAllByTestId(/^unsaved-hole-\d+$/).map((n) => n.props.testID)).toEqual([
      'unsaved-hole-7',
      'unsaved-hole-8',
      'unsaved-hole-9',
    ]);
    // Hullstripa og flighten ligger i samme rullefelt, under varslene.
    expect(scroll.getByTestId('hole-strip')).toBeTruthy();
    expect(scroll.getByTestId('flight-list')).toBeTruthy();
    // Teksten har samme tak som resten av hullsiden.
    expect(scroll.getByText('Hull 7: Bingo til Nina ble ikke lagret.').props.maxFontSizeMultiplier).toBe(HOLE_TEXT_CAP);

    await fireEvent.press(screen.getByTestId('unsaved-hole-7-open'));
    expect(navigation.setParams).toHaveBeenCalledWith({ holeNumber: 7 });
  });

  describe('Patsome (#2751)', () => {
    beforeEach(() => {
      mockState.bundle = mockPatsomeBundle;
    });

    it('hull 1–6: ett sete per spiller, og trykket havner i min egen rad', async () => {
      await renderHole(3);
      await waitFor(() => {
        expect(screen.getByTestId('flight-row-me')).toBeTruthy();
      });
      expect(screen.getByTestId('flight-row-makker')).toBeTruthy();
      expect(screen.getByText('4BBB · Hull 1–6')).toBeTruthy();
      expect(screen.getByTestId('score-rail-strokes')).toHaveTextContent('Får 1 slag');

      await fireEvent.press(screen.getByTestId('rail-option-4'));
      expect(writeScore).toHaveBeenCalledWith({
        gameId: GAME_ID,
        userId: 'me',
        holeNumber: 3,
        strokes: 4,
        enteredBy: 'me',
      });
    });

    it('hull 7–18: ett lagkort per lag, «+N» før noen har tastet, og trykket havner hos kapteinen', async () => {
      await renderHole(8);
      await waitFor(() => {
        expect(screen.getByTestId('flight-row-makker')).toBeTruthy();
      });
      expect(screen.queryByTestId('flight-row-me')).toBeNull();
      expect(screen.getByText('Greensome · Hull 7–12')).toBeTruthy();
      expect(screen.getByTestId('score-rail-strokes')).toHaveTextContent('Får 1 slag');

      await fireEvent.press(screen.getByTestId('rail-option-5'));
      expect(writeScore).toHaveBeenCalledWith({
        gameId: GAME_ID,
        userId: 'makker',
        holeNumber: 8,
        strokes: 5,
        enteredBy: 'me',
      });
    });

    it('hull 18 sier «Lever scorekort»: hver spiller leverer sitt eget kort', async () => {
      mockState.scores = [localScore('makker', 4, null, 18), localScore('rival-a', 5, null, 18)];
      await renderHole(18);
      await waitFor(() => {
        expect(screen.getByTestId('score-rail-all-scored')).toBeTruthy();
      });
      expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Lever scorekort');
    });

    it('en levert makker låser de delte hullene, men ikke mine egne', async () => {
      mockState.bundle = {
        ...mockPatsomeBundle,
        players: mockPatsomeBundle.players.map((p) =>
          p.userId === 'makker' ? { ...p, submittedAt: '2026-08-30T12:00:00.000Z' } : p,
        ),
      };
      const navigation = { setParams: jest.fn(), navigate: jest.fn(), setOptions: jest.fn() };
      const { rerender } = await render(holeElement(8, navigation));
      await waitFor(() => {
        expect(screen.getByTestId('hole-locked')).toBeTruthy();
      });

      await rerender(holeElement(3, navigation));
      await waitFor(() => {
        expect(screen.queryByTestId('hole-locked')).toBeNull();
      });
    });

    // #3174: slagene er låst, men kortet er mitt eget, så veien videre er åpen.
    it.each([
      ['bare makkeren har levert', ['makker'], true],
      ['jeg har levert selv', ['makker', 'me'], false],
    ])('hull 18, %s: slagene er låst, og «Lever scorekort» følger mitt eget kort', async (_what, delivered, canDeliver) => {
      mockState.bundle = {
        ...mockPatsomeBundle,
        players: mockPatsomeBundle.players.map((p) =>
          delivered.includes(p.userId) ? { ...p, submittedAt: '2026-08-30T12:00:00.000Z' } : p,
        ),
      };
      await renderHole(18);
      await waitFor(() => {
        expect(screen.getByTestId('hole-locked')).toBeTruthy();
      });
      expect(screen.queryByTestId('score-rail')).toBeNull();
      expect(screen.queryByTestId('hole-submit') !== null).toBe(canDeliver);
    });

    // Lagkortet er de aktives. En trukket spiller har ikke noe lagkort, og lagets
    // levering ber derfor ikke den spilleren om å levere sitt eget (#3174).
    it('jeg er trukket, og makkeren har levert: ingen beskjed om å levere mitt eget kort', async () => {
      mockState.bundle = {
        ...mockPatsomeBundle,
        players: mockPatsomeBundle.players.map((p) =>
          p.userId === 'makker'
            ? { ...p, submittedAt: '2026-08-30T12:00:00.000Z' }
            : p.userId === 'me'
              ? { ...p, withdrawnAt: '2026-08-30T10:00:00.000Z' }
              : p,
        ),
      };
      await renderHole(14);
      expect(await screen.findByTestId('hole-screen')).toBeTruthy();
      expect(screen.queryByText(/Du må fortsatt levere ditt eget kort/)).toBeNull();
    });

    // Hull 7–18 ble levert av makkeren, også de tomme. Bare hull 1–6 er mine å føre.
    it.each([
      ['alle hullene mine er ført', [1, 2, 3, 4, 5, 6], 'hole-submit', 'hole-next'],
      ['hull 6 står åpent', [1, 2, 3, 4, 5], 'hole-next', 'hole-submit'],
    ])('et låst, tomt hull 14, og %s: teksten sier hva som gjenstår, og veien videre er åpen', async (_what, filled, shown, hidden) => {
      mockState.bundle = {
        ...mockPatsomeBundle,
        players: mockPatsomeBundle.players.map((p) =>
          p.userId === 'makker' ? { ...p, submittedAt: '2026-08-30T12:00:00.000Z' } : p,
        ),
      };
      mockState.scores = filled.map((n) => localScore('me', 4, null, n));
      await renderHole(14);
      await waitFor(() => {
        expect(screen.getByTestId(shown)).toBeTruthy();
      });
      expect(screen.queryByTestId(hidden)).toBeNull();
      expect(screen.getByTestId('hole-locked')).toHaveTextContent(
        'Laget har levert, så slagene er låst. Du må fortsatt levere ditt eget kort.',
      );
    });

    // #3174: et hull makkerens levering har låst, er ikke igjen for meg.
    it('fra hull 10, og bare et låst hull 8 er tomt: hull 18 leverer', async () => {
      mockState.bundle = {
        ...mockPatsomeBundle,
        players: mockPatsomeBundle.players.map((p) =>
          p.userId === 'makker' ? { ...p, submittedAt: '2026-08-30T12:00:00.000Z' } : p,
        ),
      };
      mockState.scores = roundFrom(10)
        .filter((row) => row.userId === 'me' && row.holeNumber !== 8)
        .map((row) => (row.holeNumber > 6 ? { ...row, userId: 'makker', id: `${GAME_ID}#makker#${row.holeNumber}` } : row));
      await renderHole(18);
      await waitFor(() => expect(screen.getByTestId('hole-submit')).toBeTruthy());
      expect(screen.queryByTestId('hole-next')).toBeNull();
    });

    it('velgeren står på hull 13, ikke på hull 12, og et trykk gjelder laget mitt', async () => {
      const navigation = { setParams: jest.fn(), navigate: jest.fn(), setOptions: jest.fn() };
      const { rerender } = await render(holeElement(12, navigation));
      await waitFor(() => {
        expect(screen.getByTestId('patsome-segment-banner')).toBeTruthy();
      });
      expect(screen.queryByTestId('tee-starter-picker')).toBeNull();

      await rerender(holeElement(13, navigation));
      await waitFor(() => {
        expect(screen.getByTestId('tee-starter-picker')).toBeTruthy();
      });
      expect(screen.getByText('Foursomes · Hull 13–18')).toBeTruthy();
      expect(screen.getByText('Hvem slår ut i foursomes for dere?')).toBeTruthy();
      // Bare laget mitt.
      expect(screen.getByTestId('tee-starter-me')).toBeTruthy();
      expect(screen.getByTestId('tee-starter-makker')).toBeTruthy();
      expect(screen.queryByTestId('tee-starter-rival-a')).toBeNull();

      mockState.teeStarters = [{ gameId: GAME_ID, teamNumber: 1, teeStarterId: 'makker', pending: true, attemptCount: 0 }];
      await fireEvent.press(screen.getByTestId('tee-starter-makker'));
      await waitFor(() => {
        expect(drainQueue).toHaveBeenCalledWith('utslagsvalg');
      });
      expect(writeTeeStarter).toHaveBeenCalledWith({ gameId: GAME_ID, teamNumber: 1, teeStarterId: 'makker' });

      // Hintet står med en gang, uten nett: odde hull til den valgte.
      await waitFor(() => {
        expect(screen.queryByTestId('tee-starter-picker')).toBeNull();
      });
      expect(screen.getByText(/Makker slår ut/)).toBeTruthy();
    });

    it('på et like hull slår makkeren ut, og bundelens valg går foran det lokale', async () => {
      mockState.bundle = {
        ...mockPatsomeBundle,
        game: {
          ...mockPatsomeBundle.game,
          patsomeTeeStarters: [{ teamNumber: 1, teeStarterUserId: 'me' }],
        },
      };
      mockState.teeStarters = [{ gameId: GAME_ID, teamNumber: 1, teeStarterId: 'makker', pending: false, attemptCount: 0 }];
      await renderHole(14);
      await waitFor(() => {
        expect(screen.getByText(/Makker slår ut/)).toBeTruthy();
      });
      expect(screen.queryByTestId('tee-starter-picker')).toBeNull();
    });

    it('får ikke telefonen lagret valget, sier velgeren fra, og hullet kan føres', async () => {
      (writeTeeStarter as jest.Mock).mockRejectedValueOnce(new Error('disk full'));
      const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      await renderHole(13);
      await waitFor(() => {
        expect(screen.getByTestId('tee-starter-picker')).toBeTruthy();
      });

      await fireEvent.press(screen.getByTestId('tee-starter-me'));

      expect(await screen.findByText('Noe gikk galt. Prøv igjen.')).toBeTruthy();
      expect(screen.getByTestId('tee-starter-picker')).toBeTruthy();
      expect(drainQueue).not.toHaveBeenCalledWith('utslagsvalg');
      await fireEvent.press(screen.getByTestId('rail-option-4'));
      expect(writeScore).toHaveBeenCalled();
      error.mockRestore();
    });
  });

  // Lagets levering gjelder begge, så det er ingenting igjen å levere.
  it('et format der laget leverer samlet: teksten om lagkortet, uten knapp', async () => {
    mockState.bundle = {
      ...mockTeamBundle,
      players: mockTeamBundle.players.map((p) => (p.userId === 'makker' ? { ...p, submittedAt: '2026-08-30T12:00:00.000Z' } : p)),
    };
    await renderHole(14);
    await waitFor(() => {
      expect(screen.getByTestId('hole-locked')).toHaveTextContent('Lagkortet er levert.', { exact: false });
    });
    expect(screen.queryByTestId('hole-submit')).toBeNull();
    expect(screen.queryByTestId('hole-next')).toBeNull();
  });

  it('et format der laget leverer samlet, sier «Lever lagets kort» på hull 18', async () => {
    mockState.bundle = mockTeamBundle;
    mockState.scores = [localScore('makker', 4, null, 18), localScore('rival-a', 5, null, 18)];
    await renderHole(18);
    await waitFor(() => {
      expect(screen.getByTestId('score-rail-all-scored')).toBeTruthy();
    });
    expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Lever lagets kort');
    expect(screen.queryByTestId('hole-submit')).toBeNull();
    await screen.unmount();

    mockState.scores = [localScore('makker', 4, null, 18)];
    await renderHole(18);
    await waitFor(() => expect(screen.getByTestId('hole-submit')).toHaveTextContent('Lever lagets kort'));
    expect(screen.queryByTestId('score-rail-next-hole')).toBeNull();
  });

  it('foursomes (#2751): velgeren står på hull 1, ikke på hull 2, og hintet følger valget', async () => {
    mockState.bundle = mockFoursomesBundle;
    const navigation = { setParams: jest.fn(), navigate: jest.fn(), setOptions: jest.fn() };
    const { rerender } = await render(holeElement(1, navigation));
    await waitFor(() => {
      expect(screen.getByTestId('tee-starter-picker')).toBeTruthy();
    });
    expect(screen.getByText('Hvem teer ut på hull 1 for dere?')).toBeTruthy();
    expect(screen.queryByTestId('patsome-segment-banner')).toBeNull();

    await rerender(holeElement(2, navigation));
    await waitFor(() => {
      expect(screen.queryByTestId('tee-starter-picker')).toBeNull();
    });

    mockState.bundle = {
      ...mockFoursomesBundle,
      game: { ...mockFoursomesBundle.game, foursomesSide1TeeStarterUserId: 'me' },
    };
    await rerender(holeElement(3, navigation));
    await waitFor(() => {
      expect(screen.getByText(/Meg slår ut/)).toBeTruthy();
    });
  });

  it('#3198: foursomes over siste ni spør på hull 10, og den valgte slår ut der (makkeren lagres på oddetallshullene)', async () => {
    const back = {
      ...mockFoursomesBundle,
      game: { ...mockFoursomesBundle.game, holeRange: { from: 10, to: 18 } },
    };
    mockState.bundle = back;
    const navigation = { setParams: jest.fn(), navigate: jest.fn(), setOptions: jest.fn() };
    const { rerender } = await render(holeElement(10, navigation));
    await waitFor(() => {
      expect(screen.getByText('Hvem teer ut på hull 10 for dere?')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('tee-starter-me'));
    await waitFor(() => {
      expect(writeTeeStarter).toHaveBeenLastCalledWith({ gameId: GAME_ID, teamNumber: 1, teeStarterId: 'makker' });
    });

    mockState.bundle = { ...back, game: { ...back.game, foursomesSide1TeeStarterUserId: 'makker' } };
    await rerender(holeElement(12, navigation));
    await waitFor(() => {
      expect(screen.getByText(/Meg slår ut/)).toBeTruthy();
    });
  });

  // Som webben: øker antallet utslag som er gitt opp i køen, uansett hvilken
  // drain som fant det, hentes spillet på nytt så leveringslåsen stemmer.
  it('«Hvem sitt utslag»: et utslag som blir gitt opp i køen, henter spillet på nytt', async () => {
    const { refreshGameBundle } = require('../data/gameBundle') as { refreshGameBundle: jest.Mock };
    const { listTeeShotQueue } = require('../data/db') as { listTeeShotQueue: jest.Mock };
    mockState.bundle = mockTeeShotBundle;
    await renderHole(7);
    await waitFor(() => {
      expect(screen.getByTestId('tee-shot-picker')).toBeTruthy();
    });
    await waitFor(() => {
      expect(listTeeShotQueue).toHaveBeenCalled();
    });
    await act(async () => {});
    const before = refreshGameBundle.mock.calls.length;

    mockState.teeShotQueue = [
      {
        id: `${GAME_ID}:1:7`,
        teeShotId: `${GAME_ID}:1:7`,
        attemptCount: 1,
        lastError: 'refused',
        createdAt: '2026-08-30T10:00:00.000Z',
        abandonedAt: '2026-08-30T10:05:00.000Z',
      },
    ];
    await waitFor(
      () => {
        expect(refreshGameBundle.mock.calls.length).toBeGreaterThan(before);
      },
      { timeout: 4000 },
    );
  });

  it('lagringsbrikka (#2348): raden står klar før første hull, uten brikke', async () => {
    await renderHole();
    await waitFor(() => {
      expect(screen.getByTestId('sync-chip-row')).toBeTruthy();
    });
    expect(screen.queryByTestId('sync-chip')).toBeNull();
  });

  it('lagringsbrikka (#2348): et tastet hull uten noe i køen er «Alt er lagret»', async () => {
    mockState.scores = [localScore('me', 4, null, 1)];
    await renderHole(2);
    await waitFor(() => {
      expect(screen.getByTestId('sync-chip-dot-saved')).toBeTruthy();
    });
    expect(screen.getByText('Alt er lagret')).toBeTruthy();
  });

  it('lagringsbrikka (#2348): ingen brikke før køen er lest, heller ikke «Alt er lagret»', async () => {
    const { listQueue } = require('../data/db') as { listQueue: jest.Mock };
    listQueue.mockImplementation(() => new Promise(() => undefined));
    mockState.scores = [localScore('me', 4, null, 1)];
    await renderHole(2);
    await waitFor(() => {
      expect(screen.getByTestId('sync-chip-row')).toBeTruthy();
    });
    expect(screen.queryByTestId('sync-chip')).toBeNull();
  });

  it('lagringsbrikka (#2348): et hullbytte mens slag venter, gir aldri «Alt er lagret»', async () => {
    const { listQueue } = require('../data/db') as { listQueue: jest.Mock };
    mockState.scores = [localScore('me', 4, null, 1), localScore('me', 4, null, 2)];
    mockState.queue = [1, 2].map((holeNumber) => ({
      id: `${GAME_ID}:me:${holeNumber}`,
      scoreId: `${GAME_ID}:me:${holeNumber}`,
      attemptCount: 1,
      lastError: 'TypeError: Network request failed',
      createdAt: '2026-08-30T10:00:00.000Z',
    }));
    const navigation = { setParams: jest.fn(), navigate: jest.fn(), setOptions: jest.fn() };
    const { rerender } = await render(holeElement(2, navigation));
    await waitFor(() => {
      expect(screen.getByTestId('sync-chip-dot-pending')).toBeTruthy();
    });
    // Neste lesing svarer aldri: brikka skal stå på det den sist visste.
    listQueue.mockImplementation(() => new Promise(() => undefined));
    await rerender(holeElement(3, navigation));
    expect(screen.queryByTestId('sync-chip-dot-saved')).toBeNull();
    expect(screen.getByTestId('sync-chip-dot-pending')).toBeTruthy();
    expect(screen.getByText('2 slag på telefonen')).toBeTruthy();
  });

  it('lagringsbrikka (#2348): slag som venter, gir gul brikke og ● i arket', async () => {
    const queued = (userId: string, holeNumber: number) => ({
      id: `${GAME_ID}:${userId}:${holeNumber}`,
      scoreId: `${GAME_ID}:${userId}:${holeNumber}`,
      attemptCount: 1,
      lastError: 'TypeError: Network request failed',
      createdAt: '2026-08-30T10:00:00.000Z',
    });
    mockState.scores = [localScore('me', 4, null, 1), localScore('mate', 5, null, 1), localScore('me', 4, null, 2)];
    mockState.queue = [queued('me', 2), queued('mate', 1)];
    await renderHole(2);

    await waitFor(() => {
      expect(screen.getByTestId('sync-chip-dot-pending')).toBeTruthy();
    });
    expect(screen.getByText('2 slag på telefonen')).toBeTruthy();
    expect(screen.queryByTestId('sync-sheet')).toBeNull();

    await fireEvent.press(screen.getByTestId('sync-chip'));
    expect(screen.getByTestId('sync-sheet')).toBeTruthy();
    expect(screen.getByTestId('sync-cell-1-pending')).toBeTruthy();
    expect(screen.getByTestId('sync-cell-3-empty')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Lagring' }).props.accessibilityState).toMatchObject({
      expanded: true,
    });

    await fireEvent.press(screen.getByText('Fortsett runden'));
    expect(screen.queryByTestId('sync-sheet')).toBeNull();
  });

  // #2928: et ført slag eller en ført putt gir et lett dunk (`landingTap` →
  // `impactAsync`, mocket i `__mocks__/expo-haptics.ts`). Nullstill, utslag og
  // et låst sete er stille, så dunket alltid betyr «ført».
  describe('vibrasjon når et slag føres (#2928)', () => {
    const { impactAsync } = require('expo-haptics') as { impactAsync: jest.Mock };
    const bbb = () => ({ ...mockSoloBundle, game: { ...GAME_BASE, gameMode: 'bingo_bango_bongo' } });

    it('et tall i skinna gir ett dunk', async () => {
      await renderHole();
      await waitFor(() => expect(screen.getByTestId('rail-option-4')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('rail-option-4'));
      expect(writeScore).toHaveBeenCalledTimes(1);
      expect(impactAsync).toHaveBeenCalledTimes(1);
    });

    it('−, + og et valg i «Annet»-arket gir ett dunk hver', async () => {
      mockState.scores = [localScore('me', 6, null)];
      await renderHole();
      await waitFor(() => expect(screen.getByTestId('flight-row-me')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('flight-row-me'));
      expect(impactAsync).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByTestId('rail-step-down'));
      expect(impactAsync).toHaveBeenCalledTimes(1);
      await fireEvent.press(screen.getByTestId('rail-step-up'));
      expect(impactAsync).toHaveBeenCalledTimes(2);
      await fireEvent.press(screen.getByTestId('rail-other'));
      expect(impactAsync).toHaveBeenCalledTimes(2);
      await fireEvent.press(screen.getByTestId('specific-value-9'));
      expect(impactAsync).toHaveBeenCalledTimes(3);
      expect(writeScore).toHaveBeenCalledTimes(3);
    });

    it('uten skinne: −, + og første føring på kortet gir ett dunk hver', async () => {
      mockState.bundle = bbb();
      await renderHole();
      await waitFor(() => expect(screen.getByTestId('player-card-me')).toBeTruthy());

      await fireEvent.press(screen.getByTestId('player-card-me'));
      expect(impactAsync).toHaveBeenCalledTimes(1);
      await fireEvent.press(screen.getByTestId('player-me-plus'));
      expect(impactAsync).toHaveBeenCalledTimes(2);
      await fireEvent.press(screen.getByTestId('player-me-minus'));
      expect(impactAsync).toHaveBeenCalledTimes(3);
      expect(writeScore).toHaveBeenCalledTimes(3);
    });

    it('nullstill på kortet er stille', async () => {
      mockState.bundle = bbb();
      mockState.scores = [localScore('me', 5, null)];
      await renderHole();
      await waitFor(() => expect(screen.getByTestId('player-me-undo')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('player-me-undo'));
      expect(writeScore).toHaveBeenCalledWith(expect.objectContaining({ userId: 'me', strokes: null }));
      expect(impactAsync).not.toHaveBeenCalled();
    });

    it('«Angre» og X i arket er stille', async () => {
      mockState.scores = [localScore('me', 6, null)];
      await renderHole();
      await waitFor(() => expect(screen.getByTestId('flight-row-me')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('flight-row-me'));

      await fireEvent.press(screen.getByTestId('rail-undo'));
      expect(writeScore).toHaveBeenCalledTimes(1);
      await fireEvent.press(screen.getByTestId('rail-other'));
      await fireEvent.press(screen.getByTestId('specific-value-clear'));
      expect(writeScore).toHaveBeenCalledTimes(2);
      expect((writeScore as jest.Mock).mock.calls.map((c) => c[0].strokes)).toEqual([null, null]);
      expect(impactAsync).not.toHaveBeenCalled();
    });

    it('et valg av utslag er stille', async () => {
      mockState.bundle = mockTeeShotBundle;
      await renderHole(7);
      await waitFor(() => expect(screen.getByTestId('tee-shot-a-per')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('tee-shot-a-per'));
      await waitFor(() => expect(writeTeeShot).toHaveBeenCalledTimes(1));
      expect(impactAsync).not.toHaveBeenCalled();
    });

    it('et låst sete er stille', async () => {
      mockState.bundle = {
        ...mockSoloBundle,
        players: [
          ...mockSoloBundle.players,
          { ...PLAYER_BASE, userId: 'done', name: 'Levert Larsen', courseHandicap: 5, submittedAt: '2026-08-30T09:30:00.000Z' },
        ],
      };
      await renderHole();
      await waitFor(() => expect(screen.getByTestId('flight-row-done')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('flight-row-done'));
      expect(screen.getByTestId('score-rail-heading').props.children).toBe('Meg Selv');
      expect(writeScore).not.toHaveBeenCalled();
      expect(impactAsync).not.toHaveBeenCalled();
    });

    it.each([
      ['kaster', () => { throw new Error('ingen native modul'); }],
      ['avviser', () => Promise.reject(new Error('ingen vibrator'))],
    ])('slaget føres likevel når impactAsync %s, og ingen feil vises', async (_kind, fail) => {
      impactAsync.mockImplementationOnce(fail);
      await renderHole();
      await waitFor(() => expect(screen.getByTestId('rail-option-4')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('rail-option-4'));
      expect(impactAsync).toHaveBeenCalledTimes(1);
      expect(writeScore).toHaveBeenCalledWith(expect.objectContaining({ userId: 'me', strokes: 4 }));
      await waitFor(() => expect(screen.getByTestId('score-rail-heading').props.children).toBe('Makker Makkersen'));
      expect(screen.queryByTestId('hole-save-error')).toBeNull();
    });
  });
});

// #3174: rundekortet på hullsiden. Tekstene er dekket i `roundMatches.test.ts`.
describe('hullsiden på et rundekort', () => {
  const single = (from: number, to: number) => roundMatch('singles_matchplay', from, to, ['me'], ['mate']);
  const show = async (matches: ReturnType<typeof roundMatch>[]) => {
    mockState.scores = [];
    mockState.bundle = {
      ...mockSoloBundle,
      game: { ...mockSoloBundle.game, isRoundCard: true, tournamentId: 'cup-1' },
      roundMatches: { cupName: 'Vårcupen', matches },
    };
    const navigation = await renderHole();
    await waitFor(() => expect(screen.getByTestId('flight-row-me')).toBeTruthy());
    return navigation;
  };

  it('en match står fast på siden', async () => {
    await show([single(1, 9)]);
    expect(screen.getByTestId('hole-match-singles_matchplay-1-9-mate')).toBeTruthy();
    expect(screen.queryByTestId('hole-matches-line')).toBeNull();
  });

  it('flere enn to matcher er én linje som åpner arket', async () => {
    await show([single(1, 9), single(1, 18), single(1, 6)]);
    expect(screen.getByTestId('hole-matches-line')).toHaveTextContent(/3 matcher på hullet/);
    await fireEvent.press(screen.getByTestId('hole-matches-line'));
    expect(screen.getByTestId('match-sheet-row-singles_matchplay-1-6-mate')).toBeTruthy();
  });
});

// #3199 (tegningen «Hullsiden»). Setningene er dekket i `miniCupText.test.ts`.
describe('hullsiden i en minicup', () => {
  const show = async (opts: { hole: number; bundle: ReturnType<typeof cupBundle>; scores: ReturnType<typeof cupScores> }) => {
    const own = (id: string) => (id === 'selma' ? 'me' : id);
    mockState.scores = opts.scores.map((row) => ({ ...row, gameId: GAME_ID, userId: own(row.userId) }));
    mockState.bundle = {
      ...opts.bundle,
      game: { ...opts.bundle.game, id: GAME_ID },
      players: opts.bundle.players.map((player) => ({ ...player, userId: own(player.userId) })),
    };
    await renderHole(opts.hole);
    await waitFor(() => expect(screen.getByTestId('flight-row-me')).toBeTruthy());
  };

  it('linja under hullnummeret, og hvem hver spiller møter', async () => {
    await show({
      hole: 5,
      bundle: cupBundle({ handicaps: { aksel: 15 } }),
      // Aksel får slag på hull 1–5, så par netto er 5.
      scores: cupScores({ through: 4, lost: { aksel: [1, 2, 3, 3, 4], even: [1] } }),
    });
    const line = screen.getByTestId('mini-cup-line');
    expect(line).toHaveTextContent(/Semifinale mot Aksel/);
    expect(line).toHaveTextContent(/Du leder med 1 hull etter hull 4/);
    expect(screen.getByTestId('mini-cup-line-side')).toHaveTextContent(/Hull 10:\s*finaler/);
    expect(screen.getByTestId('flight-row-me')).toHaveTextContent(/Tast scoren nedenfor/);
    expect(screen.getByTestId('flight-row-aksel')).toHaveTextContent(/Møter deg · får 1 slag/);
    expect(screen.getByTestId('flight-row-tuva')).toHaveTextContent(/Møter Even/);
  });

  it('en ball i et sluttspill for åtte: finalen går over alle hullene', async () => {
    await show({
      hole: 5,
      bundle: cupBundle({ game: { modeConfig: ballSetup(8, 2, 1) } }),
      scores: cupScores({ through: 4, lost: { aksel: [1] } }),
    });
    const line = screen.getByTestId('mini-cup-line');
    expect(line.props.accessibilityLabel).toBe('Finale mot Aksel. Du leder med 1 hull etter hull 4. Hull 1–18');
    expect(screen.getByTestId('flight-row-tuva')).toHaveTextContent(/Bronsefinale mot Even/);
  });

  it('linja er én setning for skjermleseren', async () => {
    await show({ hole: 9, bundle: cupBundle(), scores: cupScores({ through: 8 }) });
    expect(screen.getByTestId('mini-cup-line').props.accessibilityLabel).toBe(
      'Du er i finalen. Du vant semifinalen 2&1 på hull 8. Hull 10: finale',
    );
  });

  it('et oppsett appen ikke kjenner, sies rett ut, og slagene kan føres', async () => {
    await show({ hole: 5, bundle: cupBundle({ game: { modeConfig: UNKNOWN_SETUP } }), scores: cupScores({ through: 4 }) });
    expect(screen.getByTestId('mini-cup-line')).toHaveTextContent(/Appen kjenner ikke dette oppsettet ennå.*Oppdater appen\. Du kan fortsatt føre slag\./);
    await fireEvent.press(screen.getByTestId('rail-option-4'));
    expect(writeScore).toHaveBeenCalledWith(expect.objectContaining({ userId: 'me', holeNumber: 5, strokes: 4 }));
  });

  it('varselet når en retting har byttet finalistene', async () => {
    rememberFinals(GAME_ID, 'aksel,tuva,me,even');
    await show({ hole: 8, bundle: cupBundle(), scores: cupScores({ through: 11 }) });
    await waitFor(() => expect(screen.getByTestId('finals-changed')).toHaveTextContent(/Nå møtes Selma og Tuva i finalen/));
  });

  it('andre formater har ikke linja', async () => {
    mockState.scores = [];
    mockState.bundle = mockSoloBundle;
    await renderHole(5);
    await waitFor(() => expect(screen.getByTestId('flight-row-me')).toBeTruthy());
    expect(screen.queryByTestId('mini-cup-line')).toBeNull();
  });
});

// #3209 (tegningen «Hullsiden»). Setningene er dekket i `mixedRoundText.test.ts`.
describe('hullsiden i Byttelag', () => {
  const show = async (hole: number, game: object, scores: ReturnType<typeof cupScores>) => {
    const own = (id: string) => (id === 'selma' ? 'me' : id);
    const bundle = mixedBundle({ game: { ...game, id: GAME_ID } });
    mockState.scores = scores.map((row) => ({ ...row, gameId: GAME_ID, userId: own(row.userId) }));
    mockState.bundle = { ...bundle, players: bundle.players.map((p) => ({ ...p, userId: own(p.userId) })) };
    await renderHole(hole);
    await waitFor(() => expect(screen.getByTestId('flight-row-me')).toBeTruthy());
  };

  it('linja under hullnummeret, makkeren og hva som kommer', async () => {
    await show(9, {}, cupScores({ through: 8, lost: {} }));
    const line = screen.getByTestId('mixed-round-line');
    expect(line).toHaveTextContent(/Du spiller med Tuva.*Best ball mot Aksel og Even · 1 poeng/);
    expect(line.props.accessibilityLabel).toBe(
      'Du spiller med Tuva. Best ball mot Aksel og Even, 1\u00a0poeng. Hull 10: singler',
    );
    expect(screen.getByTestId('mixed-round-line-side')).toHaveTextContent(/Hull 10:\s*singler/);
    expect(screen.getByTestId('flight-row-tuva')).toHaveTextContent(/På laget ditt/);
    expect(screen.queryByTestId('mixed-round-hint')).toBeNull();
  });

  it('hintet under radene når en i matchen mangler score', async () => {
    await show(4, {}, cupScores({ through: 3, next: ['aksel'] }));
    expect(screen.getByTestId('mixed-round-hint')).toHaveTextContent(/^Hullet teller når alle har score/);
  });

  it('skjult stilling: poeng som er flyttet hit, røper ikke hullet før', async () => {
    const carry = {
      ...THREE_BY_SIX,
      parts: THREE_BY_SIX.parts.map((part) => (part.game === 'all' ? { ...part, tie: 'carry' } : part)),
    };
    const level = cupScores({ through: 4, lost: {} });
    await show(5, { modeConfig: carry }, level);
    expect(screen.getByTestId('mixed-round-line')).toHaveTextContent(/2 poeng, 1 fra hull 4/);
    await screen.unmount();
    await show(5, { modeConfig: carry, scoreVisibility: 'reveal' }, level);
    expect(screen.getByTestId('mixed-round-line')).toHaveTextContent(/· 1 poeng/);
  });

  it('et oppsett appen ikke kjenner: føringen er stengt, og linja sier hvorfor', async () => {
    await show(5, { modeConfig: UNKNOWN_MIXED_SETUP }, cupScores({ through: 4 }));
    expect(screen.getByTestId('mixed-round-line')).toHaveTextContent(/^Appen kjenner ikke dette oppsettet ennå.*Oppdater appen\.$/);
    expect(screen.queryByTestId('rail-dock')).toBeNull();
    expect(screen.queryByTestId('hole-locked')).toBeNull();
    (writeScore as jest.Mock).mockClear();
    await fireEvent.press(screen.getByTestId('flight-row-me'));
    expect(writeScore).not.toHaveBeenCalled();
  });

  it('et oppsett appen ikke kjenner: på siste hull står veien til levering én gang, i lista', async () => {
    await show(18, { modeConfig: UNKNOWN_MIXED_SETUP }, cupScores({ through: 18 }));
    expect(screen.queryByTestId('rail-dock')).toBeNull();
    expect(screen.getAllByText(/^Lever/)).toHaveLength(1);
    expect(screen.getByTestId('hole-submit')).toBeTruthy();
  });
});

// #3174: arrangøren fører for en gruppe hen ikke spiller i. RLS avgjør om det går (0276).
describe('hullsiden for arrangøren som ikke spiller', () => {
  const SCRIBE = { cupId: 'cup-1', cupName: 'Vårcupen', group: 'Gruppe 1' };
  const seat = (userId: string, name: string, teamNumber: number, over: object = {}) => ({
    ...PLAYER_BASE,
    userId,
    name,
    teamNumber,
    flightNumber: 1,
    courseHandicap: 0,
    ...over,
  });
  const show = async (
    opts: { hole?: number; params?: object; submitted?: boolean; delivered?: string[]; scores?: ReturnType<typeof localScore>[] } = {},
  ) => {
    const over = (id: string) => (opts.submitted || opts.delivered?.includes(id) ? { submittedAt: '2026-06-01T14:00:00Z' } : {});
    mockState.scores = opts.scores ?? [];
    mockState.bundle = {
      ...mockSoloBundle,
      game: { ...mockSoloBundle.game, isRoundCard: true, tournamentId: 'cup-1' },
      players: [seat('selma', 'Selma Haugen', 1, over('selma')), seat('tuva', 'Tuva Lie', 2, over('tuva'))],
      roundMatches: { cupName: 'Vårcupen', matches: [roundMatch('singles_matchplay', 1, 18, ['selma'], ['tuva'])] },
    };
    const navigation = { ...stackNavigation([{ name: 'CupScoringLinks', params: { cupId: 'cup-1' } }, { name: 'Hole', params: { gameId: GAME_ID } }]), setParams: jest.fn(), setOptions: jest.fn() };
    await render(holeElement(opts.hole ?? 1, navigation, opts.params ?? { scribe: SCRIBE }));
    return navigation;
  };

  it('ser hele gruppa, og slaget går på spilleren med arrangøren som fører', async () => {
    await show();
    await waitFor(() => expect(screen.getByTestId('flight-row-selma')).toBeTruthy());
    expect(screen.getByTestId('flight-row-tuva')).toBeTruthy();
    expect(screen.queryByTestId('flight-row-me')).toBeNull();
    await fireEvent.press(screen.getByTestId('rail-option-4'));
    expect(writeScore).toHaveBeenCalledWith(expect.objectContaining({ userId: 'selma', strokes: 4, enteredBy: 'me' }));
  });

  it('siste hull fører til scorekortet til gruppa, ikke til levering', async () => {
    const navigation = await show({ hole: 18 });
    await waitFor(() => expect(screen.getByTestId('hole-submit')).toHaveTextContent('Til scorekortet'));
    await fireEvent.press(screen.getByTestId('hole-submit'));
    expect(navigation.navigate).toHaveBeenCalledWith('CupGroupCard', { ...SCRIBE, gameId: GAME_ID });
  });

  it.each([
    ['ingen har levert', [], 'Neste hull · 1'],
    ['en har levert', ['selma'], 'Til scorekortet'],
  ])('hull 18 for en gruppe med 10–18 ført, når %s', async (_what, delivered, label) => {
    const holes = Array.from({ length: 9 }, (_, i) => 10 + i);
    await show({ hole: 18, delivered, scores: holes.flatMap((n) => ['selma', 'tuva'].map((id) => localScore(id, 4, null, n))) });
    await waitFor(() => expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent(label));
  });

  it('hull 9 i en full runde fra hull 10 er som før for arrangøren', async () => {
    const scores = roundFrom(10).map((row) => ({ ...row, userId: row.userId === 'me' ? 'selma' : 'tuva' }));
    await show({ hole: 9, scores });
    await waitFor(() => expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Neste hull'));
    expect(screen.getByTestId('hole-submit')).toHaveTextContent('Til scorekortet');
  });

  it('er alle kortene levert, er føringen låst, uten at det står «ditt kort»', async () => {
    await show({ submitted: true });
    await waitFor(() => expect(screen.getByTestId('hole-locked')).toHaveTextContent('Alle kortene i gruppa er levert. Føringen er låst.'));
    expect(screen.queryByTestId('rail-dock')).toBeNull();
  });

  // Tegning 8: på et lagball-hull er det én rad per lag, på samme rad i databasen som matchene leser.
  describe('lagball på hull 1–9', () => {
    const team = (delivered: string[]) => {
      const at = (userId: string) => ({ submittedAt: delivered.includes(userId) ? '2026-06-01T14:00:00Z' : null });
      mockState.scores = [];
      mockState.bundle = {
        ...mockSoloBundle,
        game: {
          ...mockSoloBundle.game,
          isRoundCard: true,
          tournamentId: 'cup-1',
          modeConfig: { kind: 'solo_strokeplay', team_ball: [{ from: 1, to: 9, format: 'greensome_matchplay' }] },
        },
        players: [
          seat('selma', 'Selma Haugen', 1, at('selma')),
          seat('aksel', 'Aksel By', 1, at('aksel')),
          seat('tuva', 'Tuva Lie', 2, at('tuva')),
          seat('even', 'Even Moe', 2, at('even')),
        ],
        roundMatches: {
          cupName: 'Vårcupen',
          teamNames: { 1: 'Furu', 2: 'Gran' },
          matches: [roundMatch('greensome_matchplay', 1, 9, ['aksel', 'selma'], ['even', 'tuva'])],
        },
      };
    };
    const at = async (hole: number, delivered: string[] = []) => {
      team(delivered);
      const navigation = { ...stackNavigation([{ name: 'CupScoringLinks', params: { cupId: 'cup-1' } }, { name: 'Hole', params: { gameId: GAME_ID } }]), setParams: jest.fn(), setOptions: jest.fn() };
      await render(holeElement(hole, navigation, { scribe: SCRIBE }));
      await waitFor(() => expect(screen.getByTestId('flight-row-aksel')).toBeTruthy());
    };

    it('to rader, og slaget går på lagets rad', async () => {
      await at(4);
      expect(screen.getAllByTestId(/^flight-row-(aksel|selma|tuva|even)$/)).toHaveLength(2);
      expect(screen.getByText('Lagene på hull 4')).toBeTruthy();
      expect(screen.getByTestId('flight-row-aksel')).toHaveTextContent(/Aksel \/ Selma.*Tast lagets score nedenfor/);
      await fireEvent.press(screen.getByTestId('rail-option-4'));
      expect(writeScore).toHaveBeenCalledWith(expect.objectContaining({ userId: 'aksel', strokes: 4, enteredBy: 'me' }));
    });

    it('to kort er ikke levert: hullet er låst, men ikke gruppa', async () => {
      await at(4, ['selma', 'tuva']);
      expect(screen.getByTestId('hole-locked')).toHaveTextContent('Dette hullet er låst. Du kan fortsatt føre på andre hull.');
    });

    it('fire rader når alle slår sin egen ball igjen', async () => {
      await at(10);
      expect(screen.getAllByTestId(/^flight-row-(aksel|selma|tuva|even)$/)).toHaveLength(4);
    });
  });

  it('uten å komme fra lenkeskjermen er du ikke spiller her', async () => {
    await show({ params: {} });
    await waitFor(() => expect(screen.getByTestId('hole-missing')).toHaveTextContent('Du er ikke spiller her.'));
  });
});

// #3174: den som har levert sitt eget kort, fører videre for dem som ikke har levert.
describe('hullsiden på et rundekort etter at mitt kort er levert', () => {
  const AT = '2026-06-01T14:00:00Z';
  const seat = (userId: string, name: string, teamNumber: number, over: object = {}) => ({
    ...PLAYER_BASE, userId, name, teamNumber, flightNumber: 1, courseHandicap: 0, ...over,
  });
  const show = async (
    opts: { hole?: number; roundCard?: boolean; teamBall?: boolean; guestIn?: boolean; evenIn?: boolean; akselIn?: boolean; withdrawn?: boolean } = {},
  ) => {
    mockState.scores = [];
    mockState.bundle = {
      ...mockSoloBundle,
      game: {
        ...mockSoloBundle.game,
        isRoundCard: opts.roundCard ?? true,
        tournamentId: 'cup-1',
        modeConfig: {
          kind: 'solo_strokeplay',
          ...(opts.teamBall ? { team_ball: [{ from: 1, to: 9, format: 'greensome_matchplay' }] } : {}),
        },
      },
      players: [
        seat('me', 'Selma Haugen', 1, opts.withdrawn ? { withdrawnAt: AT } : { submittedAt: AT }),
        seat('aksel', 'Aksel By', 1, { submittedAt: opts.akselIn || opts.withdrawn ? AT : null }),
        seat('gjest', 'Tuva Lie', 2, { isGuest: true, submittedAt: opts.guestIn ? AT : null }),
        seat('even', 'Even Moe', 2, { submittedAt: opts.guestIn || opts.evenIn ? AT : null }),
      ],
      roundMatches: { cupName: 'Vårcupen', matches: [roundMatch('singles_matchplay', 1, 18, ['me'], ['gjest'])] },
    };
    const navigation = await renderHole(opts.hole ?? 7);
    await waitFor(() => expect(screen.getByTestId('hole-locked')).toBeTruthy());
    return navigation;
  };

  it('gjestens rad kan føres, og min er låst', async () => {
    await show();
    expect(screen.getByTestId('hole-locked')).toHaveTextContent(
      'Kortet ditt er levert. Du kan fortsatt føre for dem i gruppa som ikke har levert.',
    );
    await fireEvent.press(screen.getByTestId('flight-row-gjest'));
    await fireEvent.press(screen.getByTestId('rail-option-4'));
    expect(writeScore).toHaveBeenCalledWith(expect.objectContaining({ userId: 'gjest', strokes: 4, enteredBy: 'me' }));
    jest.mocked(writeScore).mockClear();
    await fireEvent.press(screen.getByTestId('flight-row-me'));
    await fireEvent.press(screen.getByTestId('rail-option-4'));
    expect(writeScore).not.toHaveBeenCalledWith(expect.objectContaining({ userId: 'me' }));
  });

  it('siste hull fører til scorekortet, ikke til en ny levering', async () => {
    await show({ hole: 18 });
    expect(screen.getByTestId('hole-submit')).toHaveTextContent('Til scorekortet');
  });

  it('der laget deler ball, låser min levering lagets rad og ikke motstandernes', async () => {
    await show({ hole: 4, teamBall: true });
    await fireEvent.press(screen.getByTestId('rail-option-4'));
    expect(writeScore).toHaveBeenCalledWith(expect.objectContaining({ userId: 'even' }));
    expect(writeScore).not.toHaveBeenCalledWith(expect.objectContaining({ userId: 'aksel' }));
  });

  it('et hull der alle er låst, har en vei til det første hullet som mangler slag', async () => {
    // Begge lagene har levert ett kort, så hull 1-9 er låst for alle fire.
    const navigation = await show({ hole: 4, teamBall: true, evenIn: true });
    expect(screen.getByTestId('hole-locked')).toHaveTextContent('Dette hullet er låst. Du kan fortsatt føre på andre hull.');
    await fireEvent.press(screen.getByTestId('hole-next'));
    expect(navigation.setParams).toHaveBeenCalledWith(expect.objectContaining({ holeNumber: 10 }));
  });

  it('har alle levert, er det ingen knapp videre', async () => {
    await show({ hole: 4, teamBall: true, guestIn: true, akselIn: true });
    expect(screen.getByTestId('hole-locked')).toHaveTextContent(/Lagkortet er levert\. Føringen er låst\./);
    expect(screen.queryByTestId('hole-next')).toBeNull();
  });

  it('har jeg trukket meg, står det ikke at alle har levert', async () => {
    await show({ hole: 4, teamBall: true, evenIn: true, withdrawn: true });
    expect(screen.getByTestId('hole-locked')).not.toHaveTextContent(/Alle kortene/);
  });

  it('i et vanlig spill er siden låst som før', async () => {
    await show({ roundCard: false });
    expect(screen.getByTestId('hole-locked')).toHaveTextContent(/Kortet ditt er levert\. Føringen er låst\./);
    expect(screen.queryByTestId('rail-dock')).toBeNull();
  });
});
