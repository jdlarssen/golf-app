// #3199: linja om matcher uten vinner (Type C). Setningene er låst i
// `lib/knockout/openMatches.test.ts`.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { fetchKnockout } from '../data/knockout';
import { fetchOpenFinals } from '../data/openFinals';
import { knockoutFixture, ROUND_1 } from '../test/knockoutFixtures';
import { ballSetup, cupBundle, cupScores } from '../test/miniCupFixtures';
import { OpenMatchesNotice } from './OpenMatchesNotice';

const mockPhone: { scores: unknown[] } = { scores: [] };
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('../data/seedScores', () => ({ seedGameScores: jest.fn(async () => 48) }));
jest.mock('../data/db', () => ({
  getDb: jest.fn(async () => ({})),
  listScoresForGame: jest.fn(async () => mockPhone.scores),
}));
jest.mock('../data/openFinals', () => ({ fetchOpenFinals: jest.fn(async () => null) }));
jest.mock('../data/knockout', () => ({ fetchKnockout: jest.fn(), fetchKnockoutIdOf: jest.fn(async () => 'k1') }));
const { seedGameScores } = jest.requireMock('../data/seedScores') as { seedGameScores: jest.Mock };

beforeEach(() => {
  jest.clearAllMocks();
  mockPhone.scores = cupScores({ through: 12 });
});
const line = () => screen.queryByTestId('open-matches');

it('sier at finalene ikke har noen vinner', async () => {
  await render(<OpenMatchesNotice bundle={cupBundle()} isWaiting={false} />);
  expect(await screen.findByTestId('open-matches')).toHaveTextContent(
    'Finalen og bronsefinalen har ingen vinner ennå. Avslutter du nå, står de uten vinner.',
  );
  // Telefonen har slagene og trenger ikke spørre.
  expect(fetchOpenFinals).not.toHaveBeenCalled();
});

describe('får telefonen ingen slag, svarer serveren', () => {
  beforeEach(() => seedGameScores.mockResolvedValue(0));
  afterEach(() => seedGameScores.mockResolvedValue(48));

  it('så en arrangør som ikke spiller, også får linja', async () => {
    jest.mocked(fetchOpenFinals).mockResolvedValue(['final']);
    await render(<OpenMatchesNotice bundle={cupBundle()} isWaiting={false} />);
    expect(await screen.findByTestId('open-matches')).toHaveTextContent(
      'Finalen har ingen vinner ennå. Avslutter du nå, står den uten vinner.',
    );
    expect(fetchOpenFinals).toHaveBeenCalledWith(cupBundle().game.id);
  });

  it.each([
    ['har begge finalene vinner, står det ingenting', []],
    ['kan serveren ikke svare, står det ingenting, selv om telefonen har slag fra før', null],
  ])('%s', async (_label, open) => {
    jest.mocked(fetchOpenFinals).mockResolvedValue(open);
    await render(<OpenMatchesNotice bundle={cupBundle()} isWaiting={false} />);
    await waitFor(() => expect(fetchOpenFinals).toHaveBeenCalled());
    await act(async () => undefined);
    expect(line()).toBeNull();
  });
});

it('sier ingenting når slagene ikke kan hentes, og skjermen står', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  seedGameScores.mockRejectedValueOnce(new Error('nett'));
  await render(<OpenMatchesNotice bundle={cupBundle()} isWaiting={false} />);
  await waitFor(() => expect(log).toHaveBeenCalled());
  expect(line()).toBeNull();
  log.mockRestore();
});

describe('en ball i et sluttspill for åtte', () => {
  const ballB = () => cupBundle({ game: { id: 'r1-2', modeConfig: ballSetup(8, 1, 2) } });

  it('spør hele sluttspillet, der det står om matchene kan avgjøres', async () => {
    const knockout = knockoutFixture({ balls: [ROUND_1[0], { ...ROUND_1[1], status: 'active', holes: 9 }] });
    jest.mocked(fetchKnockout).mockResolvedValue({ ok: true, knockout, canManage: true });
    await render(<OpenMatchesNotice bundle={ballB()} isWaiting={false} />);
    expect(await screen.findByTestId('open-matches')).toHaveTextContent(
      '2 matcher har ingen vinner ennå. Avslutter du nå, kan du avgjøre dem etterpå.',
    );
    expect(seedGameScores).not.toHaveBeenCalled();
  });

  it('leses på nytt når slagene som ventet på telefonen, er sendt', async () => {
    const open = knockoutFixture({ balls: [ROUND_1[0], { ...ROUND_1[1], status: 'active', holes: 9 }] });
    jest.mocked(fetchKnockout).mockResolvedValue({ ok: true, knockout: open, canManage: true });
    const bundle = ballB();
    const { rerender } = await render(<OpenMatchesNotice bundle={bundle} isWaiting={false} />);
    await screen.findByTestId('open-matches');

    await rerender(<OpenMatchesNotice bundle={bundle} isWaiting />);
    jest.mocked(fetchKnockout).mockResolvedValue({ ok: true, knockout: knockoutFixture({ balls: [...ROUND_1] }), canManage: true });
    await rerender(<OpenMatchesNotice bundle={bundle} isWaiting={false} />);
    await waitFor(() => expect(line()).toBeNull());
  });

  it('sier ingenting når sluttspillet ikke kan leses', async () => {
    jest.mocked(fetchKnockout).mockResolvedValue({ ok: false, reason: 'network' });
    await render(<OpenMatchesNotice bundle={ballB()} isWaiting={false} />);
    await waitFor(() => expect(fetchKnockout).toHaveBeenCalledWith('k1'));
    expect(line()).toBeNull();
  });
});

it('henter ingenting i et annet format', async () => {
  await render(<OpenMatchesNotice bundle={cupBundle({ game: { gameMode: 'stableford' } })} isWaiting={false} />);
  expect(seedGameScores).not.toHaveBeenCalled();
});
