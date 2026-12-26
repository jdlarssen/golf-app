import type { LocalScore } from './db';
import type { GameBundle } from './gameBundle';
import { readMissingChoices } from './missingChoices';
import { pendingChoiceHoles, whileChoicePending } from './pendingChoices';

jest.mock('./choices', () => ({
  fetchWolfChoices: jest.fn(async () => []),
  fetchBingoBangoBongoHoles: jest.fn(async () => []),
}));
const choices = jest.requireMock('./choices') as Record<'fetchWolfChoices' | 'fetchBingoBangoBongoHoles', jest.Mock>;

const IDS = ['ada', 'bo', 'kari', 'dag'];
const bundle = (gameMode: string, holeRange = { from: 1, to: 9 }) =>
  ({
    game: { id: 'g', gameMode, modeConfig: { kind: gameMode }, holeRange, sourceGameId: null },
    players: IDS.map((userId, i) => ({
      userId, name: userId, nickname: null, teamNumber: i + 1, flightNumber: 1,
      courseHandicap: 0, teeGender: 'mens', withdrawnAt: null,
    })),
    holes: Array.from({ length: 18 }, (_, i) => ({ holeNumber: i + 1, parMens: 4, parLadies: 4, parJuniors: 4, strokeIndex: i + 1 })),
  }) as unknown as GameBundle;
/** Strokes on all 18, so a hole outside the round would show. */
const scores = Array.from({ length: 18 }, (_, i) =>
  IDS.map((userId) => ({ userId, holeNumber: i + 1, strokes: 4 })),
).flat() as unknown as LocalScore[];
const lone = (holes: number[]) =>
  holes.map((holeNumber) => ({ holeNumber, wolfUserId: IDS[(holeNumber - 1) % 4], choice: 'lone', partnerUserId: null }));
const holesOf = async (b: GameBundle, userId = 'ada') =>
  (await readMissingChoices(b, scores, userId))?.holes.map((h) => h.holeNumber) ?? null;

describe('readMissingChoices', () => {
  it('nine holes: the round’s own holes without a choice', async () => {
    choices.fetchWolfChoices.mockResolvedValue(lone([10, 11, 13, 14, 15, 16, 17, 18]));
    expect(await holesOf(bundle('wolf', { from: 10, to: 18 }))).toEqual([12]);
  });

  it('Bingo Bango Bongo: one of the three is enough', async () => {
    choices.fetchBingoBangoBongoHoles.mockResolvedValue(
      [1, 2, 3, 4, 5, 6, 7, 8].map((holeNumber) => ({ holeNumber, bingoUserId: null, bangoUserId: 'bo', bongoUserId: null })),
    );
    expect(await holesOf(bundle('bingo_bango_bongo'))).toEqual([9]);
  });

  it('an organiser who does not play gets an empty list from the database, and we say nothing', async () => {
    choices.fetchWolfChoices.mockResolvedValue([]);
    expect(await holesOf(bundle('wolf'), 'organiser')).toBeNull();
    expect(await holesOf(bundle('wolf'), 'ada')).toHaveLength(9);
  });

  it('a choice on its way to the server counts as made, until it has answered', async () => {
    choices.fetchWolfChoices.mockResolvedValue(lone([1, 2, 3, 4, 6, 7, 8]));
    let answer!: () => void;
    const save = whileChoicePending({ gameId: 'g', holeNumber: 5 }, () => new Promise<void>((r) => (answer = r)));
    expect(await holesOf(bundle('wolf'))).toEqual([9]);
    // Lands while the list is being read: the list may be from before it.
    choices.fetchWolfChoices.mockImplementation(async () => {
      answer();
      await save;
      return lone([1, 2, 3, 4, 6, 7, 8]);
    });
    expect(await holesOf(bundle('wolf'))).toEqual([9]);
    expect([...pendingChoiceHoles('g')]).toEqual([]);
    choices.fetchWolfChoices.mockResolvedValue(lone([1, 2, 3, 4, 6, 7, 8]));
    expect(await holesOf(bundle('wolf'))).toEqual([5, 9]);
  });

  it('a save that throws is no longer on its way', async () => {
    await expect(
      whileChoicePending({ gameId: 'g', holeNumber: 7 }, async () => Promise.reject(new Error('nett'))),
    ).rejects.toThrow('nett');
    expect([...pendingChoiceHoles('g')]).toEqual([]);
  });

  it('asks for nothing in a format without choices', async () => {
    choices.fetchWolfChoices.mockClear();
    expect(await holesOf(bundle('skins'))).toBeNull();
    expect(choices.fetchWolfChoices).not.toHaveBeenCalled();
  });

  it('never throws: a round it cannot work out is «we do not know»', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    choices.fetchWolfChoices.mockResolvedValue(lone([1]));
    await expect(readMissingChoices({ ...bundle('wolf'), holes: null } as unknown as GameBundle, scores, 'ada')).resolves.toBeNull();
    log.mockRestore();
  });
});
