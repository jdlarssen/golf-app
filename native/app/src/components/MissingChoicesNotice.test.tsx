import { render, screen, waitFor } from '@testing-library/react-native';
import type { GameBundle } from '../data/gameBundle';
import { MissingChoicesNotice } from './MissingChoicesNotice';

const mockHoles = Array.from({ length: 9 }, (_, i) => i + 1);
const mockIds = ['ada', 'bo', 'kari', 'dag'];

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => jest.requireActual('react').useEffect(callback, [callback]),
}));
jest.mock('../data/seedScores', () => ({ seedGameScores: jest.fn(async () => 0) }));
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

  it('henter ingenting i et format uten valg', async () => {
    seedGameScores.mockClear();
    await render(<MissingChoicesNotice bundle={bundle('stableford')} userId="ada" />);
    expect(seedGameScores).not.toHaveBeenCalled();
  });
});
