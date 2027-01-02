// CardStats (Type C, #3044): med stor skrift står gruppene under hverandre, så ordene ikke deles midt i.
import { act, render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import type { ScorecardGrid } from '../../../../../lib/scorecard/scorecardGrid';
import { CARD_STATS_TEXT } from '../../lib/cardStatsCopy';
import { CardStats } from './CardStats';

jest.mock('../../../../../lib/scorecard/cardStats', () => ({
  cardStrokeGroups: () => ({ eagle: 1, birdie: 2, par: 8, bogey: 5, double: 2 }),
}));

const before = Dimensions.get('window');
const setFontScale = (fontScale: number) => act(async () => Dimensions.set({ window: { ...before, fontScale } }));
afterEach(() => act(async () => Dimensions.set({ window: before })));

const directionOf = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style).flexDirection;

it('gruppene står side om side med vanlig skrift, og under hverandre med stor', async () => {
  await setFontScale(1);
  await render(<CardStats grid={{ totals: { played: 18 } } as ScorecardGrid} testID="stats" />);
  expect([directionOf('stats'), directionOf('stats-eagle')]).toEqual(['row', undefined]);
  await setFontScale(1.35);
  expect([directionOf('stats'), directionOf('stats-eagle')]).toEqual(['column', 'row']);
  for (const label of Object.values(CARD_STATS_TEXT.shown)) expect(screen.getByText(label)).toBeTruthy();
});
