import { describe, expect, it } from 'vitest';
import { treeLayout } from '@/lib/knockout/treeLayout';
import { treeFrame } from './treeFrame';

// Type A (#3199). The measures at the stops have their own suite (`treeLayout.test.ts`).
const sixteen = treeLayout({ counts: [8, 4, 2, 1], viewWidth: 390, available: 450, textHeight: 40 });
const { stops } = sixteen;
const cardsAt = (offset: number) => treeFrame(sixteen, offset).columns;

describe('treeFrame', () => {
  it.each(stops.map((_, i) => i))('has the measures of the layout at stop %i', (stop) => {
    cardsAt(stops[stop]).forEach((column, c) => {
      const { right, width, scale, cards } = sixteen.columns[c];
      expect(column.width).toBeCloseTo(width[stop]);
      expect(column.scale).toBeCloseTo(scale[stop]);
      expect(column.left).toBeCloseTo(right - width[stop] * scale[stop]);
      column.y.forEach((y, i) => expect(y).toBeCloseTo(cards[i].y[stop]));
    });
  });

  it('is halfway between two stops when it is dragged halfway', () => {
    const [a, b, half] = [cardsAt(stops[1]), cardsAt(stops[2]), cardsAt((stops[1] + stops[2]) / 2)];
    half.forEach((column, c) => {
      expect(column.scale).toBeCloseTo((a[c].scale + b[c].scale) / 2);
      column.y.forEach((y, i) => expect(y).toBeCloseTo((a[c].y[i] + b[c].y[i]) / 2));
    });
  });

  it('stands still when a phone pulls it past the first or the last column', () => {
    expect(cardsAt(-40)).toEqual(cardsAt(0));
    expect(cardsAt(stops[3] + 40)).toEqual(cardsAt(stops[3]));
  });

  it('takes the result away in the narrow cards beside the final, and nowhere else', () => {
    expect(cardsAt(stops[2]).map(({ room }) => room)).toEqual([1, 1, 1, 1]);
    expect(cardsAt(stops[3]).map(({ room }) => room)).toEqual([1, 1, 0, 1]);
  });

  it('draws one line to every match, from the two before it', () => {
    const { lines, columns } = treeFrame(sixteen, 0);
    expect(lines).toHaveLength(4 + 2 + 1);
    const [first, second] = columns;
    expect(lines[0]).toBe(
      `M${first.right} ${first.y[0]}H${first.right + 18}V${first.y[1]}H${first.right}M${first.right + 18} ${second.y[0]}H${second.left}`,
    );
  });

  it('is soft on the sides where the tree goes on', () => {
    expect(treeFrame(sixteen, 0).fade).toEqual({ left: 0, right: 24 });
    expect(treeFrame(sixteen, stops[1]).fade).toEqual({ left: 12, right: 24 });
    expect(treeFrame(sixteen, stops[3]).fade).toEqual({ left: 12, right: 0 });
  });
});
