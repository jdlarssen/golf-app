// #3199 (tegningene «Stillingen» og «Resultatet»). Type B: matchene og plassene
// på skjermen, og toppen over dem. Setningene er dekket i `miniCupText.test.ts`.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Dimensions, StyleSheet } from 'react-native';
import { buildKnockoutView, type KnockoutView } from '../../../../lib/knockout/view';
import type { ScreenProps } from '../navigation';
import { rememberFinals } from '../lib/seenFinals';
import { ballSetup, cupBundle, cupScores, SEMIFINALS, UNKNOWN_SETUP } from '../test/miniCupFixtures';
import { stackNavigation } from '../test/stackNavigation';
import { fireForeground } from '../test/syncTriggersMock';
import { Leaderboard } from './Leaderboard';

const mockScreen: { bundle: unknown; scores: unknown[] } = { bundle: null, scores: [] };

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest'),
);
jest.mock('../supabase', () => require('../test/supabaseMock'));
const mockSession = { userId: 'selma', email: null };
jest.mock('../session', () => ({ useSession: () => mockSession }));
jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
jest.mock('../lib/useMarkVisitRead');
jest.mock('../data/gameBundle', () => ({
  loadGameBundle: jest.fn(async () => mockScreen.bundle),
  refreshGameBundle: jest.fn(async () => mockScreen.bundle),
}));
const NO_KNOCKOUT = { knockoutId: null, sharedPlace: null, knockout: null, canManage: false };
const mockBall: { knockoutId: string | null; sharedPlace: number | null; knockout: unknown; canManage: boolean } = { ...NO_KNOCKOUT };
const mockAsks = jest.fn();
jest.mock('../lib/useBallKnockout', () => ({
  useBallKnockout: (_game: unknown, _viewer: unknown, asks: unknown) => {
    mockAsks(asks);
    return mockBall;
  },
}));
// Det ekte arket, som teller hvor mange ganger det settes opp.
const mockSheetSetUp = jest.fn();
jest.mock('../components/knockout/MatchHolesSheet', () => {
  const { MatchHolesSheet } = jest.requireActual('../components/knockout/MatchHolesSheet');
  const Counted = (props: object) => {
    require('react').useEffect(() => mockSheetSetUp(), []);
    return <MatchHolesSheet {...props} />;
  };
  return { MatchHolesSheet: Counted };
});
jest.mock('../components/windowInsets', () => ({ useWindowInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }) }));
jest.mock('../data/seedScores', () => ({ seedGameScores: jest.fn(async () => 0) }));
jest.mock('../data/realtime', () => ({
  subscribeGameScores: jest.fn(() => () => undefined),
  subscribeGameStatus: jest.fn(() => () => undefined),
}));
jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));
jest.mock('../data/db', () => ({
  getDb: jest.fn(async () => ({})),
  listScoresForGame: jest.fn(async () => mockScreen.scores),
}));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
  useIsFocused: () => mockFocus.focused,
}));
const mockFocus = { focused: true };

// Båndet ligger i `RemountOnTextScale` (#3199).
type Header = (props: object) => ReactElement<{ children: ReactElement<{ kicker?: string; pill?: { text: string } }> }>;

async function show(bundle: ReturnType<typeof cupBundle>, scores: ReturnType<typeof cupScores>) {
  mockScreen.bundle = bundle;
  mockScreen.scores = scores;
  const setOptions = jest.fn();
  const navigation = {
    ...stackNavigation([{ name: 'Leaderboard', params: { gameId: bundle.game.id } }]),
    setOptions,
    push: jest.fn(),
  };
  const page = () => (
    <Leaderboard
      {...({
        route: { params: { gameId: bundle.game.id } },
        navigation,
      } as unknown as ScreenProps<'Leaderboard'>)}
    />
  );
  const { rerender } = await render(page());
  await waitFor(() => expect(screen.getByTestId('leaderboard-screen')).toBeTruthy());
  return { navigation, redraw: () => rerender(page()), header: () => setOptions.mock.calls.at(-1)?.[0] as { title?: string; header?: Header } };
}

const sections = () =>
  screen.getAllByTestId(/^mini-cup-section-/).map((node) => String(node.props.testID).replace('mini-cup-section-', ''));

afterEach(() => {
  mockSession.userId = 'selma';
  mockFocus.focused = true;
  mockAsks.mockClear();
  Object.assign(mockBall, NO_KNOCKOUT);
});

describe('stillingen i en minicup', () => {
  it('finalene øverst når de er i gang, og hvordan hver match står', async () => {
    const { header } = await show(
      cupBundle(),
      cupScores({ through: 13, lost: { ...SEMIFINALS, aksel: [3, 6, 11, 12] } }),
    );
    expect(screen.getByRole('header', { name: 'Stillingen' })).toBeTruthy();
    expect(screen.getByTestId('mini-cup-after')).toHaveTextContent('Etter hull 13');
    expect(sections()).toEqual(['final', 'bronze', 'semifinals']);
    expect(screen.getByTestId('mini-cup-match-bronze')).toHaveTextContent('Aksel mot Even2 oppEven leder etter hull 13');
    expect(screen.getByTestId('mini-cup-match-sf2')).toHaveTextContent(/Likt.*Tuva gikk videre/);
    // Spillnavnet står i toppen, ikke en gang til på siden.
    expect(header().title).toBe('Stillingen');
    expect(screen.queryByText('Lørdagsrunden')).toBeNull();
    expect(screen.queryByTestId('result-hero')).toBeNull();
  });

  it('før første slag står semifinalene, og når finalene kommer', async () => {
    await show(cupBundle(), []);
    expect(screen.getByTestId('mini-cup-after')).toHaveTextContent('Ingen hull er spilt ennå');
    expect(screen.getByTestId('mini-cup-match-sf1')).toHaveTextContent('Selma mot AkselStarter på hull 1');
    expect(screen.getByTestId('mini-cup-section-finals')).toHaveTextContent(/settes opp når begge semifinalene er avgjort/);
  });

  it('en arrangør som ikke spiller, får ikke vite at ingen hull er spilt', async () => {
    mockSession.userId = 'arrangor';
    await show(cupBundle(), []);
    expect(screen.getByTestId('leaderboard-empty')).toHaveTextContent(
      'Du spiller ikke denne matchen, og her står ingen slag.',
    );
    expect(screen.queryByTestId('mini-cup-board')).toBeNull();
  });

  it.each(['active', 'finished'] as const)('en ball i et sluttspill du ikke spiller i (%s), viser vei til sluttspillet', async (status) => {
    mockSession.userId = 'arrangor';
    mockBall.knockoutId = 'k1';
    const { navigation } = await show(cupBundle({ game: { status, modeConfig: ballSetup(8, 1, 2) } }), []);
    expect(screen.getByTestId('leaderboard-empty')).toHaveTextContent(
      'Du spiller ikke i denne ballen. Alle matchene står på siden for sluttspillet.',
    );
    await fireEvent.press(screen.getByTestId('open-knockout'));
    expect(navigation.navigate).toHaveBeenCalledWith('Knockout', { knockoutId: 'k1' });
  });

  it('en som spiller i ballen, får samme tavle som før mens den pågår', async () => {
    mockBall.knockoutId = 'k1';
    await show(cupBundle({ game: { modeConfig: ballSetup(8, 1, 2) } }), []);
    expect(screen.getByTestId('mini-cup-board')).toBeTruthy();
    expect(screen.queryByTestId('leaderboard-empty')).toBeNull();
    expect(screen.queryByTestId('open-knockout')).toBeNull();
  });

  it('slag bare på siste ni: ingen linje om hvor langt dere er kommet', async () => {
    await show(cupBundle(), cupScores({ through: 12 }).filter((row) => row.holeNumber > 9));
    expect(screen.getByTestId('mini-cup-board')).toBeTruthy();
    expect(screen.queryByTestId('mini-cup-after')).toBeNull();
  });

  it('et oppsett appen ikke kjenner: ingen matcher, og slagene kan føres', async () => {
    await show(cupBundle({ game: { modeConfig: UNKNOWN_SETUP } }), cupScores({ through: 4 }));
    expect(screen.getByTestId('leaderboard-unknown-setup')).toHaveTextContent(
      'Appen kjenner ikke dette oppsettet ennå. Oppdater appen. Du kan fortsatt føre slag.',
    );
    expect(screen.queryByTestId('mini-cup-board')).toBeNull();
  });

  it('et ukjent oppsett sier ikke at en som ikke spiller, kan føre slag', async () => {
    mockSession.userId = 'arrangor';
    await show(cupBundle({ game: { modeConfig: UNKNOWN_SETUP } }), cupScores({ through: 4 }));
    expect(screen.getByTestId('leaderboard-unknown-setup')).toHaveTextContent(/^Appen kjenner ikke dette oppsettet ennå\. Oppdater appen\.$/);
  });
});

describe('resultatet av en minicup', () => {
  const finished = { status: 'finished', endedAt: '2026-12-26T13:52:00.000Z' };
  const FINAL = { ...SEMIFINALS, tuva: [2, 18], aksel: [3, 6, 10, 11, 12] };

  it('vinneren øverst, plass 1–4, og de fire matchene', async () => {
    const { header } = await show(cupBundle({ game: finished }), cupScores({ through: 18, lost: FINAL }));
    await waitFor(() => expect(screen.getByTestId('result-hero')).toBeTruthy());
    expect(screen.getByTestId('result-hero-sentence')).toHaveTextContent(/Selma vant\s*sluttspillet/);
    expect(screen.getByTestId('result-hero')).toHaveTextContent(/Finalen: 1 opp mot Tuva/);
    expect(screen.getByTestId('share-result')).toBeTruthy();
    const places = screen.getAllByTestId(/^mini-cup-place-/).map((row) => row.props.accessibilityLabel);
    expect(places).toEqual(['Plass 1, Selma, Du', 'Plass 2, Tuva', 'Plass 3, Even', 'Plass 4, Aksel']);
    expect(sections()).toEqual(['finals', 'semifinals']);
    expect(screen.getByLabelText('Finaler, hull 10–18')).toHaveTextContent('Finaler · hull 10–18');
    expect(within(screen.getByTestId('mini-cup-section-finals')).getByTestId('mini-cup-match-bronze')).toHaveTextContent(
      'Aksel mot Even3&2Bronsefinale',
    );
    expect(header().header?.({ navigation: {} }).props.children.props.pill?.text).toBe('Sluttresultat · 18 hull');
  });

  it('stor skrift: alle fire navnene får to linjer, og «Du» står under navnet', async () => {
    const before = Dimensions.get('window');
    const look = () =>
      screen.getAllByTestId(/^mini-cup-name-/).map((cell) => ({
        lines: within(cell).getAllByText(/./)[0]!.props.numberOfLines,
        direction: StyleSheet.flatten(cell.props.style).flexDirection,
      }));
    try {
      Dimensions.set({ window: { ...before, fontScale: 1.35 } });
      await show(cupBundle({ game: finished }), cupScores({ through: 18, lost: FINAL }));
      expect(look()).toEqual(Array(4).fill({ lines: 2, direction: 'column' }));
      await screen.unmount();
      Dimensions.set({ window: { ...before, fontScale: 1 } });
      await show(cupBundle({ game: finished }), cupScores({ through: 18, lost: FINAL }));
      expect(look()).toEqual(Array(4).fill({ lines: 1, direction: 'row' }));
    } finally {
      Dimensions.set({ window: before });
    }
  });

  it('avsluttet før finalen er avgjort: ingen vinner, og strek for plassene som mangler', async () => {
    await show(cupBundle({ game: finished }), cupScores({ through: 12 }));
    await waitFor(() => expect(screen.getByTestId('result-hero')).toBeTruthy());
    expect(screen.getByTestId('result-hero-sentence')).toHaveTextContent('Spillet er ferdig');
    expect(screen.getByTestId('mini-cup-place-selma')).toHaveTextContent(/^–Selma/);
    expect(screen.getByTestId('mini-cup-place-selma').props.accessibilityLabel).toBe('Ikke avgjort, Selma, Du');
  });

  it('avsluttet med en leder i finalen: raden sier hvem som ledet', async () => {
    await show(cupBundle({ game: finished }), cupScores({ through: 12, lost: { ...SEMIFINALS, tuva: [2, 11] } }));
    await waitFor(() => expect(screen.getByTestId('result-hero')).toBeTruthy());
    expect(screen.getByTestId('mini-cup-match-final')).toHaveTextContent(
      'Selma mot TuvaFinale. Selma 1 opp · Ikke avgjort',
    );
  });

  it('et ukjent oppsett i en ferdig runde sier ikke at slag kan føres', async () => {
    await show(cupBundle({ game: { ...finished, modeConfig: UNKNOWN_SETUP } }), cupScores({ through: 18 }));
    expect(screen.getByTestId('leaderboard-unknown-setup')).toHaveTextContent(/^Appen kjenner ikke dette oppsettet ennå\. Oppdater appen\.$/);
    expect(screen.queryByTestId('result-hero')).toBeNull();
  });
});

// Tegningene «Resultatet» og «Hullsiden og tavla» for åtte og seksten.
describe('en ball i et sluttspill over to runder', () => {
  const FINAL = { ...SEMIFINALS, tuva: [2, 18], aksel: [3, 6, 10, 11, 12] };
  const finishedBall = async (...setup: Parameters<typeof ballSetup>) => {
    const view = await show(
      cupBundle({ game: { status: 'finished', endedAt: '2026-12-26T13:52:00.000Z', modeConfig: ballSetup(...setup) } }),
      cupScores({ through: 18, lost: FINAL }),
    );
    await waitFor(() => expect(screen.getByTestId('result-hero')).toBeTruthy());
    return {
      pill: view.header().header?.({ navigation: {} }).props.children.props.pill?.text,
      places: screen.getAllByTestId(/^mini-cup-place-/).map((row) => row.props.accessibilityLabel),
    };
  };

  it('runde 1 sier hvem som er videre, uten plass i sluttspillet', async () => {
    const { pill, places } = await finishedBall(8, 1, 1);
    expect(pill).toBe('Runde 1 av 2');
    expect(screen.getByTestId('result-hero-sentence')).toHaveTextContent(/^Selma er\s*i finalen$/);
    expect(screen.getByTestId('result-hero')).toHaveTextContent(/Tuva er nr\. 2 i ball A/);
    expect(places).toEqual(['Nr. 1, Selma, Du', 'Nr. 2, Tuva', 'Nr. 3, Even', 'Nr. 4, Aksel']);
    expect(screen.getByTestId('leaderboard-table')).toHaveTextContent(/^Nr\.Spiller i ball A/);
    expect(screen.getByTestId('mini-cup-section-semifinals')).toHaveTextContent(/^Kvartfinaler · hull 1–9/);
  });

  it('den som ikke går videre, får plassen sin øverst, og lenka til hele sluttspillet', async () => {
    Object.assign(mockBall, { knockoutId: 'k1', sharedPlace: 5 });
    await finishedBall(8, 1, 1);
    expect(screen.getByTestId('result-hero-subtitle')).toHaveTextContent('Du er ferdig. Delt 5. plass');
    expect(screen.getByRole('button', { name: 'Se hele sluttspillet' })).toBeTruthy();
  });

  it('runde 2, ball 2: plass 5–8, og ingen har vunnet sluttspillet', async () => {
    const { pill, places } = await finishedBall(16, 2, 2);
    expect(pill).toBe('Sluttresultat · 18 hull');
    expect(screen.getByTestId('result-hero-sentence')).toHaveTextContent(/^Selma fikk\s*5\. plass$/);
    expect(places[0]).toBe('Plass 5, Selma, Du');
    expect(places[3]).toBe('Plass 8, Aksel');
  });

  it('to matcher over 18 hull står i én del på tavla', async () => {
    await show(cupBundle({ game: { modeConfig: ballSetup(8, 2, 1) } }), cupScores({ through: 4, lost: { aksel: [3] } }));
    expect(sections()).toEqual(['finals']);
    expect(screen.getByTestId('mini-cup-match-final')).toHaveTextContent(/Finale · Selma leder etter hull 4/);
  });
});

it('stillingen sier fra når en retting har byttet finalistene', async () => {
  rememberFinals('g-live', 'aksel,tuva,selma,even');
  await show(cupBundle(), cupScores({ through: 11 }));
  await waitFor(() => expect(screen.getByTestId('finals-changed')).toHaveTextContent(/Nå møtes Selma og Tuva i finalen/));
});

// Tegningene «Stillingen», «Resultatet» og «Valg A»: et trykk på matchen åpner det
// samme arket som i lista. Hva arket sier, er låst i `lib/knockout/matchSheet.test.ts`.
describe('en match hull for hull fra tavla', () => {
  const finished = { status: 'finished', endedAt: '2026-12-26T13:52:00.000Z' } as const;
  const FINAL = { ...SEMIFINALS, tuva: [2, 18], aksel: [3, 6, 10, 11, 12] };
  const match = (id: string) => screen.getByTestId(`mini-cup-match-${id}`);
  const sheet = () => screen.queryByTestId('knockout-sheet');
  /** Pollen leser slagene på telefonen på nytt. */
  const strokes = async (scores: ReturnType<typeof cupScores>) => {
    mockScreen.scores = scores;
    await act(async () => jest.advanceTimersByTimeAsync(5_000));
  };
  afterEach(() => jest.useRealTimers());

  it('under runden: raden åpner arket, og krysset lukker det', async () => {
    await show(cupBundle(), cupScores({ through: 13, lost: { ...SEMIFINALS, aksel: [3, 6, 11, 12] } }));
    expect(match('final').props.accessibilityRole).toBe('button');
    await fireEvent.press(match('bronze'));
    expect(sheet()).toHaveTextContent(/^Aksel mot EvenBronsefinale · hull 10\S+18Even leder med 2 hull etter hull 13/);
    expect(screen.queryByTestId('knockout-sheet-decide')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Lukk'));
    expect(sheet()).toBeNull();
  });

  it('i resultatet: matchen åpner arket, og plassen åpner kortet som før', async () => {
    const { navigation } = await show(cupBundle({ game: finished }), cupScores({ through: 18, lost: FINAL }));
    await waitFor(() => expect(screen.getByTestId('result-hero')).toBeTruthy());
    await fireEvent.press(match('sf1'));
    expect(sheet()).toHaveTextContent(/^Selma mot AkselSemifinale · hull 1\S+9Selma vant 2&1 på hull 8/);
    expect(screen.getByText('Avgjort på hull 8. Hull 9 teller ikke i matchen.')).toBeTruthy();
    expect(navigation.navigate).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Lukk'));
    await fireEvent.press(screen.getByTestId('mini-cup-place-even'));
    expect(navigation.navigate).toHaveBeenCalledWith('RoundCard', { gameId: 'g-live', userId: 'even' });
    expect(sheet()).toBeNull();
  });

  it('ingen vei inn før begge har slag på et hull', async () => {
    await show(cupBundle(), cupScores({ through: 0, next: ['selma', 'tuva', 'even'] }));
    expect(match('sf1').props.accessibilityRole).toBeUndefined();
    expect(match('sf2').props.accessibilityRole).toBe('button');
  });

  it('nye slag på telefonen endrer arket, og det lukkes når matchen ikke lenger kan åpnes', async () => {
    jest.useFakeTimers();
    await show(cupBundle(), cupScores({ through: 3 }));
    await fireEvent.press(match('sf1'));
    expect(screen.getByText('Selma leder med 1 hull etter hull 3')).toBeTruthy();
    await strokes(cupScores({ through: 6 }));
    expect(screen.getByText('Selma leder med 2 hull etter hull 6')).toBeTruthy();
    await strokes([]);
    expect(sheet()).toBeNull();
    // Det spretter ikke opp igjen av seg selv.
    await strokes(cupScores({ through: 6 }));
    expect(sheet()).toBeNull();
  });

  it('runden avsluttes mens arket er åpent: det samme arket står, over resultatet', async () => {
    mockSheetSetUp.mockClear();
    const scores = cupScores({ through: 18, lost: FINAL });
    await show(cupBundle(), scores);
    await fireEvent.press(match('final'));
    expect(screen.queryByTestId('result-hero')).toBeNull();
    mockScreen.bundle = cupBundle({ game: finished });
    await act(async () => fireForeground());
    await waitFor(() => expect(screen.getByTestId('result-hero')).toBeTruthy());
    expect(sheet()).toHaveTextContent(/^Selma mot Tuva/);
    // Et nytt ark kan bli borte på iPhone mens skjermen tror at det er åpent.
    expect(mockSheetSetUp).toHaveBeenCalledTimes(1);
  });

  it('en annen skjerm åpnes over: arket er lukket når du kommer tilbake', async () => {
    const { redraw } = await show(cupBundle(), cupScores({ through: 6 }));
    await fireEvent.press(match('sf1'));
    mockFocus.focused = false;
    await redraw();
    expect(sheet()).toBeNull();
    mockFocus.focused = true;
    await redraw();
    expect(sheet()).toBeNull();
  });

  describe('«Avgjør matchen»', () => {
    const LACKS = cupScores({ through: 18 }).filter((row) => row.holeNumber < 17 || row.userId !== 'selma');
    const knockout = (status: 'active' | 'finished'): KnockoutView =>
      buildKnockoutView({
        id: 'k1', name: 'Helgecupen', createdBy: 'selma', organiserGone: false, size: 8, round2For: 'all', players: {},
        balls: [{ round: 1, ball: 2, gameId: 'g-live', status, teeOffAt: null, startedAt: null, timeZone: null, lockedOrder: null, result: null }],
      });
    const inBall = (over: object = {}) => cupBundle({ game: { ...finished, createdBy: 'selma', modeConfig: ballSetup(8, 1, 2), ...over } });

    it('arrangøren av åtte: knappen åpner siden, og siden vet at hen kom fra tavla', async () => {
      Object.assign(mockBall, { knockoutId: 'k1', knockout: knockout('finished'), canManage: true });
      const { navigation } = await show(inBall(), LACKS);
      await waitFor(() => expect(screen.getByTestId('result-hero')).toBeTruthy());
      await fireEvent.press(match('final'));
      expect(screen.getByText('Hull 17 og 18 mangler slag.')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('knockout-sheet-decide'));
      expect(navigation.push).toHaveBeenCalledWith('KnockoutDecide', { knockoutId: 'k1', gameId: 'g-live', matchId: 'final', fromBoard: true });
      expect(sheet()).toBeNull();
    });

    it('telefonen vet ikke hvilket sluttspill det er: arket uten knapp, og knappen kommer uten at det lukkes', async () => {
      const { redraw } = await show(inBall(), LACKS);
      await waitFor(() => expect(screen.getByTestId('result-hero')).toBeTruthy());
      await fireEvent.press(match('final'));
      expect(screen.queryByTestId('knockout-sheet-decide')).toBeNull();
      Object.assign(mockBall, { knockoutId: 'k1', knockout: knockout('finished'), canManage: true });
      await redraw();
      expect(screen.getByTestId('knockout-sheet-decide')).toBeTruthy();
    });

    it('en annen spiller i ballen: arket uten knapp', async () => {
      Object.assign(mockBall, { knockoutId: 'k1', knockout: knockout('finished'), canManage: false });
      await show(inBall({ createdBy: 'even' }), LACKS);
      await waitFor(() => expect(screen.getByTestId('result-hero')).toBeTruthy());
      await fireEvent.press(match('final'));
      expect(screen.queryByTestId('knockout-sheet-decide')).toBeNull();
    });

    // Hele sluttspillet leses bare når arrangøren kan ha noe å avgjøre.
    const WON = cupScores({ through: 18, lost: FINAL });
    const CHOSEN = { ...ballSetup(8, 1, 2), awarded: [{ match: 'final', seat: 1 }] };
    it.each([
      ['en match mangler vinner', inBall(), LACKS, true],
      ['ingen har ført et slag', inBall({ status: 'active' }), [], true],
      ['arrangøren har avgjort den siste', inBall({ modeConfig: CHOSEN }), LACKS, true],
      ['alle matchene er vunnet på banen', inBall(), WON, false],
      ['en annen er arrangør', inBall({ createdBy: 'even' }), LACKS, false],
      ['fire spillere', cupBundle({ game: { ...finished, createdBy: 'selma' } }), LACKS, false],
    ] as const)('%s', async (_name, bundle, scores, asks) => {
      await show(bundle, [...scores]);
      await waitFor(() => expect(mockAsks).toHaveBeenLastCalledWith(asks));
      // Slagene på telefonen er ikke lest ennå: da er ingenting avgjort, og ingenting å spørre om.
      if (!asks) expect(mockAsks).not.toHaveBeenCalledWith(true);
    });
  });
});
