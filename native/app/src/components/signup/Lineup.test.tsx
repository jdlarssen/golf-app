// #3044: fire navn i bredden ble «A…» med den største skriften.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, render, screen } from '@testing-library/react-native';
import { Dimensions, Text } from 'react-native';
import { Lineup } from './TeamParts';

jest.mock('../../supabase', () => require('../../test/supabaseMock'));

const before = Dimensions.get('window');
afterEach(() => act(async () => Dimensions.set({ window: before })));

const lineup = (count: number) => (
  <Lineup testID="lineup">
    {Array.from({ length: count }, (_, i) => (
      <Text key={i}>Spiller {i + 1}</Text>
    ))}
  </Lineup>
);

it('fire plasser i bredden med vanlig skrift, to og to med stor', async () => {
  Dimensions.set({ window: { ...before, fontScale: 1 } });
  await render(lineup(3));
  expect(screen.getByTestId('lineup')).not.toHaveStyle({ flexWrap: 'wrap' });
  expect(screen.getByTestId('lineup').children).toHaveLength(4);
  await act(async () => Dimensions.set({ window: { ...before, fontScale: 1.35 } }));
  expect(screen.getByTestId('lineup')).toHaveStyle({ flexWrap: 'wrap' });
  expect(screen.getByTestId('lineup').children).toHaveLength(4);
  await screen.rerender(lineup(2));
  expect(screen.getByTestId('lineup').children).toHaveLength(2);
});
