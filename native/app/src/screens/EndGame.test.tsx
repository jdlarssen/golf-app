// native/app/src/screens/EndGame.test.tsx
// Native N6c (#1856): den ene render-testen (Type C) for avslutt-flaten.
//
// Alt som kan svares av en ren funksjon er dekket andre steder: planen i
// `lib/endGamePlan.test.ts`, copyen i `lib/endGameCopy.test.ts`, portene og
// skriverekkefølgen i `data/endGame.test.ts`. Ingen av dem gjentas her.
//
// Det som blir igjen er koblingene ingen ren funksjon kan bekrefte:
//
//  1. **Manglende godkjenning har ingen avkryssing.** Den skal navngis og
//     forklares, aldri tilbys en vei rundt.
//  2. **Kvitteringen og kåringen når fram til skrivingen** — med `allowMissing`,
//     riktig frafalls-liste og `winner_user_id: null` for «Ingen kvalifiserte».
//  3. **Et avslag navngir årsaken**, ikke én generisk streng.
//  4. **Cup-runder tilbyr ingenting selv** — men de har nå en knapp DIT (#1891).
//  5. **Purringen (#1889) viser serverens tall, ikke skjermens.** Knappen teller
//     dem som er ferdige uten å ha levert; lista over teller alle som mangler
//     kort. At de to er ulike er hele poenget, og differansen får en setning.
//  6. **Godkjenn på vegne av gruppa (#1891)** når fram til den skrivingen som
//     alt finnes — og henter bundelen på nytt etterpå, uansett utfall.
//  7. **En valgt vinner som trakk seg (#2284)** gir ny henting, og valget som
//     pekte på hen, faller bort før neste trykk.
//  8. **Bekreft-steget (#2578)** viser hva som lagres, og tilbake (pila, sveip)
//     går til lista med valgene i behold — men `replace` til tavla slipper
//     gjennom. Navigasjons-mocken etterligner hindringen, ellers kunne den
//     testen aldri bli rød.
//  9. **Køsperren (K11-2a, #3042):** et slag i telefonens kø for runden holder
//     «Avslutt runden» og «Trekk meg» igjen, også rett før kallet.
//
// Selve setningene er dekket av `lib/endGameCopy.test.ts`; det som testes her
// er at riktig oversetter brukes på riktig sted.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { AccessibilityInfo, Alert, Dimensions, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { noticeMovesPage } from '../test/noticeMovesPage';
import { bottomPadding, setBottomInset } from '../test/safeAreaMock';
import { fetchCupManage } from '../data/cupManage';
import { finishCupRound, finishRound } from '../data/endGame';
import type { RoundCardMatch } from '../../../../lib/cup/matchStanding';
import type { BundleGame, BundlePlayer, GameBundle, SourceRound } from '../data/gameBundle';
import { refreshGameBundle } from '../data/gameBundle';
import { fetchKnockoutIdOf } from '../data/knockout';
import { approveScorecard } from '../data/playerActions';
import { reportedBoxView } from '../../../../lib/games/sideClaimReports';
import { fetchReminderPreview, sendReminder } from '../data/remind';
import type { ReminderFailure } from '../data/remind';
import { fetchOwnProfile } from '../data/profile';
import {
  describeReminderFailure,
  END_GAME_TEXT,
  reminderNote,
  unremindableNotes,
} from '../lib/endGameCopy';
import { HOLES_LEFT_NOTE } from '../lib/finishGapsCopy';
import { useMarkVisitRead } from '../lib/useMarkVisitRead';
import type { ScreenProps } from '../navigation';
import { withdrawSelf } from '../data/withdrawSelf';
import { ballSetup } from '../test/miniCupFixtures';
import { stackNavigation } from '../test/stackNavigation';
import { fireForeground, isDeviceOnline } from '../test/syncTriggersMock';
import { mockQueueState, queuedStroke, resetQueue } from '../test/queueGateMock';
import { holeScores } from '../test/homeFixtures';
import { THREE_BY_SIX } from '../test/mixedRoundFixtures';
import { EndGame } from './EndGame';
import { expectBarFollowsTheRule } from '../test/fixedBar';

// `mock`-prefiks kreves: jest heiser `jest.mock`-fabrikkene over
// deklarasjonene, og bare navn som starter med «mock» slipper forbi vakten mot
// uinitialiserte variabler i en fabrikk.
const mockMe = 'user-me';
const MATE = 'user-mate';
const GAME_ID = 'game-1';
const AT = '2026-12-26T12:00:00.000Z';

function player(
  overrides: Partial<BundlePlayer> & { userId: string },
): BundlePlayer {
  return {
    name: overrides.userId === mockMe ? 'Meg Selv' : 'Makker Makkersen',
    nickname: null,
    teamNumber: null,
    flightNumber: null,
    courseHandicap: null,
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

/** Byttelag har fire plasser. De to andre har levert. */
const DELIVERED_PAIR = [
  player({ userId: 'selma', name: 'Selma', teamNumber: 3, submittedAt: '2026-09-01T09:00:00.000Z' }),
  player({ userId: 'aksel', name: 'Aksel', teamNumber: 4, submittedAt: '2026-09-01T09:00:00.000Z' }),
];

const EIGHTEEN_HOLES = Array.from({ length: 18 }, (_, i) => ({
  holeNumber: i + 1, parMens: 4, parLadies: 4, parJuniors: 4, strokeIndex: i + 1,
}));

const SOURCE_ROUND: SourceRound = {
  status: 'active',
  gameMode: 'best_ball',
  modeConfig: { team_size: 2 },
  isRoundCard: false,
  scheduledTeeOffAt: null,
  roster: [],
};

let mockBundle: GameBundle;

function setBundle(
  players: BundlePlayer[],
  gameOverrides: Partial<BundleGame> = {},
): void {
  mockBundle = {
    game: {
      id: GAME_ID,
      name: 'Torsdagsrunden',
      status: 'active',
      gameMode: 'stableford',
      modeConfig: null,
      courseId: 'course-1',
      teeBoxId: 'tee-1',
      requirePeerApproval: false,
      scheduledTeeOffAt: null,
      holeRange: { from: 1, to: 18 },
      sourceGameId: null,
      createdBy: mockMe,
      scoreVisibility: 'live',
      tournamentId: null,
      leagueRoundId: null,
      foursomesSide1TeeStarterUserId: null,
      foursomesSide2TeeStarterUserId: null,
      sideTournamentEnabled: false,
      sideLdCount: 0,
      sideCtpCount: 0,
      sideDisabledCategories: [],
      ...gameOverrides,
    },
    players,
    courseName: 'Testbanen',
    teeBoxName: 'Gul',
    holes: [],
    fetchedAt: '2026-09-01T10:00:00.000Z',
  };
}

jest.mock('../supabase', () => require('../test/supabaseMock'));
// Linja leser slag og valg selv (`MissingChoicesNotice.test.tsx`). Her: står den på skjermen?
jest.mock('../components/MissingChoicesNotice', () => ({
  MissingChoicesNotice: ({ bundle, userId }: { bundle: { game: { id: string } }; userId: string }) => {
    const { Text } = require('react-native');
    return <Text testID="missing-choices">{`${bundle.game.id} ${userId}`}</Text>;
  },
}));
jest.mock('../components/OpenMatchesNotice', () => ({
  OpenMatchesNotice: ({ bundle, isWaiting }: { bundle: { game: { id: string } }; isWaiting: boolean }) => {
    const { Text } = require('react-native');
    return <Text testID="open-matches">{`${bundle.game.id} ${isWaiting ? 'venter' : 'sendt'}`}</Text>;
  },
}));
const mockScores: { rows: unknown[] } = { rows: [] };
const mockSeed = jest.fn(async () => 0);
jest.mock('../data/seedScores', () => ({ seedGameScores: () => mockSeed() }));
jest.mock('../data/db', () => ({
  ...require('../test/queueGateMock').queueDbMock(),
  getDb: jest.fn(async () => ({})),
  listScoresForGame: jest.fn(async () => mockScores.rows),
}));
jest.mock('../data/syncWorker', () => require('../test/queueGateMock').drainMock());
// Den ekte avgjørelsen, pakket inn så testen kan se at arket kaller den og tegner svaret
// (som `endGamePlan.test.ts`). Alt annet i filen går gjennom den ekte funksjonen.
jest.mock('../../../../lib/games/sideClaimReports', () => {
  const actual = jest.requireActual('../../../../lib/games/sideClaimReports');
  return { ...actual, reportedBoxView: jest.fn(actual.reportedBoxView) };
});
jest.mock('../data/endGame', () => ({
  finishRound: jest.fn(async () => ({ ok: true, alreadyFinished: false })),
  finishCupRound: jest.fn(async () => ({ ok: true, alreadyFinished: false })),
  // #2283: ingen flight har meldt inn, med mindre testen sier noe annet.
  fetchSideClaimsForFinish: jest.fn(async () => []),
}));
// #3174: matchene uten resultat. Uten svar står bekreftelsen som før.
jest.mock('../data/cupManage', () => ({
  fetchCupManage: jest.fn(async () => ({ ok: false, reason: 'offline' })),
}));
jest.mock('../data/gameBundle', () => ({
  loadGameBundle: jest.fn(async () => mockBundle),
  refreshGameBundle: jest.fn(async () => mockBundle),
}));
// Purringen er en HTTP-rute på webben, ikke en skriving: datalaget er testet
// for seg (`data/remind.test.ts`), og her mockes det bort så testen handler om
// hva skjermen gjør med svaret.
jest.mock('../data/remind', () => ({
  fetchReminderPreview: jest.fn(async () => ({
    ok: true,
    targets: 1,
    unremindable: null,
    lastRemindedAt: null,
  })),
  sendReminder: jest.fn(async () => ({ ok: true, reminded: 1 })),
}));
jest.mock('../data/knockout', () => ({ fetchKnockoutIdOf: jest.fn(async () => 'k1') }));
jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));
jest.mock('../data/playerActions', () => ({
  approveScorecard: jest.fn(async () => ({ ok: true, alreadyDone: false })),
}));
// Samme grunn som purringen: selv-frafallet er en HTTP-rute, testet for seg i
// `data/withdrawSelf.test.ts`.
jest.mock('../data/withdrawSelf', () => ({
  withdrawSelf: jest.fn(async () => ({ ok: true })),
}));
jest.mock('../session', () => ({ useSession: () => ({ userId: mockMe }) }));
jest.mock('../lib/useMarkVisitRead');
jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
// Lås-linja på bekreft-steget leser `isAdmin`. Uten mocken gikk kallet til
// `supabaseMock`, som kaster på `users`.
jest.mock('../data/profile', () => ({
  fetchOwnProfile: jest.fn(async () => ({ isAdmin: false })),
}));

type PreventCallback = (options: { data: { action: { type: string; payload?: unknown } } }) => void;
// Siste `usePreventRemove` skjermen rendret med: om den hindrer, og
// tilbakekallet. Som i core leses begge fra siste render.
const mockPrevent: { current: { prevent: boolean; cb: PreventCallback } | null } = {
  current: null,
};
// Fokus-tilbakekallene skjermen har registrert (bundelen og `useOnResume`
// har hver sin), så en test kan gi skjermen fokus på nytt mens den står åpen.
const mockFocus = { all: new Set<() => void | (() => void)>() };
jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => true,
  useFocusEffect: (callback: () => void | (() => void)) => {
    mockFocus.all.add(callback);
    require('react').useEffect(callback, [callback]);
  },
  usePreventRemove: (prevent: boolean, cb: PreventCallback) => {
    mockPrevent.current = { prevent, cb };
  },
}));

/**
 * `replace` som en ekte native-stack: mens skjermen hindrer fjerning, lander
 * den ikke, men går til tilbakekallet. Skjermen må da sende handlingen videre
 * selv (`dispatch`).
 */
const landed: { name: string; params: unknown }[] = [];
const replace = jest.fn((name: string, params: unknown) => {
  if (mockPrevent.current?.prevent) {
    mockPrevent.current.cb({ data: { action: { type: 'REPLACE', payload: { name, params } } } });
    return;
  }
  landed.push({ name, params });
});
const dispatch = jest.fn();
const setOptions = jest.fn();

/** «Landet på tavla»: `replace` uten hindring, eller den samme handlingen sendt videre. */
function landedOnBoard(): boolean {
  const viaReplace = landed.some(
    ({ name, params }) =>
      name === 'Leaderboard' && (params as { gameId: string }).gameId === GAME_ID,
  );
  const viaDispatch = dispatch.mock.calls.some(
    ([action]) =>
      action.type === 'REPLACE' &&
      action.payload.name === 'Leaderboard' &&
      action.payload.params.gameId === GAME_ID,
  );
  return viaReplace || viaDispatch;
}

/** Stakken skjermen står i: spillet, og så avslutningen av det. */
const STACK = {
  index: 2,
  routes: [
    { name: 'Home' },
    { name: 'GameHome', params: { gameId: GAME_ID } },
    { name: 'EndGame', params: { gameId: GAME_ID } },
  ],
};

const endGame = (gameId: string, over: object = {}) => (
  <EndGame
    {...({
      route: { params: { gameId } },
      navigation: { replace, dispatch, setOptions, goBack: jest.fn(), isFocused: () => true, getState: () => STACK, ...over },
    } as unknown as ScreenProps<'EndGame'>)}
  />
);

async function renderScreen(over: object = {}) {
  await render(endGame(GAME_ID, over));
  await waitFor(() => {
    expect(screen.getByTestId('end-game-screen')).toBeTruthy();
  });
}

/** «Avslutt runden» og så «Ja, avslutt runden» på bekreft-steget. */
async function submitAndConfirm(): Promise<void> {
  await fireEvent.press(screen.getByTestId('end-game-submit'));
  await fireEvent.press(screen.getByTestId('end-game-confirm-submit'));
}

/** Kår en slot: raden åpner arket, og et trykk på valget lukker det. */
async function pickWinner(slotKey: string, value: string): Promise<void> {
  await fireEvent.press(screen.getByTestId(`end-game-slot-${slotKey}`));
  await fireEvent.press(screen.getByTestId(`end-game-slot-${slotKey}-${value}`));
}

/**
 * Samme for godkjenningen — men den er IKKE `destructive`.
 *
 * Å godkjenne et kort kan angres (nettsiden gjenåpner det), så knappen har
 * ingen rød stil, og den må plukkes på at den ikke er avbryt-knappen.
 */
function autoConfirmApprove(): void {
  jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
    buttons?.find((button) => button.style !== 'cancel')?.onPress?.();
  });
}

/** Én levert rad + `count` som mangler kort. Purre-testenes utgangspunkt. */
function setMissing(count: number): void {
  setBundle([
    player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' }),
    ...Array.from({ length: count }, (_, i) => player({ userId: `mate-${i}` })),
  ]);
}

describe('EndGame', () => {
  it('linja nederst står fast bare når det er plass, her og på «Ja, avslutt runden» (#3044)', async () => {
    setBundle([player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z', approvedAt: '2026-09-01T10:00:00.000Z' })]);
    await renderScreen();
    await expectBarFollowsTheRule({ area: 'end-game-area', scroll: 'end-game-screen', bar: 'end-game-bar' });
    await fireEvent.press(screen.getByTestId('end-game-submit'));
    expect(screen.getByTestId('end-game-confirm')).toBeTruthy();
    await expectBarFollowsTheRule({ area: 'end-game-area', scroll: 'end-game-screen', bar: 'end-game-bar' });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    landed.length = 0;
    mockFocus.all.clear();
  });

  // #3199: telefonens lagrede runde kan være fra før kortene ble levert. Den skal
  // ikke stå som svar («0 av 4 levert») mens det ekte svaret hentes.
  describe('mens runden hentes', () => {
    const open = [player({ userId: mockMe }), player({ userId: 'u-2' })];
    const delivered = open.map((p) => ({
      ...p,
      submittedAt: '2026-09-01T09:00:00.000Z',
      approvedAt: '2026-09-01T10:00:00.000Z',
    }));

    async function openPage() {
      await render(
        <EndGame
          {...({
            route: { params: { gameId: GAME_ID } },
            navigation: { replace, dispatch, setOptions, goBack: jest.fn(), isFocused: () => true, getState: () => STACK },
          } as unknown as ScreenProps<'EndGame'>)}
        />,
      );
      await act(async () => {});
    }

    it('viser at den henter, og så leveringene fra svaret', async () => {
      setBundle(open);
      let answer!: (value: Awaited<ReturnType<typeof refreshGameBundle>>) => void;
      jest.mocked(refreshGameBundle).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      await openPage();
      expect(screen.getByTestId('end-game-loading')).toBeTruthy();
      expect(screen.queryByTestId('end-game-submit')).toBeNull();

      const cached = mockBundle;
      setBundle(delivered);
      await act(async () => answer(mockBundle as Awaited<ReturnType<typeof refreshGameBundle>>));
      expect(mockBundle).not.toBe(cached);
      expect(screen.getByTestId('end-game-all-ready')).toBeTruthy();
    });

    it('uten nett står den lagrede runden', async () => {
      setBundle(open);
      jest.mocked(refreshGameBundle).mockRejectedValueOnce(new Error('uten nett'));
      await openPage();
      expect(screen.getByTestId('end-game-submit')).toBeTruthy();
      expect(screen.queryByTestId('end-game-loading')).toBeNull();
    });
  });

  // #3174: leveringene til en match står på runden den leser. Skjemaet på matchen
  // ville derfor sagt «Ikke levert» om alle.
  describe('en match som leser en runde', () => {
    const DELIVERED = '2026-09-01T09:00:00.000Z';
    const match = (round: Partial<SourceRound> | null, overrides: Partial<BundleGame> = {}) => {
      setBundle([player({ userId: mockMe }), player({ userId: MATE })], {
        gameMode: 'singles_matchplay',
        sourceGameId: 'round-1',
        tournamentId: 'cup-1',
        ...overrides,
      });
      mockBundle.sourceRound = round && { ...SOURCE_ROUND, ...round };
    };

    const noList = () => {
      expect(screen.queryByTestId('end-game-submit')).toBeNull();
      expect(screen.queryByText(END_GAME_TEXT.notSubmitted)).toBeNull();
      expect(screen.queryByText(END_GAME_TEXT.missingHeading)).toBeNull();
    };

    it('runden er i gang: ingen egen liste, og knappen går til avslutningen av runden', async () => {
      match({ status: 'active' });
      await renderScreen();

      noList();
      expect(screen.getByTestId('finish-door')).toHaveTextContent('Denne matchen avsluttes sammen med runden.', { exact: false });
      await fireEvent.press(screen.getByTestId('finish-door-open'));
      expect(landed).toEqual([{ name: 'EndGame', params: { gameId: 'round-1' } }]);
    });

    it.each([
      ['runden er ferdig', { status: 'finished' }],
      ['runden er planlagt', { status: 'scheduled' }],
      ['runden kan ikke leses', null],
    ])('%s: knappen går til avslutningen av cupen', async (_what, round) => {
      match(round);
      await renderScreen();

      noList();
      await fireEvent.press(screen.getByTestId('finish-door-open'));
      expect(landed).toEqual([{ name: 'CupFinish', params: { cupId: 'cup-1' } }]);
    });

    it('cupen er slettet og runden ferdig: nettlenken, og ingen skriving', async () => {
      match({ status: 'finished' }, { tournamentId: null });
      await renderScreen();

      noList();
      expect(screen.queryByTestId('finish-door-open')).toBeNull();
      expect(screen.getByTestId('finish-door-web')).toBeTruthy();
      expect(finishRound).not.toHaveBeenCalled();
      expect(finishCupRound).not.toHaveBeenCalled();
    });

    it('på runden selv viser lista bare den som mangler, og et fullt sett ber ikke om å hoppe over kort', async () => {
      setBundle(
        [player({ userId: mockMe, submittedAt: DELIVERED }), player({ userId: MATE, name: 'Nina Moen' })],
        { gameMode: 'best_ball', tournamentId: 'cup-1' },
      );
      await renderScreen();
      expect(screen.queryByTestId('finish-door')).toBeNull();
      expect(screen.getAllByText('Nina Moen').length).toBeGreaterThan(0);
      expect(screen.getByTestId('end-game-submit')).toBeTruthy();
      await screen.unmount();

      setBundle(
        [player({ userId: mockMe, submittedAt: DELIVERED }), player({ userId: MATE, submittedAt: DELIVERED })],
        { gameMode: 'best_ball', tournamentId: 'cup-1' },
      );
      await renderScreen();
      await submitAndConfirm();
      await waitFor(() => expect(finishCupRound).toHaveBeenCalledWith('cup-1', GAME_ID, false));
    });
  });

  it('#3174: bekreftelsen for et rundekort sier hva som skjer med matchene', async () => {
    const DELIVERED = '2026-09-01T09:00:00.000Z';
    const on = (id: string, over: object) => ({ id, label: id, status: 'active', withdrawal: null, players: [], ...over }) as unknown as RoundCardMatch;
    const confirm = async (matches: RoundCardMatch[] | null) => {
      setBundle([player({ userId: mockMe, submittedAt: DELIVERED }), player({ userId: MATE, name: 'Nina Moen', submittedAt: DELIVERED })], { isRoundCard: true, tournamentId: 'cup-1' });
      mockBundle.roundMatches = matches && { cupName: 'Vårcupen', matches };
      await renderScreen();
      await fireEvent.press(screen.getByTestId('end-game-submit'));
      const said = screen.queryAllByText(/avsluttes samtidig|startet aldri/).map((el) => String(el.props.children));
      await screen.unmount();
      return said;
    };
    expect(
      await confirm([
        on('Singel 1', {}),
        on('Singel 2', {}),
        on('Singel 3', {}),
        on('Singel 4', { status: 'scheduled' }),
        on('Singel 5', { status: 'scheduled', withdrawal: { outcome: 'halved' } }),
      ]),
    ).toEqual([
      'De 3 matchene på runden avsluttes samtidig.',
      'Denne matchen startet aldri og gir ingen poeng: Singel 4. Skal den telle, må du starte den først.',
    ]);
    // To med samme navn: spillerne sier hvem. En som ikke er i runden, har ikke navn her.
    const singel = (id: string, other: string) =>
      on(id, { label: 'Singel', status: 'scheduled', players: [{ userId: mockMe, team: 1 }, { userId: other, team: 2 }] });
    expect(await confirm([singel('a', MATE), singel('b', 'ukjent')])).toEqual([
      'Disse matchene startet aldri og gir ingen poeng: Meg Selv mot Nina Moen · Singel, Singel. Skal de telle, må du starte dem først.',
    ]);
    // En eldre server sender ingen navn, og et vanlig spill har ingen matcher.
    expect(await confirm([on('Singel 4', { status: 'scheduled', label: undefined })])).toEqual([]);
    expect(await confirm(null)).toEqual([]);
  });

  it.each<[string, unknown, string | null]>([
    ['en match uten resultat', { ok: true, view: { finish: { activeMatches: [{ gameId: 'other', undecided: [] }, { gameId: GAME_ID, undecided: [{ label: 'Singel 1', holes: [18], finished: false }] }] } } }, 'Ikke avgjort: Singel 1 (hull 18 mangler slag).'],
    ['en eldre server', { ok: true, view: { finish: { activeMatches: [{ gameId: GAME_ID }] } } }, null],
    ['uten nett', { ok: false, reason: 'offline' }, null],
  ])('#3174: bekreftelsen i en cup, %s', async (_what, answer, text) => {
    jest.mocked(fetchCupManage).mockResolvedValue(answer as Awaited<ReturnType<typeof fetchCupManage>>);
    setBundle([player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' })], { isRoundCard: true, tournamentId: 'cup-1' });
    await renderScreen();
    expect(fetchCupManage).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('end-game-submit'));
    await waitFor(() => expect(fetchCupManage).toHaveBeenCalledWith('cup-1'));
    if (text) expect(await screen.findByText(text, { exact: false })).toBeTruthy();
    else expect(screen.queryByText(/Ikke avgjort/)).toBeNull();
    expect(screen.getByTestId('end-game-confirm-submit')).toBeEnabled();

    // Åpnet på nytt: hullet kan være ført, så det gamle svaret står ikke mens det nye hentes.
    jest.mocked(fetchCupManage).mockReturnValue(new Promise(() => {}));
    await fireEvent.press(screen.getByTestId('end-game-confirm-cancel'));
    await fireEvent.press(screen.getByTestId('end-game-submit'));
    await waitFor(() => expect(fetchCupManage).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(/Ikke avgjort/)).toBeNull();
  });

  // Gruppa har ingen egen tavle: resultatet er cupens.
  it.each([
    ['et rundekort i en cup', { isRoundCard: true, tournamentId: 'cup-1' }, 'Du kommer rett til cupen.'],
    ['en best ball i en cup', { gameMode: 'best_ball', tournamentId: 'cup-1' }, 'Du kommer rett til tavla med sluttresultatet.'],
    [
      'et rundekort etter en slettet cup',
      { gameMode: 'solo_strokeplay', modeConfig: { team_size: 1, team_ball: [{ from: 1, to: 9, format: 'greensome_matchplay' }] } },
      null,
    ],
  ])('#3174: bekreftelsen for %s sier hvor du kommer', async (_what, game, line) => {
    setBundle([player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' })], game as Parameters<typeof setBundle>[1]);
    await renderScreen();
    await fireEvent.press(screen.getByTestId('end-game-submit'));
    expect(screen.queryAllByText(/Du kommer rett til/).map((el) => String(el.props.children))).toEqual(line ? [line] : []);
    // Det siste kortet sender heller ingen beskjed om et resultat.
    expect(screen.queryAllByText(/Spillerne får beskjed/)).toHaveLength(line ? 1 : 0);
  });

  it('linja om Wolf- og bingovalg står på skjermen, både mens kort mangler og når alt er inne', async () => {
    setMissing(1);
    await renderScreen();
    expect(screen.getByTestId('missing-choices')).toHaveTextContent(`${GAME_ID} ${mockMe}`);
    expect(screen.getByTestId('open-matches')).toHaveTextContent(`${GAME_ID} sendt`);
    await screen.unmount();
    setMissing(0);
    await renderScreen();
    expect(screen.getByTestId('missing-choices')).toBeTruthy();
  });

  it('#2283: plassen viser hullet, og arket det flightene har meldt inn, uten forhåndsvalg', async () => {
    const { fetchSideClaimsForFinish } = require('../data/endGame') as { fetchSideClaimsForFinish: jest.Mock };
    fetchSideClaimsForFinish.mockResolvedValue([
      { category: 'closest_to_pin', holeNumber: 7, flightNumber: 1, winnerUserId: MATE, winner: { name: 'Marte Lie', nickname: null }, distanceM: 2.4 },
      { category: 'closest_to_pin', holeNumber: 7, flightNumber: 2, winnerUserId: 'k', winner: { name: 'Kristian Holm', nickname: null }, distanceM: 1.8 },
      { category: 'longest_drive', holeNumber: 9, flightNumber: 1, winnerUserId: mockMe, winner: { name: 'Meg Selv', nickname: null }, distanceM: null },
    ]);
    const eight = [mockMe, MATE, 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'].map((userId, i) =>
      player({ userId, flightNumber: i < 4 ? 1 : 2, submittedAt: '2026-09-01T09:00:00.000Z' }),
    );
    setBundle(eight, {
      sideTournamentEnabled: true,
      sideLdCount: 1,
      sideCtpCount: 2,
      sideLdHoles: [9],
      sideCtpHoles: [7, null],
    });
    await renderScreen();

    expect(screen.getByTestId('end-game-slot-ld-1')).toHaveTextContent('Lengste drive #1 · hull 9', { exact: false });
    expect(screen.getByTestId('end-game-slot-ctp-1')).toHaveTextContent('Nærmest pinnen #1 · hull 7', { exact: false });
    expect(screen.getByTestId('end-game-slot-ctp-2')).toHaveTextContent('Nærmest pinnen #2', { exact: false });
    // #3044: navnet på raden viker for ordet, så «Endre» og «Velg vinner» ikke deles midt i.
    for (const word of screen.getAllByText('Velg vinner')) {
      expect(StyleSheet.flatten(word.props.style).flexShrink).toBeUndefined();
    }
    expect(StyleSheet.flatten(screen.getByText('Se alle leveringene').props.style).flexShrink).toBe(1);
    // «leveringene» er 80 bredt på 14 pt, og knappen har 204 til teksten på en skjerm som er 320 bred.
    expect(screen.getByText('Se alle leveringene').props.maxFontSizeMultiplier).toBeLessThanOrEqual(204 / 80.1);

    await fireEvent.press(screen.getByTestId('end-game-slot-ctp-1'));
    expect(screen.getByText('Kår vinneren · hull 7')).toBeTruthy();
    const box = screen.getByTestId('end-game-reports-ctp-1');
    expect(box).toHaveTextContent('Meldt inn fra flightene', { exact: false });
    // Kortest først, og ingen vinner er valgt på forhånd.
    expect(screen.getByTestId('end-game-report-ctp-1-2')).toHaveTextContent('Flight 2Kristian1,8 m');
    expect(screen.getByTestId('end-game-report-ctp-1-1')).toHaveTextContent('Flight 1Marte2,4 m');
    expect(screen.getByTestId(`end-game-slot-ctp-1-${MATE}`).props.accessibilityState.checked).toBe(false);
    await fireEvent.press(screen.getByTestId('end-game-sheet-close'));

    await fireEvent.press(screen.getByTestId('end-game-slot-ld-1'));
    expect(screen.getByTestId('end-game-report-ld-1-missing-2')).toHaveTextContent('Flight 2 har ikke meldt inn');
    await fireEvent.press(screen.getByTestId('end-game-sheet-close'));

    // En plass uten hull er som før: ingen boks.
    await fireEvent.press(screen.getByTestId('end-game-slot-ctp-2'));
    expect(screen.queryByTestId('end-game-reports-ctp-2')).toBeNull();
    expect(screen.getByText('Kår vinneren')).toBeTruthy();
    fetchSideClaimsForFinish.mockResolvedValue([]);
  });

  it('#2283: boksen i arket bruker den delte reportedBoxView, og tegner svaret uten regel av eget', async () => {
    const actual = jest.requireActual('../../../../lib/games/sideClaimReports') as typeof import('../../../../lib/games/sideClaimReports');
    const { fetchSideClaimsForFinish } = require('../data/endGame') as { fetchSideClaimsForFinish: jest.Mock };
    // Flight 1 har meldt inn; rapporten har altså en linje.
    fetchSideClaimsForFinish.mockResolvedValue([
      { category: 'closest_to_pin', holeNumber: 7, flightNumber: 1, winnerUserId: MATE, winner: { name: 'Marte Lie', nickname: null }, distanceM: 2.4 },
    ]);
    const eight = [mockMe, MATE, 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'].map((userId, i) =>
      player({ userId, flightNumber: i < 4 ? 1 : 2, submittedAt: '2026-09-01T09:00:00.000Z' }),
    );
    setBundle(eight, { sideTournamentEnabled: true, sideLdCount: 0, sideCtpCount: 1, sideCtpHoles: [7] });
    await renderScreen();

    try {
      // Visningen sier «ingen har meldt inn»: den ene setningen, selv om rapporten har en linje.
      jest.mocked(reportedBoxView).mockImplementation(() => ({ kind: 'none', hole: 12 }));
      await fireEvent.press(screen.getByTestId('end-game-slot-ctp-1'));
      expect(reportedBoxView).toHaveBeenCalledWith(expect.objectContaining({ hole: 7 }));
      expect(screen.getByTestId('end-game-reports-ctp-1')).toHaveTextContent('Ingen flight har meldt inn på hull 12.', { exact: false });
      expect(screen.queryByTestId('end-game-report-ctp-1-1')).toBeNull();
      await fireEvent.press(screen.getByTestId('end-game-sheet-close'));

      // Og flighter som mangler er de visningen bærer med seg, ikke rapportens.
      jest.mocked(reportedBoxView).mockImplementation(() => ({ kind: 'lines', lines: [], missingFlights: [4] }));
      await fireEvent.press(screen.getByTestId('end-game-slot-ctp-1'));
      expect(screen.getByTestId('end-game-report-ctp-1-missing-4')).toHaveTextContent('Flight 4 har ikke meldt inn');
      expect(screen.queryByTestId('end-game-report-ctp-1-1')).toBeNull();
      await fireEvent.press(screen.getByTestId('end-game-sheet-close'));

      // «Feilet» er visningens også.
      jest.mocked(reportedBoxView).mockImplementation(() => ({ kind: 'failed' }));
      await fireEvent.press(screen.getByTestId('end-game-slot-ctp-1'));
      expect(screen.getByTestId('end-game-reports-ctp-1')).toHaveTextContent('Fikk ikke hentet', { exact: false });
    } finally {
      jest.mocked(reportedBoxView).mockImplementation(actual.reportedBoxView);
      fetchSideClaimsForFinish.mockResolvedValue([]);
    }
  });

  it('#2283: et tregt svar fra da skjermen åpnet legger seg ikke over et nyere, og en rask feil sletter det ikke', async () => {
    const { fetchSideClaimsForFinish } = require('../data/endGame') as { fetchSideClaimsForFinish: jest.Mock };
    const marte = { category: 'closest_to_pin', holeNumber: 7, flightNumber: 1, winnerUserId: MATE, winner: { name: 'Marte Lie', nickname: null }, distanceM: 2.4 };
    const kristian = { category: 'closest_to_pin', holeNumber: 7, flightNumber: 2, winnerUserId: 'k', winner: { name: 'Kristian Holm', nickname: null }, distanceM: 1.8 };
    let answerOpen: (rows: unknown[]) => void = () => {};
    let answerReopen: (rows: unknown[]) => void = () => {};
    fetchSideClaimsForFinish
      .mockReturnValueOnce(new Promise((resolve) => (answerOpen = resolve)))
      .mockResolvedValueOnce([marte, kristian])
      .mockReturnValueOnce(new Promise((resolve) => (answerReopen = resolve)))
      .mockRejectedValueOnce(new Error('nett'));
    const eight = [mockMe, MATE, 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'].map((userId, i) =>
      player({ userId, flightNumber: i < 4 ? 1 : 2, submittedAt: '2026-09-01T09:00:00.000Z' }),
    );
    setBundle(eight, { sideTournamentEnabled: true, sideLdCount: 0, sideCtpCount: 1, sideCtpHoles: [7] });

    // Skjermen åpner (henting 1 henger), arket åpner (henting 2 svarer straks).
    await renderScreen();
    await fireEvent.press(screen.getByTestId('end-game-slot-ctp-1'));
    expect(screen.getByTestId('end-game-report-ctp-1-2')).toHaveTextContent('Kristian', { exact: false });
    // Det gamle svaret kommer sist, med bare flight 1. Det nyere står.
    await act(async () => answerOpen([marte]));
    expect(screen.getByTestId('end-game-report-ctp-1-2')).toHaveTextContent('Kristian', { exact: false });
    await fireEvent.press(screen.getByTestId('end-game-sheet-close'));
    await screen.unmount();

    // Ny skjerm: henting 1 henger, henting 2 feiler fort. Når henting 1 svarer,
    // vises den, ikke feilen.
    await renderScreen();
    await fireEvent.press(screen.getByTestId('end-game-slot-ctp-1'));
    expect(screen.getByTestId('end-game-reports-ctp-1')).toHaveTextContent('Fikk ikke hentet', { exact: false });
    await act(async () => answerReopen([marte]));
    expect(screen.getByTestId('end-game-report-ctp-1-1')).toHaveTextContent('Marte', { exact: false });
    fetchSideClaimsForFinish.mockResolvedValue([]);
  });

  it('kvitterer ut manglende kort, kårer slotene og sender alt inn i skrivingen', async () => {
    // Første test i filen betaler engangskostnaden for modul-transform og RNTLs
    // første render (4,6 s mot ~365 ms isolert, #1946). Tidsgrensen som dekker
    // det står i jest.config.js (#1872).
    setBundle(
      [
        player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' }),
        player({ userId: MATE }),
      ],
      { sideTournamentEnabled: true, sideLdCount: 1, sideCtpCount: 1 },
    );
    await renderScreen();

    // Leveringsstatusen står per spiller i den utfoldede lista — arrangøren
    // skal kunne se hva hen avslutter.
    await fireEvent.press(screen.getByTestId('end-game-deliveries-toggle'));
    expect(screen.getByTestId(`end-game-status-${mockMe}`)).toHaveTextContent(
      'Levert',
    );
    expect(screen.getByTestId(`end-game-status-${MATE}`)).toHaveTextContent(
      'Ikke levert',
    );

    // Knappen er sperret: makkeren er ikke kvittert ut, og ingen slot er kåret.
    await fireEvent.press(screen.getByTestId('end-game-submit'));
    expect(screen.queryByTestId('end-game-confirm')).toBeNull();

    await pickWinner('ld-1', MATE);
    await fireEvent.press(screen.getByTestId(`end-game-check-${MATE}`));
    // #2284: makkeren er huket av for frafall og er ikke lenger et vinnervalg.
    // Valget som pekte på hen, faller bort — databasen (0193) ville nektet
    // kåringen etter at frafallet alt var skrevet.
    await fireEvent.press(screen.getByTestId('end-game-slot-ld-1'));
    expect(screen.queryByTestId(`end-game-slot-ld-1-${MATE}`)).toBeNull();
    expect(screen.getByTestId(`end-game-slot-ld-1-${mockMe}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('end-game-sheet-close'));
    await fireEvent.press(screen.getByTestId('end-game-submit'));
    expect(screen.queryByTestId('end-game-confirm')).toBeNull();

    await pickWinner('ld-1', mockMe);
    // «Ingen kvalifiserte» er et VALG, ikke en tom verdi — uten den ville
    // sloten stått som en null ingen tok stilling til.
    await pickWinner('ctp-1', 'none');

    await submitAndConfirm();

    await waitFor(() => {
      expect(finishRound).toHaveBeenCalledWith(GAME_ID, {
        allowMissing: true,
        withdrawUserIds: [MATE],
        sideWinners: [
          { category: 'longest_drive', position: 1, winner_user_id: mockMe },
          { category: 'closest_to_pin', position: 1, winner_user_id: null },
        ],
      });
    });
    // Resultatskjermen ERSTATTER avslutt-flaten: «tilbake» skal ikke lande på
    // en avslutt-side for en runde som nettopp ble lukket.
    expect(landedOnBoard()).toBe(true);
  });

  it('#2203: åpner du skjermen, er «Alle har levert» og påminnelsen for spillet lest', async () => {
    setBundle([player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' })]);
    await renderScreen();
    expect(useMarkVisitRead).toHaveBeenCalledWith('gameFinish', GAME_ID);
  });

  it('tilbyr ingen vei rundt manglende godkjenning', async () => {
    setBundle(
      [
        player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' }),
        player({ userId: MATE, submittedAt: '2026-09-01T09:10:00.000Z' }),
      ],
      { requirePeerApproval: true },
    );
    await renderScreen();

    // Godkjenningen navngis, men får ingen avkryssing — verken for makkeren
    // eller for meg. Appen har ingen Sekretariat-overstyring, og en boks som
    // så ut som en vei ut ville vært en løgn.
    expect(screen.getByTestId('end-game-unapproved')).toBeTruthy();
    expect(screen.queryByTestId(`end-game-check-${MATE}`)).toBeNull();

    await fireEvent.press(screen.getByTestId('end-game-submit'));
    expect(screen.queryByTestId('end-game-confirm')).toBeNull();
    expect(finishRound).not.toHaveBeenCalled();
  });

  it('navngir årsaken når skrivingen avviser', async () => {
    // Ærlig feil (N6b-guardrailen): femten grunner, femten setninger. Én
    // generisk «noe gikk galt» over alle sammen kostet tre feilsøkingsrunder.
    //
    // Makkeren manglet kort da siden ble hentet, og leverte mens arrangøren sto på
    // bekreftelsen. Lista er da gammel: den nye har kortet med knappen for å godkjenne.
    const withApproval = { gameMode: 'singles_matchplay', requirePeerApproval: true } as const;
    const mine = player({
      userId: mockMe,
      submittedAt: '2026-09-01T09:00:00.000Z',
      approvedAt: '2026-09-01T09:05:00.000Z',
    });
    setBundle([mine, player({ userId: MATE })], withApproval);
    (finishRound as jest.Mock).mockImplementationOnce(async () => {
      setBundle([mine, player({ userId: MATE, submittedAt: '2026-09-01T09:10:00.000Z' })], withApproval);
      return { ok: false, reason: 'not-all-approved', blockedUserIds: [MATE] };
    });
    await renderScreen();
    await fireEvent.press(screen.getByTestId(`end-game-check-${MATE}`));

    const spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    await submitAndConfirm();

    await waitFor(() => {
      expect(screen.getByTestId('end-game-notice')).toHaveTextContent(
        /Makker Makkersen mangler godkjenning/,
      );
    });
    expect(spoken.mock.calls).toEqual([[expect.stringMatching(/Makker Makkersen mangler godkjenning/)]]);
    spoken.mockRestore();
    // Setningen står på lista, der arrangøren kan gjøre noe med det.
    expect(screen.queryByTestId('end-game-confirm')).toBeNull();
    expect(screen.queryByTestId(`end-game-check-${MATE}`)).toBeNull();
    expect(screen.getByTestId(`end-game-approve-${MATE}`)).toBeTruthy();
    // Et avslag skal ikke se ut som en avslutning: ingen navigasjon videre.
    expect(landedOnBoard()).toBe(false);
  });

  it('K7-18: ingen medspiller kan godkjenne kortet arrangøren leverte, så teksten peker til «Godkjenn på vegne av gruppa»', async () => {
    setBundle([
      player({
        userId: mockMe,
        submittedAt: '2026-09-01T09:00:00.000Z',
        submittedByUserId: mockMe,
      }),
      player({
        userId: MATE,
        submittedAt: '2026-09-01T09:00:00.000Z',
        submittedByUserId: mockMe,
      }),
    ]);
    (finishRound as jest.Mock).mockResolvedValueOnce({
      ok: false,
      reason: 'not-all-approved',
      blockedUserIds: [MATE],
    });
    await renderScreen();

    await submitAndConfirm();

    await waitFor(() => {
      expect(screen.getByTestId('end-game-notice')).toHaveTextContent(/Godkjenn på vegne av gruppa/);
    });
    expect(screen.getByTestId('end-game-notice')).not.toHaveTextContent(/En medspiller må godkjenne/);
  });

  it('K7-18: merknaden under ventelista peker til «Godkjenn på vegne av gruppa» når ingen medspiller kan godkjenne', async () => {
    // Som på staging (#3042): arrangøren leverte begge kortene, makkeren har
    // godkjent arrangørens kort, og makkerens kort kan bare arrangøren godkjenne.
    setBundle([
      player({
        userId: mockMe,
        submittedAt: '2026-09-01T09:00:00.000Z',
        submittedByUserId: mockMe,
        approvedAt: '2026-09-01T09:05:00.000Z',
        approvedByUserId: MATE,
      }),
      player({
        userId: MATE,
        submittedAt: '2026-09-01T09:00:00.000Z',
        submittedByUserId: mockMe,
      }),
    ], { requirePeerApproval: true });
    await renderScreen();

    const note = await screen.findByTestId('end-game-unapproved-note');
    expect(note).toHaveTextContent(/Godkjenn på vegne av gruppa/);
    expect(note).not.toHaveTextContent(/En medspiller må godkjenne/);
  });

  it('henter lista på nytt når en valgt vinner har trukket seg, og glemmer det valget (#2284)', async () => {
    // Kappløpet: makkeren trekker seg mens arrangøren står her. Databasen
    // nekter kåringen (0193), skjermen henter bundelen på nytt, og valget som
    // pekte på makkeren skal ikke stå usynlig igjen og sendes en gang til.
    const sideOn = { sideTournamentEnabled: true, sideLdCount: 1, sideCtpCount: 1 };
    setBundle(
      [
        player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' }),
        player({ userId: MATE, submittedAt: '2026-09-01T09:10:00.000Z' }),
      ],
      sideOn,
    );
    (finishRound as jest.Mock).mockImplementationOnce(async () => {
      // Det neste hentingen ser: makkeren har trukket seg.
      setBundle(
        [
          player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' }),
          player({
            userId: MATE,
            submittedAt: '2026-09-01T09:10:00.000Z',
            withdrawnAt: '2026-09-01T09:20:00.000Z',
          }),
        ],
        sideOn,
      );
      return { ok: false, reason: 'winner-withdrawn' };
    });
    await renderScreen();

    await pickWinner('ld-1', MATE);
    await pickWinner('ctp-1', mockMe);
    const before = (refreshGameBundle as jest.Mock).mock.calls.length;
    const spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    await submitAndConfirm();

    // Avslaget sender skjermen tilbake til lista (`returnsToList`), med
    // setningen over den grå knappen.
    await waitFor(() => {
      expect(screen.queryByTestId('end-game-confirm')).toBeNull();
    });
    expect(screen.getByTestId('end-game-submit')).toBeTruthy();
    expect(screen.getByTestId('end-game-notice')).toHaveTextContent(/har trukket seg/);
    expect(spoken.mock.calls).toEqual([[expect.stringMatching(/har trukket seg/)]]);
    spoken.mockRestore();
    expect((refreshGameBundle as jest.Mock).mock.calls.length).toBeGreaterThan(
      before,
    );
    await fireEvent.press(screen.getByTestId('end-game-slot-ld-1'));
    expect(screen.queryByTestId(`end-game-slot-ld-1-${MATE}`)).toBeNull();
    // De andre kandidatene står fortsatt i arket.
    expect(screen.getByTestId(`end-game-slot-ld-1-${mockMe}`)).toBeTruthy();
    expect(screen.getByTestId('end-game-slot-ld-1-none')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('end-game-sheet-close'));
    expect(landedOnBoard()).toBe(false);

    // LD-valget er borte, så knappen er sperret til arrangøren velger på nytt.
    await fireEvent.press(screen.getByTestId('end-game-submit'));
    expect(screen.queryByTestId('end-game-confirm')).toBeNull();
    expect(finishRound).toHaveBeenCalledTimes(1);

    // CTP-valget pekte på en aktiv spiller og står.
    await pickWinner('ld-1', mockMe);
    await submitAndConfirm();
    await waitFor(() => {
      expect(finishRound).toHaveBeenLastCalledWith(GAME_ID, {
        allowMissing: false,
        withdrawUserIds: [],
        sideWinners: [
          { category: 'longest_drive', position: 1, winner_user_id: mockMe },
          { category: 'closest_to_pin', position: 1, winner_user_id: mockMe },
        ],
      });
    });
  });

  // #1954 D2: uten lagret kopi og uten svar sto bare teksten, uten en vei videre.
  it('runden kom ikke, og ingenting er lagret: «Prøv igjen» henter på nytt', async () => {
    isDeviceOnline.mockReturnValueOnce(false); // ellers prøver siden én gang til av seg selv
    const { loadGameBundle } = require('../data/gameBundle') as { loadGameBundle: jest.Mock };
    loadGameBundle.mockResolvedValueOnce(undefined);
    (refreshGameBundle as jest.Mock).mockRejectedValueOnce(new TypeError('Network request failed (timeout)'));
    await render(
      <EndGame
        {...({
          route: { params: { gameId: GAME_ID } },
          navigation: { replace, dispatch, setOptions, goBack: jest.fn(), isFocused: () => true },
        } as unknown as ScreenProps<'EndGame'>)}
      />,
    );

    await waitFor(() =>
      expect(screen.getByTestId('game-retry')).toBeTruthy(),
    );
    // Avslutningen sier «runden», med sin egen setning.
    expect(screen.getByTestId('game-error')).toHaveTextContent(END_GAME_TEXT.loadFailed);
    await fireEvent.press(screen.getByTestId('game-retry'));
    await waitFor(() => expect(screen.queryByTestId('game-error')).toBeNull());
  });

  describe('en cup-kamp (#2752)', () => {
    const cupGame = { tournamentId: 'cup-1', gameMode: 'singles_matchplay' };

    it('går via cup-ruta, aldri rett mot databasen', async () => {
      setBundle([player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' })], cupGame);
      await renderScreen();

      await submitAndConfirm();

      await waitFor(() => expect(finishCupRound).toHaveBeenCalledWith('cup-1', GAME_ID, false));
      expect(finishRound).not.toHaveBeenCalled();
      expect(landedOnBoard()).toBe(true);
    });

    it('bekreftelsen lover ikke et varsel kampen ikke sender: det er cupens', async () => {
      setBundle([player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' })], cupGame);
      await renderScreen();

      await fireEvent.press(screen.getByTestId('end-game-submit'));

      expect(screen.getByText('Spillerne får beskjed når cupen avsluttes.')).toBeTruthy();
      expect(screen.queryByText(END_GAME_TEXT.nextNotified)).toBeNull();
    });

    it('en spiller uten kort avsluttes uten kortet, og trekkes ikke', async () => {
      setBundle(
        [
          player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' }),
          player({ userId: MATE, name: 'Kari' }),
        ],
        { ...cupGame, gameMode: 'best_ball' },
      );
      await renderScreen();

      await fireEvent.press(screen.getByTestId(`end-game-check-${MATE}`));
      await submitAndConfirm();

      await waitFor(() => expect(finishCupRound).toHaveBeenCalledWith('cup-1', GAME_ID, true));
    });

    it('et avslag fra ruta sier det samme som en vanlig runde', async () => {
      setBundle([player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' })], cupGame);
      (finishCupRound as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'not-all-approved' });
      await renderScreen();

      await submitAndConfirm();

      await waitFor(() => expect(finishCupRound).toHaveBeenCalled());
      expect(landedOnBoard()).toBe(false);
    });
  });

  describe('en ball i et sluttspill (#3199)', () => {
    const ball = { gameMode: 'mini_cup', modeConfig: ballSetup(8, 1, 2) };
    const delivered = (userId: string) => player({ userId, submittedAt: '2026-09-01T09:00:00.000Z' });
    const stack = [
      { name: 'Knockout', params: { knockoutId: 'k1' } },
      { name: 'GameHome', params: { gameId: GAME_ID } },
      { name: 'EndGame', params: { gameId: GAME_ID } },
    ];

    it('arrangøren som ikke spiller i den, kommer til sluttspillet, og bekreftelsen sier det', async () => {
      setBundle([delivered(MATE)], ball);
      const { getState, popTo } = stackNavigation(stack);
      await renderScreen({ getState, popTo });

      await fireEvent.press(screen.getByTestId('end-game-submit'));
      expect(screen.getByText('Du kommer rett til sluttspillet, der alle matchene står.')).toBeTruthy();
      expect(screen.queryByText(END_GAME_TEXT.nextBoard)).toBeNull();
      await fireEvent.press(screen.getByTestId('end-game-confirm-submit'));

      await waitFor(() => expect(popTo).toHaveBeenCalledWith('Knockout', { knockoutId: 'k1' }));
      expect(landedOnBoard()).toBe(false);
    });

    it('sluttspillet er ikke lest ennå: runden avsluttes uten å vente på det, og bekreftelsen lover ingenting', async () => {
      (fetchKnockoutIdOf as jest.Mock).mockReturnValueOnce(new Promise(() => {}));
      setBundle([delivered(MATE)], ball);
      await renderScreen();
      await fireEvent.press(screen.getByTestId('end-game-submit'));
      expect(screen.getByText(END_GAME_TEXT.nextNotified)).toBeTruthy();
      expect(screen.queryByText(END_GAME_TEXT.nextBoard)).toBeNull();
      expect(screen.queryByText(END_GAME_TEXT.nextKnockout)).toBeNull();
      await fireEvent.press(screen.getByTestId('end-game-confirm-submit'));
      await waitFor(() => expect(landedOnBoard()).toBe(true));
    });

    it.each([
      ['en som spiller i ballen', mockMe, ball],
      ['en minicup for fire, uten sluttspill', MATE, { gameMode: 'mini_cup' }],
      ['en vanlig runde', MATE, {}],
      ['en cup-kamp', MATE, { tournamentId: 'cup-1', gameMode: 'singles_matchplay' }],
    ])('tavla som før: %s', async (_name, userId, game) => {
      setBundle([delivered(userId)], game);
      await renderScreen();
      await fireEvent.press(screen.getByTestId('end-game-submit'));
      expect(screen.getByText(END_GAME_TEXT.nextBoard)).toBeTruthy();
      await fireEvent.press(screen.getByTestId('end-game-confirm-submit'));
      await waitFor(() => expect(landedOnBoard()).toBe(true));
      expect(fetchKnockoutIdOf).not.toHaveBeenCalled();
    });
  });

  it('purrer på dem som er ferdige, og sier hvem knappen ikke treffer', async () => {
    // Tre mangler kort, men bare én av dem er FERDIG uten å ha levert. Purring
    // treffer den ene; av de to andre står én midt i runden og én er gjest, og
    // hver grunn får sin setning (#1933). Blandes tallene, lover knappen noe
    // den ikke gjør.
    setMissing(3);
    const unremindable = { unfinished: 1, guests: 1, guestsAlone: 0, splitDay: 0 };
    (fetchReminderPreview as jest.Mock).mockResolvedValue({
      ok: true,
      targets: 1,
      unremindable,
      lastRemindedAt: '2026-09-02T12:05:00.000Z',
    });
    await renderScreen();

    await waitFor(() => {
      expect(screen.getByTestId('end-game-remind')).toHaveTextContent(
        'Purr på dem som mangler (1)',
      );
    });
    // Suiten kjører med TZ=UTC (`jest.config.js`): «12:05» er enhetens
    // veggklokke, ikke en Oslo-konvertering — Hermes har ikke tidssonene.
    expect(screen.getByTestId('end-game-reminder-note')).toHaveTextContent(
      reminderNote(unremindableNotes(unremindable, true), '12:05').join(' '),
    );

    await fireEvent.press(screen.getByTestId('end-game-remind'));

    await waitFor(() => {
      expect(screen.getByTestId('end-game-reminder-done')).toHaveTextContent(
        'Purret. De får et varsel nå.',
      );
    });
    expect(sendReminder).toHaveBeenCalledWith(GAME_ID);
    // Ny GET etter purringen: «Sist purret kl. …» ER guardrailen mot en
    // dobbeltpurring (eieren valgte bort en sperre), og en linje som ikke
    // oppdaterte seg ville vært verre enn ingen linje.
    expect(fetchReminderPreview).toHaveBeenCalledTimes(2);
  });

  it('sier ikke «Purret» når ingen ble purret, men henter lista på nytt', async () => {
    // Den siste som kunne purres, leverte etter at siden ble hentet.
    setMissing(1);
    (fetchReminderPreview as jest.Mock).mockResolvedValue({ ok: true, targets: 1, unremindable: null, lastRemindedAt: null });
    (sendReminder as jest.Mock).mockImplementationOnce(async () => {
      setBundle([player({ userId: mockMe, submittedAt: AT }), player({ userId: 'mate-0', submittedAt: AT })]);
      return { ok: true, reminded: 0 };
    });
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('end-game-remind'));

    await screen.findByTestId('end-game-all-ready');
    expect(screen.queryByTestId('end-game-reminder-done')).toBeNull();
  });

  it('er ingen purret, og noen mangler kort fortsatt: ingen «Purret», og nytt tall på knappen', async () => {
    setMissing(2);
    const preview = { ok: true, unremindable: null, lastRemindedAt: null };
    (fetchReminderPreview as jest.Mock).mockResolvedValue({ ...preview, targets: 2 });
    (sendReminder as jest.Mock).mockImplementationOnce(async () => {
      (fetchReminderPreview as jest.Mock).mockResolvedValue({ ...preview, targets: 1 });
      return { ok: true, reminded: 0 };
    });
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('end-game-remind'));

    await waitFor(() => expect(screen.getByTestId('end-game-remind')).toHaveTextContent('Purr på dem som mangler (1)'));
    expect(screen.queryByTestId('end-game-reminder-done')).toBeNull();
  });

  it('sier hvor mange hull som er ført, og at slag kan ligge på telefonen', async () => {
    setBundle([player({ userId: mockMe, submittedAt: AT }), player({ userId: MATE })]);
    const answer = { ok: true, targets: 0, unremindable: null, lastRemindedAt: null };
    (fetchReminderPreview as jest.Mock).mockResolvedValue({
      ...answer,
      holes: { total: 18, byUser: { [MATE]: 13 } },
    });
    await renderScreen();
    await waitFor(() => expect(screen.getByText(/^13 av 18 hull ført · /)).toBeTruthy());
    expect(screen.getByTestId('end-game-holes-left')).toHaveTextContent(HOLES_LEFT_NOTE);
  });

  it('sier ikke «har ikke ført alle hullene» når hulltallene står på radene', async () => {
    setMissing(2);
    (fetchReminderPreview as jest.Mock).mockResolvedValue({
      ok: true,
      targets: 0,
      unremindable: { unfinished: 1, guests: 1, guestsAlone: 0, splitDay: 0 },
      lastRemindedAt: null,
      holes: { total: 18, byUser: { [MATE]: 13 } },
    });
    await renderScreen();
    await waitFor(() =>
      expect(screen.getByTestId('end-game-reminder-note')).toHaveTextContent(
        unremindableNotes({ unfinished: 0, guests: 1, guestsAlone: 0, splitDay: 0 }, true).join(' '),
      ),
    );
  });

  it('henter hulltallene på nytt når appen kommer tilbake', async () => {
    setBundle([player({ userId: mockMe, submittedAt: AT }), player({ userId: MATE })]);
    const answer = (filled: number) => ({
      ok: true,
      targets: 0,
      unremindable: null,
      lastRemindedAt: null,
      holes: { total: 18, byUser: { [MATE]: filled } },
    });
    (fetchReminderPreview as jest.Mock).mockResolvedValue(answer(13));
    await renderScreen();
    await waitFor(() => expect(screen.getByText(/^13 av 18 hull ført · /)).toBeTruthy());

    (fetchReminderPreview as jest.Mock).mockResolvedValue(answer(18));
    await act(async () => fireForeground());
    await waitFor(() => expect(screen.getByText(/^18 av 18 hull ført · /)).toBeTruthy());
    expect(screen.queryByTestId('end-game-holes-left')).toBeNull();
  });

  it('bruker bare det siste svaret når to hentinger er ute samtidig', async () => {
    setBundle([player({ userId: mockMe, submittedAt: AT }), player({ userId: MATE })]);
    const answer = (filled: number) => ({
      ok: true,
      targets: 0,
      unremindable: null,
      lastRemindedAt: null,
      holes: { total: 18, byUser: { [MATE]: filled } },
    });
    let answerFirst: (value: unknown) => void = () => {};
    (fetchReminderPreview as jest.Mock)
      .mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
      .mockResolvedValue(answer(18));
    await renderScreen();
    await act(async () => fireForeground());
    await waitFor(() => expect(screen.getByText(/^18 av 18 hull ført · /)).toBeTruthy());

    await act(async () => answerFirst(answer(13)));
    expect(screen.getByText(/^18 av 18 hull ført · /)).toBeTruthy();
  });

  // Arrangøren purrer og blir stående på siden. Svaret kommer fra andres telefoner.
  describe('mens arrangøren venter', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const preview = (targets: number) => ({ ok: true, targets, unremindable: null, lastRemindedAt: null });
    const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
    /** Runden med meg levert, og `waiting` uten kort. `mate-1` har levert når hen ikke er med der. */
    function setWaiting(waiting: readonly string[]): void {
      setBundle([
        player({ userId: mockMe, submittedAt: AT }),
        ...['mate-0', 'mate-1'].map((userId) =>
          player({ userId, submittedAt: waiting.includes(userId) ? null : AT }),
        ),
      ]);
      (fetchReminderPreview as jest.Mock).mockResolvedValue(preview(waiting.length));
    }

    it('henter runden og purretallet hvert 20. sekund, og haken står', async () => {
      setWaiting(['mate-0', 'mate-1']);
      await renderScreen();
      await fireEvent.press(screen.getByTestId('end-game-check-mate-0'));
      expect(screen.getByTestId('end-game-remind')).toHaveTextContent('Purr på dem som mangler (2)');

      setWaiting(['mate-0']);
      await wait(19_000);
      expect(screen.getByTestId('end-game-check-mate-1')).toBeTruthy();
      await wait(1_000);
      expect(screen.queryByTestId('end-game-check-mate-1')).toBeNull();
      expect(screen.getByTestId('end-game-check-mate-0').props.accessibilityState.checked).toBe(true);
      expect(screen.getByTestId('end-game-remind')).toHaveTextContent('Purr på dem som mangler (1)');
    });

    it('henter ikke mens avslutningen pågår, og ikke etter at siden er forlatt', async () => {
      setWaiting([]);
      let answer: (value: unknown) => void = () => {};
      (finishRound as jest.Mock).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      await renderScreen();
      await submitAndConfirm();
      const before = (refreshGameBundle as jest.Mock).mock.calls.length;
      await wait(60_000);
      expect(refreshGameBundle).toHaveBeenCalledTimes(before);

      await act(async () => answer({ ok: false, reason: 'db' }));
      await wait(20_000);
      expect(refreshGameBundle).toHaveBeenCalledTimes(before + 1);
      await screen.unmount();
      await wait(60_000);
      expect(refreshGameBundle).toHaveBeenCalledTimes(before + 1);
    });

    it('feiler purretallet når siden henter av seg selv, står knappen', async () => {
      setWaiting(['mate-0', 'mate-1']);
      await renderScreen();
      (fetchReminderPreview as jest.Mock).mockResolvedValue({ ok: false, reason: 'network' });
      await wait(20_000);
      expect(fetchReminderPreview).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('end-game-remind')).toBeTruthy();
      expect(screen.queryByTestId('end-game-reminder-error')).toBeNull();
    });

    it('dra ned henter runden og purretallet med en gang', async () => {
      setWaiting(['mate-0', 'mate-1']);
      await renderScreen();
      setWaiting(['mate-0']);
      await act(async () => screen.getByTestId('end-game-screen').props.refreshControl.props.onRefresh());
      expect(screen.queryByTestId('end-game-check-mate-1')).toBeNull();
      expect(screen.getByTestId('end-game-remind')).toHaveTextContent('Purr på dem som mangler (1)');
      expect(screen.getByTestId('end-game-screen').props.refreshControl.props.refreshing).toBe(false);
    });

    it('avslaget over knappen går bort når det som manglet, er på plass', async () => {
      const game = { requirePeerApproval: true };
      const cards = (approvedAt: string | null) => [
        player({ userId: mockMe, submittedAt: AT, approvedAt: AT }),
        player({ userId: MATE, submittedAt: AT, approvedAt }),
      ];
      setBundle(cards(AT), game);
      (finishRound as jest.Mock).mockImplementationOnce(async () => {
        setBundle(cards(null), game);
        return { ok: false, reason: 'not-all-approved', blockedUserIds: [MATE] };
      });
      await renderScreen();
      await submitAndConfirm();
      expect(screen.getByTestId('end-game-notice')).toHaveTextContent(/mangler godkjenning/);

      setBundle(cards(AT), game);
      await wait(20_000);
      expect(screen.queryByTestId('end-game-notice')).toBeNull();
      expect(screen.getByTestId('end-game-submit').props.accessibilityState.disabled).toBe(false);
    });

    // Avslaget er fra et øyeblikk, og lista under oppdaterer seg selv.
    describe('setningen følger den ferske lista', () => {
      const game = { gameMode: 'singles_matchplay', requirePeerApproval: true } as const;
      const mine = player({ userId: mockMe, submittedAt: AT, approvedAt: AT });
      const kari = (over: Partial<BundlePlayer> = {}) =>
        player({ userId: 'kari', name: 'Kari Berg', submittedAt: AT, approvedAt: AT, ...over });
      const per = (over: Partial<BundlePlayer> = {}) =>
        player({ userId: 'per', name: 'Per Dal', submittedAt: AT, approvedAt: AT, ...over });
      const open = { submittedAt: null, approvedAt: null };

      /** Alt er klart, og så svarer serveren nei mens runden er blitt `after`. */
      async function refused(answer: object, after: BundlePlayer[], over: Partial<BundleGame> = {}) {
        setBundle([mine, kari(), per()], { ...game, ...over });
        const call = over.tournamentId ? finishCupRound : finishRound;
        (call as jest.Mock).mockImplementationOnce(async () => {
          setBundle(after, { ...game, ...over });
          return { ok: false, ...answer };
        });
        await renderScreen();
        await submitAndConfirm();
      }
      const notice = () => screen.getByTestId('end-game-notice');

      it('den som leverer, er ute av setningen selv om kortet venter på godkjenning', async () => {
        await refused({ reason: 'not-all-submitted', blockedUserIds: ['kari'] }, [mine, kari(open), per()]);
        expect(notice()).toHaveTextContent('Kari Berg har fortsatt ikke levert. Kryss av, så avslutter du likevel.');

        setBundle([mine, kari({ approvedAt: null }), per()], game);
        await wait(20_000);
        expect(screen.getByTestId('end-game-approve-kari')).toBeTruthy();
        expect(screen.queryByTestId('end-game-notice')).toBeNull();
      });

      it('den som blir godkjent, er ute av setningen, og den andre står', async () => {
        const waiting = { approvedAt: null };
        await refused(
          { reason: 'not-all-approved', blockedUserIds: ['kari', 'per'] },
          [mine, kari(waiting), per(waiting)],
        );
        expect(notice()).toHaveTextContent(/^Kortene til Kari Berg og Per Dal mangler/);

        setBundle([mine, kari(waiting), per()], game);
        await wait(20_000);
        expect(notice()).toHaveTextContent(/^Kortet til Kari Berg mangler/);
      });

      it('rådet i setningen er det samme som på kortet', async () => {
        // Arrangøren leverte kortet til Kari, så ingen medspiller kan godkjenne det.
        await refused(
          { reason: 'not-all-approved', blockedUserIds: ['kari'] },
          [mine, kari({ approvedAt: null, submittedByUserId: mockMe }), per({ withdrawnAt: AT })],
        );
        expect(notice()).toHaveTextContent(/Godkjenn på vegne av gruppa/);
        expect(notice()).not.toHaveTextContent(/En medspiller må godkjenne/);
      });

      it('cup-ruta gir ingen navn: de kommer fra lista', async () => {
        await refused({ reason: 'not-all-submitted' }, [mine, kari(open), per(open)], { tournamentId: 'cup-1' });
        expect(notice()).toHaveTextContent(
          'Kari Berg og Per Dal har fortsatt ikke levert. Kryss av, så avslutter du likevel.',
        );
      });

      it('feiler hentingen etter avslaget, står setningen til den neste svarer', async () => {
        setBundle([mine, kari(), per()], game);
        await renderScreen();
        (finishRound as jest.Mock).mockResolvedValueOnce({
          ok: false,
          reason: 'not-all-submitted',
          blockedUserIds: ['kari'],
        });
        (refreshGameBundle as jest.Mock).mockRejectedValueOnce(new Error('uten nett'));
        await submitAndConfirm();
        expect(notice()).toHaveTextContent(/^Kari Berg har fortsatt ikke levert/);

        setBundle([mine, kari(), per()], game);
        await wait(20_000);
        expect(screen.queryByTestId('end-game-notice')).toBeNull();
      });
    });

    it('sier fra når hentingen feiler, og slutter når den virker igjen', async () => {
      setWaiting(['mate-0']);
      await renderScreen();
      expect(screen.queryByTestId('end-game-stale')).toBeNull();

      (refreshGameBundle as jest.Mock).mockRejectedValueOnce(new Error('uten nett'));
      await act(async () => screen.getByTestId('end-game-screen').props.refreshControl.props.onRefresh());
      expect(screen.getByTestId('end-game-stale')).toHaveTextContent(
        'Viser lagret informasjon — fikk ikke kontakt med serveren.',
      );
      // Samme marg som tittelen over.
      expect(StyleSheet.flatten(screen.getByTestId('end-game-stale').parent?.props.style)).toMatchObject({
        paddingHorizontal: 20,
      });
      await wait(20_000);
      expect(screen.queryByTestId('end-game-stale')).toBeNull();
    });

    it('haken er borte når den som har levert, mangler kort igjen', async () => {
      setWaiting(['mate-0', 'mate-1']);
      await renderScreen();
      await fireEvent.press(screen.getByTestId('end-game-check-mate-0'));
      await fireEvent.press(screen.getByTestId('end-game-check-mate-1'));
      setWaiting(['mate-0']);
      await wait(20_000);
      setWaiting(['mate-0', 'mate-1']);
      await wait(20_000);
      const checked = (id: string) => screen.getByTestId(`end-game-check-${id}`).props.accessibilityState.checked;
      expect([checked('mate-0'), checked('mate-1')]).toEqual([true, false]);
    });
  });

  it('en ny henting visker ikke ut at purringen feilet', async () => {
    setMissing(1);
    (fetchReminderPreview as jest.Mock).mockResolvedValue({
      ok: true,
      targets: 1,
      unremindable: null,
      lastRemindedAt: null,
    });
    (sendReminder as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'network' });
    await renderScreen();
    await waitFor(() => expect(screen.getByTestId('end-game-remind')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('end-game-remind'));
    await waitFor(() => expect(screen.getByTestId('end-game-reminder-error')).toBeTruthy());

    await act(async () => fireForeground());
    expect(screen.getByTestId('end-game-reminder-error')).toHaveTextContent(
      describeReminderFailure('network'),
    );
  });

  // #3044: siden flytter seg bare etter et trykk.
  it('purringen feilet etter trykket: siden går til beskjeden', async () => {
    setMissing(1);
    (fetchReminderPreview as jest.Mock).mockResolvedValue({ ok: true, targets: 1, unremindable: null, lastRemindedAt: null });
    (sendReminder as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'network' });
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('end-game-remind'));
    await screen.findByTestId('end-game-reminder-error');
    expect(await noticeMovesPage('end-game-screen', 'end-game-reminder-error')).toBe(true);
  });

  it('antallet kunne ikke hentes da siden åpnet: siden står i ro', async () => {
    setMissing(1);
    (fetchReminderPreview as jest.Mock).mockResolvedValue({ ok: false, reason: 'offline' });
    await renderScreen();
    await screen.findByTestId('end-game-reminder-error');
    expect(await noticeMovesPage('end-game-screen', 'end-game-reminder-error')).toBe(false);
  });

  it('viser ingen tall når lesingen feilet', async () => {
    setBundle([player({ userId: mockMe, submittedAt: AT }), player({ userId: MATE })]);
    (fetchReminderPreview as jest.Mock).mockResolvedValue({ ok: false, reason: 'remind_failed' });
    await renderScreen();
    await waitFor(() => expect(screen.getByTestId('end-game-reminder-error')).toBeTruthy());
    expect(screen.queryByText(/hull ført/)).toBeNull();
    expect(screen.queryByTestId('end-game-holes-left')).toBeNull();
  });

  it('en ligarunde lover ikke at slagene teller, men sier hvem den ikke teller for', async () => {
    setBundle([player({ userId: mockMe, submittedAt: AT }), player({ userId: MATE })], {
      leagueRoundId: 'round-1',
    });
    await renderScreen();
    await waitFor(() =>
      expect(screen.getByTestId('end-game-league-note')).toHaveTextContent(
        /så runden teller ikke for Makker Makkersen i ligaen\. Den teller heller ikke for Meg Selv,/,
      ),
    );
    expect(screen.queryByText(/teller fortsatt/)).toBeNull();
  });

  it('alle har levert, men et kort i ligarunden mangler hull: det står der alt er inne', async () => {
    (fetchReminderPreview as jest.Mock).mockResolvedValue({
      ok: true,
      targets: 0,
      unremindable: null,
      lastRemindedAt: null,
      holes: { total: 18, byUser: {}, shortCards: [MATE] },
    });
    setBundle([player({ userId: mockMe, submittedAt: AT }), player({ userId: MATE, submittedAt: AT })], {
      leagueRoundId: 'round-1',
    });
    await renderScreen();
    await waitFor(() =>
      expect(screen.getByTestId('end-game-league-note')).toHaveTextContent(/^Kortet til Makker Makkersen mangler hull,/),
    );
    expect(screen.getByTestId('end-game-all-ready')).toBeTruthy();
    expect(screen.queryByTestId('end-game-reminder')).toBeNull();
  });

  it('utenfor en liga spørres ikke ruta når alle har levert', async () => {
    (fetchReminderPreview as jest.Mock).mockClear();
    setBundle([player({ userId: mockMe, submittedAt: AT }), player({ userId: MATE, submittedAt: AT })]);
    await renderScreen();
    expect(screen.getByTestId('end-game-all-ready')).toBeTruthy();
    expect(fetchReminderPreview).not.toHaveBeenCalled();
  });

  it('tallene og rådet står når en ny henting feiler', async () => {
    setBundle([player({ userId: mockMe, submittedAt: AT }), player({ userId: MATE })]);
    (fetchReminderPreview as jest.Mock).mockResolvedValue({
      ok: true,
      targets: 0,
      unremindable: null,
      lastRemindedAt: null,
      holes: { total: 18, byUser: { [MATE]: 13 } },
    });
    await renderScreen();
    await waitFor(() => expect(screen.getByText(/^13 av 18 hull ført · /)).toBeTruthy());

    (fetchReminderPreview as jest.Mock).mockResolvedValue({ ok: false, reason: 'network' });
    await act(async () => fireForeground());
    await waitFor(() => expect(screen.getByTestId('end-game-reminder-error')).toBeTruthy());
    expect(screen.getByText(/^13 av 18 hull ført · /)).toBeTruthy();
    expect(screen.getByTestId('end-game-holes-left')).toBeTruthy();
  });

  it('viser bare setningen når ingen av dem kan purres ennå', async () => {
    setMissing(2);
    const unremindable = { unfinished: 2, guests: 0, guestsAlone: 0, splitDay: 0 };
    (fetchReminderPreview as jest.Mock).mockResolvedValue({
      ok: true,
      targets: 0,
      unremindable,
      lastRemindedAt: null,
    });
    await renderScreen();

    await waitFor(() => {
      expect(screen.getByTestId('end-game-reminder-note')).toHaveTextContent(
        reminderNote(unremindableNotes(unremindable, true), null).join(' '),
      );
    });
    // Ingen knapp: en «Purr på dem som mangler (0)» ville sendt null varsler
    // og sett ut som om noe skjedde.
    expect(screen.queryByTestId('end-game-remind')).toBeNull();
  });

  it.each([
    'unauthorized',
    'not_active',
    'no-web-base-url',
    'remind_failed',
  ] as ReminderFailure[])('sier ærlig fra når purringen svarer «%s»', async (reason) => {
    // Koblingen som testes er at skjermen bruker `describeReminderFailure` —
    // selve setningene er låst i `lib/endGameCopy.test.ts` og gjentas ikke.
    setMissing(1);
    (fetchReminderPreview as jest.Mock).mockResolvedValue({
      ok: true,
      targets: 1,
      lastRemindedAt: null,
    });
    (sendReminder as jest.Mock).mockResolvedValueOnce({ ok: false, reason });
    await renderScreen();

    await waitFor(() => {
      expect(screen.getByTestId('end-game-remind')).toBeTruthy();
    });
    await fireEvent.press(screen.getByTestId('end-game-remind'));

    await waitFor(() => {
      expect(screen.getByTestId('end-game-reminder-error')).toHaveTextContent(
        describeReminderFailure(reason),
      );
    });
    // Et avslag skal ikke se ut som en purring.
    expect(screen.queryByTestId('end-game-reminder-done')).toBeNull();
  });

  it('purrer ikke uten nett, og sier hvorfor i stedet for å vise en død knapp', async () => {
    setMissing(1);
    (fetchReminderPreview as jest.Mock).mockResolvedValue({
      ok: false,
      reason: 'offline',
    });
    await renderScreen();

    await waitFor(() => {
      expect(screen.getByTestId('end-game-reminder-error')).toHaveTextContent(
        'Purring krever nett.',
      );
    });
    expect(screen.queryByTestId('end-game-remind')).toBeNull();
    expect(sendReminder).not.toHaveBeenCalled();
  });

  it('godkjenner et kort på vegne av gruppa og henter lista på nytt', async () => {
    setBundle(
      [
        player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z', approvedAt: '2026-09-01T09:05:00.000Z' }),
        player({ userId: MATE, submittedAt: '2026-09-01T09:10:00.000Z' }),
      ],
      { requirePeerApproval: true },
    );
    autoConfirmApprove();
    await renderScreen();

    const before = (refreshGameBundle as jest.Mock).mock.calls.length;
    await fireEvent.press(screen.getByTestId(`end-game-approve-${MATE}`));

    await waitFor(() => {
      // Kortet til MAKKEREN, ikke mitt eget: bytter de to plass, godkjenner
      // arrangøren seg selv — og 0106 nekter det uansett, så feilen ville
      // kommet som et avslag i stedet for som en gjort jobb.
      expect(approveScorecard).toHaveBeenCalledWith(GAME_ID, MATE);
    });
    await waitFor(() => {
      expect((refreshGameBundle as jest.Mock).mock.calls.length).toBeGreaterThan(
        before,
      );
    });
  });

  it('gir ikke egen rad en godkjenn-knapp — vakta i basen nekter den uansett', async () => {
    // Funnet i gjennomgangen av #1891: `unapproved` filtrerer ikke bort
    // arrangøren (til forskjell fra `missing.withdrawable`), så knappen ble
    // tegnet på et kort ingen kan godkjenne. Trykket endte i en rå engelsk
    // Postgres-tekst på skjermen — `guard_game_players_self_update` forbyr at
    // NOEN setter godkjenning på sin egen rad.
    setBundle(
      [
        player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' }),
        player({ userId: MATE, submittedAt: '2026-09-01T09:10:00.000Z' }),
      ],
      { requirePeerApproval: true },
    );
    await renderScreen();

    expect(screen.queryByTestId(`end-game-approve-${mockMe}`)).toBeNull();
    expect(screen.getByTestId('end-game-own-card-needs-peer')).toBeTruthy();
    // Makkerens kort er fortsatt overstyrbart — det er hele poenget med #1891.
    expect(screen.getByTestId(`end-game-approve-${MATE}`)).toBeTruthy();
  });

  it('viser veien ut når ingen kan godkjenne arrangørens kort (#2200)', async () => {
    // Makkeren leverte kortet mitt og er den eneste i flighten, så ingen kan
    // godkjenne det. «Be en medspiller» ville vært en blindvei; nettsiden
    // viser samme vei ut (`own_card_no_peer`).
    setBundle(
      [
        player({
          userId: mockMe,
          submittedAt: '2026-09-01T09:00:00.000Z',
          submittedByUserId: MATE,
        }),
        player({ userId: MATE, submittedAt: '2026-09-01T09:00:00.000Z', submittedByUserId: MATE }),
      ],
      { requirePeerApproval: true },
    );
    await renderScreen();

    expect(screen.getByTestId('end-game-own-card-no-peer')).toBeTruthy();
    expect(screen.queryByTestId('end-game-own-card-needs-peer')).toBeNull();
  });

  it('#3174: alene med gjester peker ingen linje på en medspiller', async () => {
    const at = '2026-09-01T09:00:00.000Z';
    setBundle(
      [
        player({ userId: mockMe, submittedAt: at, submittedByUserId: mockMe }),
        player({ userId: MATE, submittedAt: at, submittedByUserId: mockMe, isGuest: true }),
      ],
      { requirePeerApproval: true },
    );
    await renderScreen();

    expect(screen.getByTestId('end-game-own-card-no-peer')).toBeTruthy();
    expect(screen.getByTestId(`end-game-approve-${MATE}`)).toBeTruthy();
    expect(screen.getByTestId('end-game-unapproved-note')).toHaveTextContent(END_GAME_TEXT.unapprovedNoteOnBehalfAndOwn);
  });

  it('#2661: i en simulatorliga venter kortene på markøren, uten knapp på vegne av gruppa', async () => {
    // Markøren står utenfor flighten og godkjenner gjennom serveren; den som
    // startet flighten kan ikke godkjenne (porten sier 403), så knappen ville
    // bare feilet. Webbens avslutt-side sier det samme (`ownCardAwaitsMarker`).
    setBundle(
      [
        player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z', markerUserId: 'user-marker' }),
        player({ userId: MATE, submittedAt: '2026-09-01T09:10:00.000Z', markerUserId: 'user-marker' }),
      ],
      { requirePeerApproval: true },
    );
    await renderScreen();

    expect(screen.getByTestId('end-game-own-card-awaits-marker')).toBeTruthy();
    expect(screen.queryByTestId('end-game-own-card-needs-peer')).toBeNull();
    expect(screen.queryByTestId(`end-game-approve-${MATE}`)).toBeNull();
    // Ingen i flighten godkjenner her, så «En medspiller må godkjenne» står ikke.
    expect(screen.queryByTestId('end-game-unapproved-note')).toBeNull();
  });

  it('tilbyr ikke frafall i et format som ikke har frafall', async () => {
    // `singles_matchplay` er utenfor `supportsWithdrawal`. Uten denne gaten
    // lovet knappen en handling kjernen svarer `game_locked` på.
    setBundle([player({ userId: mockMe }), player({ userId: MATE })], {
      gameMode: 'singles_matchplay',
    });
    await renderScreen();

    expect(screen.queryByTestId('end-game-withdraw-self')).toBeNull();
  });

  it('Byttelag: poengene står, og de avhukede som mangler score, nevnes (#3209)', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    setBundle([player({ userId: mockMe, teamNumber: 1 }), player({ userId: MATE, teamNumber: 2 }), ...DELIVERED_PAIR], {
      gameMode: 'mixed_round',
      modeConfig: THREE_BY_SIX,
    });
    mockBundle.holes = EIGHTEEN_HOLES;
    mockScores.rows = [
      ...holeScores(GAME_ID, mockMe, 9, 4).filter((row) => row.holeNumber !== 3),
      ...holeScores(GAME_ID, MATE, 7, 4),
    ];
    await renderScreen();
    // Makker mangler score på de siste hullene, så teksten lover bare hullene før.
    expect(
      screen.getByText('Trukne spillere får ingen plassering. Poengene til og med det siste hullet de har score på, står.'),
    ).toBeTruthy();
    // Arrangørens egen rad kan ikke hukes av, men hullene nevnes.
    const own = 'Du mangler score på hull 3. Er det spilt, før scoren først.';
    expect(screen.getByTestId('end-game-missing-scores')).toHaveTextContent(own);

    await fireEvent.press(screen.getByTestId(`end-game-check-${MATE}`));
    await waitFor(() => expect(screen.getAllByTestId('end-game-missing-scores')).toHaveLength(2));
    const [first, second] = screen.getAllByTestId('end-game-missing-scores');
    expect(first).toHaveTextContent(own);
    expect(second).toHaveTextContent(
      'Makker mangler score på hull 8–9. Er de spilt, før scorene først. Poengene til og med hull 7 står. Makker får ingen poeng for hullene etter det.',
    );

    await fireEvent.press(screen.getByTestId('end-game-withdraw-self'));
    expect(alert.mock.calls.at(-1)?.[1]).toMatch(/Poengene du har vunnet, står.*\n\nDu mangler score på hull 3\./);
  });

  it('Byttelag: alle har levert, og et åpent hull nevnes før runden avsluttes (#3209)', async () => {
    const delivered = { submittedAt: '2026-09-01T09:00:00.000Z' };
    setBundle(
      [player({ userId: mockMe, teamNumber: 1, ...delivered }), player({ userId: MATE, teamNumber: 2, ...delivered }), ...DELIVERED_PAIR],
      { gameMode: 'mixed_round', modeConfig: THREE_BY_SIX },
    );
    mockBundle.holes = EIGHTEEN_HOLES;
    // Hull 5 er alle mot alle, så alle fire må ha score.
    mockScores.rows = [mockMe, MATE, 'selma', 'aksel'].flatMap((id) =>
      holeScores(GAME_ID, id, 9, 4).filter((row) => id !== MATE || row.holeNumber !== 5),
    );
    await renderScreen();
    expect(await screen.findByTestId('end-game-open-holes')).toHaveTextContent(
      'Hull 5 mangler score fra Makker. Avslutter du nå, gir hullet ingen poeng.',
    );
  });

  // Aksel har levert uten hull 5, og Makker har ikke levert.
  it('Byttelag: et åpent hull nevnes også når noen trekkes i avslutningen (#3209)', async () => {
    setBundle(
      [player({ userId: mockMe, teamNumber: 1, submittedAt: '2026-09-01T09:00:00.000Z' }), player({ userId: MATE, teamNumber: 2 }), ...DELIVERED_PAIR],
      { gameMode: 'mixed_round', modeConfig: THREE_BY_SIX },
    );
    mockBundle.holes = EIGHTEEN_HOLES;
    mockScores.rows = [mockMe, MATE, 'selma', 'aksel'].flatMap((id) =>
      holeScores(GAME_ID, id, 9, 4).filter((row) => (id !== 'aksel' || row.holeNumber !== 5) && (id !== MATE || row.holeNumber < 6)),
    );
    await renderScreen();
    // Runden kan ikke avsluttes før Makker er huket av.
    expect(screen.queryByTestId('end-game-open-holes')).toBeNull();
    await fireEvent.press(screen.getByTestId(`end-game-check-${MATE}`));
    expect(await screen.findByTestId('end-game-open-holes')).toHaveTextContent(
      'Hull 5 mangler score fra Aksel. Avslutter du nå, gir hullet ingen poeng.',
    );
  });

  it('Byttelag uten nett: slagene kan være ufullstendige, så ingen hull nevnes', async () => {
    mockSeed.mockRejectedValueOnce(new Error('offline'));
    setBundle([player({ userId: mockMe, teamNumber: 1, submittedAt: '2026-09-01T09:00:00.000Z' }), player({ userId: MATE, teamNumber: 2 }), ...DELIVERED_PAIR], {
      gameMode: 'mixed_round',
      modeConfig: THREE_BY_SIX,
    });
    mockScores.rows = holeScores(GAME_ID, mockMe, 9, 4);
    await renderScreen();
    await fireEvent.press(screen.getByTestId(`end-game-check-${MATE}`));
    await waitFor(() => expect(screen.queryByTestId('end-game-missing-scores')).toBeNull());
    expect(screen.getByText(/Poengene til og med det siste hullet de har score på, står\.$/)).toBeTruthy();
  });

  it('Byttelag: ingen hull nevnes før slagene er hentet på nytt', async () => {
    let answer: (count: number) => void = () => undefined;
    mockSeed.mockReturnValueOnce(new Promise<number>((resolve) => (answer = resolve)));
    setBundle([player({ userId: mockMe, teamNumber: 1, submittedAt: '2026-09-01T09:00:00.000Z' }), player({ userId: MATE, teamNumber: 2 }), ...DELIVERED_PAIR], {
      gameMode: 'mixed_round',
      modeConfig: THREE_BY_SIX,
    });
    mockScores.rows = holeScores(GAME_ID, mockMe, 9, 4);
    await renderScreen();
    await fireEvent.press(screen.getByTestId(`end-game-check-${MATE}`));
    expect(screen.queryByTestId('end-game-missing-scores')).toBeNull();
    await act(async () => answer(0));
    expect(await screen.findByTestId('end-game-missing-scores')).toHaveTextContent(/^Makker mangler score på hull 1–9\./);
  });

  // Poengene på bekreftelsen: linjene fra lista, og aldri at resultatene står når de endres.
  describe('Byttelag: bekreftelsen (#3209)', () => {
    afterEach(() => mockSeed.mockReset().mockResolvedValue(0));
    const STANDS = 'Runden låses, og resultatene står som de er.';
    const LOCKED = 'Runden låses.';
    const delivered = { submittedAt: '2026-09-01T09:00:00.000Z' };
    const ids = [mockMe, MATE, 'selma', 'aksel'];
    /** Hullene hver av de fire har score på. */
    const toList = async (holesOf: (id: string) => (hole: number) => boolean, mateDelivered: boolean) => {
      setBundle(
        [player({ userId: mockMe, teamNumber: 1, ...delivered }), player({ userId: MATE, teamNumber: 2, ...(mateDelivered ? delivered : {}) }), ...DELIVERED_PAIR],
        { gameMode: 'mixed_round', modeConfig: THREE_BY_SIX },
      );
      mockBundle.holes = EIGHTEEN_HOLES;
      mockScores.rows = ids.flatMap((id) => holeScores(GAME_ID, id, 18, 4).filter((row) => holesOf(id)(row.holeNumber)));
      await renderScreen();
      if (!mateDelivered) await fireEvent.press(screen.getByTestId(`end-game-check-${MATE}`));
    };
    const toConfirm = async (...setup: Parameters<typeof toList>) => {
      await toList(...setup);
      await fireEvent.press(screen.getByTestId('end-game-submit'));
      await screen.findByTestId('end-game-confirm');
    };

    it('et åpent hull', async () => {
      await toConfirm((id) => (hole) => id !== MATE || hole !== 5, true);
      expect(await screen.findByTestId('end-game-confirm-notes')).toHaveTextContent(
        'Hull 5 mangler score fra Makker. Avslutter du nå, gir hullet ingen poeng.',
      );
      expect(screen.getByText(LOCKED)).toBeTruthy();
      expect(screen.queryByText(STANDS)).toBeNull();
    });

    it('en som trekkes og mangler score', async () => {
      await toConfirm((id) => (hole) => id !== MATE || hole < 8, false);
      expect(await screen.findByTestId('end-game-confirm-notes')).toHaveTextContent(
        /^Makker mangler score på hull 8–18\..*Poengene til og med hull 7 står\./,
      );
      expect(screen.getByText(LOCKED)).toBeTruthy();
      expect(screen.queryByText(STANDS)).toBeNull();
    });

    it('en som trekkes med alle slagene mister plassen, uten noen linje', async () => {
      await toConfirm(() => () => true, false);
      await act(async () => undefined);
      expect(screen.queryByTestId('end-game-confirm-notes')).toBeNull();
      expect(screen.getByText(LOCKED)).toBeTruthy();
      expect(screen.queryByText(STANDS)).toBeNull();
    });

    it('alt er levert og ført', async () => {
      await toConfirm(() => () => true, true);
      expect(await screen.findByText(STANDS)).toBeTruthy();
      expect(screen.queryByTestId('end-game-confirm-notes')).toBeNull();
    });

    it('slagene kunne ikke hentes: bekreftelsen lover ikke at resultatene står', async () => {
      mockSeed.mockRejectedValue(new Error('offline'));
      await toConfirm(() => () => true, true);
      await act(async () => undefined);
      expect(screen.getByText(LOCKED)).toBeTruthy();
      expect(screen.queryByText(STANDS)).toBeNull();
    });

    // Lista har hentet slagene. Det bekreftelsen henter selv, kommer sent eller aldri.
    it.each<[string, () => Promise<number>]>([
      ['henger', () => new Promise<number>(() => undefined)],
      ['feiler', () => Promise.reject(new Error('offline'))],
    ])('linjene står fra første tegning, også når neste henting %s', async (_name, next) => {
      const line = 'Hull 5 mangler score fra Makker. Avslutter du nå, gir hullet ingen poeng.';
      await toList((id) => (hole) => id !== MATE || hole !== 5, true);
      await screen.findByTestId('end-game-open-holes');
      mockSeed.mockImplementation(next);
      await fireEvent.press(screen.getByTestId('end-game-submit'));
      expect(screen.getByTestId('end-game-confirm-notes')).toHaveTextContent(line);
      await act(async () => undefined);
      expect(screen.getByTestId('end-game-confirm-notes')).toHaveTextContent(line);
      expect(screen.getByText(LOCKED)).toBeTruthy();
    });

    it('lista har alt ført, og neste henting feiler: bekreftelsen slutter å love noe', async () => {
      await toList(() => () => true, true);
      await act(async () => undefined);
      mockSeed.mockRejectedValue(new Error('offline'));
      await fireEvent.press(screen.getByTestId('end-game-submit'));
      await act(async () => undefined);
      expect(screen.getByText(LOCKED)).toBeTruthy();
      expect(screen.queryByText(STANDS)).toBeNull();
    });

    it('slagene lista hentet, hører til runden: står en annen runde i skjermen, brukes de ikke', async () => {
      await toList((id) => (hole) => id !== MATE || hole !== 5, true);
      await screen.findByTestId('end-game-open-holes');
      mockSeed.mockImplementation(() => new Promise<number>(() => undefined));
      mockBundle = { ...mockBundle, game: { ...mockBundle.game, id: 'game-2' } };
      await screen.rerender(endGame('game-2'));
      await fireEvent.press(await screen.findByTestId('end-game-submit'));
      expect(screen.getByTestId('end-game-confirm')).toBeTruthy();
      expect(screen.queryByTestId('end-game-confirm-notes')).toBeNull();
      expect(screen.getByText(LOCKED)).toBeTruthy();
    });

    it('et slag som kommer mens bekreftelsen er åpen, tar linja bort', async () => {
      await toList((id) => (hole) => id !== MATE || hole !== 5, true);
      await screen.findByTestId('end-game-open-holes');
      mockScores.rows = ids.flatMap((id) => holeScores(GAME_ID, id, 18, 4));
      await fireEvent.press(screen.getByTestId('end-game-submit'));
      await waitFor(() => expect(screen.queryByTestId('end-game-confirm-notes')).toBeNull());
      expect(screen.getByText(STANDS)).toBeTruthy();
    });

    // #3209: et slag ført på en annen telefon mens siden står åpen.
    describe('siden henter på nytt av seg selv', () => {
      beforeEach(() => jest.useFakeTimers());
      afterEach(() => jest.useRealTimers());
      const everyHole = ids.flatMap((id) => holeScores(GAME_ID, id, 18, 4));
      const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

      it.each<[string, string, boolean, (hole: number) => boolean]>([
        ['hullet uten score, over lista', 'end-game-open-holes', true, (hole) => hole !== 5],
        ['hullene til en som trekkes, under lista', 'end-game-missing-scores', false, (hole) => hole < 8],
      ])('%s: linja går bort når slaget er hentet', async (_name, testID, mateDelivered, mateHas) => {
        await toList((id) => (hole) => id !== MATE || mateHas(hole), mateDelivered);
        await wait(0);
        expect(screen.getByTestId(testID)).toBeTruthy();
        mockScores.rows = everyHole;
        await wait(19_000);
        expect(screen.getByTestId(testID)).toBeTruthy();
        await wait(1_000);
        expect(screen.queryByTestId(testID)).toBeNull();
      });

      it('dra ned henter slagene med en gang', async () => {
        await toList((id) => (hole) => id !== MATE || hole !== 5, true);
        await wait(0);
        mockScores.rows = everyHole;
        await act(async () => screen.getByTestId('end-game-screen').props.refreshControl.props.onRefresh());
        await wait(0);
        expect(screen.queryByTestId('end-game-open-holes')).toBeNull();
      });

      it('på bekreftelsen går linja bort, og resultatene står', async () => {
        await toConfirm((id) => (hole) => id !== MATE || hole !== 5, true);
        await wait(0);
        expect(screen.getByTestId('end-game-confirm-notes')).toBeTruthy();
        mockScores.rows = everyHole;
        await wait(20_000);
        expect(screen.queryByTestId('end-game-confirm-notes')).toBeNull();
        expect(screen.getByText(STANDS)).toBeTruthy();
      });
    });

    it('andre spillformer sier det samme som før', async () => {
      setBundle([player({ userId: mockMe, ...delivered }), player({ userId: MATE })]);
      await renderScreen();
      await fireEvent.press(screen.getByTestId(`end-game-check-${MATE}`));
      await fireEvent.press(screen.getByTestId('end-game-submit'));
      expect(screen.getByText(STANDS)).toBeTruthy();
      expect(screen.queryByTestId('end-game-confirm-notes')).toBeNull();
    });
  });

  it('lar arrangøren trekke seg selv herfra', async () => {
    // `guard_game_players_self_update` (0147) nekter arrangøren å SKRIVE
    // frafallet på egen rad. Hinten sa «på nettsiden»; #1891 la veien dit, og
    // #1917 flyttet selve handlingen inn — via ruta, ikke via en skriving.
    setBundle([player({ userId: mockMe }), player({ userId: MATE })]);
    await renderScreen();

    expect(screen.getByTestId('end-game-withdraw-self')).toBeTruthy();
  });
  // Navnet delte linja med «Uten kort» og ble brutt inne i ordet.
  it.each([
    [1, undefined, 0, 'right'],
    [3.1, 'wrap', '70%', 'left'],
  ])('«Dette lagres» med skrift %s', async (fontScale, flexWrap, flexBasis, textAlign) => {
    const before = Dimensions.get('window');
    setBundle(
      [
        player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' }),
        player({ userId: MATE, submittedAt: '2026-09-01T09:10:00.000Z' }),
      ],
      { sideTournamentEnabled: true, sideLdCount: 1, sideCtpCount: 0 },
    );
    await renderScreen();
    await pickWinner('ld-1', MATE);
    await fireEvent.press(screen.getByTestId('end-game-submit'));
    await act(async () => Dimensions.set({ window: { ...before, fontScale } }));

    const row = screen.getByTestId('end-game-saved-ld-1');
    const styleOf = (text: RegExp) => StyleSheet.flatten(within(row).getByText(text).props.style);
    expect(StyleSheet.flatten(row.props.style).flexWrap).toBe(flexWrap);
    expect(styleOf(/drive/i).flexBasis ?? 0).toBe(flexBasis);
    expect(styleOf(/Makker Makkersen/).textAlign).toBe(textAlign);
    await act(async () => Dimensions.set({ window: before }));
  });

  it.each([
    [1, undefined, 0],
    [3.1, 'wrap', '70%'],
  ])('tallet på leverte kort med skrift %s', async (fontScale, flexWrap, flexBasis) => {
    const before = Dimensions.get('window');
    setBundle([player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' }), player({ userId: MATE })]);
    await act(async () => Dimensions.set({ window: { ...before, fontScale } }));
    await renderScreen();

    const label = within(screen.getByTestId('end-game-progress')).getByText('Levert scorekort');
    expect(StyleSheet.flatten(label.parent?.props.style).flexWrap).toBe(flexWrap);
    expect(StyleSheet.flatten(label.props.style).flexBasis ?? 0).toBe(flexBasis);
    await act(async () => Dimensions.set({ window: before }));
  });

  // Navnet og «Levert …» delte linja, og begge ble brutt inne i ordet.
  it.each([
    [1, 'row', 'right'],
    [3.1, 'column', 'left'],
  ])('leveringslista med skrift %s', async (fontScale, flexDirection, textAlign) => {
    const before = Dimensions.get('window');
    setBundle([player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' }), player({ userId: MATE })]);
    await act(async () => Dimensions.set({ window: { ...before, fontScale } }));
    await renderScreen();
    if (!screen.queryByTestId('end-game-delivery')) await fireEvent.press(screen.getByTestId('end-game-deliveries-toggle'));

    const status = screen.getByTestId(`end-game-status-${MATE}`);
    expect(StyleSheet.flatten(status.parent?.props.style).flexDirection).toBe(flexDirection);
    expect(StyleSheet.flatten(status.props.style).textAlign).toBe(textAlign);
    await act(async () => Dimensions.set({ window: before }));
  });

  it('viser bekreft-steget, går tilbake med valgene i behold, og lander på tavla (#2578)', async () => {
    (fetchOwnProfile as jest.Mock).mockResolvedValueOnce({ isAdmin: true });
    setBundle(
      [
        player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' }),
        player({ userId: MATE, submittedAt: '2026-09-01T09:10:00.000Z' }),
      ],
      { sideTournamentEnabled: true, sideLdCount: 1, sideCtpCount: 0 },
    );
    await renderScreen();

    await pickWinner('ld-1', MATE);
    await fireEvent.press(screen.getByTestId('end-game-submit'));

    // Bekreft-steget: det som lagres, og hvem som kan åpne runden igjen.
    expect(screen.getByTestId('end-game-confirm')).toBeTruthy();
    expect(screen.getByTestId('end-game-saved-ld-1')).toHaveTextContent(/Makker Makkersen/);
    await waitFor(() => {
      expect(screen.getByTestId('end-game-reopen')).toHaveTextContent(
        END_GAME_TEXT.reopenAdmin,
      );
    });
    expect(finishRound).not.toHaveBeenCalled();

    // Pila (eller sveipet) fjerner skjermen; hindringen sender den til lista.
    expect(mockPrevent.current?.prevent).toBe(true);
    await act(async () => {
      mockPrevent.current?.cb({ data: { action: { type: 'GO_BACK' } } });
    });
    expect(screen.queryByTestId('end-game-confirm')).toBeNull();
    expect(screen.getByTestId('end-game-slot-ld-1')).toHaveTextContent(/Makker Makkersen/);
    expect(dispatch).not.toHaveBeenCalled();

    await submitAndConfirm();
    await waitFor(() => {
      expect(finishRound).toHaveBeenCalledWith(GAME_ID, {
        allowMissing: false,
        withdrawUserIds: [],
        sideWinners: [{ category: 'longest_drive', position: 1, winner_user_id: MATE }],
      });
    });
    await waitFor(() => {
      expect(landedOnBoard()).toBe(true);
    });
  });

  it('går tilbake til lista når en ny henting gjør runden uklar mens bekreft-siden står åpen', async () => {
    // Bekreft-siden viser det som skal lagres. Trekker den valgte vinneren seg
    // mens siden står åpen, er sloten tom igjen, og «Ja, avslutt runden» ville
    // ellers avsluttet runden med en sidepremie uten vinner.
    const sideOn = { sideTournamentEnabled: true, sideLdCount: 1, sideCtpCount: 0 };
    setBundle(
      [
        player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' }),
        player({ userId: MATE, submittedAt: '2026-09-01T09:10:00.000Z' }),
      ],
      sideOn,
    );
    await renderScreen();
    await pickWinner('ld-1', MATE);
    await fireEvent.press(screen.getByTestId('end-game-submit'));
    expect(screen.getByTestId('end-game-confirm')).toBeTruthy();

    // Neste henting (fokus): makkeren har trukket seg.
    setBundle(
      [
        player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' }),
        player({
          userId: MATE,
          submittedAt: '2026-09-01T09:10:00.000Z',
          withdrawnAt: '2026-09-01T09:20:00.000Z',
        }),
      ],
      sideOn,
    );
    const blurs: ((() => void) | void)[] = [];
    await act(async () => {
      for (const focus of mockFocus.all) blurs.push(focus());
    });
    // Siden henter på nytt så lenge den har fokus; klokka må stoppe med testen.
    for (const blur of blurs) blur?.();

    await waitFor(() => {
      expect(screen.queryByTestId('end-game-confirm')).toBeNull();
    });
    // Valget som pekte på makkeren, er borte: raden ber om et nytt.
    expect(screen.getByTestId('end-game-slot-ld-1')).toHaveTextContent(
      new RegExp(END_GAME_TEXT.chooseWinner),
    );
    expect(finishRound).not.toHaveBeenCalled();
    expect(landedOnBoard()).toBe(false);
  });

  // #1954 D3 (kontrollrunden på #2624): cup- og ikke-aktiv-grenene er egne
  // rullevisninger og skal ende over systemlinja som resten av skjermen.
  it.each([
    ['ikke aktiv', { status: 'finished' }],
  ] as const)('%s: luften under står over systemlinja', async (_case, overrides) => {
    setBundle([player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' })], overrides);
    setBottomInset(48);
    try {
      await renderScreen();
      expect(bottomPadding('end-game-screen')).toBe(20 + 48);
    } finally {
      setBottomInset(0);
    }
  });
});

// K11-2a (#3042): en låst runde avviser slagene som fortsatt står i køen, og de
// er tapt. Knappene som låser kort, venter derfor til køen er tom.
describe('EndGame: køsperren (K11-2a)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    landed.length = 0;
    mockFocus.all.clear();
  });

  afterEach(() => {
    resetQueue();
  });

  function allIn(): void {
    setBundle([
      player({ userId: mockMe, submittedAt: '2026-09-01T09:00:00.000Z' }),
      player({ userId: MATE, submittedAt: '2026-09-01T09:10:00.000Z' }),
    ]);
  }

  it('et slag i køen for runden sperrer «Avslutt runden» og viser hvorfor', async () => {
    allIn();
    mockQueueState.strokes = [queuedStroke(`${GAME_ID}:${MATE}:18`)];
    await renderScreen();

    await waitFor(() => expect(screen.getByTestId('end-game-queue-guard')).toBeTruthy());
    expect(screen.getByTestId('end-game-submit')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('end-game-submit'));
    expect(screen.queryByTestId('end-game-confirm')).toBeNull();
    expect(finishRound).not.toHaveBeenCalled();
  });

  it('linja om matcher uten vinner får vite når slagene i køen er sendt', async () => {
    allIn();
    mockQueueState.strokes = [queuedStroke(`${GAME_ID}:${MATE}:18`)];
    await renderScreen();
    await waitFor(() => expect(screen.getByTestId('open-matches')).toHaveTextContent(`${GAME_ID} venter`));
    mockQueueState.strokes = [];
    await waitFor(() => expect(screen.getByTestId('open-matches')).toHaveTextContent(`${GAME_ID} sendt`), { timeout: 4000 });
  });

  it('et slag som kommer i køen mens bekreft-steget står åpent, holder avslutningen igjen', async () => {
    allIn();
    await renderScreen();
    await waitFor(() => expect(screen.getByTestId('end-game-submit')).toBeEnabled());
    await fireEvent.press(screen.getByTestId('end-game-submit'));

    mockQueueState.strokes = [queuedStroke(`${GAME_ID}:${mockMe}:18`)];
    await fireEvent.press(screen.getByTestId('end-game-confirm-submit'));

    await waitFor(() => expect(screen.getByTestId('end-game-confirm-submit')).toBeDisabled());
    expect(finishRound).not.toHaveBeenCalled();
  });

  it('tom kø: runden avsluttes, én gang', async () => {
    allIn();
    await renderScreen();
    await waitFor(() => expect(screen.getByTestId('end-game-submit')).toBeEnabled());
    await submitAndConfirm();

    await waitFor(() => expect(finishRound).toHaveBeenCalledTimes(1));
  });

  it('«Trekk meg»: et slag som kommer i køen etter siste lesing, holder trekket igjen', async () => {
    autoConfirmApprove();
    setBundle([player({ userId: mockMe }), player({ userId: MATE })]);
    await renderScreen();
    await waitFor(() => expect(screen.getByTestId('end-game-withdraw-self')).toBeEnabled());

    mockQueueState.strokes = [queuedStroke(`${GAME_ID}:${MATE}:4`)];
    await fireEvent.press(screen.getByTestId('end-game-withdraw-self'));

    await waitFor(() => expect(screen.getByTestId('end-game-withdraw-self')).toBeDisabled());
    expect(withdrawSelf).not.toHaveBeenCalled();
  });

  it('«Trekk meg» venter også på et slag tastet for makkeren: hele rundens kø skal være sendt', async () => {
    autoConfirmApprove();
    setBundle([player({ userId: mockMe }), player({ userId: MATE })]);
    mockQueueState.strokes = [queuedStroke(`${GAME_ID}:${MATE}:4`)];
    await renderScreen();

    await waitFor(() => expect(screen.getByTestId('end-game-withdraw-self')).toBeDisabled());
    await fireEvent.press(screen.getByTestId('end-game-withdraw-self'));
    expect(withdrawSelf).not.toHaveBeenCalled();

    resetQueue();
    await waitFor(() => expect(screen.getByTestId('end-game-withdraw-self')).toBeEnabled(), { timeout: 3000 });
    await fireEvent.press(screen.getByTestId('end-game-withdraw-self'));
    await waitFor(() => expect(withdrawSelf).toHaveBeenCalledTimes(1));
  });
});

