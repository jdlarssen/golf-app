// #2928: den delte knappen (Type A). Låser at ingenting endres i ro, hvor
// trykk-stilen havner, at Android får ripplen i stedet, og at `feedback="none"`
// ikke viser noe. Trykket tilstand settes med `testOnly_pressed`.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { render, screen } from '@testing-library/react-native';
import { Platform, processColor, StyleSheet, Text, type ViewStyle } from 'react-native';
import { PALETTES } from '../theme';
import { PRESSED, Tap } from './Tap';

const colors = PALETTES.light;
const square = StyleSheet.create({ box: { width: 40, height: 44 } }).box;
const round = StyleSheet.create({ pill: { width: 40, height: 44, borderRadius: 22 } }).pill;
const list = [square, { backgroundColor: '#FFFFFF' }];
const fromState = ({ pressed }: { pressed: boolean }): ViewStyle => (pressed ? { width: 41 } : { width: 40 });

/** Alle fire sidene med samme bredde. */
const sides = (width: number): ViewStyle => ({
  borderTopWidth: width,
  borderRightWidth: width,
  borderBottomWidth: width,
  borderLeftWidth: width,
});

let platform: jest.ReplaceProperty<typeof Platform.OS> | undefined;
afterEach(() => platform?.restore());

const styleOf = () => screen.getByTestId('tap').props.style;
const hostProps = () => screen.getByTestId('tap').props;

async function tap(props: Partial<Parameters<typeof Tap>[0]>) {
  await render(
    <Tap testID="tap" onPress={() => {}} {...props}>
      <Text>Knapp</Text>
    </Tap>,
  );
}

describe('Tap i ro', () => {
  it.each([
    ['verdi', square],
    ['liste', list],
  ])('sender stilen videre uendret på iOS (%s)', async (_kind, style) => {
    await tap({ style });
    expect(styleOf()).toBe(style);
  });

  it('sender funksjonens svar videre uendret på iOS', async () => {
    await tap({ style: fromState });
    expect(styleOf()).toEqual({ width: 40 });
  });

  it('legger ingenting til på iOS, heller ikke med runde hjørner', async () => {
    await tap({ style: round });
    expect(styleOf()).toBe(round);
  });

  it.each([
    ['verdi', square],
    ['liste', list],
  ])('sender en firkantet stil videre uendret på Android (%s)', async (_kind, style) => {
    platform = jest.replaceProperty(Platform, 'OS', 'android');
    await tap({ style });
    expect(styleOf()).toBe(style);
  });

  it('sender funksjonens svar videre uendret på Android', async () => {
    platform = jest.replaceProperty(Platform, 'OS', 'android');
    await tap({ style: fromState });
    expect(styleOf()).toEqual({ width: 40 });
  });

  it('klipper bare runde hjørner, og bare på Android', async () => {
    platform = jest.replaceProperty(Platform, 'OS', 'android');
    await tap({ style: round });
    expect(styleOf()).toEqual([round, { overflow: 'hidden' }, sides(0)]);
  });

  it('lar en knapp som setter overflow selv, beholde den på Android', async () => {
    platform = jest.replaceProperty(Platform, 'OS', 'android');
    const own = [round, { overflow: 'visible' as const }];
    await tap({ style: own });
    expect(styleOf()).toBe(own);
  });
});

// Android glemmer aldri en kant som forsvinner fra stilen: bredden blir NaN, og
// klippingen skjuler alt inni knappen. Derfor står alle fire sidene alltid der.
describe('Tap med runde hjørner har en bredde på alle fire kantene på Android', () => {
  beforeEach(() => {
    platform = jest.replaceProperty(Platform, 'OS', 'android');
  });

  it.each<[string, ViewStyle, ViewStyle]>([
    ['ingen kant', {}, sides(0)],
    ['kant rundt', { borderWidth: 2 }, { borderWidth: 2, ...sides(2) }],
    ['bare bunnen', { borderBottomWidth: 1 }, { ...sides(0), borderBottomWidth: 1 }],
    [
      'ulik bredde på hver side',
      { borderTopWidth: 1, borderRightWidth: 2, borderBottomWidth: 3, borderLeftWidth: 4 },
      { borderTopWidth: 1, borderRightWidth: 2, borderBottomWidth: 3, borderLeftWidth: 4 },
    ],
    ['kant rundt, uten topp', { borderWidth: 2, borderTopWidth: 0 }, { borderWidth: 2, ...sides(2), borderTopWidth: 0 }],
  ])('%s', async (_name, border, expected) => {
    await tap({ style: [round, border] });
    expect(StyleSheet.flatten(styleOf())).toEqual({ ...round, ...expected, overflow: 'hidden' });
  });

  it('setter kanten til 0 når knappen mister den', async () => {
    const view = await render(<Tap testID="tap" style={[round, { borderWidth: 2 }]} />);
    await view.rerender(<Tap testID="tap" style={[round, null]} />);
    expect(StyleSheet.flatten(styleOf())).toMatchObject(sides(0));
  });

  it('setter bunnstreken til 0 når en rett rad med strek får runde hjørner', async () => {
    const view = await render(<Tap testID="tap" style={[square, { borderBottomWidth: 1 }]} />);
    await view.rerender(<Tap testID="tap" style={[square, { borderRadius: 12 }]} />);
    expect(StyleSheet.flatten(styleOf())).toMatchObject({ overflow: 'hidden', ...sides(0) });
  });
});

it('rører ikke kantene på iOS', async () => {
  const bordered = [round, { borderWidth: 2 }];
  const view = await render(<Tap testID="tap" style={bordered} />);
  expect(styleOf()).toBe(bordered);
  const plain = [round, null];
  await view.rerender(<Tap testID="tap" style={plain} />);
  expect(styleOf()).toBe(plain);
});

describe('Tap trykket inn', () => {
  it('legger trykk-stilen sist på iOS', async () => {
    await tap({ style: list, testOnly_pressed: true });
    expect(styleOf()).toEqual([list, { opacity: 0.6 }]);
    expect(PRESSED).toEqual({ opacity: 0.6 });
  });

  it('legger trykk-stilen sist etter funksjonens svar på iOS', async () => {
    await tap({ style: fromState, testOnly_pressed: true });
    expect(styleOf()).toEqual([{ width: 41 }, PRESSED]);
  });

  it('gir ingen ripple på iOS', async () => {
    await tap({ style: square, testOnly_pressed: true });
    expect(hostProps().nativeForegroundAndroid).toBeUndefined();
    expect(hostProps().nativeBackgroundAndroid).toBeUndefined();
  });

  it('bruker ripplen i forgrunnen på Android, uten iOS-stilen', async () => {
    platform = jest.replaceProperty(Platform, 'OS', 'android');
    await tap({ style: square, testOnly_pressed: true });
    expect(hostProps().nativeForegroundAndroid).toMatchObject({
      type: 'RippleAndroid',
      color: processColor(colors.pressRipple),
      borderless: false,
    });
    expect(styleOf()).toBe(square);
  });

  it('lar kallets egen ripple vinne på Android', async () => {
    platform = jest.replaceProperty(Platform, 'OS', 'android');
    await tap({ style: square, android_ripple: { color: '#FF0000', borderless: true } });
    expect(hostProps().nativeBackgroundAndroid).toMatchObject({
      color: processColor('#FF0000'),
      borderless: true,
    });
    expect(hostProps().nativeForegroundAndroid).toBeUndefined();
  });
});

describe('Tap med feedback="none"', () => {
  it('viser ingen trykk-stil på iOS', async () => {
    await tap({ style: square, feedback: 'none', testOnly_pressed: true });
    expect(styleOf()).toBe(square);
  });

  it('har ingen ripple og ingen klipp på Android', async () => {
    platform = jest.replaceProperty(Platform, 'OS', 'android');
    await tap({ style: round, feedback: 'none', testOnly_pressed: true });
    expect(hostProps().nativeForegroundAndroid).toBeUndefined();
    expect(hostProps().nativeBackgroundAndroid).toBeUndefined();
    expect(styleOf()).toBe(round);
  });
});

describe('Tap.tsx', () => {
  it('bruker ikke Animated', () => {
    const src = readFileSync(join(__dirname, 'Tap.tsx'), 'utf8');
    expect(src).not.toMatch(/import[^;]*\bAnimated\b[^;]*from/);
    expect(src).not.toMatch(/\bAnimated\./);
  });
});

// Alle kildefilene i appen (ikke tester), for reglene som gjelder hele appen.
function appSources(dir = join(__dirname, '..')): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return appSources(path);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : [];
  });
}

describe('knappene i appen (#2928)', () => {
  const sources = appSources().map((path) => ({
    file: relative(join(__dirname, '..'), path),
    src: readFileSync(path, 'utf8'),
  }));

  it('henter aldri Pressable fra react-native utenom Tap.tsx', () => {
    const importsPressable = sources
      .filter(({ file }) => file !== join('components', 'Tap.tsx'))
      .filter(({ src }) => /import\s*\{[^}]*\bPressable\b[^}]*\}\s*from\s*'react-native'/.test(src))
      .map(({ file }) => file);
    expect(importsPressable).toEqual([]);
  });

  it('gir hvert bakteppe bak et ark feedback="none"', () => {
    const backdrops = sources.flatMap(({ file, src }) =>
      // `=>` i en pil-funksjon avslutter ikke taggen.
      [...src.matchAll(/<Tap\b((?:=>|[^>])*)>/g)]
        .map((m) => m[1])
        .filter((props) => props.includes('StyleSheet.absoluteFill'))
        .map((props) => ({ file, none: props.includes('feedback="none"') })),
    );
    expect(backdrops.length).toBeGreaterThanOrEqual(12);
    expect(backdrops.filter((b) => !b.none)).toEqual([]);
  });

  // En tekst med `onPress` er en knapp uten trykk-tilstand og med en flate på
  // én tekstlinje. Den skal være en `Tap` rundt teksten.
  it('har ingen tekst med onPress', () => {
    const textPress = sources.flatMap(({ file, src }) =>
      [...src.matchAll(/<Text\b((?:=>|[^>])*)>/g)]
        .filter((m) => /\bonPress\b/.test(m[1]))
        .map(() => file),
    );
    expect(textPress).toEqual([]);
  });

  // En flate uten `onPress` (bare langt trykk) er skjult med vilje: den skal ikke
  // blinke og vise seg fram (innloggingens ordmerke).
  it('gir hver skjult flate uten onPress feedback="none"', () => {
    const hidden = sources.flatMap(({ file, src }) =>
      [...src.matchAll(/<Tap\b((?:=>|[^>])*)>/g)]
        .map((m) => m[1])
        .filter((props) => !props.includes('onPress') && !props.includes('{...'))
        .map((props) => ({ file, none: props.includes('feedback="none"') })),
    );
    expect(hidden.length).toBeGreaterThanOrEqual(1);
    expect(hidden.filter((h) => !h.none)).toEqual([]);
  });
});

