import { act, render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { GameTiles } from './GameTiles';

const before = Dimensions.get('window');
const textSize = (fontScale: number) => act(async () => Dimensions.set({ window: { ...before, fontScale } }));
const styleOf = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);
const TILES = ['open-leaderboard', 'open-scorecard', 'open-rules'];

afterEach(() => act(async () => Dimensions.set({ window: before })));

async function tiles(fontScale: number) {
  const noop = () => {};
  await render(
    <GameTiles supported holeByHole={false} onBoard={noop} onHoleByHole={noop} onScorecard={noop} onRules={noop} />,
  );
  await textSize(fontScale);
}

describe('flisene under startbilletten', () => {
  it.each([1, 1.2])('står ved siden av hverandre med ikonet over ordet (skrift %s)', async (fontScale) => {
    await tiles(fontScale);
    expect(styleOf('game-tiles').flexDirection).toBe('row');
    for (const id of TILES) expect(styleOf(id)).toMatchObject({ flex: 1, minHeight: 86, alignItems: 'center' });
    for (const id of TILES) expect(styleOf(id).flexDirection).toBeUndefined();
  });

  // #3174: tre i bredden kuttet «Tavla» og «Regler», og delte «Scorekort» midt i ordet.
  it.each([1.3, 3.1])('står under hverandre i full bredde med ikonet til venstre (skrift %s)', async (fontScale) => {
    await tiles(fontScale);
    expect(styleOf('game-tiles').flexDirection).toBe('column');
    for (const id of TILES) expect(styleOf(id)).toMatchObject({ flexDirection: 'row', alignItems: 'center' });
    for (const id of TILES) expect(styleOf(id).flex).toBeUndefined();
  });
});
