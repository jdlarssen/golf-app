// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { stopAfter, treeLayout, treeRoom, type TreeLayout } from './treeLayout';

const EIGHT = [4, 2, 1];
const SIXTEEN = [8, 4, 2, 1];
const TEXT = 40;
const layout = (counts: number[], viewWidth: number, available: number, textHeight = TEXT) =>
  treeLayout({ counts, viewWidth, available, textHeight });

/** Top and bottom of the cards in a column when the tree rests at a stop. */
const cardsAt = ({ cardHeight, columns }: TreeLayout, column: number, stop: number) =>
  columns[column].cards.map((card) => {
    const half = (cardHeight * columns[column].scale[stop]) / 2;
    return [card.y[stop] - half, card.y[stop] + half];
  });

// The numbers are what the approved sketch gives for the same width and height.
describe('the measures of the sketch', () => {
  it('sixteen on a phone 390 wide: the cards, the stops and the height', () => {
    const tree = layout(SIXTEEN, 390, 491);
    expect(tree).toMatchObject({ cardHeight: 55, stops: [0, 254, 508, 622], width: 1012 });
    expect(tree.columns.map((column) => column.right)).toEqual([234, 488, 742, 996]);
    // A column that has slid out is halved, and the semifinals shrink to what is left beside the final.
    expect(tree.columns.map((column) => column.scale)).toEqual([[1, 0.5, 0.25, 0.25], [1, 1, 0.5, 0.5], [1, 1, 1, 1], [1, 1, 1, 1]]);
    expect(tree.columns[2].width).toEqual([218, 218, 218, 104]);
  });

  it('eight: the same measures with one column less', () => {
    const tree = layout(EIGHT, 390, 491);
    expect(tree).toMatchObject({ cardHeight: 64, stops: [0, 254, 368], height: 4 * 76 - 12 + 2, width: 758 });
    expect(tree.columns[1].width).toEqual([218, 218, 104]);
  });

  it('a column is pressed together when it comes to the left edge', () => {
    const { columns, cardHeight } = layout(EIGHT, 390, 491);
    const between = (stop: number) => columns[1].cards[1].y[stop] - columns[1].cards[0].y[stop];
    expect([between(0), between(1), between(2)]).toEqual([2 * 76, cardHeight + 12, cardHeight + 12]);
  });
});

describe('every match is seen without dragging down', () => {
  const phones = [
    // width, and the height the tree has there
    [375, 409],
    [375, 456],
    [390, 491],
    [402, 506],
    [440, 580],
  ];
  it.each(phones.flatMap(([width, height]) => [EIGHT, SIXTEEN].map((counts) => ({ width, height, counts }))))(
    '$width × $height, $counts.0 matches first',
    ({ width, height, counts }) => {
      const tree = layout(counts, width, height);
      expect(tree.height).toBeLessThanOrEqual(height);
      expect(tree.cardHeight).toBeGreaterThanOrEqual(44);
      tree.stops.forEach((_, stop) => {
        const cards = cardsAt(tree, stop, stop);
        expect(cards[0][0]).toBeGreaterThanOrEqual(0);
        expect(cards.at(-1)![1]).toBeLessThanOrEqual(tree.height);
      });
      // Neither column covers a card with another, wherever it rests.
      counts.forEach((_, column) =>
        tree.stops.forEach((_, stop) => {
          const cards = cardsAt(tree, column, stop);
          cards.slice(1).forEach(([top], i) => expect(top).toBeGreaterThan(cards[i][1]));
        }),
      );
    },
  );

  it('a phone under 740 high has lower cards with the same text, and then the page scrolls', () => {
    expect(layout(SIXTEEN, 375, 409).cardHeight).toBe(46);
    expect(layout(SIXTEEN, 375, 300)).toMatchObject({ cardHeight: 44, height: 8 * 48 - 4 + 2 });
  });

  it('large text makes the cards higher, and the tree with them', () => {
    const tree = layout(SIXTEEN, 390, 491, 100);
    expect(tree.cardHeight).toBeGreaterThan(100);
    expect(tree.height).toBeGreaterThan(8 * 100);
  });
});

describe('the heading under the tree', () => {
  it('is seen on the screen when the cards have the height of the sketch without its room', () => {
    // 40 is kept for it on a phone with room, some of it on a lower one, and nothing on the lowest.
    expect([506, 480, 409].map((space) => treeRoom(space, 8))).toEqual([466, 450, 409]);
    expect(layout(SIXTEEN, 390, treeRoom(480, 8)).cardHeight).toBe(52);
  });
});

describe('the lines', () => {
  it.each([EIGHT, SIXTEEN])('go from the two cards before to the card, at every stop', (...counts) => {
    const tree = layout(counts, 390, 491);
    tree.columns.slice(1).forEach((column, i) =>
      column.cards.forEach((card, n) =>
        tree.stops.forEach((_, stop) => {
          const [a, b] = [2 * n, 2 * n + 1].map((from) => tree.columns[i].cards[from].y[stop]);
          expect(card.y[stop]).toBeCloseTo((a + b) / 2);
          expect(column.right - column.width[stop] * column.scale[stop]).toBeGreaterThan(tree.columns[i].right + 18);
        }),
      ),
    );
  });

  it('the stops always go to the right, also on a wide phone', () => {
    for (const width of [320, 375, 402, 440, 700]) {
      const { stops } = layout(EIGHT, width, 491);
      stops.slice(1).forEach((stop, i) => expect(stop).toBeGreaterThan(stops[i]));
    }
  });
});

describe('stopAfter: where the tree rests when the finger lets go', () => {
  const stops = [0, 254, 508, 610];
  it.each([
    ['thrown on from the first column', 120, 3, 254],
    ['thrown back', 300, -3, 254],
    ['one long drag past a column, and on', 300, 3, 508],
    ['back past the column before the last', 480, -1, 254],
    ['let go without speed: the nearest', 120, 0, 0],
    ['let go nearer the next', 130, 0, 254],
    ['near the end', 570, 0, 610],
    ['pulled past the end', 650, 2, 610],
    ['pulled past the start', -30, -2, 0],
  ])('%s', (_, offset, velocity, expected) => {
    expect(stopAfter(stops, offset, velocity)).toBe(expected);
  });
});
