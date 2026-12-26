// Type C: med stor tekst står valgene under hverandre (#3198), ellers på én rad.
import { render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { SegmentedControl } from './SegmentedControl';

const WINDOW = Dimensions.get('window');
afterEach(() => Dimensions.set({ window: WINDOW }));

it.each([
  ['vanlig tekst', 1, 'row', 1],
  ['1,2 er fortsatt én rad', 1.2, 'row', 1],
  ['stor tekst', 1.35, undefined, undefined],
])('%s', async (_name, fontScale, direction, flex) => {
  Dimensions.set({ window: { ...WINDOW, fontScale } });
  await render(
    <SegmentedControl
      testID="holes"
      value="a"
      onChange={jest.fn()}
      options={[
        { value: 'a', label: 'Første ni', testID: 'a' },
        { value: 'b', label: 'Siste ni', testID: 'b' },
      ]}
    />,
  );
  expect(StyleSheet.flatten(screen.getByTestId('holes').props.style).flexDirection).toBe(direction);
  expect(StyleSheet.flatten(screen.getByTestId('a').props.style).flex).toBe(flex);
});
