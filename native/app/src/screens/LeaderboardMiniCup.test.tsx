// #3199 (tegningene «Stillingen» og «Resultatet»). Type B: matchene og plassene
// på skjermen, og toppen over dem. Setningene er dekket i `miniCupText.test.ts`.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Dimensions, StyleSheet } from 'react-native';
import type { ScreenProps } from '../navigation';
import { rememberFinals } from '../lib/seenFinals';
import { ballSetup, cupBundle, cupScores, SEMIFINALS, UNKNOWN_SETUP } from '../test/miniCupFixtures';
import { stackNavigation } from '../test/stackNavigation';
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
const mockBall: { knockoutId: string | null; sharedPlace: number | null } = { knockoutId: null, sharedPlace: null };
jest.mock('../lib/useBallKnockout', () => ({ useBallKnockout: () => mockBall }));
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
  useIsFocused: () => true,
}));

type Header = (props: object) => ReactElement<{ kicker?: string; pill?: { text: string } }>;

async function show(bundle: ReturnType<typeof cupBundle>, scores: ReturnType<typeof cupScores>) {
  mockScreen.bundle = bundle;
  mockScreen.scores = scores;
  const setOptions = jest.fn();
  const navigation = { ...stackNavigation([{ name: 'Leaderboard', params: { gameId: bundle.game.id } }]), setOptions };
  await render(
    <Leaderboard
      {...({
        route: { params: { gameId: bundle.game.id } },
        navigation,
      } as unknown as ScreenProps<'Leaderboard'>)}
    />,
  );
  await waitFor(() => expect(screen.getByTestId('leaderboard-screen')).toBeTruthy());
  return { navigation, header: () => setOptions.mock.calls.at(-1)?.[0] as { title?: string; header?: Header } };
}

const sections = () =>
  screen.getAllByTestId(/^mini-cup-section-/).map((node) => String(node.props.testID).replace('mini-cup-section-', ''));

afterEach(() => {
  mockSession.userId = 'selma';
  Object.assign(mockBall, { knockoutId: null, sharedPlace: null });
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
      'Du spiller ikke denne kampen, og her står ingen slag.',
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
      'Appen kjenner ikke dette oppsettet ennå. Du kan fortsatt føre slag.',
    );
    expect(screen.queryByTestId('mini-cup-board')).toBeNull();
  });

  it('et ukjent oppsett sier ikke at en som ikke spiller, kan føre slag', async () => {
    mockSession.userId = 'arrangor';
    await show(cupBundle({ game: { modeConfig: UNKNOWN_SETUP } }), cupScores({ through: 4 }));
    expect(screen.getByTestId('leaderboard-unknown-setup')).toHaveTextContent(/^Appen kjenner ikke dette oppsettet ennå\.$/);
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
    expect(header().header?.({ navigation: {} }).props.pill?.text).toBe('Sluttresultat · 18 hull');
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
    expect(screen.getByTestId('leaderboard-unknown-setup')).toHaveTextContent('Appen kjenner ikke dette oppsettet ennå.');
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
      pill: view.header().header?.({ navigation: {} }).props.pill?.text,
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
