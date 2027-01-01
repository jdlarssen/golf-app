// #3209: med stor tekst tok merket og poengene plassen fra navnet i Byttelag.
import { render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { WithdrawnPlayers } from './WithdrawnPlayers';

/** React Natives jest-oppsett har `fontScale: 2`; vanlig tekst er 1. */
const row = async (fontScale: number, points?: string) => {
  Dimensions.set({ window: { ...Dimensions.get('window'), fontScale } });
  await render(<WithdrawnPlayers players={[{ userId: 'even', name: 'Even', points }]} />);
  return {
    wraps: StyleSheet.flatten(screen.getByTestId('withdrawn-player-even').props.style).flexWrap === 'wrap',
    nameWidth: StyleSheet.flatten(screen.getByText('Even').props.style).flexBasis,
    lines: screen.getByText('Even').props.numberOfLines,
  };
};

const ONE_ROW = { wraps: false, nameWidth: undefined, lines: 1 };
const NAME_FIRST = { wraps: true, nameWidth: '70%', lines: undefined };

it.each([
  ['poeng og stor tekst: hele navnet først, og merket og tallet går ned sammen', 2, '4,5', NAME_FIRST],
  ['poeng og vanlig tekst: én rad', 1, '4,5', ONE_ROW],
  ['uten poeng og stor tekst: samme regel', 2, undefined, NAME_FIRST],
])('%s', async (_name, fontScale, points, expected) => {
  expect(await row(fontScale, points)).toEqual(expected);
});
