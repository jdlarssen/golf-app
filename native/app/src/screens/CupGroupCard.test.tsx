// #3174: scorekortet til en gruppe (Type C, kriterium 14). Hvilke slag som kom via lenken,
// sier serveren. Her låses at rammen følger slaget, og at en retting går gjennom køen.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { RoundSyncState } from '../../../../lib/sync/roundSyncState';
import { fetchScoringLinks } from '../data/scoringLinks';
import { announceStrokeReplaced } from '../data/strokeReplaced';
import { drainQueue } from '../data/syncWorker';
import { writeScore } from '../data/writeScore';
import type { ScreenProps } from '../navigation';
import { CupGroupCard } from './CupGroupCard';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('../session', () => ({ useSession: () => ({ userId: 'arr' }) }));
jest.mock('../data/scoringLinks', () => ({ fetchScoringLinks: jest.fn() }));
jest.mock('../data/syncWorker', () => ({ drainQueue: jest.fn(async () => ({})) }));
jest.mock('../data/writeScore', () => ({ writeScore: jest.fn(async () => ({})) }));
// Banneret har sin egen test. Her er spørsmålet om det står på skjermen.
jest.mock('../components/sync/SyncBanner', () => ({
  SyncBanner: ({ gameId }: { gameId: string }) => {
    const { Text } = require('react-native');
    return <Text testID="sync-banner">{gameId}</Text>;
  },
}));
jest.mock('../lib/useOnResume', () => ({
  useOnResume: (callback: () => void) => {
    mockResume = callback;
  },
}));
jest.mock('../lib/useScoreCatchUp', () => ({ useScoreCatchUp: () => ({ seedFailed: false }) }));
// Køene leses av kroken, som har sin egen test. Brikka og arket er de ekte.
jest.mock('../lib/useRoundSyncState', () => ({
  useRoundSyncState: () => ({ state: mockSync, refused: [], waiting: mockSync, loaded: true, scoredHoles: new Set([11]), reload: jest.fn(async () => {}) }),
}));
jest.mock('../lib/useDeviceOnline', () => ({ useDeviceOnline: () => false }));
jest.mock('../lib/useGameData', () => ({
  useGameBundle: () => ({ bundle: mockBundle, loading: false, refresh: mockRefresh }),
  useLocalScores: () => ({ scores: mockScores, reload: jest.fn(async () => {}), loaded: true }),
  // Den ekte foldingen, så skjermen prøves med slag som ligger på makkerens rad.
  useTeamScores: (scores: never, bundle: import('../data/gameBundle').GameBundle) => {
    const { cardModeFor, foldLocalScores } = require('../lib/teamPlay');
    const { toRoster } = require('../lib/roster');
    return foldLocalScores(scores, toRoster(bundle.players), cardModeFor(bundle.game));
  },
}));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));

const player = (userId: string, name: string, teamNumber: number, over: Record<string, unknown> = {}) => ({
  userId,
  name,
  nickname: null,
  teamNumber,
  teeGender: 'mens',
  submittedAt: null,
  withdrawnAt: null,
  ...over,
});
const bundle = (status = 'active', over: Record<string, unknown> = {}) => ({
  game: { id: 'g1', status, gameMode: 'solo_strokeplay', modeConfig: null as Record<string, unknown> | null, isRoundCard: true, holeRange: { from: 1, to: 18 }, sourceGameId: null },
  players: [player('tuva', 'Tuva Lie', 2, over), player('selma', 'Selma Haugen', 1), player('per', 'Per Borte', 1, { withdrawnAt: 'x' })],
  holes: Array.from({ length: 18 }, (_, i) => ({ holeNumber: i + 1, parMens: 4, parLadies: 5, parJuniors: 4, strokeIndex: i + 1 })),
});
const score = (userId: string, holeNumber: number, strokes: number | null, clientUpdatedAt: string) => ({
  id: `g1#${userId}#${holeNumber}`,
  gameId: 'g1',
  userId,
  holeNumber,
  strokes,
  putts: null,
  enteredBy: 'x',
  clientUpdatedAt,
});
let mockBundle: ReturnType<typeof bundle>;
let mockScores: ReturnType<typeof score>[];
let mockResume: () => void = () => {};
const sync = (over: Partial<RoundSyncState> = {}): RoundSyncState => ({
  pendingScoreCount: 0,
  pendingTeeShotCount: 0,
  pendingHoles: [],
  pendingScoreHoles: [],
  settled: false,
  lastErrorIsNetwork: false,
  quarantinedHoles: [],
  quarantineLockedHoles: [],
  quarantineLockedOnly: false,
  ...over,
});
let mockSync = sync();
const mockRefresh = jest.fn(async () => {});

const card = () => (
    <CupGroupCard
      {...({
        navigation: { setOptions: jest.fn() },
        route: { key: 'k', name: 'CupGroupCard', params: { cupId: 'c1', cupName: 'Vårcupen', gameId: 'g1', group: 'Gruppe 1' } },
      } as unknown as ScreenProps<'CupGroupCard'>)}
    />
);

async function renderCard() {
  return render(card());
}

const answerMarks = (...strokes: [userId: string, hole: number, clientUpdatedAt: string][]) =>
  (fetchScoringLinks as jest.Mock).mockResolvedValue({
    ok: true,
    groups: [{ gameId: 'g1', linkStrokes: strokes.map(([userId, hole, clientUpdatedAt]) => ({ userId, hole, clientUpdatedAt })) }],
  });

beforeEach(() => {
  jest.clearAllMocks();
  mockBundle = bundle();
  mockSync = sync();
  // Serveren og telefonen skriver samme øyeblikk på hver sin måte.
  mockScores = [
    score('tuva', 11, 5, '2026-06-01T10:00:00.000Z'),
    score('selma', 11, 4, '2026-06-01T10:05:00.000Z'),
    score('tuva', 12, null, '2026-06-01T10:06:00.000Z'),
  ];
  (fetchScoringLinks as jest.Mock).mockResolvedValue({
    ok: true,
    groups: [
      {
        gameId: 'g1',
        linkStrokes: [
          { userId: 'tuva', hole: 11, clientUpdatedAt: '2026-06-01T10:00:00+00:00' },
          { userId: 'selma', hole: 11, clientUpdatedAt: '2026-06-01T10:00:00+00:00' },
          { userId: 'tuva', hole: 12, clientUpdatedAt: '2026-06-01T10:06:00+00:00' },
        ],
      },
    ],
  });
});

describe('CupGroupCard', () => {
  it('rammer inn slaget lenken førte, ikke det som er rettet eller fjernet etterpå', async () => {
    await renderCard();
    expect(screen.getByTestId('cup-group-link-tuva-11')).toHaveTextContent('5');
    expect(screen.queryByTestId('cup-group-link-selma-11')).toBeNull();
    expect(screen.queryByTestId('cup-group-link-tuva-12')).toBeNull();
    expect(screen.getByTestId('cup-group-card-legend')).toHaveTextContent('Ført via lenken: 1 slag på hull 11');
    expect(screen.getByTestId('cup-group-cell-tuva-11').props.accessibilityLabel).toBe('Tuva, hull 11: 5, ført via lenken');
  });

  it('åpner på halvdelen gruppa er på, uten den som har trukket seg', async () => {
    await renderCard();
    expect(screen.queryByTestId('cup-group-cell-tuva-1')).toBeNull();
    expect(screen.queryByTestId('cup-group-cell-per-11')).toBeNull();
    await fireEvent.press(screen.getByTestId('cup-group-card-front'));
    expect(screen.getByTestId('cup-group-cell-tuva-1')).toHaveTextContent('–');
  });

  it.each([
    ['kapteinen har trukket seg: slagene hans står på makkeren', 'x', 'per', 'selma'],
    ['trekket er angret: slagene makkeren førte, står på kapteinen', null, 'selma', 'per'],
  ])('lagball: %s', async (_name, withdrawnAt, rowOn, shownOn) => {
    mockBundle.game.modeConfig = {
      kind: 'solo_strokeplay',
      team_size: 1,
      team_ball: [{ from: 10, to: 18, format: 'greensome_matchplay' }],
    };
    mockBundle.players = [player('tuva', 'Tuva Lie', 2), player('selma', 'Selma Haugen', 1), player('per', 'Per Borte', 1, { withdrawnAt })];
    mockScores = [score(rowOn, 11, 4, '2026-06-01T10:00:00.000Z')];
    await renderCard();
    expect(screen.getByTestId(`cup-group-cell-${shownOn}-11`)).toHaveTextContent('4');
  });

  it('et slag som kommer mens kortet er åpent, får ramme uten at du gjør noe', async () => {
    const view = await renderCard();
    expect(screen.queryByTestId('cup-group-link-tuva-13')).toBeNull();
    answerMarks(['tuva', 13, '2026-06-01T10:20:00+00:00']);
    mockScores = [...mockScores, score('tuva', 13, 4, '2026-06-01T10:20:00.000Z')];
    await view.rerender(card());
    await waitFor(() => expect(screen.getByTestId('cup-group-link-tuva-13')).toHaveTextContent('4'));
  });

  it('endrer gruppa tallet via lenken, står rammen', async () => {
    const view = await renderCard();
    answerMarks(['tuva', 11, '2026-06-01T10:30:00+00:00']);
    mockScores = mockScores.map((row) => (row.userId === 'tuva' && row.holeNumber === 11 ? score('tuva', 11, 6, '2026-06-01T10:30:00.000Z') : row));
    await view.rerender(card());
    await waitFor(() => expect(screen.getByTestId('cup-group-link-tuva-11')).toHaveTextContent('6'));
  });

  it('spiller arrangøren selv, får også det egne slaget ramme når det kom via lenken', async () => {
    mockBundle.players.push(player('arr', 'Kari Arrangør', 2));
    const view = await renderCard();
    // Lenken lagrer slaget i spillerens eget navn, så raden ligner en arrangøren førte.
    answerMarks(['arr', 13, '2026-06-01T10:20:00+00:00']);
    mockScores = [...mockScores, { ...score('arr', 13, 4, '2026-06-01T10:20:00.000Z'), enteredBy: 'arr' }];
    await view.rerender(card());
    await waitFor(() => expect(screen.getByTestId('cup-group-link-arr-13')).toHaveTextContent('4'));
  });

  it('merkene leses på nytt når appen kommer fram igjen', async () => {
    await renderCard();
    const reads = () => (fetchScoringLinks as jest.Mock).mock.calls.length;
    const before = reads();
    await act(async () => mockResume());
    expect(reads()).toBe(before + 1);
  });

  it('et slag du fører for en annen, henter ikke merkene', async () => {
    const view = await renderCard();
    const reads = () => (fetchScoringLinks as jest.Mock).mock.calls.length;
    const before = reads();
    mockScores = [...mockScores, { ...score('selma', 14, 5, '2026-06-01T10:40:00.000Z'), enteredBy: 'arr' }];
    await view.rerender(card());
    // Lenger enn ventetiden før en henting.
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 700)));
    expect(reads()).toBe(before);
  });

  it('spillerne står etter lag, så navn', async () => {
    mockBundle.players.unshift(player('even', 'Even Moe', 2), player('aksel', 'Aksel Berg', 1));
    await renderCard();
    expect(screen.getByTestId('cup-group-card-screen')).toHaveTextContent(/HullAkselSelmaEvenTuva/);
  });

  it('et trykk retter tallet, som arrangøren, gjennom køen', async () => {
    await renderCard();
    await fireEvent.press(screen.getByTestId('cup-group-cell-tuva-11'));
    expect(screen.getByTestId('specific-value-sheet')).toHaveTextContent(/Tuva · hull 11/);
    await fireEvent.press(screen.getByTestId('specific-value-6'));
    expect(writeScore).toHaveBeenCalledWith({ gameId: 'g1', userId: 'tuva', holeNumber: 11, strokes: 6, enteredBy: 'arr' });
    expect(drainQueue).toHaveBeenCalled();
  });

  it('feiler lagringen, står det', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    (writeScore as jest.Mock).mockRejectedValueOnce(new Error('full'));
    await renderCard();
    await fireEvent.press(screen.getByTestId('cup-group-cell-tuva-11'));
    await fireEvent.press(screen.getByTestId('specific-value-6'));
    expect(screen.getByTestId('cup-group-card-save-failed')).toBeTruthy();
    expect(drainQueue).not.toHaveBeenCalled();
  });

  // #3174: noen leverte etter at kortet ble åpnet. Databasen avviser rettelsen.
  it('blir en rettelse avvist, står varselet på kortet, og låsen leses på nytt', async () => {
    await renderCard();
    expect(screen.getByTestId('sync-banner')).toHaveTextContent('g1');
    expect(mockRefresh).not.toHaveBeenCalled();
    await act(async () => announceStrokeReplaced('g1'));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  // R14: samme brikke, tekst og ark som på hullsiden.
  it('venter et slag på nett, sier kortet det, og et trykk åpner arket', async () => {
    mockSync = sync({ pendingScoreCount: 1, pendingHoles: [11], pendingScoreHoles: [11], settled: true, lastErrorIsNetwork: true });
    await renderCard();
    expect(screen.getByTestId('sync-chip')).toHaveTextContent('1 slag på telefonen');
    await fireEvent.press(screen.getByTestId('sync-chip'));
    expect(screen.getByTestId('sync-sheet-body')).toHaveTextContent(/Slaget fra hull 11 er lagret på telefonen og sendes av seg selv/);
  });

  it('er alt sendt, eller er slaget nettopp tastet, står brikka ikke', async () => {
    const view = await renderCard();
    expect(screen.queryByTestId('sync-chip')).toBeNull();
    mockSync = sync({ pendingScoreCount: 1, pendingHoles: [11], pendingScoreHoles: [11] });
    await view.rerender(card());
    expect(screen.queryByTestId('sync-chip')).toBeNull();
  });

  it('et levert kort er låst, de andre ikke', async () => {
    mockBundle = bundle('active', { submittedAt: '2026-06-01T14:00:00Z' });
    await renderCard();
    expect(screen.getByTestId('cup-group-card-locked')).toHaveTextContent('Kortet til Tuva er levert og kan ikke rettes her.');
    await fireEvent.press(screen.getByTestId('cup-group-cell-tuva-11'));
    expect(screen.queryByTestId('specific-value-sheet')).toBeNull();
    await fireEvent.press(screen.getByTestId('cup-group-cell-selma-11'));
    expect(screen.getByTestId('specific-value-sheet')).toBeTruthy();
  });

  it.each([
    ['scheduled', /når runden har startet/],
    ['finished', /Runden er avsluttet/],
  ])('%s: tallene står, og kan ikke rettes', async (status, line) => {
    mockBundle = bundle(status);
    await renderCard();
    expect(screen.getByTestId('cup-group-card-locked')).toHaveTextContent(line);
    await fireEvent.press(screen.getByTestId('cup-group-cell-tuva-11'));
    expect(screen.queryByTestId('specific-value-sheet')).toBeNull();
  });

  it('uten svar om lenken står kortet, og det sies fra', async () => {
    (fetchScoringLinks as jest.Mock).mockResolvedValue({ ok: false, reason: 'offline' });
    await renderCard();
    expect(screen.getByTestId('cup-group-cell-tuva-11')).toHaveTextContent('5');
    expect(screen.getByTestId('cup-group-card-marks-failed')).toBeTruthy();
  });

  // Tegning runde 7: der laget deler ball, står scoren i én rute over begge spillerne.
  describe('lagball på hull 1–9', () => {
    beforeEach(() => {
      mockBundle = bundle();
      mockBundle.game.modeConfig = { kind: 'solo_strokeplay', team_ball: [{ from: 1, to: 9, format: 'foursomes_matchplay' }] };
      mockBundle.players = [
        player('tuva', 'Tuva Lie', 2),
        player('even', 'Even Moe', 2),
        player('selma', 'Selma Haugen', 1),
        player('aksel', 'Aksel By', 1),
      ];
      mockScores = [score('aksel', 1, 5, '2026-06-01T10:00:00.000Z')];
      answerMarks(['aksel', 1, '2026-06-01T10:00:00+00:00']);
    });

    it('én rute per lag på lagball-hullene, og én per spiller etterpå', async () => {
      await renderCard();
      expect(screen.getAllByTestId(/^cup-group-cell-.*-1$/)).toHaveLength(2);
      expect(screen.getByTestId('cup-group-cell-aksel-1').props.accessibilityLabel).toBe('Aksel / Selma, hull 1: 5, ført via lenken');
      expect(screen.getByTestId('cup-group-card-team-legend')).toHaveTextContent('Laget delte én ball, hull 1–9');
      await fireEvent.press(screen.getByTestId('cup-group-card-back'));
      expect(screen.getAllByTestId(/^cup-group-cell-.*-10$/)).toHaveLength(4);
    });

    it('har én på laget levert, er lagets rute låst', async () => {
      mockBundle.players[2] = player('selma', 'Selma Haugen', 1, { submittedAt: 'x' });
      await renderCard();
      expect(screen.getByTestId('cup-group-cell-aksel-1')).toBeDisabled();
      expect(screen.getByTestId('cup-group-cell-even-1')).toBeEnabled();
      await fireEvent.press(screen.getByTestId('cup-group-card-back'));
      expect(screen.getByTestId('cup-group-cell-aksel-10')).toBeEnabled();
      expect(screen.getByTestId('cup-group-cell-selma-10')).toBeDisabled();
    });
  });
});
