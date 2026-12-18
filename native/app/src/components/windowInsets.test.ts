// #3101: hvert ark i navigatoren leser vinduets luft, ikke skjermens (Type A over
// kildefilene). Mens bunnmenyen står, gir `useSafeAreaInsets()` 0 nederst for alt i
// stakken, også inne i en `Modal`. Et nytt ark som glemmer det, legger knappene sine
// over hjemindikatoren; da blir denne rød. At hooken faktisk gir vinduets mål under
// menyen, står i `BottomNav.navigator.test.tsx`.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(__dirname, '..');

/** Arket for «ny versjon» står utenfor navigatoren (`App.tsx`), og menyen når det ikke. */
const OUTSIDE_NAVIGATOR = ['components/newVersion/NewVersionSheet.tsx'];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === 'test' ? [] : sourceFiles(full);
    return /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [full] : [];
  });
}

it('hvert ark (Modal) i navigatoren leser useWindowInsets eller useSheetBottomInsetUnlessKeyboard', () => {
  const sheets = sourceFiles(SRC)
    .filter((file) => readFileSync(file, 'utf8').includes('<Modal'))
    .map((file) => relative(SRC, file))
    .filter((file) => !OUTSIDE_NAVIGATOR.includes(file));
  expect(sheets.length).toBeGreaterThanOrEqual(11);
  const missing = sheets.filter((file) => {
    const text = readFileSync(join(SRC, file), 'utf8');
    return !/useWindowInsets\(|useSheetBottomInsetUnlessKeyboard\(/.test(text);
  });
  expect(missing).toEqual([]);
});
