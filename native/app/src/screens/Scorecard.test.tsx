// native/app/src/screens/Scorecard.test.tsx
// Native #1918: den ene render-testen (Type C) for scorekortet.
//
// Kortets tall er dekket av `lib/scorecardRows.test.ts`, lag-oppslaget av
// `lib/teamPlay.test.ts` og rute-kallet (solo og lag, #2215, og makker-kortene
// i `alsoFor`, #2200) av `data/submitCard.test.ts`. Hvem som kan leveres for
// flighten, og hva blokken over knappen sier, er `lib/roster.test.ts` sitt.
// Ingen av dem gjentas her.
//
// Det som blir igjen er sju koblinger:
//
//  1. **I et format som kollapser til ett lagkort leverer appen selv.** Fram
//     til #1918 sto det en setning og en lenke ut («Levering av lagkort gjøres
//     på nettsiden ennå»), fordi lag-leveringen markerer alle medlemmenes rader
//     med service-role — en evne appen ikke har. Nå gjør ruta det på appens
//     vegne, og testen låser at det er lagets knapp som står der: ikke
//     setningen, ikke lenka, ikke solo-knappen, og ikke flight-knappen
//     (#2200).
//  2. **Et kort som kan leveres, kan også rettes (#2220).** «Rediger hullene»
//     tar spilleren til hull 1, som nettsidens «Rediger». Uten den var et
//     avvist, fullt kort en blindvei: scorekortet var eneste stopp, og radene
//     er ren visning.
//  3. **Lever-knappen er sperret til køen er lest (#2219).** Kø-vakta (#668)
//     sto åpen fram til første `listQueue` svarte, og et komplett kort gikk da
//     rett til levering. `listQueue` er et utsatt løfte her, så testen ser
//     knappen både før og etter svaret.
//  4. **En blind runde skjuler netto (#2219).** Samme delte regel som
//     resultatlista (`shouldHideNetto`): NETTO-raden og netto-summen står i en
//     live-runde og er borte mens en reveal-runde pågår, og det samme er POENG
//     (#2262). Brutto står. Etter #2262 er tabellen et klassisk kort, så
//     sjekkene leser kortets radetiketter (skjult for skjermleseren, derav
//     `HIDDEN`) i stedet for tabellens netto-kolonne.
//  5. **Kortet og stempelet (#2262).** Før levering: UT og INN, og ikke noe
//     stempel. Etter levering: stempel og godkjenningslinje. Tallene er
//     `scorecardGrid`- og `scorecardStamp`-testenes; her låses bare koblingen.
//  6. **Oppsummeringen og linja nederst (#2299).** Med alle 18 hull ført står
//     oppsummeringen og linja med «Se over og lever scorekortet». Ruller du
//     så langt at «Lever scorekort» kommer over linja, viker den, og ruller du
//     opp igjen, kommer den tilbake. Uten oppsummering står ingen linje.
//     Regelen selv er `roundDone.test.ts` sin; her låses koblingen til rulla.
//  7. **Utslagene (#2580).** Mangler noen på laget utslag, står raden
//     «Utslag» med pille, boksen over knappene og den sperrede leverknappen,
//     og «Lever likevel» kan ikke nås. Tekstene er `teeShotsCopy.test.ts` sine
//     og regelen `teeShots.test.ts` sin; her låses koblingen.
//
// Innlesingen ved fokus testes ikke: mocken under gjør `useFocusEffect` om til
// `useEffect`. En test kan gi fokus på nytt med `mockFocus`.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { Alert, ScrollView } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { clearUnsavedChoices, startChoiceSave } from '../../../../lib/choices/unsavedChoices';
import { loadGameBundle, refreshGameBundle } from '../data/gameBundle';
import { drainQueue } from '../data/syncWorker';
import type { ScreenProps } from '../navigation';
import { SEED_FAILED_TEXT } from '../lib/seedCopy';
import { rememberFinals } from '../lib/seenFinals';
import { cupBundle, cupScores } from '../test/miniCupFixtures';
import { mockKeyboard } from '../test/keyboardMock';
import { stackNavigation } from '../test/stackNavigation';
import { GAME_BUNDLE_TIMEOUT_MS } from '../lib/useGameData';
import { REFUSED_WRITE_ERROR } from '../../../../lib/sync/classifyError';
import { Scorecard } from './Scorecard';
import { rangeForSegment, type NamedSegment } from '../../../../lib/scoring/holeSegment';
import { expectBarFollowsTheRule } from '../test/fixedBar';
import { isDeviceOnline } from '../test/syncTriggersMock';

const GAME_ID = 'game-1';

const HOLES = Array.from({ length: 18 }, (_, i) => ({
  holeNumber: i + 1,
  parMens: 4,
  parLadies: 5,
  parJuniors: 4,
  strokeIndex: i + 1,
}));

const PLAYER_BASE = {
  nickname: null,
  flightNumber: null as number | null,
  teeGender: 'mens',
  acceptedAt: null,
  submittedAt: null as string | null,
  submittedByUserId: null,
  approvedAt: null,
  rejectionReason: null,
  withdrawnAt: null,
  isGuest: false,
};

// Greensome: 2v2 alternate shot — hele laget deler kapteinens rad hele veien
// til hull 18, så `modeCollapsesToTeamCard` er sann og kortet er lagets.
const mockBundle = {
  game: {
    id: GAME_ID,
    name: 'Torsdagsrunden',
    status: 'active',
    gameMode: 'greensome_matchplay',
    modeConfig: {
      kind: 'greensome_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 50,
    },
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
    sideTournamentEnabled: false,
    sideLdCount: 0,
    sideCtpCount: 0,
    sideDisabledCategories: [],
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
  fetchedAt: '2026-09-01T10:00:00.000Z',
};

// Solo stableford med skjult resultat til slutt, midt i runden (#2219).
const mockRevealBundle = {
  ...mockBundle,
  game: {
    ...mockBundle.game,
    id: 'game-2',
    gameMode: 'stableford',
    modeConfig: { kind: 'stableford', team_size: 1, points_table: 'standard' },
    createdBy: 'other',
    scoreVisibility: 'reveal',
  },
  players: [
    { ...PLAYER_BASE, userId: 'me', name: 'Meg Selv', teamNumber: null, courseHandicap: 20 },
    { ...PLAYER_BASE, userId: 'other', name: 'Ola Kompis', teamNumber: null, courseHandicap: 8 },
  ],
};

// Greensome-laget, nå i en blind runde, der kortet mitt er levert og venter på
// godkjenning (#2262). Et netto-format med vilje: stableford-runden over viser
// POENG, så bare denne kan fange en reveal-regel som skjuler poeng, men lar
// NETTO lekke.
const mockDeliveredBundle = {
  ...mockBundle,
  game: { ...mockBundle.game, id: 'game-3', scoreVisibility: 'reveal', requirePeerApproval: true },
  players: mockBundle.players.map((player) =>
    player.userId === 'me' ? { ...player, submittedAt: '2026-09-01T12:32:00.000Z' } : player,
  ),
};

// Radetikettene er skjult for skjermleseren (kolonnene sier alt), så de må
// letes fram med vilje.
const HIDDEN = { includeHiddenElements: true };

// Navnet må starte med `mock`: jest.mock-factoryene heises over importene.
const mockState: {
  bundle: unknown;
  queue: Promise<unknown[]>;
  scores: unknown[];
  teeShots: unknown[];
  conflicts: unknown[];
  teeShotQueue: unknown[];
  /** K11-3: siste tømming som ble ferdig, slik `getLastDrain` svarer. */
  lastDrain: { at: string } | null;
  /** #3174: hullene jeg har ført i spillet med hull 1–9 på en delt cup-dag. */
  front: number[];
  frontAt?: string;
  /** #3174: hullene som er ført for `other` der. */
  frontOther?: number[];
  /** Hull 10–18 i `back9-game`. Uten: som `scores`. */
  back?: number[];
} = {
  bundle: mockBundle,
  queue: Promise.resolve([]),
  scores: [],
  teeShots: [],
  conflicts: [],
  teeShotQueue: [],
  lastDrain: null,
  front: [1, 2, 3, 4, 5, 6, 7, 8, 9],
};

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest'),
);
jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);
// #2201: merk-lest har sin egen test; manuell mock i lib/__mocks__/.
jest.mock('../lib/useMarkVisitRead');
jest.mock('../data/gameBundle', () => ({
  loadGameBundle: jest.fn(async () => mockState.bundle),
  refreshGameBundle: jest.fn(async () => mockState.bundle),
}));
jest.mock('../data/submitCard', () => ({
  submitCard: jest.fn(async () => ({ ok: true, alreadySubmitted: false, alsoDelivered: 0 })),
}));
// #2661: markørvalgene i en simulatorliga; utenfor den svarer ruta `required: false`.
// Wolf- og bingovalgene ligger på serveren; testen eier svaret.
jest.mock('../data/choices', () => ({
  fetchWolfChoices: jest.fn(async () => []),
  fetchBingoBangoBongoHoles: jest.fn(async () => []),
}));
jest.mock('../data/marker', () => ({
  fetchMarkerOptions: jest.fn(async () => ({ ok: true, options: { required: false } })),
}));
jest.mock('../data/seedScores', () => ({
  seedGameScores: jest.fn(async () => 0),
  seedGameTeeShots: jest.fn(async () => 0),
}));
jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));
// Slag-innhentingen (#2228) drar inn realtime-modulen.
jest.mock('../data/realtime', () => ({
  subscribeGameScores: jest.fn(() => () => undefined),
}));
jest.mock('../data/syncWorker', () => ({
  drainQueue: jest.fn(async () => undefined),
  getLastDrain: jest.fn(() => mockState.lastDrain),
}));
jest.mock('../data/db', () => ({
  getDb: jest.fn(async () => ({})),
  listQueue: jest.fn(() => mockState.queue),
  listScoresForGame: jest.fn(async (_db: unknown, gameId: string) =>
    gameId === 'front9-game'
      ? [
          ...mockState.front.map((holeNumber) => ({ gameId: 'front9-game', userId: 'me', holeNumber, strokes: 4, clientUpdatedAt: mockState.frontAt })),
          ...(mockState.frontOther ?? []).map((holeNumber) => ({ gameId: 'front9-game', userId: 'other', holeNumber, strokes: 4 })),
        ]
      : gameId === 'back9-game' && mockState.back
        ? mockState.back.map((holeNumber) => ({ gameId: 'back9-game', userId: 'me', holeNumber, strokes: 4 }))
        : mockState.scores,
  ),
  // #2580: utslagskøen leses ved siden av slagkøen.
  listTeeShotQueue: jest.fn(async () => mockState.teeShotQueue),
  listTeeShotsForGame: jest.fn(async () => mockState.teeShots),
  listConflictsForGame: jest.fn(async () => mockState.conflicts),
  // #2751: et utslagsvalg i køen. Kortet skal ikke lese det.
  listPendingTeeStarters: jest.fn(async () => [
    { gameId: 'game-1', teamNumber: 1, teeStarterId: 'me', pending: true, attemptCount: 0 },
  ]),
}));
jest.mock('../session', () => ({
  useSession: () => ({ userId: 'me', email: 'meg@example.test' }),
}));
// Fokus-refetchen kommer fra navigasjonen. En hel NavigationContainer for én
// render-test er mer rigg enn testen er verdt; effekten er den samme.
// `mockFocus` lar en test gi skjermen fokus på nytt mens den står montert.
const mockFocus = { all: new Set<() => void>() };
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) =>
    require('react').useEffect(() => {
      mockFocus.all.add(callback);
      const leave = callback() as unknown as (() => void) | undefined;
      return () => {
        mockFocus.all.delete(callback);
        leave?.();
      };
    }, [callback]),
  useIsFocused: () => true,
}));

const mockSetOptions = jest.fn();

/**
 * Stakken er spillet under kortet med mindre testen sier noe annet (#2746):
 * da går levering tilbake til spillet med `popTo`.
 */
function scorecardElement(
  gameId: string,
  navigate: jest.Mock,
  nav: ReturnType<typeof stackNavigation> & { push?: jest.Mock } = stackNavigation([
    { name: 'Home' },
    { name: 'GameHome', params: { gameId } },
    { name: 'Scorecard', params: { gameId } },
  ]),
) {
  return (
    <Scorecard
      {...({
        route: { params: { gameId } },
        navigation: { ...nav, navigate, setOptions: mockSetOptions },
      } as unknown as ScreenProps<'Scorecard'>)}
    />
  );
}

describe('Scorecard — markøren i en simulatorliga (#2661)', () => {
  const SIM_GAME = 'game-sim';
  const simBundle = {
    ...mockRevealBundle,
    game: {
      ...mockRevealBundle.game,
      id: SIM_GAME,
      createdBy: 'me',
      scoreVisibility: 'live',
      requirePeerApproval: true,
    },
    players: [mockRevealBundle.players[0]],
  };
  const fullCard = Array.from({ length: 18 }, (_, i) => ({
    id: `${SIM_GAME}:me:${i + 1}`,
    gameId: SIM_GAME,
    userId: 'me',
    holeNumber: i + 1,
    strokes: 4,
    putts: null,
    enteredBy: 'me',
    clientUpdatedAt: '2026-09-01T10:00:00.000Z',
    serverUpdatedAt: '2026-09-01T10:00:00.000Z',
  }));

  beforeEach(() => {
    jest.clearAllMocks();
    mockState.bundle = simBundle;
    mockState.queue = Promise.resolve([]);
    mockState.scores = fullCard;
    mockState.teeShots = [];
    mockState.teeShotQueue = [];
    const { fetchMarkerOptions } = require('../data/marker') as { fetchMarkerOptions: jest.Mock };
    fetchMarkerOptions.mockResolvedValue({
      ok: true,
      options: { required: true, options: [{ userId: 'per', name: 'Per Putter' }] },
    });
  });

  it('«Lever» er sperret til en markør er valgt, og valget går med leveringen', async () => {
    const { submitCard } = require('../data/submitCard') as { submitCard: jest.Mock };
    await render(scorecardElement(SIM_GAME, jest.fn()));
    await waitFor(() => expect(screen.getByTestId('marker-picker')).toBeTruthy());
    expect(screen.getByTestId('submit-scorecard')).toBeDisabled();

    await fireEvent.press(screen.getByTestId('marker-option-per'));
    await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
    await fireEvent.press(screen.getByTestId('submit-scorecard'));

    await waitFor(() => expect(submitCard).toHaveBeenCalledWith(SIM_GAME, [], 'per', []));
  });

  // Etter et søk i markørvalget er tastaturet oppe. Det lukkes i samme trykk, så svaret synes.
  it('med tastaturet oppe velger ett trykk markøren, og ett trykk på «Lever» leverer', async () => {
    const { submitCard } = require('../data/submitCard') as { submitCard: jest.Mock };
    const keyboard = mockKeyboard();
    try {
      await render(scorecardElement(SIM_GAME, jest.fn()));
      await waitFor(() => expect(screen.getByTestId('marker-picker')).toBeTruthy());
      await keyboard.up();
      await fireEvent.press(screen.getByTestId('marker-option-per'));
      await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
      expect(keyboard.dismiss).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByTestId('submit-scorecard'));
      await waitFor(() => expect(submitCard).toHaveBeenCalledTimes(1));
      expect(submitCard).toHaveBeenCalledWith(SIM_GAME, [], 'per', []);
      expect(keyboard.dismiss).toHaveBeenCalledTimes(1);
    } finally {
      keyboard.restore();
    }
  });

  it('med tastaturet oppe og hull uten slag spør «Lever» på første trykk, og leverer ikke før svaret', async () => {
    const { submitCard } = require('../data/submitCard') as { submitCard: jest.Mock };
    mockState.scores = fullCard.slice(1);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const keyboard = mockKeyboard();
    try {
      await render(scorecardElement(SIM_GAME, jest.fn()));
      await waitFor(() => expect(screen.getByTestId('marker-picker')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('marker-option-per'));
      await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
      await keyboard.up();
      await fireEvent.press(screen.getByTestId('submit-scorecard'));
      expect(alert).toHaveBeenCalledTimes(1);
      expect(keyboard.dismiss).toHaveBeenCalledTimes(1);
      expect(submitCard).not.toHaveBeenCalled();
    } finally {
      keyboard.restore();
      alert.mockRestore();
    }
  });

  it('svarer serveren «velg en markør», hentes valgene på nytt', async () => {
    const { submitCard } = require('../data/submitCard') as { submitCard: jest.Mock };
    const { fetchMarkerOptions } = require('../data/marker') as { fetchMarkerOptions: jest.Mock };
    submitCard.mockResolvedValueOnce({ ok: false, reason: 'marker_required' });
    await render(scorecardElement(SIM_GAME, jest.fn()));
    await waitFor(() => expect(screen.getByTestId('marker-picker')).toBeTruthy());
    const before = fetchMarkerOptions.mock.calls.length;

    await fireEvent.press(screen.getByTestId('marker-option-per'));
    await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
    await fireEvent.press(screen.getByTestId('submit-scorecard'));

    await waitFor(() => expect(screen.getByTestId('submit-error')).toBeTruthy());
    await waitFor(() => expect(fetchMarkerOptions.mock.calls.length).toBeGreaterThan(before));
  });

  // #2814: jeg har ført kortet til flightkameraten. Det overleveres: linja sier
  // at jeg er markøren, knappen leverer bare mitt, og ingen «ikke levert»-beskjed.
  it('kortene jeg har ført, overleveres: linja står, og leveringen går tilbake uten beskjed', async () => {
    const { submitCard } = require('../data/submitCard') as { submitCard: jest.Mock };
    submitCard.mockResolvedValueOnce({ ok: true, alreadySubmitted: false, alsoDelivered: 0 });
    mockState.bundle = { ...simBundle, players: mockRevealBundle.players };
    mockState.scores = [
      ...fullCard,
      ...fullCard.map((score) => ({ ...score, id: score.id.replace(':me:', ':other:'), userId: 'other' })),
    ];
    const nav = stackNavigation([
      { name: 'Home' },
      { name: 'GameHome', params: { gameId: SIM_GAME } },
      { name: 'Scorecard', params: { gameId: SIM_GAME } },
    ]);
    await render(scorecardElement(SIM_GAME, jest.fn(), nav));
    await waitFor(() => expect(screen.getByTestId('hand-over')).toBeTruthy());
    expect(screen.getByTestId('hand-over')).toHaveTextContent(
      'Du er markør for Ola Kompis. Ola Kompis får kortet sitt og sender det inn selv.',
    );
    expect(screen.queryByTestId('flight-delivery')).toBeNull();

    await fireEvent.press(screen.getByTestId('marker-option-per'));
    await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
    await fireEvent.press(screen.getByTestId('submit-scorecard'));

    await waitFor(() => expect(nav.popTo).toHaveBeenCalledWith('GameHome', { gameId: SIM_GAME }));
    expect(submitCard).toHaveBeenCalledWith(SIM_GAME, ['other'], 'per', []);
    expect(screen.queryByTestId('submit-partial')).toBeNull();
  });

  // Et dobbelttrykk sender kortet én gang, og et svar som kommer mens en annen
  // skjerm ligger oppå (et push-varsel), flytter deg ikke bort fra den.
  it('sender én gang ved dobbelttrykk, og blir stående når en annen skjerm er i front', async () => {
    const { submitCard } = require('../data/submitCard') as { submitCard: jest.Mock };
    let answer: (value: unknown) => void = () => {};
    submitCard.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    mockState.bundle = { ...simBundle, players: mockRevealBundle.players };
    mockState.scores = [
      ...fullCard,
      ...fullCard.map((score) => ({ ...score, id: score.id.replace(':me:', ':other:'), userId: 'other' })),
    ];
    const nav = stackNavigation([
      { name: 'Home' },
      { name: 'GameHome', params: { gameId: SIM_GAME } },
      { name: 'Scorecard', params: { gameId: SIM_GAME } },
    ]);
    await render(scorecardElement(SIM_GAME, jest.fn(), nav));
    await fireEvent.press(await screen.findByTestId('marker-option-per'));
    await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
    const button = screen.getByTestId('submit-scorecard');
    await act(async () => {
      fireEvent.press(button);
      fireEvent.press(button);
    });
    expect(submitCard).toHaveBeenCalledTimes(1);

    nav.isFocused.mockReturnValue(false);
    await act(async () => answer({ ok: true, alreadySubmitted: false, alsoDelivered: 0 }));
    expect(nav.popTo).not.toHaveBeenCalled();
  });

  it('har flightkameraten ført kortet mitt, står linja i stedet for velgeren', async () => {
    const { fetchMarkerOptions } = require('../data/marker') as { fetchMarkerOptions: jest.Mock };
    fetchMarkerOptions.mockResolvedValue({
      ok: true,
      options: { required: false, marker: { reason: 'handedOver', userId: 'other', name: 'Ola Kompis' } },
    });
    mockState.bundle = {
      ...simBundle,
      players: mockRevealBundle.players.map((player) =>
        player.userId === 'me'
          ? { ...player, markerUserId: 'other' }
          : { ...player, submittedAt: '2026-09-01T12:32:00.000Z', markerUserId: 'me' },
      ),
    };
    mockState.scores = fullCard.map((score) => ({ ...score, enteredBy: 'other' }));
    await render(scorecardElement(SIM_GAME, jest.fn()));
    await waitFor(() => expect(screen.getByTestId('marked-by')).toBeTruthy());
    expect({
      line: screen.getByTestId('marked-by').props.children,
      picker: screen.queryByTestId('marker-picker'),
      handOver: screen.queryByTestId('hand-over'),
    }).toEqual({
      line: 'Ola Kompis er markøren din. Sender du inn uten å endre noe, er kortet godkjent. Endrer du noe, godkjenner Ola Kompis endringen.',
      picker: null,
      handOver: null,
    });
    await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
  });

  // #2814 (eieren 11.11): markøren sendte kortet tilbake. Det går tilbake til
  // samme markør, uten velger, og linja sier det.
  it('har markøren sendt kortet tilbake, står linja om det i stedet for velgeren', async () => {
    const { fetchMarkerOptions } = require('../data/marker') as { fetchMarkerOptions: jest.Mock };
    fetchMarkerOptions.mockResolvedValue({
      ok: true,
      options: { required: false, marker: { reason: 'returned', userId: 'kari', name: 'Kari Arrangør' } },
    });
    mockState.bundle = {
      ...simBundle,
      players: [{ ...mockRevealBundle.players[0], markerUserId: 'kari', rejectionReason: 'hull 3' }],
    };
    await render(scorecardElement(SIM_GAME, jest.fn()));
    await waitFor(() => expect(screen.getByTestId('returned-by')).toBeTruthy());
    expect({
      line: screen.getByTestId('returned-by').props.children,
      picker: screen.queryByTestId('marker-picker'),
      markedBy: screen.queryByTestId('marked-by'),
    }).toEqual({
      line: 'Kari Arrangør sendte kortet tilbake. Rett det og send det til Kari Arrangør igjen. Er dere uenige, kan arrangøren godkjenne kortet i stedet.',
      picker: null,
      markedBy: null,
    });
    await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
  });
});

describe('Scorecard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockState.bundle = mockBundle;
    mockState.queue = Promise.resolve([]);
    mockState.scores = [];
    mockState.teeShots = [];
    mockState.conflicts = [];
    mockState.teeShotQueue = [];
    mockState.lastDrain = null;
  });

  // #3105: hodet nevner teen til kortets eier, ikke rundens. Reglene er
  // `effectiveTee.test.ts` og `scorecardHeader.test.ts` sine; her låses koblingen.
  it('hodet sier teen spilleren selv spiller fra, når hen har en egen', async () => {
    mockState.bundle = {
      ...mockBundle,
      players: mockBundle.players.map((p) =>
        p.userId === 'me' ? { ...p, teeBoxId: 'tee-red', teeBoxName: 'Rød' } : p,
      ),
    };

    await render(scorecardElement(GAME_ID, jest.fn()));

    expect(await screen.findByTestId('scorecard-header-line')).toHaveTextContent(/^Testbanen · Rød tee/);
  });

  // #3042 K16: tilleggene på kortene etter runden (mot par, prikker, «Netto
  // 100 %», statistikken) står aldri på spillerens eget kort under runden.
  it('eget kort under runden har ingen av K16-tilleggene', async () => {
    mockState.bundle = {
      ...mockRevealBundle,
      game: { ...mockRevealBundle.game, scoreVisibility: 'live', status: 'active' },
      players: mockRevealBundle.players.map((p) => (p.userId === 'me' ? { ...p, fullCourseHandicap: 24 } : p)),
    };
    mockState.scores = Array.from({ length: 18 }, (_, i) => ({
      id: `game-2:me:${i + 1}`,
      gameId: 'game-2',
      userId: 'me',
      holeNumber: i + 1,
      strokes: 5,
      putts: null,
      enteredBy: 'me',
      clientUpdatedAt: '2026-09-01T10:00:00.000Z',
      serverUpdatedAt: '2026-09-01T10:00:00.000Z',
    }));

    await render(scorecardElement('game-2', jest.fn()));

    expect(await screen.findByTestId('total-brutto')).toHaveTextContent('90');
    expect(screen.queryByTestId('total-brutto-vs-par')).toBeNull();
    expect(screen.queryByTestId('total-netto-toggle')).toBeNull();
    expect(screen.queryAllByTestId(/^scorecard-dots-/, HIDDEN)).toHaveLength(0);
    expect(screen.queryAllByTestId(/-stats$/, HIDDEN)).toHaveLength(0);
  });

  it('uten egen tee sier hodet rundens tee', async () => {
    await render(scorecardElement(GAME_ID, jest.fn()));

    expect(await screen.findByTestId('scorecard-header-line')).toHaveTextContent(/^Testbanen · Gul tee/);
  });

  // #2752: delt cup-dag. Bare koblingen; reglene er `segmentRound.test.ts` sine.
  describe('delt cup-dag', () => {
    const sibling = (holeSegment: string, mySubmittedAt: string | null = null) => ({
      gameId: `${holeSegment}-game`,
      gameMode: 'best_ball',
      holeSegment,
      mySubmittedAt,
      myTeamNumber: 1,
    });
    const half = (segment: NamedSegment, segmentSibling: unknown, sourceGameId: string | null = null) => ({
      ...mockRevealBundle,
      game: { ...mockRevealBundle.game, id: 'half', scoreVisibility: 'live', holeRange: rangeForSegment(segment), sourceGameId },
      segmentSibling,
    });
    const scored = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) => ({
        id: `half#me#${from + i}`,
        gameId: 'half',
        userId: 'me',
        holeNumber: from + i,
        strokes: 4,
        putts: null,
        enteredBy: 'me',
        clientUpdatedAt: '2026-09-01T10:00:00.000Z',
        serverUpdatedAt: '2026-09-01T10:00:00.000Z',
      }));

    it('første halvdel har ingen «Lever»: broen står der, og går til hull 10', async () => {
      mockState.bundle = half('front9', sibling('back9')) as never;
      mockState.scores = scored(1, 9);
      const nav = stackNavigation([
        { name: 'Home' },
        { name: 'GameHome', params: { gameId: 'half' } },
        { name: 'Scorecard', params: { gameId: 'half' } },
      ]);

      await render(scorecardElement('half', nav.navigate, nav));

      await fireEvent.press(await screen.findByTestId('scorecard-bridge'));
      expect(screen.queryByTestId('submit-scorecard')).toBeNull();
      expect(nav.navigate).toHaveBeenCalledWith('Hole', { gameId: 'back9-game', holeNumber: 10 });
    });

    // #3174: gruppa gikk ut på hull 10.
    it.each<[string, number[], string, string, object]>([
      ['hull 10–18 er ført', [10, 11, 12, 13, 14, 15, 16, 17, 18], 'Gjennomgå og lever', 'push', ['Scorecard', { gameId: 'back9-game' }]],
      ['hull 12 er neste', [10, 11], 'Gå til hull 12', 'navigate', ['Hole', { gameId: 'back9-game', holeNumber: 12 }]],
    ])('første halvdel, %s: knappen', async (_what, back, label, via, target) => {
      mockState.back = back;
      mockState.bundle = half('front9', sibling('back9')) as never;
      mockState.scores = scored(1, 9);
      const push = jest.fn();
      const nav = stackNavigation([{ name: 'Home' }, { name: 'Scorecard', params: { gameId: 'half' } }]);
      await render(scorecardElement('half', nav.navigate, { ...nav, push }));
      await waitFor(() => expect(screen.getByTestId('scorecard-bridge')).toHaveTextContent(label));
      await fireEvent.press(screen.getByTestId('scorecard-bridge'));
      expect((via === 'push' ? push : nav.navigate).mock.calls).toEqual([target]);
      mockState.back = undefined;
    });

    it('andre halvdel leverer på sine ni hull, og sier at det gjelder hele runden', async () => {
      mockState.bundle = half('back9', sibling('front9')) as never;
      mockState.scores = scored(10, 18);

      await render(scorecardElement('half', jest.fn()));

      await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
      expect(screen.getByTestId('scorecard-whole-round')).toBeTruthy();
      expect(screen.getByTestId('round-done-greeting')).toBeTruthy();
    });

    // #3174: leveringen skriver ingenting i et avsluttet spill.
    it('hull 1–9 er avsluttet: «Lever» står, uten linja om hele runden', async () => {
      mockState.bundle = half('back9', { ...sibling('front9'), status: 'finished' }) as never;
      mockState.scores = scored(10, 18);

      await render(scorecardElement('half', jest.fn()));

      await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
      expect(screen.queryByTestId('scorecard-whole-round')).toBeNull();
    });

    // #3174: teksten og knappen følger hullet gruppa sluttet på, også når det er i det andre spillet.
    it.each([
      ['hull 10', '2026-09-01T12:00:00.000Z', 9, 'front9-game'],
      ['hull 1', '2026-09-01T08:00:00.000Z', 18, 'half'],
    ])('gruppa startet på %s: runden er ferdig på siste hull, og «Tilbake til hull» går dit', async (_start, frontAt, last, gameId) => {
      mockState.frontAt = frontAt;
      mockState.bundle = half('back9', sibling('front9')) as never;
      mockState.scores = scored(10, 18);
      const nav = stackNavigation([{ name: 'Home' }, { name: 'Scorecard', params: { gameId: 'half' } }]);
      await render(scorecardElement('half', nav.navigate, nav));
      expect(await screen.findByText(`Hull ${last} · runden er ferdig`)).toBeTruthy();
      expect(screen.getByTestId('round-done-back')).toHaveTextContent(`Tilbake til hull ${last}`);
      await fireEvent.press(screen.getByTestId('round-done-back'));
      expect(nav.navigate).toHaveBeenCalledWith('Hole', expect.objectContaining({ gameId, holeNumber: last }));
      mockState.frontAt = undefined;
    });

    // #3174: gruppa gikk ut på hull 10. Leveringen låser også hull 1–9, så de tomme hullene der teller i spørsmålet.
    describe('hull 1–9 gjenstår', () => {
      const { seedGameScores } = require('../data/seedScores') as { seedGameScores: jest.Mock };
      let alert: jest.SpyInstance;
      beforeEach(() => {
        alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
        mockState.bundle = half('back9', sibling('front9')) as never;
        mockState.scores = scored(10, 18);
      });
      afterEach(() => {
        alert.mockRestore();
        mockState.front = [1, 2, 3, 4, 5, 6, 7, 8, 9];
        seedGameScores.mockImplementation(async () => 0);
      });

      it.each([
        ['ingen er ført', [], 9],
        ['to mangler', [1, 2, 3, 4, 5, 6, 7], 2],
      ])('%s: spørsmålet teller dem, og runden er ikke ferdig', async (_what, front, count) => {
        mockState.front = front;
        await render(scorecardElement('half', jest.fn()));
        await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
        expect(screen.queryByTestId('round-done-greeting')).toBeNull();
        await fireEvent.press(screen.getByTestId('submit-scorecard'));
        expect(alert.mock.calls[0]![1]).toContain(`${count} hull står uten slag`);
      });

      it('til slagene der er hentet, er leveringen sperret, og «Prøv igjen» henter dem', async () => {
        mockState.front = [];
        seedGameScores.mockImplementation(async (id: string) => {
          if (id === 'front9-game') throw new Error('uten nett');
          return 0;
        });
        await render(scorecardElement('half', jest.fn()));
        const retry = await screen.findByTestId('scores-retry');
        expect(screen.queryByTestId('submit-scorecard')).toBeNull();

        mockState.front = [1, 2, 3, 4, 5, 6, 7, 8, 9];
        seedGameScores.mockImplementation(async () => 0);
        await fireEvent.press(retry);
        await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
        expect(screen.getByTestId('round-done-greeting')).toBeTruthy();
      });

      it('et hull ført på telefonen teller med en gang kortet får fokus, også mens nettet er tregt', async () => {
        mockState.front = [1, 2, 3, 4, 5, 6, 7, 8];
        await render(scorecardElement('half', jest.fn()));
        await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
        seedGameScores.mockImplementation(() => new Promise(() => undefined));
        mockState.front = [1, 2, 3, 4, 5, 6, 7, 8, 9];
        await act(async () => { mockFocus.all.forEach((run) => run()); });
        await waitFor(() => expect(screen.getByTestId('round-done-greeting')).toBeTruthy());
      });

      it('hull ført etter at kortet ble åpnet, teller når kortet får fokus igjen', async () => {
        mockState.front = [];
        await render(scorecardElement('half', jest.fn()));
        await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
        expect(screen.queryByTestId('round-done-greeting')).toBeNull();
        mockState.front = [1, 2, 3, 4, 5, 6, 7, 8, 9];
        await act(async () => { mockFocus.all.forEach((run) => run()); });
        await waitFor(() => expect(screen.getByTestId('round-done-greeting')).toBeTruthy());
      });
    });

    // #3174: en gjest leverer ikke selv. Nettets leveringsside har den samme knappen.
    describe('mitt kort er levert, gjestens står igjen', () => {
      const { submitCard } = require('../data/submitCard') as { submitCard: jest.Mock };
      const nine = [1, 2, 3, 4, 5, 6, 7, 8, 9];
      const delivered = '2026-09-01T12:32:00.000Z';
      const rig = (isGuest: boolean, frontOther: number[], backOther: number, mine: string | null = delivered) => {
        const b = half('back9', sibling('front9', mine));
        mockState.bundle = {
          ...b,
          game: { ...b.game, tournamentId: 'cup-1' },
          players: b.players.map((p) => (p.userId === 'me' ? { ...p, submittedAt: mine } : { ...p, isGuest })),
        } as never;
        mockState.scores = [
          ...scored(10, 18),
          ...scored(10, backOther).map((s) => ({ ...s, id: s.id.replace('#me#', '#other#'), userId: 'other' })),
        ];
        mockState.frontOther = frontOther;
      };
      afterEach(() => { mockState.frontOther = undefined; });

      it('alle 18 hullene er ført: knappen leverer kortet', async () => {
        rig(true, nine, 18);
        submitCard.mockClear();
        await render(scorecardElement('half', jest.fn()));
        await waitFor(() => expect(screen.getByTestId('deliver-for-flight')).toBeEnabled());
        await fireEvent.press(screen.getByTestId('deliver-for-flight'));
        expect(submitCard).toHaveBeenCalledWith('half', ['other'], undefined, []);
      });

      it.each<[string, Parameters<typeof rig>]>([
        ['et hull mangler på hull 1–9', [true, nine.slice(1), 18]],
        ['et hull mangler på hull 10–18', [true, nine, 17]],
        ['makkeren har konto', [false, nine, 18]],
        ['mitt kort er ikke levert: gjestens går med det', [true, nine, 18, null]],
      ])('ingen knapp: %s', async (_what, args) => {
        rig(...args);
        await render(scorecardElement('half', jest.fn()));
        await act(async () => undefined);
        expect(screen.queryByTestId('deliver-for-flight')).toBeNull();
        expect(screen.queryByTestId('submit-flight')).toBeNull();
      });
    });

    // Leveringen fryser også første halvdel. En retting på hull 1–9 som står i
    // køen, ville da blitt avvist av serveren og gått tapt.
    it('et slag i køen for første halvdel holder leveringen på andre halvdel igjen', async () => {
      mockState.bundle = half('back9', sibling('front9')) as never;
      mockState.scores = scored(10, 18);
      mockState.queue = Promise.resolve([
        {
          id: 'front9-game:me:3',
          scoreId: 'front9-game:me:3',
          attemptCount: 0,
          lastError: null,
          createdAt: '2026-09-01T10:00:00.000Z',
          abandonedAt: null,
        },
      ]);

      await render(scorecardElement('half', jest.fn()));

      await waitFor(() => expect(screen.getByTestId('queue-guard')).toBeTruthy());
      expect(screen.getByTestId('submit-scorecard')).toBeDisabled();
    });

    const queued = (scoreId: string, abandonedAt: string | null = null) => ({
      id: scoreId,
      scoreId,
      attemptCount: 0,
      lastError: null,
      createdAt: '2026-09-01T10:00:00.000Z',
      abandonedAt,
    });

    // Evaluatoren på #2752: første fokus starter drainen før bundelen er lest. En
    // telling fra den runden kjente ikke første halvdel, og åpnet knappen med
    // slaget fortsatt i køen.
    it('en drain som startet før bundelen var lest, åpner ikke knappen igjen', async () => {
      let endFirstDrain: () => void = () => undefined;
      (drainQueue as jest.Mock).mockImplementationOnce(
        () => new Promise<void>((resolve) => { endFirstDrain = resolve; }),
      );
      mockState.bundle = half('back9', sibling('front9')) as never;
      mockState.scores = scored(10, 18);
      mockState.queue = Promise.resolve([queued('front9-game:me:3')]);

      await render(scorecardElement('half', jest.fn()));
      await waitFor(() => expect(screen.getByTestId('queue-guard')).toBeTruthy());

      await act(async () => { endFirstDrain(); });

      expect(screen.getByTestId('queue-guard')).toBeTruthy();
      expect(screen.getByTestId('submit-scorecard')).toBeDisabled();
    });

    it('knappen er sperret fra første tegning med bundelen, til køen er lest med første halvdel', async () => {
      let landBundle: (bundle: unknown) => void = () => undefined;
      const pending = new Promise((resolve) => { landBundle = resolve; });
      (loadGameBundle as jest.Mock).mockImplementationOnce(() => pending);
      (refreshGameBundle as jest.Mock).mockImplementationOnce(() => pending);
      mockState.scores = scored(10, 18);
      mockState.queue = Promise.resolve([queued('front9-game:me:3')]);

      await render(scorecardElement('half', jest.fn()));
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });

      let endRead: (rows: unknown[]) => void = () => undefined;
      mockState.queue = new Promise((resolve) => { endRead = resolve; });
      await act(async () => { landBundle(half('back9', sibling('front9'))); });

      await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeTruthy());
      expect(screen.getByTestId('submit-scorecard')).toBeDisabled();

      await act(async () => { endRead([queued('front9-game:me:3')]); });
      await waitFor(() => expect(screen.getByTestId('queue-guard')).toBeTruthy());
      expect(screen.getByTestId('submit-scorecard')).toBeDisabled();
    });

    it.each([
      ['køen er tom', []],
      ['slaget er satt i karantene: det kommer aldri ut, og skal ikke låse spilleren', [queued('front9-game:me:3', '2026-09-01T11:00:00.000Z')]],
      ['slaget hører til et helt annet spill', [queued('annet-spill:me:3')]],
    ])('andre halvdel leverer når %s', async (_label, rows) => {
      mockState.bundle = half('back9', sibling('front9')) as never;
      mockState.scores = scored(10, 18);
      mockState.queue = Promise.resolve(rows);

      await render(scorecardElement('half', jest.fn()));

      await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
      expect(screen.queryByTestId('queue-guard')).toBeNull();
    });

    it.each<[string, NamedSegment, ReturnType<typeof sibling> | null]>([
      ['et vanlig spill', 'full', null],
      ['andre halvdel uten søsken', 'back9', null],
      ['første halvdel med andre halvdel levert', 'front9', sibling('back9', '2026-09-01T12:00:00.000Z')],
    ])('%s holdes igjen bare av egne slag', async (_label, segment, siblingRow) => {
      const holes = segment === 'front9' ? scored(1, 9) : segment === 'back9' ? scored(10, 18) : scored(1, 18);
      mockState.bundle = half(segment, siblingRow) as never;
      mockState.scores = holes;
      mockState.queue = Promise.resolve([queued('annet-spill:me:3'), queued('front9-game:me:3'), queued('back9-game:me:12')]);

      await render(scorecardElement('half', jest.fn()));
      await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
      await screen.unmount();

      mockState.queue = Promise.resolve([queued('half:me:3')]);
      await render(scorecardElement('half', jest.fn()));
      await waitFor(() => expect(screen.getByTestId('queue-guard')).toBeTruthy());
      expect(screen.getByTestId('submit-scorecard')).toBeDisabled();
    });

    it('et hull mangler i andre halvdel: ingen oppsummering ennå', async () => {
      mockState.bundle = half('back9', null) as never;
      mockState.scores = scored(10, 17);

      await render(scorecardElement('half', jest.fn()));

      await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeTruthy());
      expect(screen.queryByTestId('round-done-greeting')).toBeNull();
      expect(screen.queryByTestId('scorecard-whole-round')).toBeNull();
    });

    it('en avledet kamp har ikke noe kort, og går tilbake til spillets side', async () => {
      mockState.bundle = half('back9', null, 'host') as never;
      const nav = stackNavigation([
        { name: 'Home' },
        { name: 'GameHome', params: { gameId: 'half' } },
        { name: 'Scorecard', params: { gameId: 'half' } },
      ]);

      await render(scorecardElement('half', nav.navigate, nav));

      await waitFor(() => expect(nav.popTo).toHaveBeenCalledWith('GameHome', { gameId: 'half' }));
    });

    it('en avledet kamp med en annen skjerm i front: den skjermen blir stående', async () => {
      mockState.bundle = half('back9', null, 'host') as never;
      const nav = stackNavigation([
        { name: 'Home' },
        { name: 'GameHome', params: { gameId: 'half' } },
        { name: 'Scorecard', params: { gameId: 'half' } },
      ]);
      nav.isFocused.mockReturnValue(false);

      await render(scorecardElement('half', nav.navigate, nav));

      // The bundle lands, and the effect runs.
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(nav.popTo).not.toHaveBeenCalled();
      expect(nav.replace).not.toHaveBeenCalled();
    });
  });

  // K11-3 (#3042): et slag serveren avviste, på et kort leveringen ikke låser,
  // sperrer bare til en tømming er ferdig etter fokus. Da har det fått ett
  // forsøk til. Regelen er `isBlockingDelivery` sin (queueScope.test.ts); her
  // låses koblingen: fokus, tømming, kortene i `alsoFor` og lagformatet.
  describe('et avvist slag på et kort leveringen ikke låser (K11-3)', () => {
    // Fire aktive uten flight: jeg kan føre for alle. Jeg har ført mitt kort og
    // makkerens, så makkeren går med i leveringen (`alsoFor`). Den tredje har
    // jeg ikke ført for.
    const fourBundle = {
      ...mockRevealBundle,
      game: { ...mockRevealBundle.game, id: 'game-k11', scoreVisibility: 'live' },
      players: [
        { ...PLAYER_BASE, userId: 'me', name: 'Meg Selv', teamNumber: null, courseHandicap: 20 },
        { ...PLAYER_BASE, userId: 'makker', name: 'Makker Makkersen', teamNumber: null, courseHandicap: 10 },
        { ...PLAYER_BASE, userId: 'tredje', name: 'Tredje Tredjesen', teamNumber: null, courseHandicap: 10 },
        { ...PLAYER_BASE, userId: 'fjerde', name: 'Fjerde Fjerdesen', teamNumber: null, courseHandicap: 10 },
      ],
    };
    const card = (gameId: string, userId: string) =>
      Array.from({ length: 18 }, (_, i) => ({
        id: `${gameId}:${userId}:${i + 1}`,
        gameId,
        userId,
        holeNumber: i + 1,
        strokes: 4,
        putts: null,
        enteredBy: 'me',
        clientUpdatedAt: '2026-09-01T10:00:00.000Z',
        serverUpdatedAt: '2026-09-01T10:00:00.000Z',
      }));
    const refused = (scoreId: string) => ({
      id: scoreId,
      scoreId,
      attemptCount: 5,
      lastError: REFUSED_WRITE_ERROR,
      createdAt: '2026-09-01T10:00:00.000Z',
      abandonedAt: null,
    });
    // Tømmingen ved fokus blir ferdig nå.
    const drainFinishes = () =>
      (drainQueue as jest.Mock).mockImplementation(async () => {
        mockState.lastDrain = { at: new Date().toISOString() };
      });
    // Fokus-kjeden (tøm, les køen, last kortet) har gått ferdig.
    const afterFocusChain = async () => {
      await waitFor(() => expect(drainQueue).toHaveBeenCalled());
      await act(async () => {});
      await act(async () => {});
    };

    beforeEach(() => {
      (drainQueue as jest.Mock).mockImplementation(async () => undefined);
      mockState.bundle = fourBundle;
      mockState.scores = [...card('game-k11', 'me'), ...card('game-k11', 'makker')];
    });

    it('før en tømming etter fokus er knappen sperret', async () => {
      mockState.queue = Promise.resolve([refused('game-k11:tredje:18')]);

      await render(scorecardElement('game-k11', jest.fn()));
      await afterFocusChain();

      expect(screen.getByTestId('queue-guard')).toBeTruthy();
      expect(screen.getByTestId('submit-flight')).toBeDisabled();
    });

    it('etter tømmingen åpner knappen: kortet til den tredje leveres ikke', async () => {
      drainFinishes();
      mockState.queue = Promise.resolve([refused('game-k11:tredje:18')]);

      await render(scorecardElement('game-k11', jest.fn()));

      await waitFor(() => expect(screen.getByTestId('submit-flight')).toBeEnabled());
      expect(screen.queryByTestId('queue-guard')).toBeNull();
    });

    it('samme slag for makkeren i leveringen: knappen er fortsatt sperret', async () => {
      drainFinishes();
      mockState.queue = Promise.resolve([refused('game-k11:makker:18')]);

      await render(scorecardElement('game-k11', jest.fn()));
      await afterFocusChain();

      expect(screen.getByTestId('queue-guard')).toBeTruthy();
      expect(screen.getByTestId('submit-flight')).toBeDisabled();
    });

    // Andre halvdel av en delt cup-dag leverer også første halvdel (#1466), og
    // hele laget der når den er et énball-lagformat. Lagets slag ligger på
    // kapteinens id, som ikke står blant kortene under. Regelen er
    // `queueGateCards` (teamDelivery.test.ts); her låses koblingen til søskenet.
    it.each([
      ['første halvdel er et lagformat der jeg har lag: fortsatt sperret', 'greensome_matchplay', false],
      ['første halvdel er per spiller: knappen åpner', 'best_ball', true],
    ])('delt cup-dag, %s', async (_label, siblingMode, opens) => {
      drainFinishes();
      mockState.bundle = {
        ...mockRevealBundle,
        game: { ...mockRevealBundle.game, id: 'half', scoreVisibility: 'live', holeRange: { from: 10, to: 18 } },
        segmentSibling: { gameId: 'front9-game', gameMode: siblingMode, holeSegment: 'front9', mySubmittedAt: null, myTeamNumber: 1 },
      } as never;
      mockState.scores = card('half', 'me').filter((score) => score.holeNumber >= 10);
      mockState.queue = Promise.resolve([refused('front9-game:kaptein:3')]);

      await render(scorecardElement('half', jest.fn()));
      await afterFocusChain();

      if (opens) {
        await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
      } else {
        expect(screen.getByTestId('queue-guard')).toBeTruthy();
        expect(screen.getByTestId('submit-scorecard')).toBeDisabled();
      }
    });

    // #3174: knappen leverer gjestens kort i begge spillene.
    it('delt cup-dag, et slag på gjestens kort på hull 3: knappen for kortet er fortsatt sperret', async () => {
      drainFinishes();
      const at = '2026-09-01T12:32:00.000Z';
      mockState.bundle = {
        ...mockRevealBundle,
        game: { ...mockRevealBundle.game, id: 'half', scoreVisibility: 'live', holeRange: { from: 10, to: 18 }, tournamentId: 'cup-1' },
        players: mockRevealBundle.players.map((p) => (p.userId === 'me' ? { ...p, submittedAt: at } : { ...p, isGuest: true })),
        segmentSibling: { gameId: 'front9-game', gameMode: 'best_ball', holeSegment: 'front9', mySubmittedAt: at, myTeamNumber: null },
      } as never;
      mockState.scores = [...card('half', 'me'), ...card('half', 'other')].filter((score) => score.holeNumber >= 10);
      mockState.frontOther = [1, 2, 3, 4, 5, 6, 7, 8, 9];
      mockState.queue = Promise.resolve([refused('front9-game:other:3')]);
      await render(scorecardElement('half', jest.fn()));
      await afterFocusChain();
      await waitFor(() => expect(screen.getByTestId('deliver-for-flight')).toBeDisabled());
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
      expect(screen.getByTestId('deliver-for-flight')).toBeDisabled();
      mockState.frontOther = undefined;
    });

    it('i et lagformat låser leveringen hele laget: knappen er fortsatt sperret', async () => {
      drainFinishes();
      mockState.bundle = mockBundle;
      mockState.scores = card('game-1', 'me');
      mockState.queue = Promise.resolve([refused('game-1:rival-a:18')]);

      await render(scorecardElement('game-1', jest.fn()));
      await afterFocusChain();

      expect(screen.getByTestId('queue-guard')).toBeTruthy();
      expect(screen.getByTestId('submit-team-card')).toBeDisabled();
    });
  });

  // #3174, #3199: et tomt hull på et kort i en cup eller et sluttspill kan la en match stå uten vinner.
  it.each([
    ['lagkortet i en cup', 'team', 'cup', 'submit-team-card', true],
    ['eget kort i en cup', 'own', 'cup', 'submit-scorecard', true],
    ['eget kort i et sluttspill', 'knockout', null, 'submit-scorecard', true],
    ['et kort utenfor en cup', 'own', null, 'submit-scorecard', false],
  ])('spørsmålet om hull uten slag, %s', async (_what, kind, tournamentId, button, warns) => {
    const { Alert } = require('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const cup = cupBundle();
    const knockout = { ...cup, players: cup.players.map((p) => ({ ...p, userId: p.userId === 'selma' ? 'me' : p.userId })) };
    const base = kind === 'team' ? mockBundle : kind === 'own' ? mockRevealBundle : knockout;
    mockState.bundle = {
      ...base,
      game: { ...base.game, id: 'tomt', scoreVisibility: 'live', tournamentId, isRoundCard: kind !== 'knockout' },
    } as never;
    mockState.scores = Array.from({ length: 17 }, (_, i) => ({
      id: `tomt:me:${i + 1}`, gameId: 'tomt', userId: 'me', holeNumber: i + 1, strokes: 4, putts: null,
      enteredBy: 'me', clientUpdatedAt: '2026-09-01T10:00:00.000Z', serverUpdatedAt: null,
    }));
    mockState.queue = Promise.resolve([]);
    await render(scorecardElement('tomt', jest.fn()));
    await waitFor(() => expect(screen.getByTestId(button)).toBeEnabled());
    await fireEvent.press(screen.getByTestId(button));
    const question = String(alert.mock.calls[0]![1]);
    // One hole is «Det», more are «De», and the title is the web's.
    expect(question).toContain(kind === 'team' ? '18 hull står uten slag. De blir stående' : '1 hull står uten slag. Det blir stående');
    expect(alert.mock.calls[0]![0]).toBe(kind === 'team' ? 'Levere lagets kort?' : 'Levere scorekortet?');
    expect(question.includes('matchen kan bli stående uten vinner')).toBe(warns);
    alert.mockRestore();
  });

  // #3174: en match er ofte avgjort før hull 18, og en gjest kan ikke levere selv.
  describe('en gjest med tomme hull', () => {
    const { submitCard } = require('../data/submitCard') as { submitCard: jest.Mock };
    const { seedGameScores } = require('../data/seedScores') as { seedGameScores: jest.Mock };
    let alert: jest.SpyInstance;
    beforeEach(() => {
      submitCard.mockClear();
      alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    });
    afterEach(() => {
      alert.mockRestore();
      seedGameScores.mockImplementation(async () => 0);
    });
    const open = async (opts: { mine?: string | null; guest?: boolean; full?: boolean; game?: object } = {}) => {
      const mine = opts.mine === undefined ? '2026-09-01T12:32:00.000Z' : opts.mine;
      mockState.bundle = {
        ...mockRevealBundle,
        game: { ...mockRevealBundle.game, id: 'rk', gameMode: 'solo_strokeplay', modeConfig: { kind: 'solo_strokeplay', team_size: 1 }, scoreVisibility: 'live', tournamentId: 'cup', isRoundCard: true, ...opts.game },
        players: [
          ...mockRevealBundle.players,
          ...(opts.full ? [{ ...mockRevealBundle.players.find((player) => player.userId === 'other')!, userId: 'even', name: 'Even Moe', nickname: null }] : []),
        ].map((player) => ({
          ...player,
          submittedAt: player.userId === 'me' ? mine : null,
          isGuest: player.userId === 'other' && opts.guest !== false,
        })),
      } as never;
      const row = (userId: string) => (holeNumber: number) => ({
        id: `rk:${userId}:${holeNumber}`, gameId: 'rk', userId, holeNumber, strokes: 4, putts: null,
        enteredBy: 'me', clientUpdatedAt: '2026-09-01T10:00:00.000Z', serverUpdatedAt: null,
      });
      const holes = Array.from({ length: 18 }, (_, i) => i + 1);
      mockState.scores = [...holes.map(row('me')), ...holes.filter((n) => n < 17).map(row('other')), ...(opts.full ? holes.map(row('even')) : [])];
      mockState.queue = Promise.resolve([]);
      const navigate = jest.fn();
      await render(scorecardElement('rk', navigate));
      return navigate;
    };

    it('spør først, og leverer når jeg svarer ja', async () => {
      await open();
      await waitFor(() => expect(screen.getByTestId('deliver-for-flight')).toBeEnabled());
      expect(screen.getByTestId('flight-empty-holes')).toHaveTextContent(/mangler slag på 2 hull\./);
      await fireEvent.press(screen.getByTestId('deliver-for-flight'));
      expect(submitCard).not.toHaveBeenCalled();
      const [title, text, buttons] = alert.mock.calls[0]! as [string, string, { text: string; onPress: () => void }[]];
      expect(title).toMatch(/^Levere for .+\?$/);
      expect(text).toMatch(/mangler slag på 2 hull\. De blir stående som ikke spilt\. Dette kan bare angres av arrangøren\./);
      expect(text).toContain('matchen kan bli stående uten vinner');
      await act(async () => buttons.find((b) => b.text === 'Lever likevel')!.onPress());
      expect(submitCard).toHaveBeenCalledWith('rk', ['other'], undefined, ['other']);
    });

    it.each(['solo_strokeplay', 'stableford', 'modified_stableford', 'best_ball'])('en vanlig runde, %s: det samme, uten linja om matchen', async (gameMode) => {
      await open({ game: { gameMode, modeConfig: null, tournamentId: null, isRoundCard: false } });
      await waitFor(() => expect(screen.getByTestId('deliver-for-flight')).toBeEnabled());
      expect(screen.getByTestId('flight-empty-holes')).toHaveTextContent(/mangler slag på 2 hull\./);
      await fireEvent.press(screen.getByTestId('deliver-for-flight'));
      const [, text, buttons] = alert.mock.calls[0]! as [string, string, { text: string; onPress: () => void }[]];
      expect(text).toMatch(/mangler slag på 2 hull\. De blir stående som ikke spilt\./);
      expect(text).not.toContain('matchen');
      await act(async () => buttons.find((b) => b.text === 'Lever likevel')!.onPress());
      expect(submitCard).toHaveBeenCalledWith('rk', ['other'], undefined, ['other']);
    });

    it('en vanlig runde før mitt kort er levert: gjesten blir ikke med', async () => {
      await open({ mine: null, game: { gameMode: 'stableford', modeConfig: null, tournamentId: null, isRoundCard: false } });
      await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
      await fireEvent.press(screen.getByTestId('submit-scorecard'));
      expect(submitCard).toHaveBeenCalledWith('rk', [], undefined, []);
    });

    it('et fullt kort leveres for seg, uten spørsmål om gjestens tomme hull', async () => {
      await open({ full: true });
      await waitFor(() => expect(screen.getByTestId('deliver-for-flight')).toBeEnabled());
      expect(screen.getByTestId('deliver-for-flight')).toHaveTextContent('Lever for Even Moe');
      await fireEvent.press(screen.getByTestId('deliver-for-flight'));
      expect(alert).not.toHaveBeenCalled();
      expect(submitCard).toHaveBeenCalledWith('rk', ['even'], undefined, []);
    });

    it('og gjesten har sin egen knapp, som spør', async () => {
      await open({ full: true });
      await waitFor(() => expect(screen.getByTestId('deliver-with-empty-holes')).toBeEnabled());
      expect(screen.getAllByTestId('flight-delivery')).toHaveLength(2);
      await fireEvent.press(screen.getByTestId('deliver-with-empty-holes'));
      const [title, , buttons] = alert.mock.calls[0]! as [string, string, { text: string; onPress: () => void }[]];
      expect(title).not.toContain('Even');
      await act(async () => buttons.find((b) => b.text === 'Lever likevel')!.onPress());
      expect(submitCard).toHaveBeenCalledWith('rk', ['other'], undefined, ['other']);
    });

    it('før slagene er hentet, sier kortet ikke at hullene er tomme', async () => {
      seedGameScores.mockImplementation(() => new Promise(() => undefined));
      await open();
      await waitFor(() => expect(screen.getByTestId('deliver-for-flight')).toHaveTextContent('Henter scorekortet …'));
      expect(screen.getByTestId('deliver-for-flight')).toBeDisabled();
      expect(screen.queryByTestId('flight-empty-holes')).toBeNull();
    });

    it('feiler hentingen, sier kortet heller ikke det', async () => {
      seedGameScores.mockImplementation(async () => {
        throw new Error('uten nett');
      });
      await open();
      await waitFor(() => expect(screen.getByTestId('scores-not-fetched')).toBeTruthy());
      expect(screen.queryByTestId('flight-empty-holes')).toBeNull();
    });

    it('veien tilbake til hullene går til det første tomme', async () => {
      const navigate = await open();
      await waitFor(() => expect(screen.getByTestId('scorecard-edit-group')).toHaveTextContent('Før slag for gruppa'));
      await fireEvent.press(screen.getByTestId('scorecard-edit-group'));
      expect(navigate).toHaveBeenCalledWith('Hole', expect.objectContaining({ gameId: 'rk', holeNumber: 17 }));
    });

    it('går ikke med i min egen levering, og en med konto leverer selv', async () => {
      await open({ mine: null });
      await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
      expect(screen.queryByTestId('flight-delivery')).toBeNull();
      expect(screen.queryByTestId('scorecard-edit-group')).toBeNull();
      await screen.unmount();
      await open({ guest: false });
      await waitFor(() => expect(screen.getByTestId('scorecard-edit-group')).toBeTruthy());
      expect(screen.queryByTestId('deliver-for-flight')).toBeNull();
    });
  });

  // Første gang kortet åpnes på telefonen, ligger slagene bare på serveren.
  describe('slagene er ikke hentet ennå (#3174)', () => {
    const strokes = (holes: number) =>
      Array.from({ length: holes }, (_, i) => ({
        id: `ny:me:${i + 1}`, gameId: 'ny', userId: 'me', holeNumber: i + 1, strokes: 4, putts: null,
        enteredBy: 'me', clientUpdatedAt: '2026-09-01T10:00:00.000Z', serverUpdatedAt: null,
      }));
    const { seedGameScores } = require('../data/seedScores') as { seedGameScores: jest.Mock };
    let answer: { resolve: (rows: number) => void; reject: (err: Error) => void };
    let alert: jest.SpyInstance | undefined;

    beforeEach(() => {
      seedGameScores.mockImplementation(() => new Promise((resolve, reject) => (answer = { resolve, reject })));
      mockState.bundle = { ...mockRevealBundle, game: { ...mockRevealBundle.game, id: 'ny', scoreVisibility: 'live' } } as never;
      mockState.queue = Promise.resolve([]);
      mockState.scores = [];
    });
    afterEach(() => {
      alert?.mockRestore();
      seedGameScores.mockImplementation(async () => 0);
    });

    const open = async () => {
      alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      await render(scorecardElement('ny', jest.fn()));
    };
    const button = () => screen.getByTestId('submit-scorecard');
    const waiting = () => waitFor(() => expect(button()).toHaveTextContent('Henter scorekortet …'));
    const failed = () => waitFor(() => expect(screen.getByTestId('scores-not-fetched')).toHaveTextContent(SEED_FAILED_TEXT));
    /** Leveringen er åpen, og spørsmålet teller hullene som faktisk er tomme. */
    const asksAboutFourHoles = async () => {
      await waitFor(() => expect(button()).toBeEnabled());
      expect(button()).toHaveTextContent('Lever scorekort');
      expect(screen.queryByTestId('scores-not-fetched')).toBeNull();
      await fireEvent.press(button());
      expect(alert!.mock.calls[0]![1]).toContain('4 hull står uten slag');
    };
    const arrive = () => act(async () => { mockState.scores = strokes(14); answer.resolve(14); });
    const fail = () => act(async () => answer.reject(new Error('uten nett')));

    it('leveringen venter, og spør om hullene når hentingen svarer', async () => {
      await open();
      await waiting();
      expect(button()).toBeDisabled();
      await arrive();
      await asksAboutFourHoles();
    });

    it('feiler hentingen, står «Prøv igjen» der leveringen sto, til slagene er hentet', async () => {
      await open();
      await waiting();
      await fail();
      await failed();
      expect(screen.queryByTestId('submit-scorecard')).toBeNull();

      await fireEvent.press(screen.getByText('Prøv igjen'));
      await waiting();
      expect(button()).toBeDisabled();
      await fail();
      await failed();
      expect(alert).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByText('Prøv igjen'));
      await arrive();
      await asksAboutFourHoles();
    });

    it('kommer svaret etter taket, åpner leveringen uten et trykk', async () => {
      jest.useFakeTimers();
      try {
        await open();
        await waiting();
        await act(async () => { jest.advanceTimersByTime(GAME_BUNDLE_TIMEOUT_MS); });
        await failed();
        await arrive();
        await asksAboutFourHoles();
      } finally {
        jest.useRealTimers();
      }
    });

    it('et kort uten tomme hull leveres som før, også når hentingen feilet', async () => {
      mockState.scores = strokes(18);
      await open();
      await fail();
      await waitFor(() => expect(button()).toBeEnabled());
      expect(screen.queryByTestId('scores-not-fetched')).toBeNull();
    });

    it('et kort uten tomme hull venter ikke', async () => {
      mockState.scores = strokes(18);
      await render(scorecardElement('ny', jest.fn()));
      await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
    });
  });

  // #3174: makkeren leverte mens telefonen var uten nett. Databasen avviser slagene i
  // køen, og hullene blir tomme. Leveringen må se det før den åpner.
  describe('køen byttet ut slag på kortet', () => {
    // Lagets slag ligger på kapteinens rad, og kapteinen er makkeren.
    const strokes = (holes: number) =>
      Array.from({ length: holes }, (_, i) => ({
        id: `${GAME_ID}:makker:${i + 1}`, gameId: GAME_ID, userId: 'makker', holeNumber: i + 1, strokes: 4, putts: null,
        enteredBy: 'me', clientUpdatedAt: '2026-09-01T10:00:00.000Z', serverUpdatedAt: null,
      }));
    const waiting = { id: `${GAME_ID}:makker:14`, scoreId: `${GAME_ID}:makker:14`, attemptCount: 0, lastError: null, createdAt: '2026-09-01T10:00:00.000Z', abandonedAt: null };

    it('leveringen åpner først når kortet er lest på nytt, og spør om hullene uten slag', async () => {
      const { Alert } = require('react-native');
      const { listScoresForGame } = require('../data/db') as { listScoresForGame: jest.Mock };
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      mockState.scores = strokes(18);
      mockState.queue = Promise.resolve([waiting]);
      await render(scorecardElement(GAME_ID, jest.fn()));
      await waitFor(() => expect(screen.getByTestId('queue-guard')).toBeTruthy());

      // Køen er tom, men kortet er ikke lest på nytt ennå.
      let read!: (rows: unknown[]) => void;
      listScoresForGame.mockImplementation(() => new Promise((resolve) => (read = resolve)));
      const before = listScoresForGame.mock.calls.length;
      mockState.queue = Promise.resolve([]);
      await waitFor(() => expect(listScoresForGame.mock.calls.length).toBeGreaterThan(before), { timeout: 4000 });
      expect(screen.getByTestId('submit-team-card')).toBeDisabled();

      listScoresForGame.mockImplementation(async () => mockState.scores);
      mockState.scores = strokes(13);
      await act(async () => read(mockState.scores));
      await waitFor(() => expect(screen.getByTestId('submit-team-card')).toBeEnabled(), { timeout: 4000 });
      await fireEvent.press(screen.getByTestId('submit-team-card'));
      expect(alert.mock.calls[0]![1]).toContain('5 hull står uten slag');
      alert.mockRestore();
    });

    it('beskjeden fra køen gir ny lesing med en gang', async () => {
      const { announceStrokeReplaced } = require('../data/strokeReplaced') as typeof import('../data/strokeReplaced');
      const { listScoresForGame } = require('../data/db') as { listScoresForGame: jest.Mock };
      mockState.scores = strokes(18);
      await render(scorecardElement(GAME_ID, jest.fn()));
      await waitFor(() => expect(screen.getByTestId('submit-team-card')).toBeEnabled());
      const reads = () => listScoresForGame.mock.calls.length;
      const before = reads();
      await act(async () => announceStrokeReplaced('et-annet-spill'));
      expect(reads()).toBe(before);
      await act(async () => announceStrokeReplaced(GAME_ID));
      expect(reads()).toBe(before + 1);
    });

    // Varselet om ny finale (#3199) regnes av slagene her: gamle slag ga gamle finalister.
    it('leser slagene jevnlig, også når ingen har sagt fra', async () => {
      const { listScoresForGame } = require('../data/db') as { listScoresForGame: jest.Mock };
      mockState.scores = strokes(18);
      await render(scorecardElement(GAME_ID, jest.fn()));
      await waitFor(() => expect(screen.getByTestId('submit-team-card')).toBeEnabled());
      const before = listScoresForGame.mock.calls.length;
      await waitFor(() => expect(listScoresForGame.mock.calls.length).toBeGreaterThan(before), { timeout: 4000 });
    });

    // Som på hullsiden: ellers viser kortet seg som åpent når makkeren har levert.
    it('beskjeden fra køen henter også hvem som har levert', async () => {
      const { announceStrokeReplaced } = require('../data/strokeReplaced') as typeof import('../data/strokeReplaced');
      mockState.scores = strokes(18);
      await render(scorecardElement(GAME_ID, jest.fn()));
      await waitFor(() => expect(screen.getByTestId('submit-team-card')).toBeEnabled());
      mockState.bundle = {
        ...mockBundle,
        players: mockBundle.players.map((player) => ({ ...player, submittedAt: '2026-09-01T12:32:00.000Z' })),
      };
      await act(async () => announceStrokeReplaced('et-annet-spill'));
      expect(screen.getByTestId('submit-team-card')).toBeTruthy();
      await act(async () => announceStrokeReplaced(GAME_ID));
      await waitFor(() => expect(screen.queryByTestId('submit-team-card')).toBeNull());
    });

    // Varselet står øverst på kortet, og knappen nederst. Bundelen er hentet kl. 10.00.
    const LOCKED_TEXT = /^Hull 14 og 15: Laget har levert, så endringen kom ikke med\..*\n\n5 hull står uten slag/s;
    const PLAIN_TEXT = /^5 hull står uten slag/;
    it.each([
      ['hullene som ble tomme etter at bundelen ble hentet', [14, 15], '10:05', false, LOCKED_TEXT],
      ['makkeren er fortsatt levert, og mitt eget kort er åpent', [14, 15], '09:55', true, LOCKED_TEXT],
      ['ikke etter at lagets kort er åpnet igjen', [14, 15], '09:55', false, PLAIN_TEXT],
      ['ikke et hull som har et tall', [3], '10:05', false, PLAIN_TEXT],
    ])('spørsmålet under «Lever» sier hvorfor: %s', async (_label, holes, at, mateDelivered, text) => {
      const { Alert } = require('react-native');
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      if (mateDelivered) {
        mockState.bundle = {
          ...mockBundle,
          game: {
            ...mockBundle.game,
            gameMode: 'patsome',
            modeConfig: { kind: 'patsome', team_size: 2, teams_count: 2, patsome_scoring: 'net' },
          },
          players: mockBundle.players.map((player) =>
            player.userId === 'makker' ? { ...player, submittedAt: '2026-09-01T09:50:00.000Z' } : player,
          ),
        };
      }
      mockState.scores = strokes(13).map((row) =>
        mateDelivered && row.holeNumber < 7 ? { ...row, id: `${GAME_ID}:me:${row.holeNumber}`, userId: 'me' } : row,
      );
      mockState.conflicts = holes.map((holeNumber) => ({
        id: `c${holeNumber}`, gameId: GAME_ID, userId: 'makker', holeNumber, teamDelivered: true, forOwnScore: false,
        resolvedAt: `2026-09-01T${at}:00.000Z`,
      }));
      await render(scorecardElement(GAME_ID, jest.fn()));
      const button = () => screen.getByTestId(mateDelivered ? 'submit-scorecard' : 'submit-team-card');
      // Straks knappen åpner, uten å vente på varselet.
      await waitFor(() => expect(button()).toBeEnabled());
      await fireEvent.press(button());
      expect(alert.mock.calls[0]![1]).toMatch(text);
      alert.mockRestore();
    });

    // Bare en levering på mitt lag, i denne runden, forklarer hullene uten slag.
    it.each([
      ['makkeren har levert', { makker: { submittedAt: '2026-09-01T09:50:00.000Z' } }, GAME_ID, LOCKED_TEXT],
      ['makkeren leverte og har trukket seg', { makker: { submittedAt: '2026-09-01T09:50:00.000Z', withdrawnAt: '2026-09-01T09:55:00.000Z' } }, GAME_ID, PLAIN_TEXT],
      ['en motstander har levert', { 'rival-a': { submittedAt: '2026-09-01T09:50:00.000Z' } }, GAME_ID, PLAIN_TEXT],
      ['makkeren har levert, og avslaget er fra en annen runde', { makker: { submittedAt: '2026-09-01T09:50:00.000Z' } }, 'en-annen-runde', PLAIN_TEXT],
    ])('spørsmålet under «Lever», eget kort: %s', async (_label, changed: Record<string, object>, refusedIn, text) => {
      const { Alert } = require('react-native');
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      mockState.bundle = {
        ...mockBundle,
        game: { ...mockBundle.game, gameMode: 'patsome', modeConfig: { kind: 'patsome', team_size: 2, teams_count: 2, patsome_scoring: 'net' } },
        players: mockBundle.players.map((player) => ({ ...player, ...changed[player.userId] })),
      };
      mockState.scores = strokes(13).map((row) => (row.holeNumber < 7 ? { ...row, id: `${GAME_ID}:me:${row.holeNumber}`, userId: 'me' } : row));
      mockState.conflicts = [14, 15].map((holeNumber) => ({
        id: `c${holeNumber}`, gameId: refusedIn, userId: 'makker', holeNumber, teamDelivered: true, forOwnScore: false, resolvedAt: '2026-09-01T09:55:00.000Z',
      }));
      await render(scorecardElement(GAME_ID, jest.fn()));
      await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
      await fireEvent.press(screen.getByTestId('submit-scorecard'));
      expect(alert.mock.calls[0]![1]).toMatch(text);
      alert.mockRestore();
    });

    // Rundekortet sier i `modeConfig` hvilke hull laget deler.
    it.each([
      ['på et hull laget deler: fortsatt sperret', 17, false],
      ['på makkerens egen ball: knappen åpner', 3, true],
    ])('rundekort, et avslag på makkerens rad %s', async (_label, hole, opens) => {
      (drainQueue as jest.Mock).mockImplementation(async () => {
        mockState.lastDrain = { at: new Date().toISOString() };
      });
      mockState.bundle = {
        ...mockBundle,
        game: {
          ...mockBundle.game,
          gameMode: 'solo_strokeplay',
          modeConfig: { kind: 'solo_strokeplay', team_size: 1, team_ball: [{ from: 17, to: 18, format: 'foursomes_matchplay' }] },
        },
      };
      mockState.scores = strokes(18).map((row) => ({ ...row, id: `${GAME_ID}:me:${row.holeNumber}`, userId: 'me' }));
      mockState.queue = Promise.resolve([
        { ...waiting, id: `${GAME_ID}:makker:${hole}`, scoreId: `${GAME_ID}:makker:${hole}`, attemptCount: 1, lastError: REFUSED_WRITE_ERROR },
      ]);
      await render(scorecardElement(GAME_ID, jest.fn()));
      await waitFor(() => expect(mockState.lastDrain).not.toBeNull());
      if (opens) {
        await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled(), { timeout: 4000 });
      } else {
        await act(async () => {});
        await act(async () => {});
        expect(screen.getByTestId('submit-scorecard')).toBeDisabled();
      }
      (drainQueue as jest.Mock).mockImplementation(async () => undefined);
    });

    it('feiler lesingen, er leveringen stengt til en ny lesing lykkes', async () => {
      const { listScoresForGame } = require('../data/db') as { listScoresForGame: jest.Mock };
      const logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      mockState.scores = strokes(18);
      mockState.queue = Promise.resolve([waiting]);
      await render(scorecardElement(GAME_ID, jest.fn()));
      await waitFor(() => expect(screen.getByTestId('queue-guard')).toBeTruthy());

      listScoresForGame.mockImplementation(async () => {
        throw new Error('database is locked');
      });
      const failed = () => logged.mock.calls.filter(([text]) => String(text).includes('useLocalScores')).length;
      mockState.queue = Promise.resolve([]);
      await waitFor(() => expect(failed()).toBeGreaterThan(0), { timeout: 4000 });
      await act(async () => {});
      expect(screen.getByTestId('submit-team-card')).toBeDisabled();

      listScoresForGame.mockImplementation(async () => mockState.scores);
      await waitFor(() => expect(screen.getByTestId('submit-team-card')).toBeEnabled(), { timeout: 4000 });
      logged.mockRestore();
    });

    // I patsome leverer hver spiller sitt eget kort. Makkeren har levert og eier lagets
    // rad, så låsen avviste slaget, men det er ikke gjort opp ennå.
    it('patsome: mitt åpne kort venter på lagets avviste slag, og spør så om hullene som ble tomme', async () => {
      const { Alert } = require('react-native');
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      (drainQueue as jest.Mock).mockImplementation(async () => {
        mockState.lastDrain = { at: new Date().toISOString() };
      });
      mockState.bundle = {
        ...mockBundle,
        game: {
          ...mockBundle.game,
          gameMode: 'patsome',
          modeConfig: { kind: 'patsome', team_size: 2, teams_count: 2, patsome_scoring: 'net' },
        },
        players: mockBundle.players.map((player) =>
          player.userId === 'makker' ? { ...player, submittedAt: '2026-09-01T12:32:00.000Z' } : player,
        ),
      };
      const rows = (holes: number) =>
        strokes(holes).map((row) => (row.holeNumber < 7 ? { ...row, id: `${GAME_ID}:me:${row.holeNumber}`, userId: 'me' } : row));
      mockState.scores = rows(18);
      mockState.queue = Promise.resolve([{ ...waiting, attemptCount: 1, lastError: REFUSED_WRITE_ERROR }]);
      await render(scorecardElement(GAME_ID, jest.fn()));
      await waitFor(() => expect(mockState.lastDrain).not.toBeNull());
      await act(async () => {});
      await act(async () => {});
      expect(screen.getByTestId('queue-guard')).toBeTruthy();
      expect(screen.getByTestId('submit-scorecard')).toBeDisabled();

      mockState.scores = rows(13);
      mockState.queue = Promise.resolve([]);
      await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled(), { timeout: 4000 });
      await fireEvent.press(screen.getByTestId('submit-scorecard'));
      expect(alert.mock.calls[0]![1]).toContain('5 hull står uten slag');
      alert.mockRestore();
      (drainQueue as jest.Mock).mockImplementation(async () => undefined);
    });

    it.each([
      ['lagkort', mockBundle],
      ['eget kort', mockRevealBundle],
    ])('varselet om hvorfor slagene er borte, står på kortet: %s', async (_label, bundle) => {
      mockState.bundle = bundle;
      mockState.conflicts = [{ id: 'c', gameId: bundle.game.id, userId: 'makker', holeNumber: 14, teamDelivered: true, forOwnScore: false }];
      await render(scorecardElement(bundle.game.id, jest.fn()));
      await waitFor(() => expect(screen.getByTestId('conflict-notice')).toBeTruthy());
    });
  });

  // Gjennomgangen av #2622: «Lever for <makker>» etter at mitt kort alt er
  // levert. Serveren svarer `alreadySubmitted` (mitt kort sto som levert) og 0
  // makkerkort. Det er IKKE et nytt forsøk etter tidsavbrudd, så #2200-beskjeden
  // skal stå og kortet hentes på nytt.
  it('lever for makker etter eget levert kort: beskjeden står når makkerkortet ikke kom med', async () => {
    const { submitCard } = require('../data/submitCard') as { submitCard: jest.Mock };
    const { refreshGameBundle } = require('../data/gameBundle') as { refreshGameBundle: jest.Mock };
    submitCard.mockResolvedValueOnce({ ok: true, alreadySubmitted: true, alsoDelivered: 0 });
    mockState.bundle = {
      ...mockRevealBundle,
      game: { ...mockRevealBundle.game, id: 'game-7', scoreVisibility: 'live' },
      players: mockRevealBundle.players.map((player) =>
        player.userId === 'me' ? { ...player, submittedAt: '2026-09-01T12:32:00.000Z' } : player,
      ),
    };
    mockState.scores = Array.from({ length: 18 }, (_, i) => ({
      id: `game-7:other:${i + 1}`,
      gameId: 'game-7',
      userId: 'other',
      holeNumber: i + 1,
      strokes: 4,
      putts: null,
      enteredBy: 'me',
      clientUpdatedAt: '2026-09-01T10:00:00.000Z',
      serverUpdatedAt: '2026-09-01T10:00:00.000Z',
    }));
    const navigate = jest.fn();
    const keyboard = mockKeyboard();
    await render(scorecardElement('game-7', navigate));
    await waitFor(() => expect(screen.getByTestId('deliver-for-flight')).toBeEnabled());
    const fetchesBefore = refreshGameBundle.mock.calls.length;

    // Med tastaturet oppe leverer ett trykk, og tastaturet lukkes så beskjeden synes.
    try {
      await keyboard.up();
      await fireEvent.press(screen.getByTestId('deliver-for-flight'));
      expect(submitCard).toHaveBeenCalledTimes(1);
      expect(keyboard.dismiss).toHaveBeenCalledTimes(1);
    } finally {
      keyboard.restore();
    }

    await waitFor(() => expect(screen.getByTestId('submit-partial')).toBeTruthy());
    expect(refreshGameBundle.mock.calls.length).toBeGreaterThan(fetchesBefore);
    expect(navigate).not.toHaveBeenCalled();
  });

  // Kontrollrunden på #2622: beskjeden avgjøres ut fra fersk tilstand. Et nytt
  // trykk etter tidsavbrudd (mitt kort ikke levert før trykket, serveren svarer
  // alreadySubmitted og 0) kan ha levert makkeren i første forsøk, eller ikke.
  describe('lever med makker, nytt trykk etter tidsavbrudd', () => {
    type Mate = 'submitted' | 'open' | 'withdrawn';
    function rig(mate: Mate, segmentSibling: object | null = null) {
      const { submitCard } = require('../data/submitCard') as { submitCard: jest.Mock };
      const { refreshGameBundle } = require('../data/gameBundle') as { refreshGameBundle: jest.Mock };
      const bundle = {
        ...mockRevealBundle,
        game: {
          ...mockRevealBundle.game,
          id: 'game-8',
          scoreVisibility: 'live',
          holeRange: segmentSibling ? { from: 10, to: 18 } : mockRevealBundle.game.holeRange,
        },
        segmentSibling,
      };
      mockState.bundle = bundle;
      refreshGameBundle.mockImplementation(async () => mockState.bundle);
      // Det ferske svaret etter leveringen: makkeren levert, åpen eller trukket.
      const afterSubmit = {
        ...bundle,
        players: bundle.players.map((player) => ({
          ...player,
          submittedAt:
            player.userId === 'me' || (player.userId === 'other' && mate === 'submitted')
              ? '2026-09-01T12:32:00.000Z'
              : null,
          withdrawnAt: player.userId === 'other' && mate === 'withdrawn' ? '2026-09-01T12:30:00.000Z' : null,
        })),
      };
      submitCard.mockImplementationOnce(async () => {
        mockState.bundle = afterSubmit;
        return { ok: true, alreadySubmitted: true, alsoDelivered: 0 };
      });
      mockState.scores = (['me', 'other'] as const).flatMap((userId) =>
        Array.from({ length: 18 }, (_, i) => ({
          id: `game-8:${userId}:${i + 1}`,
          gameId: 'game-8',
          userId,
          holeNumber: i + 1,
          strokes: 4,
          putts: null,
          enteredBy: 'me',
          clientUpdatedAt: '2026-09-01T10:00:00.000Z',
          serverUpdatedAt: '2026-09-01T10:00:00.000Z',
        })),
      );
      return refreshGameBundle;
    }

    async function pressDeliver(
      navigate: jest.Mock,
      nav?: ReturnType<typeof stackNavigation>,
    ): Promise<void> {
      await render(scorecardElement('game-8', navigate, nav));
      await waitFor(() => expect(screen.getByTestId('submit-flight')).toBeEnabled());
      await fireEvent.press(screen.getByTestId('submit-flight'));
    }

    afterEach(() => {
      const { refreshGameBundle } = require('../data/gameBundle') as { refreshGameBundle: jest.Mock };
      refreshGameBundle.mockImplementation(async () => mockState.bundle);
    });

    it('makkeren kom med i første forsøk: ingen beskjed, tilbake til spillsiden', async () => {
      rig('submitted');
      const navigate = jest.fn();
      const nav = stackNavigation([
        { name: 'Home' },
        { name: 'GameHome', params: { gameId: 'game-8' } },
        { name: 'Hole', params: { gameId: 'game-8', holeNumber: 18 } },
        { name: 'Scorecard', params: { gameId: 'game-8' } },
      ]);
      await pressDeliver(navigate, nav);
      // #2746: tilbake til spillet som ligger under, ikke et nytt spill oppå
      // kortet du nettopp leverte.
      await waitFor(() => expect(nav.popTo).toHaveBeenCalledWith('GameHome', { gameId: 'game-8' }));
      expect(navigate).not.toHaveBeenCalled();
      expect(nav.replace).not.toHaveBeenCalled();
      expect(screen.queryByTestId('submit-partial')).toBeNull();
    });

    it('kortet åpnet fra Hjem-kortets hull: hullet og kortet går ut, spillet står over Hjem (#2746)', async () => {
      rig('submitted');
      const navigate = jest.fn();
      const nav = stackNavigation([
        { name: 'Home' },
        { name: 'Hole', params: { gameId: 'game-8', holeNumber: 18 } },
        { name: 'Scorecard', params: { gameId: 'game-8' } },
      ]);
      await pressDeliver(navigate, nav);
      await waitFor(() =>
        expect(nav.reset).toHaveBeenCalledWith({
          index: 1,
          routes: [{ name: 'Home' }, { name: 'GameHome', params: { gameId: 'game-8' } }],
        }),
      );
      expect(navigate).not.toHaveBeenCalled();
      expect(nav.replace).not.toHaveBeenCalled();
    });

    // #3174: leveringen fra hull 9 låser også spillet med hull 1–9.
    it('kortet åpnet fra hull 9 i det andre spillet på dagen: hullet går ut', async () => {
      rig('submitted', { gameId: 'front9-game', gameMode: 'best_ball', holeSegment: 'front9', mySubmittedAt: null, myTeamNumber: null });
      const nav = stackNavigation([
        { name: 'Home' },
        { name: 'Hole', params: { gameId: 'front9-game', holeNumber: 9 } },
        { name: 'Scorecard', params: { gameId: 'game-8' } },
      ]);
      await pressDeliver(jest.fn(), nav);
      await waitFor(() =>
        expect(nav.reset).toHaveBeenCalledWith({
          index: 1,
          routes: [{ name: 'Home' }, { name: 'GameHome', params: { gameId: 'game-8' } }],
        }),
      );
      expect(nav.replace).not.toHaveBeenCalled();
    });

    it('kortet åpnet fra Hjem: spillet erstatter kortet (#2746)', async () => {
      rig('submitted');
      const navigate = jest.fn();
      const nav = stackNavigation([{ name: 'Home' }, { name: 'Scorecard', params: { gameId: 'game-8' } }]);
      await pressDeliver(navigate, nav);
      await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('GameHome', { gameId: 'game-8' }));
      expect(navigate).not.toHaveBeenCalled();
      expect(nav.popTo).not.toHaveBeenCalled();
    });

    it('makkeren kom ikke med: beskjeden står, uten «levert»-gjetningen', async () => {
      const refreshGameBundle = rig('open');
      const navigate = jest.fn();
      await render(scorecardElement('game-8', navigate));
      await waitFor(() => expect(screen.getByTestId('submit-flight')).toBeEnabled());
      const fetchesBefore = refreshGameBundle.mock.calls.length;
      const { seedGameScores } = require('../data/seedScores') as { seedGameScores: jest.Mock };
      const seedsBefore = seedGameScores.mock.calls.length;
      await fireEvent.press(screen.getByTestId('submit-flight'));
      await waitFor(() => expect(screen.getByTestId('submit-partial')).toBeTruthy());
      // Noen kan ha tømt et hull. Uten slagene på nytt gir neste trykk samme svar.
      expect(seedGameScores.mock.calls.length).toBe(seedsBefore + 1);
      // Beslutningen leser spillet på nytt, med et tak (signal); hookens eget
      // kall ved åpning teller ikke.
      expect(refreshGameBundle.mock.calls[fetchesBefore]).toEqual(['game-8', { signal: expect.any(Object) }]);
      expect(screen.getByTestId('submit-partial')).toHaveTextContent(
        'Makkerkortet ble ikke levert. Noen kan ha endret et hull på det i mellomtiden.',
      );
      expect(navigate).not.toHaveBeenCalled();
    });

    // #3044: the button is the last thing on the page, and the message under it was behind the menu.
    it('leveringen feiler: «kortene», og siden flytter seg så hele beskjeden synes', async () => {
      const { submitCard } = require('../data/submitCard') as { submitCard: jest.Mock };
      submitCard.mockResolvedValueOnce({ ok: false, reason: 'submit_failed' });
      rig('open');
      const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => undefined);
      await render(scorecardElement('game-8', jest.fn()));
      await waitFor(() => expect(screen.getByTestId('submit-flight')).toBeEnabled());
      const page = screen.getByTestId('scorecard-screen');
      const content = {};
      if (page.props.innerViewRef) page.props.innerViewRef.current = content;
      await fireEvent(page, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 375, height: 600 } } });
      await fireEvent.press(screen.getByTestId('submit-flight'));
      await waitFor(() => expect(screen.getByTestId('submit-error')).toBeTruthy());
      expect(screen.getByTestId('submit-error')).toHaveTextContent('Fikk ikke levert kortene. Prøv igjen.');
      scrollTo.mockClear();
      await fireEvent(screen.getByTestId('submit-error'), 'layout', {
        nativeEvent: { layout: { x: 0, y: 900, width: 343, height: 20 } },
        currentTarget: { measureLayout: (_to: unknown, done: (x: number, y: number, w: number, h: number) => void) => done(0, 900, 343, 20) },
      });
      // 900 + 20 + 8 of air, less the 600 the page shows, and further while a bar lies over the page.
      expect(scrollTo).toHaveBeenCalledTimes(1);
      expect(Number(Object(scrollTo.mock.calls[0]?.[0]).y)).toBeGreaterThanOrEqual(328);
      scrollTo.mockRestore();
      // The answer `rig` lined up is for a delivery that goes through.
      await submitCard();
    });

    it('en makker som har trukket seg, telles ikke som ikke levert', async () => {
      rig('withdrawn');
      const navigate = jest.fn();
      const nav = stackNavigation([
        { name: 'Home' },
        { name: 'GameHome', params: { gameId: 'game-8' } },
        { name: 'Scorecard', params: { gameId: 'game-8' } },
      ]);
      await pressDeliver(navigate, nav);
      await waitFor(() => expect(nav.popTo).toHaveBeenCalledWith('GameHome', { gameId: 'game-8' }));
      expect(screen.queryByTestId('submit-partial')).toBeNull();
    });

    it('feiler hentingen, gjelder serverens tall og den forsiktige beskjeden', async () => {
      const refreshGameBundle = rig('submitted');
      const navigate = jest.fn();
      await render(scorecardElement('game-8', navigate));
      await waitFor(() => expect(screen.getByTestId('submit-flight')).toBeEnabled());
      refreshGameBundle.mockRejectedValue(new TypeError('Network request failed (timeout)'));
      await fireEvent.press(screen.getByTestId('submit-flight'));
      await waitFor(() => expect(screen.getByTestId('submit-partial')).toBeTruthy());
      expect(screen.getByTestId('submit-partial')).toHaveTextContent(
        'Makkerkortet ble ikke levert. Noen kan ha levert det eller endret et hull på det i mellomtiden.',
      );
    });

    // Taket: en lesing som aldri blir ferdig (og heller ikke bryr seg om
    // signalet) holder knappen opptatt i GAME_BUNDLE_TIMEOUT_MS, ikke lenger.
    it('knappen står opptatt mens beslutningen tas, og gir opp etter taket', async () => {
      const refreshGameBundle = rig('open');
      jest.useFakeTimers();
      try {
        const navigate = jest.fn();
        await render(scorecardElement('game-8', navigate));
        await waitFor(() => expect(screen.getByTestId('submit-flight')).toBeEnabled());
        const fetchesBefore = refreshGameBundle.mock.calls.length;
        refreshGameBundle.mockReturnValue(new Promise(() => {}));
        await fireEvent.press(screen.getByTestId('submit-flight'));
        expect(screen.getByTestId('submit-flight')).toBeDisabled();
        const signal = (refreshGameBundle.mock.calls[fetchesBefore]![1] as { signal: AbortSignal }).signal;
        expect(signal.aborted).toBe(false);

        await act(async () => {
          jest.advanceTimersByTime(GAME_BUNDLE_TIMEOUT_MS);
        });
        expect(signal.aborted).toBe(true);
        await waitFor(() =>
          expect(screen.getByTestId('submit-partial')).toHaveTextContent(
            'Makkerkortet ble ikke levert. Noen kan ha levert det eller endret et hull på det i mellomtiden.',
          ),
        );
        expect(screen.getByTestId('submit-flight')).toBeEnabled();
        expect(navigate).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });
  });

  it('sier fra når spillet ikke kunne hentes, i stedet for å stå på «Henter scorekortet …» (#1954 A2)', async () => {
    isDeviceOnline.mockReturnValue(false); // ellers prøver siden én gang til av seg selv
    // Ingen bundel i cachen og en henting som feiler (nettet falt): skjermen
    // skal si det, som hull- og tavleskjermen gjør, ikke vente for alltid.
    mockState.bundle = undefined;
    const { refreshGameBundle } = require('../data/gameBundle') as { refreshGameBundle: jest.Mock };
    refreshGameBundle.mockRejectedValueOnce(new Error('Network request failed'));

    await render(scorecardElement(GAME_ID, jest.fn()));

    await waitFor(() => expect(screen.getByTestId('scorecard-error')).toBeTruthy());
    isDeviceOnline.mockReturnValue(true);
    // #1954 D2: en vei videre, som de andre spillskjermene (blokka er testet i GameLoadFailed.test).
    expect(screen.getByTestId('game-retry')).toBeTruthy();
    const calls = refreshGameBundle.mock.calls.length;
    await fireEvent.press(screen.getByTestId('game-retry'));
    expect(refreshGameBundle.mock.calls.length).toBe(calls + 1);
  });

  // #2746: hullet ligger under kortet. «Rett» går tilbake dit, ikke et hull oppå.
  it('hullet som alt ligger under kortet: tilbake dit', async () => {
    const navigate = jest.fn();
    const nav = stackNavigation([
      { name: 'Home' },
      { name: 'GameHome', params: { gameId: GAME_ID } },
      { name: 'Hole', params: { gameId: GAME_ID, holeNumber: 7 } },
      { name: 'Scorecard', params: { gameId: GAME_ID } },
    ]);
    await render(scorecardElement(GAME_ID, navigate, nav));
    await fireEvent.press(await screen.findByTestId('scorecard-edit'));
    expect(nav.popTo).toHaveBeenCalledWith(
      'Hole',
      expect.objectContaining({ gameId: GAME_ID, holeNumber: 1 }),
    );
    expect(navigate).not.toHaveBeenCalled();
  });

  it('et valg som ikke ble lagret, står øverst på kortet, og knappen går til hullet', async () => {
    startChoiceSave({ gameId: GAME_ID, holeNumber: 7, keys: ['wolf'], what: 'Wolf-valget' }).failed('nett');
    const navigate = jest.fn();
    await render(scorecardElement(GAME_ID, navigate));
    await screen.findByText('Hull 7: Wolf-valget ble ikke lagret.');
    await fireEvent.press(screen.getByTestId('unsaved-hole-7-open'));
    expect(navigate).toHaveBeenCalledWith('Hole', expect.objectContaining({ gameId: GAME_ID, holeNumber: 7 }));
    await act(async () => clearUnsavedChoices());
  });

  it('viser lever-knappen for laget når køen er lest, en vei til hullene for å rette, netto i åpen stableford og ikke i blind runde', async () => {
    let releaseQueue!: (items: unknown[]) => void;
    mockState.queue = new Promise((resolve) => {
      releaseQueue = resolve;
    });
    const navigate = jest.fn();
    const { rerender } = await render(scorecardElement(GAME_ID, navigate));

    await waitFor(() => {
      expect(screen.getByTestId('submit-team-card')).toBeTruthy();
    });
    // #2219: køen er ikke lest ennå. Et trykk nå kunne levert kortet foran
    // slag som fortsatt ligger i kø, og da fryser serveren kortet uten dem.
    expect(screen.getByTestId('submit-team-card')).toBeDisabled();
    expect(screen.queryByTestId('queue-guard')).toBeNull();
    // Live-runde: NETTO står på begge kortene, UT og INN (#2262). Ikke noe
    // stempel før kortet er levert.
    expect(screen.getByTestId('scorecard-half-out')).toBeTruthy();
    expect(screen.getByTestId('scorecard-half-in')).toBeTruthy();
    expect(screen.getAllByTestId('scorecard-row-label-net', HIDDEN)).toHaveLength(2);
    expect(screen.queryByTestId('scorecard-row-label-points', HIDDEN)).toBeNull();
    expect(screen.queryByTestId('scorecard-stamp')).toBeNull();

    await act(async () => {
      releaseQueue([]);
    });
    await waitFor(() => {
      expect(screen.getByTestId('submit-team-card')).toBeEnabled();
    });
    // Veien ut av appen er borte, og det samme er setningen som sto der i
    // stedet for en knapp.
    expect(screen.queryByTestId('team-submit-link')).toBeNull();
    expect(screen.queryByTestId('team-submit-gate')).toBeNull();
    // Og det er LAGETS knapp som står der, ikke solo-knappen: leveringen går
    // gjennom ruta, ikke gjennom spillerens egen rad. Heller ikke flight-
    // knappen (#2200): laget med én ball leveres som ett lag.
    expect(screen.queryByTestId('submit-scorecard')).toBeNull();
    expect(screen.queryByTestId('submit-flight')).toBeNull();
    // Ingen hull ført: ingen oppsummering, og ingen linje (#2299).
    expect(screen.queryByTestId('round-done-bar')).toBeNull();

    // #2220: kortet kan rettes før det leveres. Knappen går til hull 1, og
    // hull-stripen tar spilleren videre derfra.
    await fireEvent.press(screen.getByTestId('scorecard-edit'));
    // #2228: toppen sendes med, så den står også om hullsiden kaster.
    expect(navigate).toHaveBeenCalledWith('Hole', {
      gameId: GAME_ID,
      holeNumber: 1,
      gameName: 'Torsdagsrunden',
      topLine: 'Greensome · Testbanen',
    });

    // #2385: stableford i en åpen runde. NETTO står ved siden av BRUTTO og
    // POENG til høyre, som i designet.
    mockState.bundle = {
      ...mockRevealBundle,
      game: { ...mockRevealBundle.game, id: 'game-4', scoreVisibility: 'live' },
    };
    await rerender(scorecardElement('game-4', navigate));
    await waitFor(() => {
      expect(screen.getByTestId('total-poeng')).toBeTruthy();
    });
    expect(screen.getByTestId('total-netto')).toBeTruthy();

    // #2299: alle 18 hull ført. Oppsummeringen og linja står. Rulla er 600 pt
    // høy og «Lever scorekort» står 1100 pt ned; linja dekker de nederste
    // 137 pt (ingen hjem-strek i testen).
    mockState.scores = Array.from({ length: 18 }, (_, i) => ({
      id: `game-5:me:${i + 1}`,
      gameId: 'game-5',
      userId: 'me',
      holeNumber: i + 1,
      strokes: 4,
      putts: null,
      enteredBy: 'me',
      clientUpdatedAt: '2026-09-01T10:00:00.000Z',
      serverUpdatedAt: '2026-09-01T10:00:00.000Z',
    }));
    mockState.bundle = {
      ...mockRevealBundle,
      game: { ...mockRevealBundle.game, id: 'game-5', scoreVisibility: 'live' },
    };
    await rerender(scorecardElement('game-5', navigate));
    await waitFor(() => {
      expect(screen.getByTestId('round-done-card')).toBeTruthy();
    });
    expect(screen.getByTestId('round-done-bar')).toBeTruthy();
    await fireEvent(screen.getByTestId('scorecard-screen'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 600 } },
    });
    await fireEvent(screen.getByTestId('submit-scorecard'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 1100, width: 350, height: 44 } },
    });
    // Knappen er ikke 44 pt inne på skjermen: linja står.
    await fireEvent.scroll(screen.getByTestId('scorecard-screen'), {
      nativeEvent: { contentOffset: { x: 0, y: 544 } },
    });
    expect(screen.getByTestId('round-done-bar')).toBeTruthy();
    // Hele knappen er inne: linja viker, og luften etter den også (#3044).
    await fireEvent.scroll(screen.getByTestId('scorecard-screen'), {
      nativeEvent: { contentOffset: { x: 0, y: 545 } },
    });
    expect(screen.queryByTestId('round-done-bar')).toBeNull();
    expect(screen.getByTestId('scorecard-screen').props.contentContainerStyle).toContainEqual({ paddingBottom: 20 });
    expect(screen.getByTestId('scorecard-screen').props.scrollIndicatorInsets).toEqual({ bottom: 0 });
    // Den samme grensen opp igjen: linja er tilbake.
    await fireEvent.scroll(screen.getByTestId('scorecard-screen'), {
      nativeEvent: { contentOffset: { x: 0, y: 544 } },
    });
    expect(screen.getByTestId('round-done-bar')).toBeTruthy();
    // With large text the bar is higher, and the content gets the same room (#3044).
    await fireEvent(screen.getByTestId('round-done-bar'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 260 } },
    });
    expect(screen.getByTestId('scorecard-screen').props.contentContainerStyle).toContainEqual({ paddingBottom: 260 });
    // For høy til å stå fast: da ligger den under oppsummeringen, også når du har rullet ned.
    await expectBarFollowsTheRule({ area: 'scorecard-area', scroll: 'scorecard-screen', bar: 'round-done-bar' });
    mockState.scores = [];

    // #2219: en blind runde som pågår. Netto og tildelte slag er borte til
    // arrangøren avslutter, som på nettsiden. Brutto står.
    mockState.bundle = mockRevealBundle;
    await rerender(scorecardElement('game-2', navigate));
    await waitFor(() => {
      expect(screen.getByTestId('submit-scorecard')).toBeTruthy();
    });
    expect(screen.getByTestId('total-brutto')).toBeTruthy();
    expect(screen.getAllByTestId('scorecard-row-label-strokes', HIDDEN)).toHaveLength(2);
    expect(screen.queryByTestId('scorecard-row-label-net', HIDDEN)).toBeNull();
    // Stableford: poengene er like avslørende som netto (#2262).
    expect(screen.queryByTestId('scorecard-row-label-points', HIDDEN)).toBeNull();
    expect(screen.queryByTestId('total-netto')).toBeNull();
    expect(screen.queryByTestId('total-poeng')).toBeNull();

    // #2262: kortet er levert. Stempelet og godkjenningslinja står, og
    // lever-knappen er borte.
    mockState.bundle = mockDeliveredBundle;
    await rerender(scorecardElement('game-3', navigate));
    await waitFor(() => {
      expect(screen.getByTestId('scorecard-stamp')).toBeTruthy();
    });
    expect(screen.getByTestId('scorecard-approval')).toBeTruthy();
    expect(screen.queryByTestId('submit-team-card')).toBeNull();
    // Netto-format i blind runde: NETTO er borte også her, BRUTTO står.
    expect(screen.queryByTestId('scorecard-row-label-net', HIDDEN)).toBeNull();
    expect(screen.queryByTestId('total-netto')).toBeNull();
    expect(screen.getByTestId('total-brutto')).toBeTruthy();
  });
  // #2751: laget deler hull 7–18, men hver spiller leverer sitt eget kort.
  it('Patsome: mitt eget kort, med «Lever scorekort», eget handicap og lagets rader på hull 7–18', async () => {
    mockState.bundle = {
      ...mockBundle,
      game: {
        ...mockBundle.game,
        gameMode: 'patsome',
        modeConfig: { kind: 'patsome', team_size: 2, teams_count: 2, patsome_scoring: 'net' },
      },
    };
    const row = (userId: string, holeNumber: number) => ({
      id: `${GAME_ID}#${userId}#${holeNumber}`,
      gameId: GAME_ID,
      userId,
      holeNumber,
      strokes: 4,
      putts: null,
      enteredBy: 'me',
      clientUpdatedAt: '2026-08-30T10:00:00.000Z',
      serverUpdatedAt: null,
    });
    // «makker» er kaptein: hull 7–18 ligger på raden hans.
    mockState.scores = Array.from({ length: 18 }, (_, i) => row(i < 6 ? 'me' : 'makker', i + 1));

    await render(scorecardElement(GAME_ID, jest.fn()));

    await waitFor(() => {
      expect(screen.getByTestId('submit-scorecard')).toBeEnabled();
    });
    expect(screen.getByTestId('submit-scorecard')).toHaveTextContent('Lever scorekort');
    expect(screen.queryByTestId('submit-team-card')).toBeNull();
    expect(screen.queryByText(/Lagets scorekort/)).toBeNull();
    // Et utslagsvalg som venter, sperrer ikke leveringen og står ikke i køvakta.
    const { listPendingTeeStarters } = require('../data/db') as { listPendingTeeStarters: jest.Mock };
    expect(listPendingTeeStarters).not.toHaveBeenCalled();
    expect(screen.queryByTestId('queue-guard')).toBeNull();
  });

  it('#2580: et utslag som venter i køen, sperrer leveringen som et slag gjør', async () => {
    // Slagkøen er tom. Uten utslagskøen i kø-vakta ville knappen stått åpen,
    // og serveren ville talt bare utslagene som var framme.
    mockState.teeShotQueue = [
      {
        id: `${GAME_ID}:1:7`,
        teeShotId: `${GAME_ID}:1:7`,
        attemptCount: 0,
        lastError: null,
        createdAt: '2026-09-01T10:00:00.000Z',
        abandonedAt: null,
      },
    ];
    await render(scorecardElement(GAME_ID, jest.fn()));

    await waitFor(() => {
      expect(screen.getByTestId('queue-guard')).toBeTruthy();
    });
    expect(screen.getByTestId('submit-team-card')).toBeDisabled();
  });

  it('#2580: mangler noen utslag, er leveringen sperret og «Lever likevel» kan ikke nås', async () => {
    const { Alert } = require('react-native');
    const { submitCard } = require('../data/submitCard');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    // Texas scramble med firemannslag og minst 4 hver. Utslag 3: Marte 7,
    // Jonas 5, jeg 4 og Per 2 på alle 18 hull.
    mockState.bundle = {
      ...mockBundle,
      game: {
        ...mockBundle.game,
        id: 'game-6',
        gameMode: 'texas_scramble',
        modeConfig: { kind: 'texas_scramble', team_size: 4, min_tee_shots: 4 },
      },
      players: [
        { ...PLAYER_BASE, userId: 'me', name: 'Meg Selv', teamNumber: 1, courseHandicap: 20 },
        { ...PLAYER_BASE, userId: 'marte', name: 'Marte Moe', teamNumber: 1, courseHandicap: 10 },
        { ...PLAYER_BASE, userId: 'jonas', name: 'Jonas Berg', teamNumber: 1, courseHandicap: 12 },
        { ...PLAYER_BASE, userId: 'per', name: 'Per Hauge', teamNumber: 1, courseHandicap: 30 },
      ],
    };
    const owners = [
      ...Array<string>(7).fill('marte'),
      ...Array<string>(5).fill('jonas'),
      ...Array<string>(4).fill('me'),
      ...Array<string>(2).fill('per'),
    ];
    mockState.teeShots = owners.map((teeShotBy, i) => ({
      id: `game-6:1:${i + 1}`,
      gameId: 'game-6',
      teamNumber: 1,
      holeNumber: i + 1,
      teeShotBy,
      enteredBy: 'me',
      clientUpdatedAt: '2026-09-01T10:00:00.000Z',
      serverUpdatedAt: '2026-09-01T10:00:00.000Z',
    }));

    await render(scorecardElement('game-6', jest.fn()));
    await waitFor(() => {
      expect(screen.getByTestId('tee-shot-short-box')).toBeTruthy();
    });
    expect(screen.getAllByTestId('scorecard-row-label-teeShots', HIDDEN)).toHaveLength(2);
    // Per valgt på hull 17 og 18: initialene i pille.
    expect(screen.getByTestId('scorecard-tee-shot-short-18', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('scorecard-tee-shot-short-1', HIDDEN)).toBeNull();

    const button = screen.getByTestId('submit-team-card');
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(button);
    // 18 hull uten slag ville ellers spurt «Lever likevel?».
    expect(alert).not.toHaveBeenCalled();
    expect(submitCard).not.toHaveBeenCalled();

    alert.mockRestore();
  });
});

// #3199: resten av varselet er dekket i `FinalsChangedNotice.test.tsx`.
it('scorekortet sier fra når en retting har byttet finalistene', async () => {
  const own = (id: string) => (id === 'selma' ? 'me' : id);
  const bundle = cupBundle();
  mockState.bundle = { ...bundle, players: bundle.players.map((p) => ({ ...p, userId: own(p.userId) })) };
  mockState.scores = cupScores({ through: 11 }).map((row) => ({ ...row, userId: own(row.userId) }));
  rememberFinals('g-live', 'aksel,tuva,me,even');
  await render(scorecardElement('g-live', jest.fn()));
  await waitFor(() => expect(screen.getByTestId('finals-changed')).toHaveTextContent(/Nå møtes Selma og Tuva i finalen/));
});

describe('Scorecard — hull uten Wolf-valg', () => {
  const IDS = ['me', 'kari', 'ola', 'nina'];
  const wolfBundle = {
    ...mockRevealBundle,
    game: {
      ...mockRevealBundle.game,
      id: 'game-wolf',
      gameMode: 'wolf',
      modeConfig: { kind: 'wolf', wolf_scoring: 'gross' },
      scoreVisibility: 'live',
    },
    players: ['Meg Selv', 'Kari Prøve', 'Ola Prøve', 'Nina Prøve'].map((name, i) => ({
      ...PLAYER_BASE,
      userId: IDS[i],
      name,
      teamNumber: i + 1,
      courseHandicap: 0,
    })),
  };
  const allHoles = Array.from({ length: 18 }, (_, i) => i + 1);
  const strokes = (holes: number[]) =>
    holes.flatMap((holeNumber) =>
      IDS.map((userId) => ({
        id: `game-wolf:${userId}:${holeNumber}`,
        gameId: 'game-wolf',
        userId,
        holeNumber,
        strokes: 4,
        putts: null,
        enteredBy: userId,
        clientUpdatedAt: '2026-09-01T10:00:00.000Z',
        synced: true,
      })),
    );
  const choicesOn = (holes: number[]) =>
    holes.map((holeNumber) => ({
      holeNumber,
      wolfUserId: IDS[(holeNumber - 1) % 4],
      choice: 'lone' as const,
      partnerUserId: null,
    }));
  const without = (...skip: number[]) => allHoles.filter((h) => !skip.includes(h));

  const { fetchWolfChoices } = jest.requireMock('../data/choices') as { fetchWolfChoices: jest.Mock };
  const submit = jest.requireMock('../data/submitCard') as { submitCard: jest.Mock };
  let alert: jest.SpyInstance;
  beforeEach(() => {
    mockState.bundle = wolfBundle;
    mockState.scores = strokes(allHoles);
    submit.submitCard.mockClear();
    fetchWolfChoices.mockReset();
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  });
  afterEach(() => {
    alert.mockRestore();
    mockState.bundle = mockBundle;
    mockState.scores = [];
  });

  async function open() {
    const navigate = jest.fn();
    await render(scorecardElement('game-wolf', navigate));
    const button = await screen.findByTestId('submit-scorecard');
    await waitFor(() => expect(button).toBeEnabled());
    return navigate;
  }
  const deliver = () => fireEvent.press(screen.getByTestId('submit-scorecard'));
  type Button = { text: string; style?: string; onPress: () => void };
  const box = () => {
    const [title, body, buttons] = alert.mock.calls.at(-1) as [string, string, Button[]];
    return { title, body, buttons };
  };

  it('spør når et hull mangler Wolf-valget: gå til hullet, lever likevel eller avbryt', async () => {
    // Fire spillere på rundgang: Kari er ulv på hull 2, 6, 10 …
    fetchWolfChoices.mockResolvedValue(choicesOn(without(6)));
    const navigate = await open();
    await deliver();
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    expect(box().title).toBe('Levere scorekortet?');
    expect(box().body).toBe(
      'Hull 6 mangler Wolf-valget til Kari. Hullet gir ingen poeng.\n\nDette kan bare angres av arrangøren.',
    );
    expect(box().buttons.map((b) => [b.text, b.style])).toEqual([
      ['Gå til hull 6', undefined],
      ['Lever likevel', undefined],
      ['Avbryt', 'cancel'],
    ]);

    // Hver av de tre slipper knappen, så neste trykk spør igjen.
    for (const index of [2, 0]) {
      await act(async () => box().buttons[index]!.onPress());
      await deliver();
      await waitFor(() => expect(alert).toHaveBeenCalledTimes(index === 2 ? 2 : 3));
    }
    expect(navigate).toHaveBeenCalledWith('Hole', expect.objectContaining({ gameId: 'game-wolf', holeNumber: 6 }));
    expect(submit.submitCard).not.toHaveBeenCalled();
    await act(async () => box().buttons[1]!.onPress());
    expect(submit.submitCard).toHaveBeenCalledTimes(1);
  });

  it('hull uten slag og hull uten valg står i samme boks, og knappen går til det første', async () => {
    mockState.scores = strokes(without(3));
    fetchWolfChoices.mockResolvedValue(choicesOn(without(3, 6)));
    await open();
    await deliver();
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    expect(box().body).toBe(
      [
        '1 hull står uten slag. Det blir stående som ikke spilt.',
        'Hull 6 mangler Wolf-valget til Kari. Hullet gir ingen poeng.',
        'Dette kan bare angres av arrangøren.',
      ].join('\n\n'),
    );
    expect(box().buttons[0]!.text).toBe('Gå til hull 3');
  });

  it('knappen går til hullet der den som leverer, selv er ulv: bare ulven kan velge', async () => {
    fetchWolfChoices.mockResolvedValue(choicesOn(without(6, 9)));
    await open();
    await deliver();
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    expect(box().body).toContain('Hull 6 og 9 mangler Wolf-valget.');
    expect(box().buttons[0]!.text).toBe('Gå til hull 9');
  });

  it('leverer uten å spørre når alle valgene er gjort, og når hentingen feiler', async () => {
    fetchWolfChoices.mockResolvedValueOnce(choicesOn(allHoles)).mockRejectedValueOnce(new Error('nett'));
    await open();
    await deliver();
    await waitFor(() => expect(submit.submitCard).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());
    await deliver();
    await waitFor(() => expect(submit.submitCard).toHaveBeenCalledTimes(2));
    expect(alert).not.toHaveBeenCalled();
  });

  it('henger hentingen, leveres kortet én gang etter fristen, og et trykk til gjør ingenting', async () => {
    fetchWolfChoices.mockReturnValue(new Promise(() => undefined));
    await open();
    jest.useFakeTimers();
    try {
      await deliver();
      await deliver();
      expect(screen.getByTestId('submit-scorecard')).toBeDisabled();
      // Ingenting er sendt ennå.
      expect(screen.getByTestId('submit-scorecard')).toHaveTextContent('Sjekker valgene …');
      expect(submit.submitCard).not.toHaveBeenCalled();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(3000);
      });
      expect(fetchWolfChoices).toHaveBeenCalledTimes(1);
      expect(submit.submitCard).toHaveBeenCalledTimes(1);
      expect(alert).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('et trykk som er blitt gammelt, leverer ikke: spilleren gikk videre, eller rettet et slag imens', async () => {
    let answer!: (rows: unknown[]) => void;
    const hold = () => fetchWolfChoices.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    let focused = true;
    await render(scorecardElement('game-wolf', jest.fn(), {
      ...stackNavigation([{ name: 'Home' }, { name: 'Scorecard', params: { gameId: 'game-wolf' } }]),
      isFocused: jest.fn(() => focused),
    }));
    await waitFor(() => expect(screen.getByTestId('submit-scorecard')).toBeEnabled());

    hold();
    await deliver();
    focused = false;
    await act(async () => answer(choicesOn(allHoles)));
    focused = true;
    const stopped = 'Kortet er ikke levert. Trykk «Lever» igjen.';
    expect(await screen.findByTestId('submit-partial')).toHaveTextContent(stopped);

    // Ut til et hull og tilbake: skjermen har fokus igjen, men trykket er fra før.
    hold();
    await deliver();
    expect(screen.queryByTestId('submit-partial')).toBeNull();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      for (const focus of [...mockFocus.all]) focus();
    });
    await act(async () => answer(choicesOn(allHoles)));
    expect(await screen.findByTestId('submit-partial')).toHaveTextContent(stopped);

    hold();
    await deliver();
    mockState.queue = Promise.resolve([
      { id: 1, scoreId: 'game-wolf:me:14', attemptCount: 0, lastError: null, createdAt: '2026-09-01T10:00:00.000Z', abandonedAt: null, dismissedAt: null },
    ]);
    await act(async () => answer(choicesOn(allHoles)));
    await waitFor(() => expect(screen.getByTestId('queue-guard')).toBeTruthy());
    expect(screen.getByTestId('submit-partial')).toHaveTextContent(stopped);
    expect(submit.submitCard).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
    mockState.queue = Promise.resolve([]);

    // En makker leverer for meg: kortet er levert, og beskjeden gjelder ikke lenger.
    mockState.bundle = {
      ...wolfBundle,
      players: wolfBundle.players.map((p) =>
        p.userId === 'me' ? { ...p, submittedAt: '2026-09-01T12:32:00.000Z' } : p,
      ),
    };
    await act(async () => {
      for (const focus of [...mockFocus.all]) focus();
    });
    await waitFor(() => expect(screen.queryByTestId('submit-scorecard')).toBeNull());
    expect(screen.queryByText(stopped)).toBeNull();
  });
});
