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
import { Platform } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { bottomPadding, setBottomInset } from '../test/safeAreaMock';
import type { BundleGame, BundlePlayer, GameBundle } from '../data/gameBundle';
import type { ScreenProps } from '../navigation';
import { stackNavigation } from '../test/stackNavigation';
import { fireOnline } from '../test/syncTriggersMock';
import { OFFLINE_NOTE } from '../lib/rosterCopy';
import { Approve } from './Approve';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
// #2201: merk-lest har sin egen test; manuell mock i lib/__mocks__/.
jest.mock('../lib/useMarkVisitRead');
jest.mock('../data/gameBundle', () => ({
  loadGameBundle: jest.fn(async () => mockState.bundle),
  refreshGameBundle: jest.fn(async () => mockState.bundle),
}));
jest.mock('../data/seedScores', () => ({ seedGameScores: jest.fn(async () => 0) }));
// Slag-innhentingen (#2228) drar inn realtime og «appen kom tilbake».
jest.mock('../data/realtime', () => ({
  subscribeGameScores: jest.fn(() => () => undefined),
}));
jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));
jest.mock('../data/playerActions', () => ({
  approveScorecard: jest.fn(async () => ({ ok: true, alreadyDone: false })),
  rejectScorecard: jest.fn(async () => ({ ok: true, alreadyDone: false })),
}));
jest.mock('../data/db', () => ({
  getDb: jest.fn(async () => ({})),
  listScoresForGame: jest.fn(async () => mockState.scores),
}));
jest.mock('../session', () => ({
  useSession: () => ({ userId: 'rival-a', email: 'rival@example.test' }),
}));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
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

  describe('kortet er godkjent av en annen mens skjermen sto åpen', () => {
    const { rejectScorecard } = require('../data/playerActions') as { rejectScorecard: jest.Mock };
    const LINE = 'Kortet til Nora Ny er alt godkjent. Skal det endres, må arrangøren åpne det for redigering.';
    const approvedMeanwhile = (extra: BundlePlayer[] = []) => {
      const bundle = mockState.bundle as GameBundle;
      mockState.bundle = {
        ...bundle,
        players: [
          ...bundle.players.map((p) =>
            p.userId === 'ny-kaptein' ? { ...p, approvedAt: '2026-09-17T12:30:00.000Z', approvedByUserId: 'rival-b' } : p,
          ),
          ...extra,
        ],
      };
    };
    const sendBack = async () => {
      await fireEvent.press(await screen.findByTestId('reject-ny-kaptein'));
      rejectScorecard.mockResolvedValueOnce({ ok: false, reason: 'no-rows' });
      await fireEvent.press(screen.getByTestId('reject-submit'));
    };

    it('ingen flere kort venter: lista er lest på nytt, og linja sier at kortet er godkjent', async () => {
      rigPending();
      await renderApprove();
      await screen.findByTestId('reject-ny-kaptein');
      approvedMeanwhile();
      await sendBack();
      expect(await screen.findByText(LINE)).toBeTruthy();
      expect(screen.queryByTestId('reject-ny-kaptein')).toBeNull();
    });

    it('et annet kort venter: det står åpent, og linja sier hvilket kort som er godkjent', async () => {
      rigPending();
      await renderApprove();
      await screen.findByTestId('reject-ny-kaptein');
      approvedMeanwhile([
        player({ userId: 'tredje', name: 'Tor Tredje', teamNumber: 3, submittedAt: '2026-09-17T12:10:00.000Z', submittedByUserId: 'tredje' }),
      ]);
      await sendBack();
      expect(await screen.findByText(LINE)).toBeTruthy();
      expect(screen.getByTestId('reject-tredje')).toBeTruthy();
    });
  });

  describe('serveren sa nei, og kortet er ute av lista uten å være godkjent', () => {
    const actions = require('../data/playerActions') as { approveScorecard: jest.Mock; rejectScorecard: jest.Mock };
    const other = player({ userId: 'tredje', name: 'Tor Tredje', teamNumber: 3, submittedAt: '2026-09-17T12:10:00.000Z', submittedByUserId: 'tredje' });
    const change = (game: Partial<BundleGame>, card: Partial<BundlePlayer>, extra: BundlePlayer[]) => {
      const bundle = mockState.bundle as GameBundle;
      mockState.bundle = {
        ...bundle,
        game: { ...bundle.game, ...game },
        players: [...bundle.players.map((p) => (p.userId === 'ny-kaptein' ? { ...p, ...card } : p)), ...extra],
      };
    };
    const answer = async (action: 'approve' | 'reject', reason: string) => {
      const call = action === 'approve' ? actions.approveScorecard : actions.rejectScorecard;
      call.mockResolvedValueOnce({ ok: false, reason });
      await fireEvent.press(screen.getByTestId(`${action}-ny-kaptein`));
      if (action === 'reject') await fireEvent.press(screen.getByTestId('reject-submit'));
    };
    const OPENED = 'Kortet til Nora Ny venter ikke på godkjenning lenger. Ingenting ble endret.';
    const ENDED = 'Spillet er ikke aktivt lenger. Kortet til Nora Ny ble ikke endret.';

    it.each([
      ['approve', []],
      ['reject', []],
      ['approve', [other]],
      ['reject', [other]],
    ] as const)('%s: kortet er åpnet igjen av en annen (%#)', async (action, extra) => {
      rigPending();
      await renderApprove();
      await screen.findByTestId('approve-ny-kaptein');
      change({}, { submittedAt: null, submittedByUserId: null }, [...extra]);
      await answer(action, 'no-rows');
      expect(await screen.findByText(OPENED)).toBeTruthy();
      expect(screen.queryByTestId('approve-ny-kaptein')).toBeNull();
      expect(screen.queryByTestId('approve-tredje') !== null).toBe(extra.length > 0);
    });

    // Kortet venter fortsatt, bare ikke på meg: noen flyttet meg til en annen flight, eller jeg er trukket.
    it.each([
      ['approve', 'flyttet til en annen flight', {}],
      ['reject', 'flyttet til en annen flight', {}],
      ['approve', 'trukket', { withdrawnAt: '2026-09-17T12:20:00.000Z' }],
    ] as const)('%s: jeg er %s, og kortet venter på noen andre', async (action, _why, me) => {
      rigPending();
      const eight = (mine: number, mineToo: Partial<BundlePlayer> = {}) => [
        player({ userId: 'ny-kaptein', name: 'Nora Ny', flightNumber: 1, submittedAt: '2026-09-17T12:00:00.000Z', submittedByUserId: 'ny-kaptein' }),
        player({ userId: 'rival-a', flightNumber: mine, ...mineToo }),
        ...['c', 'd', 'e'].map((id) => player({ userId: id, flightNumber: 1 })),
        ...['f', 'g', 'h'].map((id) => player({ userId: id, flightNumber: 2 })),
      ];
      const bundle = mockState.bundle as GameBundle;
      const solo = { ...bundle.game, gameMode: 'stableford', modeConfig: { kind: 'stableford', team_size: 1 } } as BundleGame;
      mockState.bundle = { ...bundle, game: solo, players: eight(1) };
      await renderApprove();
      await screen.findByTestId('approve-ny-kaptein');
      mockState.bundle = { ...bundle, game: solo, players: eight('withdrawnAt' in me ? 1 : 2, me) };
      await answer(action, 'no-rows');
      expect(await screen.findByTestId('approve-refused')).toHaveTextContent(
        'Du kan ikke godkjenne kortet til Nora Ny lenger. Ingenting ble endret.',
      );
      expect(screen.queryByText(/venter ikke på godkjenning lenger/)).toBeNull();
      expect(screen.queryByText(/kortene er godkjent/)).toBeNull();
    });

    it('serveren sa nei, men kortet venter fortsatt på meg: bare linja ved kortet står', async () => {
      rigPending();
      await renderApprove();
      await screen.findByTestId('approve-ny-kaptein');
      await answer('approve', 'no-rows');
      expect(await screen.findByTestId('approve-error')).toBeTruthy();
      expect(screen.queryByTestId('approve-refused')).toBeNull();
    });

    it('runden er avsluttet i mellomtiden', async () => {
      rigPending();
      await renderApprove();
      await screen.findByTestId('approve-ny-kaptein');
      change({ status: 'finished' }, {}, []);
      await answer('approve', 'not-active');
      expect(await screen.findByText(ENDED)).toBeTruthy();
    });

    it('runden er avsluttet, og kortet ble godkjent først: ingen kan åpne det nå', async () => {
      rigPending();
      await renderApprove();
      await screen.findByTestId('approve-ny-kaptein');
      change({ status: 'finished' }, { approvedAt: '2026-09-17T12:30:00.000Z', approvedByUserId: 'rival-b' }, []);
      await answer('reject', 'not-active');
      expect(await screen.findByText(ENDED)).toBeTruthy();
      expect(screen.queryByText(/må arrangøren åpne det/)).toBeNull();
    });

    it.each([
      ['approve', 'offline', { approvedAt: '2026-09-17T12:30:00.000Z', approvedByUserId: 'me' }],
      ['reject', 'offline', { submittedAt: null, submittedByUserId: null }],
      ['approve', 'db', { approvedAt: '2026-09-17T12:30:00.000Z', approvedByUserId: 'me' }],
    ] as const)('%s, svaret gikk tapt (%s), og kortet er ute av lista: ingen linje om det', async (action, reason, card) => {
      rigPending();
      await renderApprove();
      await screen.findByTestId('approve-ny-kaptein');
      await answer(action, reason);
      await waitFor(() => expect(screen.getByTestId('approve-ny-kaptein')).toBeEnabled());
      // Så lenge kortet står åpent, står linja ved det, og bare der.
      expect(screen.getByTestId('approve-error')).toBeTruthy();
      expect(screen.queryByTestId('approve-refused')).toBeNull();
      change({}, card, []);
      await act(async () => fireOnline());
      await waitFor(() => expect(screen.queryByTestId('approve-ny-kaptein')).toBeNull());
      expect(screen.queryByTestId('approve-refused')).toBeNull();
      expect(screen.queryByText(OFFLINE_NOTE)).toBeNull();
    });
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
