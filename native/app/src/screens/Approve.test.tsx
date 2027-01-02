// #2228: den ene render-testen (Type C) for godkjenningen.
//
// Foldingen selv (`foldLocalScores`) er ren logikk og testet i
// `teamPlay.test.ts`. Det som blir igjen er koblingen: at skjermen faktisk
// leser de foldede radene. Sletter kapteinen på et enballslag kontoen midt i
// runden, ligger hullene som alt er ført, igjen på den trukne raden. Den nye
// kapteinens kort skal likevel vise dem, slik webbens godkjenningsside gjør.
//
// Bevisst avvik fra Type C («ikke konkrete tall»): tallet under er fikstur-input
// som går rett gjennom, ikke et regnet resultat. Bare en render-test som ser
// det på skjermen, fanger at skjermen igjen leser rå rader.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { AccessibilityInfo, Dimensions, Platform, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { bottomPadding, setBottomInset } from '../test/safeAreaMock';
import type { BundleGame, BundlePlayer, GameBundle } from '../data/gameBundle';
import type { ScreenProps } from '../navigation';
import { stackNavigation } from '../test/stackNavigation';
import { CTA_TEXT_CAP } from '../theme';
import { Approve } from './Approve';
import { expectBarFollowsTheRule } from '../test/fixedBar';
import { fireForeground, isDeviceOnline } from '../test/syncTriggersMock';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
// #2201: merk-lest har sin egen test; manuell mock i lib/__mocks__/.
jest.mock('../lib/useMarkVisitRead');
jest.mock('../data/gameBundle', () => ({
  loadGameBundle: jest.fn(async () => mockState.bundle),
  refreshGameBundle: jest.fn(async () => mockState.bundle),
}));
jest.mock('../data/seedScores', () => ({ seedGameScores: jest.fn(async () => 0) }));
jest.mock('../data/playerActions', () => ({
  approveScorecard: jest.fn(async () => ({ ok: true, alreadyDone: false })),
  rejectScorecard: jest.fn(async () => ({ ok: true, alreadyDone: false })),
}));
// Slag-innhentingen (#2228) drar inn realtime og «appen kom tilbake».
jest.mock('../data/realtime', () => ({
  subscribeGameScores: jest.fn(() => () => undefined),
}));
jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));
jest.mock('../data/db', () => ({
  getDb: jest.fn(async () => ({})),
  listScoresForGame: jest.fn(async () => mockState.scores),
}));
jest.mock('../session', () => ({
  useSession: () => ({ userId: 'rival-a', email: 'rival@example.test' }),
}));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
  useIsFocused: () => true,
}));

// Navnet må starte med `mock`: jest.mock-factoryene heises over importene.
const mockState: { bundle: GameBundle | null; scores: unknown[] } = {
  bundle: null,
  scores: [],
};

function player(overrides: Partial<BundlePlayer> & { userId: string }): BundlePlayer {
  return {
    name: overrides.userId,
    nickname: null,
    teamNumber: null,
    flightNumber: null,
    courseHandicap: 0,
    teeGender: 'mens',
    acceptedAt: '2026-09-17T08:00:00.000Z',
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

const texasGame: BundleGame = {
  id: 'game-1',
  name: 'Testrunden',
  status: 'active',
  gameMode: 'texas_scramble',
  modeConfig: { kind: 'texas_scramble', team_size: 2, teams_count: 2, team_handicap_pct: 25 },
  courseId: 'course-1',
  teeBoxId: 'tee-1',
  requirePeerApproval: true,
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

describe('Approve', () => {
  function rigPending(): void {
    const submitted = '2026-09-17T12:00:00.000Z';
    mockState.bundle = {
      game: texasGame,
      players: [
        // «kaptein» er lex-min på lag 1 og slettet kontoen etter hull 9.
        player({ userId: 'kaptein', teamNumber: 1, withdrawnAt: '2026-09-17T10:00:00.000Z' }),
        player({
          userId: 'ny-kaptein',
          name: 'Nora Ny',
          teamNumber: 1,
          submittedAt: submitted,
          submittedByUserId: 'ny-kaptein',
        }),
        player({ userId: 'rival-a', teamNumber: 2 }),
        player({ userId: 'rival-b', teamNumber: 2 }),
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
      fetchedAt: '2026-09-17T08:00:00.000Z',
    };
    mockState.scores = Array.from({ length: 18 }, (_, i) => {
      const holeNumber = i + 1;
      const userId = holeNumber <= 9 ? 'kaptein' : 'ny-kaptein';
      return {
        id: `game-1#${userId}#${holeNumber}`,
        gameId: 'game-1',
        userId,
        holeNumber,
        strokes: holeNumber === 3 ? 3 : 4,
        putts: null,
        enteredBy: userId,
        clientUpdatedAt: '2026-09-17T09:00:00.000Z',
        serverUpdatedAt: null,
      };
    });

  }

  async function renderApprove(): Promise<void> {
    await render(
      <Approve
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation: { navigate: jest.fn(), setOptions: jest.fn() },
        } as unknown as ScreenProps<'Approve'>)}
      />,
    );
  }

  // #2746: etter godkjenningen er skjemaet ferdig. Knappene går tilbake til
  // spillet som ligger under, eller erstatter godkjenningen, og legger aldri en
  // ny skjerm oppå den.
  describe('etter godkjenningen (#2746)', () => {
    function rigApproved(): void {
      rigPending();
      const bundle = mockState.bundle as GameBundle;
      mockState.bundle = {
        ...bundle,
        players: bundle.players.map((p) =>
          p.userId === 'ny-kaptein'
            ? { ...p, approvedAt: '2026-09-17T12:30:00.000Z', approvedByUserId: 'rival-a' }
            : p,
        ),
      };
    }

    async function renderApproved(nav: ReturnType<typeof stackNavigation>) {
      rigApproved();
      await render(
        <Approve
          {...({
            route: { params: { gameId: 'game-1' } },
            navigation: { ...nav, setOptions: jest.fn() },
          } as unknown as ScreenProps<'Approve'>)}
        />,
      );
      await waitFor(() => expect(screen.getByTestId('approve-back-to-game')).toBeTruthy());
    }

    const FROM_GAME = [
      { name: 'Home' },
      { name: 'GameHome', params: { gameId: 'game-1' } },
      { name: 'Approve', params: { gameId: 'game-1' } },
    ];

    it('knappene nederst står fast bare når det er plass (#3044)', async () => {
      await renderApproved(stackNavigation(FROM_GAME));
      await expectBarFollowsTheRule({ area: 'approve-screen', scroll: 'approve-scroll', bar: 'approve-bar' });
    });

    it('«Til spillet» går tilbake til spillet under', async () => {
      const nav = stackNavigation(FROM_GAME);
      await renderApproved(nav);
      await fireEvent.press(screen.getByTestId('approve-back-to-game'));
      expect(nav.popTo).toHaveBeenCalledWith('GameHome', { gameId: 'game-1' });
      expect(nav.navigate).not.toHaveBeenCalled();
    });

    it('«Til spillet» fra Hjem-kortet erstatter godkjenningen med spillet', async () => {
      const nav = stackNavigation([{ name: 'Home' }, { name: 'Approve', params: { gameId: 'game-1' } }]);
      await renderApproved(nav);
      await fireEvent.press(screen.getByTestId('approve-back-to-game'));
      expect(nav.replace).toHaveBeenCalledWith('GameHome', { gameId: 'game-1' });
      expect(nav.navigate).not.toHaveBeenCalled();
    });

    it('«Se tavla» erstatter godkjenningen, så tilbake fra tavla går til spillet', async () => {
      const nav = stackNavigation(FROM_GAME);
      await renderApproved(nav);
      await fireEvent.press(screen.getByTestId('approve-see-board'));
      expect(nav.replace).toHaveBeenCalledWith('Leaderboard', { gameId: 'game-1' });
      expect(nav.navigate).not.toHaveBeenCalled();
    });
  });

  // #3199: den som godkjenner, skal se de samme slagene som er levert. Telefonens egne
  // slag kan være fra før kortet ble rettet, så «Godkjenn» venter på hentingen.
  describe('«Godkjenn» venter på slagene', () => {
    const { seedGameScores } = jest.requireMock('../data/seedScores') as { seedGameScores: jest.Mock };
    const { refreshGameBundle } = jest.requireMock('../data/gameBundle') as { refreshGameBundle: jest.Mock };
    const approve = () => screen.getByTestId('approve-ny-kaptein');
    const disabled = () => approve().props.accessibilityState?.disabled === true;
    const changeHole3 = (strokes: number) => {
      mockState.scores = (mockState.scores as { holeNumber: number }[]).map((row) =>
        row.holeNumber === 3 ? { ...row, strokes } : row,
      );
    };
    /** Svaret kommer når testen sier det, med slagene serveren har da. */
    function holdScores(): (serverRows?: () => void) => Promise<void> {
      let answer!: () => void;
      seedGameScores.mockImplementationOnce(() => new Promise((resolve) => (answer = () => resolve(0))));
      return async (serverRows) => {
        serverRows?.();
        await act(async () => answer());
      };
    }

    it('gammelt tall på telefonen: knappen venter til det nye står der', async () => {
      rigPending();
      const answer = holdScores();
      await renderApprove();
      await waitFor(() => expect(screen.getByTestId('summary-ny-kaptein')).toHaveTextContent(/71/));
      expect(disabled()).toBe(true);
      expect(approve()).toHaveTextContent('Henter scorekortet …');

      await answer(() => changeHole3(6));
      expect(screen.getByTestId('summary-ny-kaptein')).toHaveTextContent(/74/);
      expect(disabled()).toBe(false);
      expect(approve()).toHaveTextContent('Godkjenn');
    });

    it('ingen slag på telefonen: knappen venter til de er hentet', async () => {
      rigPending();
      const server = mockState.scores;
      mockState.scores = [];
      const answer = holdScores();
      await renderApprove();
      await waitFor(() => expect(disabled()).toBe(true));

      await answer(() => {
        mockState.scores = server;
      });
      expect(screen.getByTestId('summary-ny-kaptein')).toHaveTextContent(/71/);
      expect(disabled()).toBe(false);
    });

    it('hentingen feilet: «Prøv igjen» henter på nytt og åpner knappen', async () => {
      rigPending();
      seedGameScores.mockRejectedValueOnce(new Error('500'));
      await renderApprove();
      await waitFor(() => expect(screen.getByTestId('scores-retry')).toHaveTextContent('Prøv igjen'));
      expect(screen.getByTestId('scores-not-fetched')).toBeTruthy();
      expect(screen.queryByTestId('approve-ny-kaptein')).toBeNull();

      await fireEvent.press(screen.getByTestId('scores-retry'));
      await waitFor(() => expect(disabled()).toBe(false));
      expect(screen.queryByTestId('scores-retry')).toBeNull();
    });

    it('uten nett står kortet fra telefonen, uten «Godkjenn»', async () => {
      rigPending();
      const offline = new Error('Network request failed');
      refreshGameBundle.mockRejectedValueOnce(offline);
      seedGameScores.mockRejectedValue(offline);
      try {
        await renderApprove();
        await waitFor(() => expect(screen.getByTestId('scores-retry')).toBeTruthy());
        expect(screen.getByTestId('summary-ny-kaptein')).toHaveTextContent(/71/);
        expect(screen.queryByTestId('approve-ny-kaptein')).toBeNull();
      } finally {
        seedGameScores.mockImplementation(async () => 0);
      }
    });

    it('et kort som leveres mens et annet godkjennes, venter på sine egne slag', async () => {
      rigPending();
      const first = mockState.bundle as GameBundle;
      const late = player({ userId: 'sen', name: 'Siri Sen', teamNumber: 3 });
      mockState.bundle = { ...first, players: [...first.players, late] };
      await renderApprove();
      await waitFor(() => expect(disabled()).toBe(false));

      const answer = holdScores();
      mockState.bundle = {
        ...first,
        players: [
          ...first.players.map((p) =>
            p.userId === 'ny-kaptein'
              ? { ...p, approvedAt: '2026-09-17T12:30:00.000Z', approvedByUserId: 'rival-a' }
              : p,
          ),
          { ...late, submittedAt: '2026-09-17T12:29:00.000Z', submittedByUserId: 'sen' },
        ],
      };
      await fireEvent.press(approve());
      await waitFor(() => expect(screen.getByTestId('approve-sen')).toHaveTextContent('Henter scorekortet …'));
      await answer();
      expect(screen.getByTestId('approve-sen')).toHaveTextContent('Godkjenn');
    });

    it('kortet er levert på nytt siden telefonen hentet: slagene hentes igjen', async () => {
      rigPending();
      const old = mockState.bundle as GameBundle;
      let bundleAnswer!: (bundle: GameBundle) => void;
      refreshGameBundle.mockImplementationOnce(() => new Promise((resolve) => (bundleAnswer = resolve)));
      await renderApprove();
      await waitFor(() => expect(seedGameScores).toHaveBeenCalled());
      // Slagene er hentet, men runden er fortsatt telefonens.
      await act(async () => {});
      expect(disabled()).toBe(true);

      const answer = holdScores();
      await act(async () =>
        bundleAnswer({
          ...old,
          players: old.players.map((p) =>
            p.userId === 'ny-kaptein' ? { ...p, submittedAt: '2026-09-17T12:20:00.000Z' } : p,
          ),
        }),
      );
      expect(disabled()).toBe(true);
      await answer(() => changeHole3(6));
      expect(screen.getByTestId('summary-ny-kaptein')).toHaveTextContent(/74/);
      expect(disabled()).toBe(false);
    });
  });

  // #3199: siden henter på nytt hvert 20. sekund. Kortet du leser, blir stående, og radene
  // under bytter ikke plass.
  describe('nye kort mens siden står åpen', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());
    const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

    const card = (userId: string, name: string, teamNumber: number) =>
      player({ userId, name, teamNumber, submittedAt: '2026-09-17T12:30:00.000Z', submittedByUserId: userId });
    const setCards = (...cards: BundlePlayer[]) => {
      const base = mockState.bundle as GameBundle;
      mockState.bundle = { ...base, players: [...cards, player({ userId: 'rival-a', teamNumber: 2 })] };
    };
    const openCard = () => screen.getByTestId(/^approve-card-/).props.testID;
    const rows = () => screen.queryAllByTestId(/^approve-row-/).map((row) => row.props.testID);

    const siri = card('siri', 'Siri', 3);
    const anna = card('anna', 'Anna', 4);
    const per = card('per', 'Per', 5);

    beforeEach(async () => {
      rigPending();
      setCards(siri);
      await renderApprove();
      await wait(0);
    });

    it('et nytt kort foran i lista bytter ikke ut det du leser', async () => {
      expect(openCard()).toBe('approve-card-siri');
      setCards(anna, siri);
      await wait(19_000);
      expect(rows()).toEqual([]);
      await wait(1_000);
      expect(openCard()).toBe('approve-card-siri');
      expect(rows()).toEqual(['approve-row-anna']);

      setCards(per, siri, anna);
      await wait(20_000);
      expect(openCard()).toBe('approve-card-siri');
      expect(rows()).toEqual(['approve-row-anna', 'approve-row-per']);
    });

    it('godkjenner du kortet, åpnes det første som venter', async () => {
      setCards(per, siri, anna);
      await wait(20_000);
      await fireEvent.press(screen.getByTestId('approve-siri'));
      expect(openCard()).toBe('approve-card-siri');
      setCards(per, { ...siri, approvedAt: '2026-09-17T12:40:00.000Z', approvedByUserId: 'rival-a' }, anna);
      await wait(20_000);
      expect(openCard()).toBe('approve-card-anna');
      // Anna er valgt nå, og blir stående når et kort kommer foran.
      setCards(card('adam', 'Adam', 6), per, anna);
      await wait(20_000);
      expect(openCard()).toBe('approve-card-anna');
    });

    // Et kort som ikke venter lenger, tar det neste med seg opp under fingeren.
    const LINE = 'Kortet du så på, venter ikke lenger. Her er det neste.';
    const approved = (who: BundlePlayer) => ({ ...who, approvedAt: '2026-09-17T12:40:00.000Z', approvedByUserId: 'rival-b' });
    const button = (id: string) => screen.getByTestId(id).props.accessibilityState?.disabled === true;

    it('godkjenner noen andre kortet du leser, sier siden fra, og knappene er låst i ett sekund', async () => {
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
      setCards(approved(siri), anna, per);
      await wait(20_000);
      expect(openCard()).toBe('approve-card-anna');
      expect(screen.getByTestId('approve-swapped')).toHaveTextContent(LINE);
      expect(announce.mock.calls).toEqual([[`${LINE} Anna`]]);
      expect([button('approve-anna'), button('reject-anna')]).toEqual([true, true]);
      await wait(900);
      expect(button('approve-anna')).toBe(true);
      await wait(100);
      expect([button('approve-anna'), button('reject-anna')]).toEqual([false, false]);
      expect(screen.getByTestId('approve-swapped')).toBeTruthy();

      // Ett til: linja leses på nytt, med navnet på det nye kortet.
      setCards(approved(siri), approved(anna), per);
      await wait(20_000);
      expect(announce.mock.calls[1]).toEqual([`${LINE} Per`]);
      expect(button('approve-per')).toBe(true);
      announce.mockRestore();
    });

    it.each(['åpner et annet kort', 'godkjenner', 'sender tilbake'])('linja går bort når du %s', async (what) => {
      setCards(approved(siri), anna, per);
      await wait(20_000);
      await wait(1_000);
      expect(screen.getByTestId('approve-swapped')).toBeTruthy();
      if (what === 'åpner et annet kort') await fireEvent.press(screen.getByTestId('approve-row-per'));
      if (what === 'godkjenner') await fireEvent.press(screen.getByTestId('approve-anna'));
      if (what === 'sender tilbake') {
        await fireEvent.press(screen.getByTestId('reject-anna'));
        // Arket er bare åpnet, og kan avbrytes.
        expect(screen.getByTestId('approve-swapped')).toBeTruthy();
        await fireEvent.press(screen.getByTestId('reject-submit'));
      }
      expect(screen.queryByTestId('approve-swapped')).toBeNull();
    });

    it('etter ditt eget svar står ingen linje, heller ikke når lista kommer før svaret', async () => {
      const { approveScorecard } = jest.requireMock('../data/playerActions') as { approveScorecard: jest.Mock };
      let answer: (value: unknown) => void = () => undefined;
      approveScorecard.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
      await fireEvent.press(screen.getByTestId('approve-siri'));
      setCards(approved(siri), anna);
      await act(async () => fireForeground());
      expect(openCard()).toBe('approve-card-anna');
      expect(screen.queryByTestId('approve-swapped')).toBeNull();
      await act(async () => answer({ ok: true, alreadyDone: false }));
      expect(screen.queryByTestId('approve-swapped')).toBeNull();
      expect(button('approve-anna')).toBe(false);
    });

    it('siden sier fra hver gang kortet byttes uten at du svarte på det, også for et kort du har sendt tilbake før', async () => {
      await wait(2_000);
      await fireEvent.press(screen.getByTestId('reject-siri'));
      setCards({ ...siri, submittedAt: null }, anna);
      await fireEvent.press(screen.getByTestId('reject-submit'));
      await wait(0);
      expect(openCard()).toBe('approve-card-anna');
      expect(screen.queryByTestId('approve-swapped')).toBeNull();

      setCards(siri, anna);
      await wait(20_000);
      await fireEvent.press(screen.getByTestId('approve-row-siri'));
      setCards(approved(siri), anna);
      await wait(20_000);
      expect(openCard()).toBe('approve-card-anna');
      expect(screen.getByTestId('approve-swapped')).toBeTruthy();
      expect(button('approve-anna')).toBe(true);
    });

    it('rakk ikke svaret ditt fram før kortet gikk ut av lista, sier siden fra', async () => {
      const { approveScorecard } = jest.requireMock('../data/playerActions') as { approveScorecard: jest.Mock };
      let answer: (value: unknown) => void = () => undefined;
      approveScorecard.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
      await wait(2_000);
      await fireEvent.press(screen.getByTestId('approve-siri'));
      setCards(approved(siri), anna);
      await act(async () => fireForeground());
      await act(async () => answer({ ok: false, reason: 'no-rows' }));
      expect(openCard()).toBe('approve-card-anna');
      expect(screen.getByTestId('approve-swapped')).toBeTruthy();
      expect(button('approve-anna')).toBe(true);
      // Feilen gjaldt det andre kortet, og står ikke på dette.
      expect(screen.queryByTestId('approve-error')).toBeNull();
      await wait(1_000);
      expect(button('approve-anna')).toBe(false);
    });

    it('avvisningsarket lukkes når kortet forsvinner, og linja står', async () => {
      setCards(siri, anna);
      await wait(20_000);
      await fireEvent.press(screen.getByTestId('reject-siri'));
      expect(screen.getByTestId('reject-submit')).toBeTruthy();
      setCards(approved(siri), anna);
      await wait(20_000);
      expect(screen.queryByTestId('reject-submit')).toBeNull();
      expect(screen.getByTestId('approve-swapped')).toBeTruthy();
    });

    it('er kortet telefonen husket, godkjent siden sist, åpner siden på det neste uten linje', async () => {
      await screen.unmount();
      const { refreshGameBundle } = jest.requireMock('../data/gameBundle') as { refreshGameBundle: jest.Mock };
      const fresh = { ...(mockState.bundle as GameBundle), players: [approved(siri), anna, player({ userId: 'rival-a', teamNumber: 2 })] };
      refreshGameBundle.mockReturnValueOnce(new Promise((resolve) => setTimeout(() => resolve(fresh), 800)));
      await renderApprove();
      await wait(0);
      expect(openCard()).toBe('approve-card-siri');
      await wait(800);
      expect(openCard()).toBe('approve-card-anna');
      expect(screen.queryByTestId('approve-swapped')).toBeNull();
      expect(button('approve-anna')).toBe(false);
    });

    it('har lista vært tom imellom, er det nye kortet ikke «det neste»', async () => {
      setCards(approved(siri), { ...anna, submittedAt: null });
      await wait(20_000);
      expect(screen.queryByTestId(/^approve-card-/)).toBeNull();
      setCards(approved(siri), anna);
      await wait(20_000);
      expect(openCard()).toBe('approve-card-anna');
      expect(screen.queryByTestId('approve-swapped')).toBeNull();
    });

    it('henter ikke mens kortet godkjennes, og ikke etter at siden er forlatt', async () => {
      const { refreshGameBundle } = jest.requireMock('../data/gameBundle') as { refreshGameBundle: jest.Mock };
      const { approveScorecard } = jest.requireMock('../data/playerActions') as { approveScorecard: jest.Mock };
      approveScorecard.mockReturnValueOnce(new Promise(() => undefined));
      await fireEvent.press(screen.getByTestId('approve-siri'));
      const before = refreshGameBundle.mock.calls.length;
      await wait(60_000);
      expect(refreshGameBundle).toHaveBeenCalledTimes(before);
      await screen.unmount();
      await wait(60_000);
      expect(refreshGameBundle).toHaveBeenCalledTimes(before);
    });
  });

  // #2751: kortet til den som ikke er kaptein, er egne hull 1–6 og lagets 7–18.
  it('Patsome: ett kort per spiller, og bruttoen teller begge eierne', async () => {
    const submitted = '2026-09-17T12:00:00.000Z';
    mockState.bundle = {
      game: {
        ...texasGame,
        gameMode: 'patsome',
        modeConfig: { kind: 'patsome', team_size: 2, teams_count: 2, patsome_scoring: 'net' },
      },
      players: [
        player({ userId: 'kaptein', name: 'Kari Kaptein', teamNumber: 1, submittedAt: submitted, submittedByUserId: 'kaptein' }),
        player({ userId: 'makker', name: 'Mona Makker', teamNumber: 1, submittedAt: submitted, submittedByUserId: 'makker' }),
        player({ userId: 'rival-a', teamNumber: 2 }),
        player({ userId: 'rival-b', teamNumber: 2 }),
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
      fetchedAt: '2026-09-17T12:00:00.000Z',
    };
    const row = (userId: string, holeNumber: number, strokes: number) => ({
      id: `game-1#${userId}#${holeNumber}`,
      gameId: 'game-1',
      userId,
      holeNumber,
      strokes,
      putts: null,
      enteredBy: userId,
      clientUpdatedAt: '2026-09-17T09:00:00.000Z',
      serverUpdatedAt: null,
    });
    mockState.scores = [
      // Hull 1–6: hver sin ball, makkeren på 5, kapteinen på 4.
      ...[1, 2, 3, 4, 5, 6].flatMap((hole) => [row('kaptein', hole, 4), row('makker', hole, 5)]),
      // Hull 7–18: lagets rad, på kapteinen, 4 slag.
      ...[7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18].map((hole) => row('kaptein', hole, 4)),
    ];

    await renderApprove();

    await waitFor(() => {
      expect(screen.getByTestId('approve-screen')).toBeTruthy();
    });
    // Begge kortene står for seg: 6 × 4 + 12 × 4 = 72 og 6 × 5 + 12 × 4 = 78.
    await waitFor(() => {
      expect(screen.getByText('72')).toBeTruthy();
    });
    expect(screen.getByText(/Mona Makker/)).toBeTruthy();
    expect(screen.getByText(/78/)).toBeTruthy();
  });

  it('viser hullene en trukket kaptein førte på den nye kapteinens kort', async () => {
    rigPending();
    await renderApprove();

    await waitFor(() => {
      const card = screen.getByTestId('summary-ny-kaptein');
      expect(within(card).getByTestId('scorecard-col-3')).toHaveProp(
        'accessibilityLabel',
        'Hull 3, par 4, 3 slag',
      );
    });
  });

  // #1954 D3 (kontrollrunden på #2624): begge rullevisningene ender over
  // systemlinja, kortene som venter og tom-tilstanden.
  it('kortene som venter: luften under står over systemlinja', async () => {
    rigPending();
    setBottomInset(48);
    try {
      await renderApprove();
      await waitFor(() => expect(screen.getByTestId('summary-ny-kaptein')).toBeTruthy());
      expect(bottomPadding('approve-screen')).toBe(32 + 48);
    } finally {
      setBottomInset(0);
    }
  });

  // Side om side har hver knapp halve bredden, og da deles «Godkjenn» midt i ordet.
  it.each([
    ['vanlig', 1, 'row', 1],
    ['stor', 3, 'column', undefined],
  ])('med %s skrift står knappene slik ordene får plass', async (_name, fontScale, flexDirection, flex) => {
    const before = Dimensions.get('window');
    try {
      rigPending();
      await renderApprove();
      await act(async () => Dimensions.set({ window: { ...before, fontScale } }));
      expect(StyleSheet.flatten(screen.getByTestId('approve-actions').props.style)).toMatchObject({ flexDirection });
      const buttons = within(screen.getByTestId('approve-actions')).getAllByRole('button');
      expect(buttons.map((b) => b.props.testID)).toEqual(['approve-ny-kaptein', 'reject-ny-kaptein']);
      for (const button of buttons) {
        const style = StyleSheet.flatten(button.props.style);
        expect(style.flex).toBe(flex);
        expect(style.minHeight).toBe(48);
        // På 320 er «Godkjenn» ellers bredere enn hele knappen.
        expect(within(button).getByText(/./).props.maxFontSizeMultiplier).toBe(CTA_TEXT_CAP);
      }
    } finally {
      await act(async () => Dimensions.set({ window: before }));
    }
  });

  it('ingenting å godkjenne: luften under står over systemlinja', async () => {
    rigPending();
    // En runde uten godkjenning: ingenting å godkjenne her.
    const bundle = mockState.bundle as GameBundle;
    mockState.bundle = { ...bundle, game: { ...bundle.game, requirePeerApproval: false } };
    setBottomInset(48);
    try {
      await renderApprove();
      await waitFor(() => expect(screen.getByTestId('approve-empty')).toBeTruthy());
      expect(bottomPadding('approve-screen')).toBe(20 + 48);
    } finally {
      setBottomInset(0);
    }
  });

  it('sier fra når spillet ikke kunne hentes, i stedet for å stå på «Henter …» (#1954 A2)', async () => {
    isDeviceOnline.mockReturnValueOnce(false); // ellers prøver siden én gang til av seg selv
    // Ingen bundel i cachen og en henting som feiler (nettet falt): skjermen
    // skal si det, som hull- og tavleskjermen gjør, ikke vente for alltid.
    mockState.bundle = null;
    const { refreshGameBundle } = require('../data/gameBundle') as { refreshGameBundle: jest.Mock };
    refreshGameBundle.mockRejectedValueOnce(new Error('Network request failed'));

    await render(
      <Approve
        {...({
          route: { params: { gameId: 'game-1' } },
          navigation: { navigate: jest.fn(), setOptions: jest.fn() },
        } as unknown as ScreenProps<'Approve'>)}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('approve-error')).toBeTruthy());
    // #1954 D2: en vei videre, som de andre spillskjermene (blokka er testet i GameLoadFailed.test).
    expect(screen.getByTestId('game-retry')).toBeTruthy();
    const calls = refreshGameBundle.mock.calls.length;
    await fireEvent.press(screen.getByTestId('game-retry'));
    expect(refreshGameBundle.mock.calls.length).toBe(calls + 1);
  });

  // #2758: varsler finnes på begge telefoner, så linja er den samme.
  it.each([
    ['ios', 'Du får beskjed når kortet kommer.'],
    ['android', 'Du får beskjed når kortet kommer.'],
  ] as const)('sier på %s «%s» under en makker som ikke har levert', async (os, hint) => {
    const platform = jest.replaceProperty(Platform, 'OS', os);
    try {
      mockState.bundle = {
        game: texasGame,
        players: [
          player({ userId: 'ny-kaptein', name: 'Nora Ny', teamNumber: 1 }),
          player({ userId: 'rival-a', teamNumber: 2 }),
          player({ userId: 'rival-b', teamNumber: 2 }),
        ],
        courseName: 'Testbanen',
        teeBoxName: 'Gul',
        holes: [],
        fetchedAt: '2026-09-17T08:00:00.000Z',
      };
      mockState.scores = [];
      await render(
        <Approve
          {...({
            route: { params: { gameId: 'game-1' } },
            navigation: { navigate: jest.fn(), setOptions: jest.fn() },
          } as unknown as ScreenProps<'Approve'>)}
        />,
      );
      expect(await screen.findByText(hint)).toBeTruthy();
    } finally {
      platform.restore();
    }
  });
});
