// #3209 (tegningene «Stillingen», «Når noen trekker seg» og «Resultatet»). Type B:
// plassene, delene og toppen. Setningene er dekket i `mixedRoundText.test.ts`.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { render, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Dimensions, StyleSheet } from 'react-native';
import type { ScreenProps } from '../navigation';
import { cupScores } from '../test/miniCupFixtures';
import { mixedBundle, THREE_BY_SIX, UNKNOWN_MIXED_SETUP } from '../test/mixedRoundFixtures';
import { stackNavigation } from '../test/stackNavigation';
import { Leaderboard } from './Leaderboard';

const mockScreen: { bundle: unknown; scores: unknown[] } = { bundle: null, scores: [] };

jest.mock('../supabase', () => require('../test/supabaseMock'));
const mockSession = { userId: 'selma', email: null };
jest.mock('../session', () => ({ useSession: () => mockSession }));
jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
jest.mock('../lib/useMarkVisitRead');
jest.mock('../data/gameBundle', () => ({
  loadGameBundle: jest.fn(async () => mockScreen.bundle),
  refreshGameBundle: jest.fn(async () => mockScreen.bundle),
}));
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

type Header = (props: object) => ReactElement<{ children: ReactElement<{ kicker?: string; pill?: { text: string } }> }>;

async function show(bundle: ReturnType<typeof mixedBundle>, scores: ReturnType<typeof cupScores>) {
  mockScreen.bundle = bundle;
  mockScreen.scores = scores;
  const setOptions = jest.fn();
  await render(
    <Leaderboard
      {...({
        route: { params: { gameId: bundle.game.id } },
        navigation: { ...stackNavigation([{ name: 'Leaderboard', params: { gameId: bundle.game.id } }]), setOptions },
      } as unknown as ScreenProps<'Leaderboard'>)}
    />,
  );
  await waitFor(() => expect(screen.getByTestId('leaderboard-screen')).toBeTruthy());
  return { header: () => setOptions.mock.calls.at(-1)?.[0] as { title?: string; header?: Header } };
}

/** Teksten skjermleseren får for hver rad, ovenfra og ned. */
const labels = (id: RegExp) => screen.getAllByTestId(id).map((row) => row.props.accessibilityLabel);
const places = () => labels(/^mixed-round-place-/);
const parts = () => labels(/^mixed-round-part-/);

const withdraw = (bundle: ReturnType<typeof mixedBundle>, ...userIds: string[]) => ({
  ...bundle,
  players: bundle.players.map((p) => (userIds.includes(p.userId) ? { ...p, withdrawnAt: '2026-12-26T12:00:00.000Z' } : p)),
});

/** Selma og Aksel vinner hull 1, og Selma vinner hull 4 alene. */
const LOST = { aksel: [4], tuva: [1, 4], even: [1, 4] };

/** React Natives jest-oppsett har `fontScale: 2`; vanlig tekst er 1. */
const textSize = (fontScale: number, width = 375) =>
  Dimensions.set({ window: { ...Dimensions.get('window'), width, fontScale } });

beforeEach(() => {
  textSize(1);
});

afterEach(() => {
  mockSession.userId = 'selma';
});

describe('stillingen i Byttelag', () => {
  it('plassene, poengene og delen de kom fra', async () => {
    const { header } = await show(mixedBundle(), cupScores({ through: 5, lost: LOST }));
    expect(screen.getByRole('header', { name: 'Stillingen' })).toBeTruthy();
    expect(screen.getByTestId('mixed-round-after')).toHaveTextContent('Etter 5 hull');
    expect(places()).toEqual([
      '1. plass. Selma, 2\u00a0poeng. Du',
      '2. plass. Aksel, 1\u00a0poeng',
      'Delt 3. plass. Tuva, 0\u00a0poeng',
      'Delt 3. plass. Even, 0\u00a0poeng',
    ]);
    expect(screen.getByTestId('mixed-round-place-selma')).toHaveTextContent(/^1Selma Du2$/);
    expect(parts()).toEqual([
      'Hull 1–3, Best ball. Selma 1, Aksel 1, Tuva 0, Even 0',
      'Hull 4–6, Alle mot alle. Selma 1, Aksel 0, Tuva 0, Even 0',
    ]);
    expect(screen.getByTestId('mixed-round-part-1–3')).toHaveTextContent(/^1–3Best ball11––$/);
    expect(header().title).toBe('Stillingen');
    expect(screen.queryByText('Lørdagsrunden')).toBeNull();
    // Radene er ikke knapper før runden er ferdig.
    expect(screen.queryByRole('button', { name: /Selma/ })).toBeNull();
  });

  it('alle på 0: strek i ringen, og ingen har en plass', async () => {
    await show(mixedBundle(), cupScores({ through: 2, lost: {} }));
    expect(screen.getByTestId('mixed-round-place-selma')).toHaveTextContent(/^–Selma Du0$/);
    expect(places()[1]).toBe('Aksel, 0\u00a0poeng');
  });

  it('før første slag: de fire spillerne, og ingen deler', async () => {
    await show(mixedBundle(), []);
    expect(screen.getByTestId('mixed-round-after')).toHaveTextContent('Ingen hull er spilt ennå');
    expect(places()).toHaveLength(4);
    expect(screen.queryByTestId('mixed-round-parts')).toBeNull();
  });

  it('en arrangør som ikke spiller, får ikke vite at ingen hull er spilt', async () => {
    mockSession.userId = 'arrangor';
    await show(mixedBundle(), []);
    expect(screen.getByTestId('leaderboard-empty')).toBeTruthy();
    expect(screen.queryByTestId('mixed-round-board')).toBeNull();
  });

  it('samlet poeng som ikke er delt ut: setningen i stedet for tall', async () => {
    const modeConfig = {
      ...THREE_BY_SIX,
      parts: THREE_BY_SIX.parts.map((part, i) => (i === 0 ? { ...part, per: 'part' } : part)),
    };
    await show(mixedBundle({ game: { modeConfig } }), cupScores({ through: 1, lost: LOST }));
    expect(screen.getByTestId('mixed-round-part-1–3')).toHaveTextContent(
      /^1–3Best ballSelma og Aksel leder med 1 hull\. 2 hull igjen\.$/,
    );
  });

  it('en trukket spiller står én gang, under lista, med poengene og uten plass', async () => {
    const scores = cupScores({ through: 5, lost: { selma: [1], aksel: [1] } });
    await show(withdraw(mixedBundle(), 'even'), scores);
    expect(places()).toHaveLength(3);
    expect(screen.getAllByTestId('withdrawn-players')).toHaveLength(1);
    expect(screen.getByTestId('withdrawn-player-even')).toHaveTextContent(/^EvenTrukket1$/);
    expect(screen.getByTestId('withdrawn-player-even').props.accessibilityLabel).toBe('Even, 1\u00a0poeng, Trukket');
  });

  it('et hull uten score: linja under delene', async () => {
    const scores = cupScores({ through: 5, lost: LOST }).filter((s) => s.userId !== 'even' || s.holeNumber !== 4);
    await show(mixedBundle(), scores);
    expect(screen.getByTestId('mixed-round-missing')).toHaveTextContent('Hull 4 mangler score og teller ikke.');
  });

  it('skjult stilling: ingen plasser og ingen poeng', async () => {
    await show(mixedBundle({ game: { scoreVisibility: 'reveal' } }), cupScores({ through: 5, lost: LOST }));
    expect(screen.getByTestId('leaderboard-hidden')).toBeTruthy();
    expect(screen.queryByTestId('mixed-round-board')).toBeNull();
  });

  it('et oppsett appen ikke kjenner: setningen lover ikke at slag kan føres', async () => {
    await show(mixedBundle({ game: { modeConfig: UNKNOWN_MIXED_SETUP } }), cupScores({ through: 4 }));
    expect(screen.getByTestId('leaderboard-unknown-setup')).toHaveTextContent(/^Appen kjenner ikke dette oppsettet ennå\. Oppdater appen\.$/);
  });

  // Fire kolonner på 40 pt kuttet vanlige navn. Da står navnet foran tallet.
  it.each([
    ['375 pt', 375, ['Kristian Berg', 'Kristian Lie', 'Thomas Moe', 'Anders Vik'], /Kristian Berg 1Kristian Lie 1Thomas –Anders –/],
    ['320 pt', 320, ['Selma', 'Aksel', 'Tuva', 'Even'], /Selma 1Aksel 1Tuva –Even –/],
  ])('navn som ikke får plass i kolonnene på %s, står hele i hver del', async (_width, width, names, text) => {
    textSize(1, width);
    const bundle = mixedBundle();
    const players = bundle.players.map((p, i) => ({ ...p, name: names[i] }));
    await show({ ...bundle, players }, cupScores({ through: 3, lost: LOST }));
    expect(screen.getByTestId('mixed-round-part-1–3')).toHaveTextContent(text);
  });

  it('når alle fire har trukket seg, står de bare under «Trukne spillere»', async () => {
    await show(withdraw(mixedBundle(), 'selma', 'aksel', 'tuva', 'even'), cupScores({ through: 5, lost: LOST }));
    expect(screen.queryByTestId('leaderboard-table')).toBeNull();
    expect(screen.getAllByTestId(/^withdrawn-player-/)).toHaveLength(4);
  });

  it('stor tekst: navnet står foran tallet i hver del', async () => {
    textSize(2);
    await show(mixedBundle(), cupScores({ through: 3, lost: LOST }));
    expect(screen.getByTestId('mixed-round-part-1–3')).toHaveTextContent(/Selma 1Aksel 1Tuva –Even –/);
    // Her er det ingen kolonner, så hullene trenger luft fram til spillet.
    expect(StyleSheet.flatten(screen.getByText('1–3').props.style).marginRight).toBeGreaterThanOrEqual(12);
  });
});

describe('resultatet av Byttelag', () => {
  const finished = { status: 'finished', endedAt: '2026-12-26T13:52:00.000Z' };

  it('vinneren i toppen, og plass 1–4 med poeng', async () => {
    const { header } = await show(mixedBundle({ game: finished }), cupScores({ through: 18, lost: LOST }));
    await waitFor(() => expect(screen.getByTestId('result-hero')).toBeTruthy());
    expect(screen.getByTestId('result-hero-sentence')).toHaveTextContent(/Selma vant\s*med 2 poeng/);
    expect(screen.getByTestId('result-hero')).toHaveTextContent(/Byttelag · 4 spillere/);
    expect(screen.getByTestId('share-result')).toBeTruthy();
    expect(places()[0]).toBe('1. plass. Selma, 2\u00a0poeng. Du');
    expect(places()).toHaveLength(4);
    expect(parts()).toHaveLength(6);
    expect(parts().at(-1)).toMatch(/Ingen fikk poeng i denne delen$/);
    expect(screen.queryByTestId('mixed-round-after')).toBeNull();
    expect(header().header?.({ navigation: {} }).props.children.props.pill?.text).toBe('Sluttresultat · 18 hull');
  });

  it.each([
    [1, 'row'],
    [2, 'column'],
  ])('tekststørrelse %s: «Du» og navnet står i retning %s', async (fontScale, direction) => {
    textSize(fontScale);
    await show(mixedBundle({ game: finished }), cupScores({ through: 18, lost: LOST }));
    await waitFor(() => expect(screen.getByTestId('result-hero')).toBeTruthy());
    expect(StyleSheet.flatten(screen.getByTestId('mixed-round-name-selma').props.style).flexDirection).toBe(direction);
  });

  it('når alle fire har trukket seg, er det ingen mørk flate', async () => {
    await show(withdraw(mixedBundle({ game: finished }), 'selma', 'aksel', 'tuva', 'even'), cupScores({ through: 5, lost: LOST }));
    await waitFor(() => expect(screen.getByTestId('result-hero')).toBeTruthy());
    expect(screen.queryByTestId('leaderboard-table')).toBeNull();
    expect(screen.getAllByTestId(/^withdrawn-player-/)).toHaveLength(4);
  });

  it('alle på 0: ingen vinner, og ingen plass', async () => {
    await show(mixedBundle({ game: finished }), cupScores({ through: 18, lost: {} }));
    await waitFor(() => expect(screen.getByTestId('result-hero')).toBeTruthy());
    expect(screen.getByTestId('result-hero-sentence')).toHaveTextContent('Ingen vinner');
    expect(screen.getByTestId('mixed-round-place-selma')).toHaveTextContent(/^–Selma/);
  });

  it('avsluttet før siste hull: ingen leder, og hullene som mangler', async () => {
    await show(mixedBundle({ game: finished }), cupScores({ through: 5, lost: LOST }));
    expect(screen.getByTestId('mixed-round-missing')).toHaveTextContent('Hull 6–18 mangler score og teller ikke.');
    expect(screen.queryByText(/igjen/)).toBeNull();
  });
});
