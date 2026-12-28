// #2930 (Type C): en rad som ruller sidelengs viser en myk kant bare der det er
// mer å se. Målingene (bredde, innhold, posisjon) kommer fra RN sine hendelser;
// her er det formen: hvilke kanter som står, fargen fra flaten bak, at de
// verken tar trykk eller leses opp, og at to rader ikke deler gradient.
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { Pressable, StyleSheet, Text, View, processColor } from 'react-native';
import { SUNLIGHT_THEME, ThemeScope, themeFor, type Theme } from '../theme';
import { EdgeFadeScrollView } from './EdgeFadeScrollView';

const ROW_WIDTH = 300;

async function measure(testID: string, content: number, offset = 0) {
  const row = screen.getByTestId(testID);
  await fireEvent(row, 'layout', { nativeEvent: { layout: { width: ROW_WIDTH, height: 44 } } });
  await fireEvent(row, 'contentSizeChange', content, 44);
  await fireEvent.scroll(row, {
    nativeEvent: {
      contentOffset: { x: offset, y: 0 },
      contentSize: { width: content, height: 44 },
      layoutMeasurement: { width: ROW_WIDTH, height: 44 },
    },
  });
}

// Gradienten som RN-svg gir videre til native: [offset, farge, offset, farge],
// med fargen som fortegnet ARGB-tall.
type Gradient = { name: string; gradient: number[] };
function gradients(): Gradient[] {
  const out: Gradient[] = [];
  const walk = (node: unknown) => {
    if (node == null || typeof node !== 'object') return;
    const n = node as { type?: string; props?: Gradient; children?: unknown[] };
    if (n.type === 'RNSVGLinearGradient' && n.props) out.push(n.props);
    n.children?.forEach(walk);
  };
  const tree = screen.toJSON();
  (Array.isArray(tree) ? tree : [tree]).forEach(walk);
  return out;
}
const rgb = (argb: number) => argb & 0xffffff;
const rgbOf = (hex: string) => rgb(processColor(hex) as number);

const fades = () => ({
  left: screen.queryByTestId('edge-fade-left', { hidden: true }),
  right: screen.queryByTestId('edge-fade-right', { hidden: true }),
});

function row(props: Partial<React.ComponentProps<typeof EdgeFadeScrollView>> = {}, testID = 'row') {
  return (
    <EdgeFadeScrollView testID={testID} {...props}>
      <Text>innhold</Text>
    </EdgeFadeScrollView>
  );
}

describe('EdgeFadeScrollView', () => {
  it('innhold som får plass: ingen toning', async () => {
    await render(row());
    await measure('row', 280);
    expect(fades()).toEqual({ left: null, right: null });
    await measure('row', ROW_WIDTH);
    expect(fades()).toEqual({ left: null, right: null });
  });

  it('uten egne bredder står begge toningene på 24, uten skalering', async () => {
    await render(row());
    await measure('row', 600, 120);
    for (const fade of [fades().left!, fades().right!]) {
      const { width, transform } = StyleSheet.flatten(fade.props.style);
      expect([width, transform]).toEqual([24, undefined]);
    }
  });

  it('med egne bredder presses tegningen mot kanten den står ved, og er selv like bred', async () => {
    await render(row({ fadeWidth: () => ({ left: 12, right: 6 }) }));
    await measure('row', 600, 120);
    expect(StyleSheet.flatten(fades().left!.props.style)).toMatchObject({ width: 24, transform: [{ scaleX: 0.5 }], transformOrigin: 'left' });
    expect(StyleSheet.flatten(fades().right!.props.style)).toMatchObject({ width: 24, transform: [{ scaleX: 0.25 }], transformOrigin: 'right' });
  });

  it('bredere innhold: høyre kant ved start, begge i midten, venstre ved enden', async () => {
    await render(row());
    await measure('row', 600, 0);
    expect(fades().left).toBeNull();
    expect(fades().right).toBeTruthy();

    await measure('row', 600, 120);
    expect(fades().left).toBeTruthy();
    expect(fades().right).toBeTruthy();

    await measure('row', 600, 300);
    expect(fades().left).toBeTruthy();
    expect(fades().right).toBeNull();
  });

  it('toningen tar ikke trykk og leses ikke opp, og et trykk treffer det under', async () => {
    const onPress = jest.fn();
    await render(
      <EdgeFadeScrollView testID="row">
        <Pressable onPress={onPress} testID="card">
          <Text>kort</Text>
        </Pressable>
      </EdgeFadeScrollView>,
    );
    await measure('row', 600, 0);
    const right = fades().right!;
    expect(right.props.pointerEvents).toBe('none');
    expect(right.props.accessibilityElementsHidden).toBe(true);
    expect(right.props.importantForAccessibility).toBe('no-hide-descendants');
    await fireEvent.press(screen.getByTestId('card'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  describe('fargen kommer fra flaten bak', () => {
    const themes: [string, Theme][] = [
      ['lys', themeFor('light')],
      ['natt', themeFor('dark')],
      ['sollys', SUNLIGHT_THEME],
    ];

    it.each(themes)('%s: colors.bg som standard, fadeColor når den er sendt', async (_name, theme) => {
      const { rerender } = await render(<ThemeScope theme={theme}>{row()}</ThemeScope>);
      await measure('row', 600, 120);
      // Én gradient per kant, og begge ender har flatens farge (bare dekningen
      // går fra 0 til 1).
      const colors = () => gradients().flatMap((g) => [rgb(g.gradient[1]!), rgb(g.gradient[3]!)]);
      expect(gradients()).toHaveLength(2);
      expect(colors()).toEqual(Array(4).fill(rgbOf(theme.colors.bg)));

      await rerender(<ThemeScope theme={theme}>{row({ fadeColor: theme.colors.surface })}</ThemeScope>);
      await measure('row', 600, 120);
      expect(colors()).toEqual(Array(4).fill(rgbOf(theme.colors.surface)));
    });
  });

  it('fadeBand: båndet har sin egen farge i begge kanter, og grunnfargen dekker bare resten', async () => {
    const base = '#FFFFFF';
    const band = { top: 79, height: 46, color: '#E8EFE8', radius: 11 };
    await render(row({ fadeColor: base, fadeBand: band }));
    await measure('row', 600, 120);
    // Per kant: grunnfargen og båndet.
    expect(gradients().map((g) => rgb(g.gradient[1]!))).toEqual([base, band.color, base, band.color].map(rgbOf));
    for (const side of ['left', 'right'] as const) {
      const fade = within(fades()[side]!);
      const box = (part: string) => fade.getByTestId(`edge-fade-${side}-${part}`, { includeHiddenElements: true }).props;
      expect(box('above')).toMatchObject({ height: 79 });
      expect(box('below')).toMatchObject({ y: 125 });
      // Bare hjørnene mot høyre kant er runde.
      expect(box('band').d).toBe(
        side === 'left' ? 'M0 79H24V125H0Z' : 'M0 79H13A11 11 0 0 1 24 90V114A11 11 0 0 1 13 125H0Z',
      );
    }
  });

  it('to rader på samme skjerm har ulik gradient-id', async () => {
    await render(
      <View>
        {row({}, 'a')}
        {row({}, 'b')}
      </View>,
    );
    await measure('a', 600, 0);
    await measure('b', 600, 0);
    const ids = gradients().map((g) => g.name);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it('style går til den ytre viewen, testID og kallerens hendelser til ScrollView', async () => {
    const onScroll = jest.fn();
    const onLayout = jest.fn();
    await render(
      <View testID="parent">
        {row({ style: { flexGrow: 0 }, onScroll, onLayout })}
      </View>,
    );
    await measure('row', 600, 50);
    expect(onScroll).toHaveBeenCalled();
    expect(onLayout).toHaveBeenCalled();
    const outer = screen.getByTestId('row').parent;
    expect(JSON.stringify(outer?.props.style ?? null)).toContain('"flexGrow":0');
  });
});
