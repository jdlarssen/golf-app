// #3113 (Type B): kortene etter runden.
//
// Tallene er `playerCard.test.ts` sine, og brikkene og porten
// `roundCardChoices.test.ts` sine. Her låses koblingen: ditt kort er valgt
// først, et trykk på en annen brikke bytter kort, spilleren tavla åpnet er
// valgt, porten viser ingen kort, og hentingen av slagene har hjul og linje.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ScrollView } from 'react-native';
import type { GameBundle } from '../data/gameBundle';
import type { ScreenProps } from '../navigation';
import { holeScores, homeBundle, homePlayer } from '../test/homeFixtures';
import { SEED_FAILED_TEXT } from '../lib/seedCopy';
import { RoundCard } from './RoundCard';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('../session', () => ({ useSession: () => ({ userId: 'me' }) }));
jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
const mockScreen: { bundle: GameBundle | null; scores: unknown[]; seed: () => Promise<number> } = {
  bundle: null,
  scores: [],
  seed: async () => 0,
};
jest.mock('../lib/useGameData', () => ({
  useGameBundle: () => ({ bundle: mockScreen.bundle, loading: true, refresh: async () => undefined }),
  useLocalScores: () => ({ scores: mockScreen.scores, reload: mockReload }),
  useTeamScores: (scores: unknown[]) => scores,
}));
const mockReload = jest.fn(async () => undefined);
jest.mock('../data/seedScores', () => ({ seedGameScores: () => mockScreen.seed() }));
// #3042 K16-4: adminsvaret, bare hentet for en seer som ikke spiller.
const mockFetchOwnProfile = jest.fn((..._args: unknown[]): Promise<unknown> => Promise.resolve({ isAdmin: false }));
jest.mock('../data/profile', () => ({
  fetchOwnProfile: (...args: unknown[]) => mockFetchOwnProfile(...args),
}));

const stableford = {
  id: 'g1',
  name: 'Torsdagsrunden',
  gameMode: 'stableford',
  modeConfig: { kind: 'stableford', team_size: 1, points_table: 'standard' },
};
const players = [
  homePlayer({ userId: 'me', name: 'Meg Selv', courseHandicap: 0 }),
  homePlayer({ userId: 'kari', name: 'Kari Nord', courseHandicap: 18, flightNumber: 2 }),
  homePlayer({ userId: 'ola', name: 'Ola Hauge', courseHandicap: 0, flightNumber: 2 }),
];
// Meg: par (2 p) på alle 18. Kari: 5 slag med ett slag ekstra, også par netto.
// Ola: 5 slag uten ekstra, 1 p per hull.
const scores = [
  ...holeScores('g1', 'me', 18, 4),
  ...holeScores('g1', 'kari', 18, 5),
  ...holeScores('g1', 'ola', 18, 5),
];

/** Skjermen er tegnet, og hentingen av slagene har landet (ingen act-er henger igjen). */
async function settled(testID: string) {
  await waitFor(() => expect(mockReload).toHaveBeenCalled());
  await waitFor(() => expect(screen.getByTestId(testID)).toBeTruthy());
}

function props(userId?: string) {
  const setOptions = jest.fn();
  return {
    setOptions,
    props: {
      route: { key: 'card', name: 'RoundCard', params: { gameId: 'g1', ...(userId ? { userId } : {}) } },
      navigation: { setOptions },
    } as unknown as ScreenProps<'RoundCard'>,
  };
}

beforeEach(() => {
  mockReload.mockClear();
  mockFetchOwnProfile.mockClear();
  mockScreen.bundle = homeBundle({ game: { ...stableford, status: 'finished' }, players });
  mockScreen.scores = scores;
  mockScreen.seed = async () => 0;
});

it('ditt kort er valgt først, og en annen brikke bytter overskrift og tall', async () => {
  const { props: p, setOptions } = props();
  await render(<RoundCard {...p} />);
  await settled('round-card-screen');

  expect(screen.getByRole('header', { name: 'Kortet til Meg Selv' })).toBeTruthy();
  expect(screen.getByTestId('round-card-choice-me')).toHaveProp('accessibilityState', { selected: true });
  expect(screen.getByTestId('round-card-result')).toHaveTextContent('Resultat: 36 poeng · Banehandicap 0');
  expect(screen.getByTestId('total-poeng')).toHaveTextContent('36');
  // #3042 K16-1: brutto mot par ved siden av bruttoen, også i stableford.
  expect(screen.getByTestId('total-brutto-vs-par')).toHaveTextContent('E');
  expect(screen.getByLabelText('Brutto 72, På par')).toBeTruthy();
  // #3042 K16-3: statistikken under kortet, i kortets former. Par på alle 18.
  expect(screen.getByLabelText('Hullene: Birdie 0, Par 18, Bogey 0, Dobbeltbogey eller verre 0')).toBeTruthy();
  expect(screen.queryByTestId('round-card-stats-eagle')).toBeNull();
  // Brikkene: deg først, så alfabetisk.
  expect(screen.getAllByTestId(/^round-card-choice-/).map((chip) => chip.props.testID)).toEqual([
    'round-card-choice-me',
    'round-card-choice-kari',
    'round-card-choice-ola',
  ]);

  await fireEvent.press(screen.getByTestId('round-card-choice-ola'));
  expect(screen.getByRole('header', { name: 'Kortet til Ola Hauge' })).toBeTruthy();
  expect(screen.getByTestId('round-card-choice-ola')).toHaveProp('accessibilityState', { selected: true });
  expect(screen.getByTestId('round-card-choice-me')).toHaveProp('accessibilityState', { selected: false });
  expect(screen.getByTestId('total-poeng')).toHaveTextContent('18');
  expect(screen.getByTestId('round-card-result')).toHaveTextContent('Resultat: 18 poeng · Banehandicap 0');
  expect(screen.getByTestId('total-brutto-vs-par')).toHaveTextContent('+18');
  expect(screen.getByLabelText('Brutto 90, 18 over par')).toBeTruthy();
  // Spillnavnet står i toppen.
  expect(setOptions).toHaveBeenCalled();
  // En som spiller, trenger ikke adminsvaret.
  expect(mockFetchOwnProfile).not.toHaveBeenCalled();
});

it('spilleren tavla åpnet, er valgt', async () => {
  await render(<RoundCard {...props('kari').props} />);
  await settled('round-card-screen');
  expect(screen.getByRole('header', { name: 'Kortet til Kari Nord' })).toBeTruthy();
  expect(screen.getByTestId('round-card-choice-kari')).toHaveProp('accessibilityState', { selected: true });
  expect(screen.getByTestId('round-card-result')).toHaveTextContent('Resultat: 36 poeng · Banehandicap 18');
});

it('brikken tavla åpnet, rulles fram når raden tegnes, og bare første gang', async () => {
  const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => undefined);
  await render(<RoundCard {...props('ola').props} />);
  await settled('round-card-screen');
  const layout = (x: number) => ({ nativeEvent: { layout: { x, y: 0, width: 80, height: 44 } } });
  await fireEvent(screen.getByTestId('round-card-choice-ola'), 'layout', layout(300));
  expect(scrollTo).toHaveBeenCalledWith({ x: 280, animated: false });
  scrollTo.mockClear();
  // Et nytt bytte i raden ruller ikke: spilleren trykket på en brikke hen ser.
  await fireEvent.press(screen.getByTestId('round-card-choice-kari'));
  await fireEvent(screen.getByTestId('round-card-choice-kari'), 'layout', layout(150));
  expect(scrollTo).not.toHaveBeenCalled();
  scrollTo.mockRestore();
});

it('ditt eget kort først i raden: ingen rulling', async () => {
  const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => undefined);
  await render(<RoundCard {...props().props} />);
  await settled('round-card-screen');
  await fireEvent(screen.getByTestId('round-card-choice-me'), 'layout', { nativeEvent: { layout: { x: 20, y: 0, width: 80, height: 44 } } });
  expect(scrollTo).not.toHaveBeenCalled();
  scrollTo.mockRestore();
});

it('navneraden ruller sidelengs og tar ikke resten av høyden (#2759)', async () => {
  mockScreen.bundle = homeBundle({
    game: { ...stableford, status: 'finished' },
    players: Array.from({ length: 16 }, (_, i) =>
      homePlayer({ userId: i === 0 ? 'me' : `p${i}`, name: `Spiller ${String(i).padStart(2, '0')}` }),
    ),
  });
  await render(<RoundCard {...props().props} />);
  await settled('round-card-screen');
  expect(screen.getAllByTestId(/^round-card-choice-/)).toHaveLength(16);
  expect(screen.getByTestId('round-card-choices')).toHaveProp('horizontal', true);
  expect(screen.getByTestId('round-card-choices')).toHaveStyle({ flexGrow: 0 });
});

it('en runde som pågår, viser ingen kort', async () => {
  mockScreen.bundle = homeBundle({ game: { ...stableford, status: 'active' }, players });
  await render(<RoundCard {...props().props} />);
  await settled('round-card-closed');
  expect(screen.getByText('Du ser kortene til de andre når runden er avsluttet.')).toBeTruthy();
  expect(screen.queryByTestId('round-card')).toBeNull();
});

it('en seer som ikke er med, får ingen kort og ingen navnerad', async () => {
  mockScreen.bundle = homeBundle({
    game: { ...stableford, status: 'finished' },
    players: players.filter((player) => player.userId !== 'me'),
  });
  await render(<RoundCard {...props().props} />);
  await settled('round-card-closed');
  expect(screen.getByText('Bare spillerne i runden ser kortene.')).toBeTruthy();
  expect(screen.queryByTestId('round-card-choices')).toBeNull();
});

// #3042 K16-4: RLS gir admin alle slag, så en admin som ikke spiller, ser kortene.
it('en admin som ikke spiller, ser kortene, med første brikke valgt', async () => {
  mockScreen.bundle = homeBundle({
    game: { ...stableford, status: 'finished' },
    players: players.filter((player) => player.userId !== 'me'),
  });
  mockFetchOwnProfile.mockImplementationOnce(() => Promise.resolve({ isAdmin: true }));
  await render(<RoundCard {...props().props} />);
  await settled('round-card-screen');
  expect(screen.getByRole('header', { name: 'Kortet til Kari Nord' })).toBeTruthy();
  expect(screen.getByTestId('round-card-choice-kari')).toHaveProp('accessibilityState', { selected: true });
  expect(screen.getAllByTestId(/^round-card-choice-/)).toHaveLength(2);
  expect(screen.getByTestId('total-poeng')).toHaveTextContent('36');
  expect(screen.queryByText('Bare spillerne i runden ser kortene.')).toBeNull();
});

it('hjulet står til adminsvaret er kjent, så nei-teksten aldri blinker', async () => {
  mockScreen.bundle = homeBundle({
    game: { ...stableford, status: 'finished' },
    players: players.filter((player) => player.userId !== 'me'),
  });
  let answer: (value: unknown) => void = () => undefined;
  mockFetchOwnProfile.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  await render(<RoundCard {...props().props} />);
  await waitFor(() => expect(mockReload).toHaveBeenCalled());
  expect(screen.getByTestId('round-card-spinner')).toBeTruthy();
  expect(screen.queryByTestId('round-card-closed')).toBeNull();
  answer({ isAdmin: true });
  await settled('round-card-screen');
  expect(screen.queryByTestId('round-card-closed')).toBeNull();
});

// #3042 K16-5 (tillegg 2): bryteren for nettoprosent, skjult som standard.
// Utregningen er `lib/scorecard/netPercent.test.ts` sin; her låses vis/skjul og
// at bryteren styrer netto og prikker, men ikke brutto og mot par.
describe('bryteren for nettoprosent', () => {
  const HIDDEN = { includeHiddenElements: true };
  const stroke85 = {
    id: 'g1',
    name: 'Torsdagsrunden',
    gameMode: 'solo_strokeplay',
    modeConfig: { kind: 'solo_strokeplay', team_size: 1 },
    status: 'finished',
    hcpAllowancePct: 85,
  };

  beforeEach(() => {
    mockScreen.bundle = homeBundle({
      game: stroke85,
      players: [
        // Frosset 15, mens 85 % av det fulle tallet i dag ville gitt 17: kortet
        // på rundens prosent skal vise de frosne tallene, ikke regne dem på nytt.
        homePlayer({ userId: 'me', name: 'Meg Selv', courseHandicap: 15, rawCourseHandicap: 20, fullCourseHandicap: 20 }),
        homePlayer({ userId: 'kari', name: 'Kari Nord', courseHandicap: 18, flightNumber: 2 }),
      ],
    });
    mockScreen.scores = [...holeScores('g1', 'me', 18, 5), ...holeScores('g1', 'kari', 18, 5)];
  });

  const nudge = async (action: 'increment' | 'decrement', times: number) => {
    for (let i = 0; i < times; i++) {
      await fireEvent(screen.getByTestId('net-percent-slider'), 'accessibilityAction', { nativeEvent: { actionName: action } });
    }
  };
  const dots = () => screen.queryAllByTestId(/^scorecard-dot-/, HIDDEN).length;

  it('er skjult til summen trykkes, og summen sier rundens prosent', async () => {
    await render(<RoundCard {...props().props} />);
    await settled('round-card-screen');
    const toggle = screen.getByTestId('total-netto-toggle');
    expect(toggle).toHaveProp('accessibilityState', { expanded: false });
    expect(screen.getByText('Netto 85 %')).toBeTruthy();
    expect(screen.getByTestId('total-netto')).toHaveTextContent('75');
    expect(screen.queryByTestId('net-percent-panel')).toBeNull();
    expect(dots()).toBe(15);

    await fireEvent.press(toggle);
    expect(screen.getByTestId('net-percent-panel')).toBeTruthy();
    expect(screen.getByTestId('total-netto-toggle')).toHaveProp('accessibilityState', { expanded: true });
    expect(screen.getByTestId('net-percent-slider')).toHaveProp('accessibilityValue', {
      min: 0,
      max: 100,
      now: 85,
      text: '85 %',
    });
  });

  it('prosenten styrer netto og prikkene, aldri brutto og mot par, og valget står når raden skjules', async () => {
    await render(<RoundCard {...props().props} />);
    await settled('round-card-screen');
    await fireEvent.press(screen.getByTestId('total-netto-toggle'));

    // 100 %: 20 slag, ett på hvert hull og to på indeks 1 og 2.
    await nudge('increment', 3);
    expect(screen.getByText('Netto 100 %')).toBeTruthy();
    expect(screen.getByTestId('total-netto')).toHaveTextContent('70');
    expect(dots()).toBe(20);

    // 50 %: 10 slag, på hullene med indeks 1–10.
    await nudge('decrement', 10);
    expect(screen.getByText('Netto 50 %')).toBeTruthy();
    expect(screen.getByTestId('total-netto')).toHaveTextContent('80');
    expect(dots()).toBe(10);
    expect(screen.getByTestId('total-brutto')).toHaveTextContent('90');
    expect(screen.getByTestId('total-brutto-vs-par')).toHaveTextContent('+18');

    // Skjult: valget står, og summen sier fortsatt prosenten.
    await fireEvent.press(screen.getByTestId('total-netto-toggle'));
    expect(screen.queryByTestId('net-percent-panel')).toBeNull();
    expect(screen.getByText('Netto 50 %')).toBeTruthy();
    expect(screen.getByTestId('total-netto')).toHaveTextContent('80');

    // «Tilbake til runden» gir rundens frosne tall igjen.
    await fireEvent.press(screen.getByTestId('total-netto-toggle'));
    await fireEvent.press(screen.getByTestId('net-percent-back'));
    expect(screen.getByText('Netto 85 %')).toBeTruthy();
    expect(screen.getByTestId('total-netto')).toHaveTextContent('75');
    expect(dots()).toBe(15);
  });

  it('et kort uten frosset fullt banehandicap har ingen bryter', async () => {
    await render(<RoundCard {...props('kari').props} />);
    await settled('round-card-screen');
    expect(screen.queryByTestId('total-netto-toggle')).toBeNull();
    expect(screen.getByText('Netto')).toBeTruthy();
  });
});

it('hjulet står mens slagene hentes og ingen ligger på telefonen', async () => {
  let finish: (value: number) => void = () => undefined;
  mockScreen.scores = [];
  mockScreen.seed = () =>
    new Promise<number>((resolve) => {
      finish = resolve;
    });
  await render(<RoundCard {...props().props} />);
  expect(screen.getByTestId('round-card-spinner')).toBeTruthy();
  expect(screen.queryByTestId('round-card')).toBeNull();
  finish(0);
  await settled('round-card-screen');
});

it('en feilet henting sier fra, over kortet fra telefonen', async () => {
  mockScreen.seed = async () => {
    throw new Error('uten nett');
  };
  await render(<RoundCard {...props().props} />);
  await settled('round-card-seed-failed');
  expect(screen.getByTestId('round-card-seed-failed')).toHaveTextContent(SEED_FAILED_TEXT);
  expect(screen.getByTestId('round-card')).toBeTruthy();
});

// #3105: undertittelen nevner teen til kortets eier, ikke rundens.
it('undertittelen følger teen til spilleren kortet tilhører', async () => {
  mockScreen.bundle = {
    ...homeBundle({
      game: { ...stableford, status: 'finished' },
      players: [
        homePlayer({ userId: 'me', name: 'Meg Selv', courseHandicap: 0 }),
        homePlayer({
          userId: 'kari',
          name: 'Kari Nord',
          courseHandicap: 18,
          flightNumber: 2,
          teeBoxId: 'tee-red',
          teeBoxName: 'Rød',
        }),
      ],
    }),
    teeBoxName: 'Gul',
  };
  await render(<RoundCard {...props().props} />);
  await settled('round-card-screen');

  expect(screen.getByText('Losby · Gul tee')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('round-card-choice-kari'));
  expect(screen.getByText('Losby · Rød tee')).toBeTruthy();
});
