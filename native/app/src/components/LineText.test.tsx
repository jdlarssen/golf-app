// #3044: navn og titler på én linje ble «D…» med den største skriften.
import { act, render, screen } from '@testing-library/react-native';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { Dimensions, Text, View } from 'react-native';
import { LineText, useWrappingRow } from './LineText';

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
  expect(screen.getByTestId('name')).toHaveStyle({ flexBasis: '70%' });
});

// Et navn i en rad skal bruke `LineText`. En `Text` på én linje må ha et tak på skriften,
// krympe til den får plass, eller stå på lista over titler øverst på siden.
// Kalenderen tegnes ikke med stor skrift (da er rundene en liste).
const TITLES = ['components/KickerHeader.tsx', 'components/BottomNav.tsx', 'screens/Home.tsx', 'components/cup/round/RoundCalendar.tsx'];

it('ingen tekst uten tak er låst til én linje', () => {
  const root = join(__dirname, '..');
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return files(path);
      return /\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name) ? [path] : [];
    });
  const found = files(root).flatMap((path) => {
    const where = relative(root, path);
    if (TITLES.includes(where)) return [];
    return [...readFileSync(path, 'utf8').matchAll(/<Text\b(?:(?!<Text\b|<\/Text>|=>)[\s\S])*?numberOfLines=\{1\}(?:(?!<Text\b|<\/Text>)[\s\S])*<\/Text>/g)]
      .filter(([text]) => !/maxFontSizeMultiplier=|allowFontScaling=\{false\}|adjustsFontSizeToFit/.test(text))
      .map(([text]) => `${where}: ${text.replace(/\s+/g, ' ').slice(0, 90)}`);
  });
  expect(found).toEqual([]);
});
