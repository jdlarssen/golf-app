// native/app/src/components/create/primitives.test.tsx
// Type C (#3044): med stor skrift står valgkortene ett per linje, så titlene og
// linja under ikke deles midt i et ord. Vanlig skrift har kolonnene fra tegningen.
import { render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { TITLE_TEXT_CAP } from '../../theme';
import { ChoiceCards } from './primitives';

const WINDOW = Dimensions.get('window');
afterEach(() => Dimensions.set({ window: WINDOW }));

it.each([
  ['vanlig', 1, 3, `${100 / 3}%`],
  ['1,2', 1.2, 2, '50%'],
  ['stor', 1.3, 2, '100%'],
  ['største', 3.1, 3, '100%'],
] as const)('med %s skrift', async (_name, fontScale, columns, width) => {
  Dimensions.set({ window: { ...WINDOW, fontScale } });
  await render(
    <ChoiceCards
      columns={columns}
      minHeight={64}
      value={2}
      onChange={jest.fn()}
      options={[
        { value: 2, title: 'Par', hint: '2 spillere', testID: 'two' },
        { value: 3, title: 'Tremannslag', reason: 'trenger 6', testID: 'three' },
      ]}
    />,
  );
  for (const id of ['two', 'three']) {
    expect(StyleSheet.flatten(screen.getByTestId(id).parent!.props.style).width).toBe(width);
  }
  // Tittelen beholder størrelsen du har valgt: den går over flere linjer i stedet for å krympe.
  const title = screen.getByText('Tremannslag').props;
  expect([title.numberOfLines, title.adjustsFontSizeToFit]).toEqual(width === '100%' ? [undefined, false] : [1, true]);
  expect(title.maxFontSizeMultiplier).toBe(TITLE_TEXT_CAP);
});
