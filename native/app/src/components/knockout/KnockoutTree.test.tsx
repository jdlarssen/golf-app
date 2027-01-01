// #3199: treet på siden for hele sluttspillet (Type C). Matchene og navnene er låst
// i `lib/knockout/treeText.test.ts`, og målene i `treeLayout.test.ts`. Her låses
// det tegningen svarer for: hva som kan trykkes, stoppene og det som følger fingeren
// fra JavaScript. Kortene ellers flyttes av den native tråden og prøves i appen.
import { Dimensions, Platform, ScrollView, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { drawnKnockout } from '../../../../../lib/knockout/testing/drawnKnockout';
import { knockoutTree } from '../../../../../lib/knockout/treeText';
import type { KnockoutView } from '../../../../../lib/knockout/view';
import { miniCupT } from '../../lib/miniCupCopy';
import { KnockoutTree } from './KnockoutTree';

const onOpen = jest.fn();
const onDecide = jest.fn();
const show = (view: KnockoutView, canManage = false) => {
  const opts = { t: miniCupT, nameOf: (id: string) => id, viewerId: null, canManage, when: () => null };
  return render(<KnockoutTree columns={knockoutTree(view, opts)!.columns} available={491} onOpen={onOpen} onDecide={onDecide} />);
};
const card = (key: string) => screen.getByTestId(`knockout-tree-${key}`);

const before = Dimensions.get('window');
const size = (over: Partial<typeof before>) => Dimensions.set({ window: { ...before, width: 390, height: 844, fontScale: 1, ...over } });
beforeEach(() => {
  jest.clearAllMocks();
  size({});
});
afterEach(() => act(async () => Dimensions.set({ window: before })));

it('en kolonne per trinn, og vinneren øverst med resultatet', async () => {
  await show(drawnKnockout());
  expect(screen.getAllByRole('header').map((h) => h.props.children)).toEqual(['Kvartfinaler', 'Semifinaler', 'Finale']);
  expect(card('r1-2-sf1')).toHaveTextContent('EvaHanne2&1');
  expect(screen.getByLabelText('Kvartfinale: Eva mot Hanne, Eva vant, 2&1, Hull 1–9, ball B')).toBeTruthy();
});

it('et kort med hull åpner arket, og et kort uten åpner ingenting', async () => {
  await show(drawnKnockout({ b: { through: 5 } }));
  await fireEvent.press(card('r1-2-sf1'));
  expect(onOpen).toHaveBeenCalledWith({ gameId: 'r1-2', matchId: 'sf1' });
  expect(card('r1-2-sf1').props.accessibilityRole).toBe('button');
  expect(card('r1-2-final').props.accessibilityRole).toBeUndefined();
});

it('uten et ark åpner kortet valget for arrangøren', async () => {
  const view = drawnKnockout({ b: { through: 5 } });
  for (const match of view.balls.flatMap((ball) => ball.matches)) {
    delete match.holes;
    delete match.decidedOn;
  }
  await show(view, true);
  await fireEvent.press(card('r1-2-sf1'));
  expect(onOpen).not.toHaveBeenCalled();
  expect(onDecide).toHaveBeenCalledWith(expect.objectContaining({ gameId: 'r1-2', matchId: 'sf1' }));
});

const scrollTo = (x: number) =>
  fireEvent.scroll(screen.getByTestId('knockout-tree'), {
    nativeEvent: { contentOffset: { x, y: 0 }, contentSize: { width: 758, height: 316 }, layoutMeasurement: { width: 390, height: 316 } },
  });

describe('treet hviler alltid ved en kolonne', () => {
  // Skjermen til iPhone er 390 bred, så stoppene er 0, 254 og 368.
  const scrolled = jest.spyOn(ScrollView.prototype as never as { scrollTo: (to: { x: number }) => void }, 'scrollTo');
  const letGo = (from: number, velocity: number, target: number) =>
    fireEvent(screen.getByTestId('knockout-tree'), 'scrollEndDrag', {
      nativeEvent: { contentOffset: { x: from, y: 0 }, velocity: { x: velocity, y: 0 }, targetContentOffset: { x: target, y: 0 } },
    });

  it('iPhone vil lenger enn til neste kolonne: treet sendes dit i stedet', async () => {
    await show(drawnKnockout());
    await letGo(120, 3, 368);
    expect(scrolled).toHaveBeenLastCalledWith({ x: 254, animated: true });
    await letGo(340, -3, 0);
    expect(scrolled).toHaveBeenLastCalledWith({ x: 254, animated: true });
    expect(scrolled).toHaveBeenCalledTimes(2);
  });

  it('er det riktig alt, får treet gli i fred', async () => {
    await show(drawnKnockout());
    await letGo(120, 3, 254);
    await letGo(100, 0, 0);
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('Android stopper selv ved det neste', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    await show(drawnKnockout());
    expect(screen.getByTestId('knockout-tree').props).toMatchObject({ snapToOffsets: [0, 254, 368], disableIntervalMomentum: true });
    expect(screen.getByTestId('knockout-tree').props.onScrollEndDrag).toBeUndefined();
    platform.restore();
  });

  it('et trykk som stanser treet på veien, lar det ikke stå mellom to kolonner', async () => {
    await show(drawnKnockout());
    const tree = screen.getByTestId('knockout-tree');
    await fireEvent(tree, 'touchStart', { nativeEvent: { pageX: 0 } });
    await scrollTo(226);
    await fireEvent(tree, 'touchEnd');
    expect(scrolled).toHaveBeenLastCalledWith({ x: 254, animated: true });
    await scrollTo(254);
    await fireEvent(tree, 'touchEnd');
    expect(scrolled).toHaveBeenCalledTimes(1);
  });

  it('når treet står stille, vet appen hvor kortene er, så et trykk treffer', async () => {
    await show(drawnKnockout());
    const translateY = () => {
      const place = card('r1-1-final').parent!.parent!;
      return StyleSheet.flatten(place.props.style).transform.find((t: object) => 'translateY' in t).translateY;
    };
    const before = translateY();
    await fireEvent(screen.getByTestId('knockout-tree'), 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 254, y: 0 } } });
    // Semifinalene står tettere ved det andre stoppet, så den øverste er lenger ned.
    expect(translateY()).toBeGreaterThan(before + 30);
  });

  it('et raskt sveip som starter på et kort, åpner det ikke', async () => {
    await show(drawnKnockout());
    const press = async (from: number, to?: number) => {
      await fireEvent(screen.getByTestId('knockout-tree'), 'touchStart', { nativeEvent: { pageX: from } });
      await fireEvent.press(card('r1-2-sf1'), { nativeEvent: { pageX: to } });
    };
    await press(180, 120);
    expect(onOpen).not.toHaveBeenCalled();
    await press(180, 184);
    expect(onOpen).toHaveBeenCalledTimes(1);
    // Skjermleseren trykker uten en finger.
    await press(180);
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it('når fingeren slipper etter et drag, bestemmer farten, ikke hvor treet er', async () => {
    await show(drawnKnockout());
    const tree = screen.getByTestId('knockout-tree');
    await fireEvent(tree, 'touchStart', { nativeEvent: { pageX: 0 } });
    await fireEvent(tree, 'scrollBeginDrag');
    await scrollTo(60);
    await fireEvent(tree, 'touchEnd');
    expect(scrolled).not.toHaveBeenCalled();
  });
});

it('målene endres: treet tegnes på nytt, så linjene følger kortene', async () => {
  const opts = { t: miniCupT, nameOf: (id: string) => id, viewerId: null, canManage: false, when: () => null };
  const { columns } = knockoutTree(drawnKnockout(), opts)!;
  const tree = (available: number) => <KnockoutTree columns={columns} available={available} onOpen={onOpen} onDecide={onDecide} />;
  const { rerender } = await render(tree(491));
  const field = () => screen.getByTestId('knockout-tree-field');
  const first = field();
  await rerender(tree(491));
  expect(field()).toBe(first);
  await rerender(tree(240));
  expect(field()).not.toBe(first);
});

it('teksten om hvem det kan bli, står på 13 når den er lang, og krymper aldri videre', async () => {
  const opts = { t: miniCupT, nameOf: (id: string) => id, viewerId: null, canManage: false, when: () => null };
  const { columns } = knockoutTree(drawnKnockout(), opts)!;
  const side = (name: string, isPlayer: boolean) => ({ name, won: false, isPlayer });
  const names = ['vinneren av ball C eller D', 'Anna eller vinneren av ball B', 'Christoffer-Alexander Johansen'];
  columns[2].matches[0].sides = [side(names[0], false), side(names[1], false)];
  columns[1].matches[0].sides![0] = side(names[2], true);
  await render(<KnockoutTree columns={columns} available={491} onOpen={onOpen} onDecide={onDecide} />);
  const shown = names.map((name) => screen.getByText(name).props);
  expect(shown.map(({ style }) => StyleSheet.flatten(style).fontSize)).toEqual([15, 13, 15]);
  for (const props of shown) expect([props.numberOfLines, props.adjustsFontSizeToFit]).toEqual([1, undefined]);
});

it('kortene i en kolonne ligger sammen, så skjermleseren leser kolonne for kolonne', async () => {
  await show(drawnKnockout());
  const field = screen.getByTestId('knockout-tree-field');
  const columns = field.children.map((child) => within(child as never).queryAllByLabelText(/finale: /i).length).filter(Boolean);
  expect(columns).toEqual([4, 2, 1]);
});

it('er så høyt som den første kolonnen trenger', async () => {
  await show(drawnKnockout());
  expect(StyleSheet.flatten(screen.getByTestId('knockout-tree-field').props.style).height).toBe(294);
});

it('ved finalen er semifinalene så smale som plassen ved siden av, og toningen til høyre er borte', async () => {
  await show(drawnKnockout());
  const tree = screen.getByTestId('knockout-tree');
  const contentSize = { width: 758, height: 316 };
  const layoutMeasurement = { width: 390, height: 316 };
  await fireEvent(tree, 'layout', { nativeEvent: { layout: layoutMeasurement } });
  await fireEvent(tree, 'contentSizeChange', contentSize.width, contentSize.height);
  const at = async (x: number) => {
    await fireEvent.scroll(tree, { nativeEvent: { contentOffset: { x, y: 0 }, contentSize, layoutMeasurement } });
    const fade = (side: string) => {
      const edge = screen.queryByTestId(`edge-fade-${side}`, { includeHiddenElements: true });
      if (!edge) return null;
      // Tegningen er like bred hele tiden. Med ny bredde ble den stående slik den først ble tegnet.
      const { width, transform } = StyleSheet.flatten(edge.props.style);
      expect(width).toBe(24);
      return width * transform[0].scaleX;
    };
    return [StyleSheet.flatten(card('r1-1-final').parent!.props.style).width, fade('left'), fade('right')];
  };
  expect(await at(0)).toEqual([218, null, 24]);
  expect(await at(254)).toEqual([218, 12, 24]);
  expect(await at(338)).toEqual([expect.closeTo(134, 0), 12, 12]);
  expect(await at(368)).toEqual([104, 12, null]);
  // Tilbake fra finalen er de som før.
  expect(await at(254)).toEqual([218, 12, 24]);
  expect(await at(0)).toEqual([218, null, 24]);
});

it('i det smale kortet viker resultatet, så navnene får plassen', async () => {
  await show(drawnKnockout());
  const room = () => {
    const { maxWidth, opacity } = StyleSheet.flatten(within(card('r1-2-final')).getByTestId('knockout-tree-result').props.style);
    return [maxWidth, opacity];
  };
  const wide = room();
  expect(wide).toEqual([expect.any(Number), 1]);
  await scrollTo(254);
  expect(room()).toEqual(wide);
  await scrollTo(368);
  expect(room()).toEqual([0, 0]);
});

it('stor skrift gir høyere kort, så begge navnene får plass', async () => {
  size({ fontScale: 2 });
  await show(drawnKnockout());
  const { height } = StyleSheet.flatten(card('r1-1-sf1').props.style);
  expect(height).toBeGreaterThanOrEqual(84);
  // To linjer på 40, lufta mellom dem og kanten på 1 oppe og nede.
  const { gap } = StyleSheet.flatten(within(card('r1-1-sf1')).getByTestId('knockout-tree-names').props.style);
  expect(80 + gap + 2).toBeLessThanOrEqual(height);
});

describe('resultatet og navnene', () => {
  // Navnet kuttes når resultatet står ved siden av med stor skrift. Da går det under, som i resten av appen.
  const names = () => within(card('r1-2-sf1')).getByTestId('knockout-tree-names');
  const result = () => within(card('r1-2-sf1')).getByTestId('knockout-tree-result');
  const isUnder = () => StyleSheet.flatten(result().parent!.props.style).flexDirection !== 'row' && result().parent === names().parent;
  const heightOf = (key: string) => StyleSheet.flatten(card(key).props.style).height;

  it.each([0.82, 1, 1.118, 1.19])('skrift %s: ved siden av, og kortet er som før', async (fontScale) => {
    size({ fontScale });
    await show(drawnKnockout());
    expect(isUnder()).toBe(false);
    expect(heightOf('r1-2-sf1')).toBe(64);
  });

  it.each([1.235, 1.353, 1.786, 2, 3.1])('skrift %s: under navnene, og alle kortene får plass til tre linjer', async (fontScale) => {
    size({ fontScale, width: 320 });
    await show(drawnKnockout());
    expect(isUnder()).toBe(true);
    const lines = 3 * 20 * Math.min(fontScale, 2);
    for (const key of ['r1-1-sf1', 'r1-2-sf1', 'r1-1-final']) expect(heightOf(key)).toBeGreaterThanOrEqual(lines + 2);
  });

  it('uten et eneste resultat trengs ikke den tredje linja', async () => {
    size({ fontScale: 2 });
    const opts = { t: miniCupT, nameOf: (id: string) => id, viewerId: null, canManage: false, when: () => null };
    const columns = knockoutTree(drawnKnockout(), opts)!.columns.map((column) => ({
      ...column,
      matches: column.matches.map((match) => ({ ...match, result: null })),
    }));
    await render(<KnockoutTree columns={columns} available={491} onOpen={onOpen} onDecide={onDecide} />);
    expect(heightOf('r1-2-sf1')).toBeLessThan(120);
  });
});
