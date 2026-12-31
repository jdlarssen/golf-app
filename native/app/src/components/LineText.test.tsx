// #3044: navn og titler på én linje ble «D…» med den største skriften.
import { act, render, screen } from '@testing-library/react-native';
import { Dimensions, Text, View } from 'react-native';
import { LineText, RowEnd, useWrappingRow } from './LineText';

const before = Dimensions.get('window');
const setFontScale = (fontScale: number) => act(async () => Dimensions.set({ window: { ...before, fontScale } }));
afterEach(() => act(async () => Dimensions.set({ window: before })));

function Row() {
  const wrap = useWrappingRow();
  return (
    <View testID="row" style={[{ flexDirection: 'row' }, wrap.row]}>
      <LineText testID="name" style={[{ flex: 1 }, wrap.text]}>
        Alexandra Testperson
      </LineText>
      <Text>Se over</Text>
    </View>
  );
}

it('én linje ved siden av knappen med vanlig skrift, flere linjer og knappen under med stor', async () => {
  await setFontScale(1);
  await render(<Row />);
  expect(screen.getByTestId('name').props.numberOfLines).toBe(1);
  expect(screen.getByTestId('row')).not.toHaveStyle({ flexWrap: 'wrap' });
  await setFontScale(1.35);
  expect(screen.getByTestId('name').props.numberOfLines).toBeUndefined();
  expect(screen.getByTestId('row')).toHaveStyle({ flexWrap: 'wrap' });
  // Kan teksten krympe, ser Yoga bort fra de 70 prosentene (`LineText.tsx`), og knappen blir på linja.
  expect(screen.getByTestId('name')).toHaveStyle({ flexGrow: 1, flexShrink: 0, flexBasis: '70%' });
});

// «−» og «+» på lagmatchene havnet på hver sin linje fra skrift 1,235.
it('det som står til høyre, ligger i én gruppe og flytter seg samlet', async () => {
  await render(
    <RowEnd gap={8}>
      <Text testID="minus">−</Text>
      <Text testID="plus">+</Text>
    </RowEnd>,
  );
  const end = screen.getByTestId('minus').parent;
  expect(screen.getByTestId('plus').parent).toBe(end);
  expect(end).toHaveStyle({ flexDirection: 'row', gap: 8 });
  expect(end).not.toHaveStyle({ flexWrap: 'wrap' });
});
