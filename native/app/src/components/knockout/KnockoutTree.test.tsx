// #3199: treet på siden for hele sluttspillet (Type C). Matchene og navnene er låst
// i `lib/knockout/treeText.test.ts`, og målene i `treeLayout.test.ts`. Her låses
// det tegningen svarer for: hva som kan trykkes, stoppene og det som følger fingeren
// fra JavaScript. Kortene ellers flyttes av den native tråden og prøves i appen.
import { Dimensions, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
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
  expect(screen.getByLabelText('Kvartfinale: Eva mot Hanne, Eva vant, 2&1, Hull 1–9')).toBeTruthy();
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

it('stopper ved hver kolonne, og er så høyt som den første trenger', async () => {
  await show(drawnKnockout());
  expect(screen.getByTestId('knockout-tree').props).toMatchObject({ snapToOffsets: [0, 254, 368], disableIntervalMomentum: true });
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
      return edge && StyleSheet.flatten(edge.props.style).width;
    };
    return [StyleSheet.flatten(card('r1-1-final').parent!.props.style).width, fade('left'), fade('right')];
  };
  expect(await at(0)).toEqual([218, null, 24]);
  expect(await at(254)).toEqual([218, 12, 24]);
  expect(await at(338)).toEqual([expect.closeTo(134, 0), 12, 12]);
  expect(await at(368)).toEqual([104, 12, null]);
});

it('stor skrift gir høyere kort, så begge navnene får plass', async () => {
  size({ fontScale: 2 });
  await show(drawnKnockout());
  expect(StyleSheet.flatten(card('r1-1-sf1').props.style).height).toBeGreaterThanOrEqual(84);
});
