import { render, screen, waitFor } from '@testing-library/react-native';
import { buildMiniCupConfig } from '../../../../lib/games/miniCup';
import type { GameBundle } from '../data/gameBundle';
import { MissingChoicesNotice } from './MissingChoicesNotice';

const mockHoles = Array.from({ length: 9 }, (_, i) => i + 1);
const mockIds = ['ada', 'bo', 'kari', 'dag'];

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => jest.requireActual('react').useEffect(callback, [callback]),
}));
jest.mock('../data/seedScores', () => ({ seedGameScores: jest.fn(async () => 36) }));
jest.mock('../data/db', () => ({
  getDb: jest.fn(async () => ({})),
  listScoresForGame: jest.fn(async () =>
    mockHoles.flatMap((holeNumber) => mockIds.map((userId) => ({ userId, holeNumber, strokes: 4 }))),
  ),
}));
jest.mock('../data/choices', () => ({
  // Alle valg er gjort, unntatt på hull 7: der er Kari ulv.
  fetchWolfChoices: jest.fn(async () =>
    mockHoles
      .filter((h) => h !== 7)
      .map((holeNumber) => ({ holeNumber, wolfUserId: mockIds[(holeNumber - 1) % 4], choice: 'lone', partnerUserId: null })),
  ),
}));
const { listScoresForGame } = jest.requireMock('../data/db') as { listScoresForGame: jest.Mock };
const { seedGameScores } = jest.requireMock('../data/seedScores') as { seedGameScores: jest.Mock };

const bundle = (gameMode: string) =>
  ({
    game: { id: 'g', gameMode, modeConfig: { kind: gameMode }, holeRange: { from: 1, to: 9 }, sourceGameId: null },
    players: mockIds.map((userId, i) => ({
      userId, name: `${userId[0]!.toUpperCase()}${userId.slice(1)} Prøve`, nickname: null, teamNumber: i + 1,
      flightNumber: 1, courseHandicap: 0, teeGender: 'mens', withdrawnAt: null,
    })),
    holes: mockHoles.map((n) => ({ holeNumber: n, parMens: 4, parLadies: 4, parJuniors: 4, strokeIndex: n })),
  }) as unknown as GameBundle;

describe('MissingChoicesNotice', () => {
  it('sier hvilket hull som mangler Wolf-valget, og til hvem', async () => {
    await render(<MissingChoicesNotice bundle={bundle('wolf')} userId="ada" />);
    expect(await screen.findByTestId('missing-choices')).toHaveTextContent(
      'Hull 7 mangler Wolf-valget til Kari. Hullet gir ingen poeng.',
    );
  });

  it('sier ingenting når slagene ikke kan hentes, og skjermen står', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    seedGameScores.mockRejectedValueOnce(new Error('nett'));
    await render(<MissingChoicesNotice bundle={bundle('wolf')} userId="ada" />);
    await waitFor(() => expect(log).toHaveBeenCalled());
    expect(screen.queryByTestId('missing-choices')).toBeNull();
    log.mockRestore();
  });

  // #3199: slagene i mocken stopper på hull 9, så ingen av finalene er spilt.
  describe('Minicup', () => {
    const miniCup = () => {
      const base = bundle('mini_cup');
      const holes = Array.from({ length: 18 }, (_, i) => ({ ...base.holes[0]!, holeNumber: i + 1, strokeIndex: i + 1 }));
      return { ...base, game: { ...base.game, modeConfig: buildMiniCupConfig(), holeRange: { from: 1, to: 18 } }, holes } as unknown as GameBundle;
    };

    it('sier at finalene ikke har noen vinner, også til en arrangør som ikke spiller', async () => {
      await render(<MissingChoicesNotice bundle={miniCup()} userId="arrangør" />);
      expect(await screen.findByTestId('missing-choices')).toHaveTextContent(
        'Finalen og bronsefinalen har ingen vinner ennå. Avslutter du nå, står de uten vinner.',
      );
    });

    it('gir serveren ingen slag, vet vi ikke, selv om telefonen har noen fra før', async () => {
      listScoresForGame.mockClear();
      seedGameScores.mockResolvedValueOnce(0);
      await render(<MissingChoicesNotice bundle={miniCup()} userId="ada" />);
      await waitFor(() => expect(listScoresForGame).toHaveBeenCalled());
      expect(screen.queryByTestId('missing-choices')).toBeNull();
    });
  });

  it('henter ingenting i et format uten valg', async () => {
    seedGameScores.mockClear();
    await render(<MissingChoicesNotice bundle={bundle('stableford')} userId="ada" />);
    expect(seedGameScores).not.toHaveBeenCalled();
  });
});
