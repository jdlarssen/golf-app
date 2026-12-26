// #3209: med stor tekst tok merket og poengene plassen fra navnet i Byttelag.
import { render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { WithdrawnPlayers } from './WithdrawnPlayers';

/** React Natives jest-oppsett har `fontScale: 2`; vanlig tekst er 1. */
const row = async (fontScale: number, points?: string) => {
  Dimensions.set({ window: { ...Dimensions.get('window'), fontScale } });
  await render(<WithdrawnPlayers players={[{ userId: 'even', name: 'Even', points }]} />);
  return {
    direction: StyleSheet.flatten(screen.getByTestId('withdrawn-player-even').props.style).flexDirection,
    lines: screen.getByText('Even').props.numberOfLines,
  };
};

it.each([
  ['poeng og stor tekst: merket og tallet står under hele navnet', 2, '4,5', { direction: 'column', lines: undefined }],
  ['poeng og vanlig tekst: én rad', 1, '4,5', { direction: 'row', lines: 1 }],
  ['uten poeng er raden som før, også med stor tekst', 2, undefined, { direction: 'row', lines: 1 }],
])('%s', async (_name, fontScale, points, expected) => {
  expect(await row(fontScale, points)).toEqual(expected);
});
