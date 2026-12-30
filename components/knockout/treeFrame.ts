import { TREE_CARD_WIDTH, TREE_LINE_GAP, type TreeLayout } from '@/lib/knockout/treeLayout';

// The tree on the web at one moment (#3199): where every card, column name and line is when
// it is dragged `offset` to the left. The measures at the stops come from `treeLayout`, and
// everything between two stops is a straight line, as in the app.

export type TreeFrame = {
  columns: {
    left: number;
    right: number;
    width: number;
    scale: number;
    /** The middle of each card. */
    y: number[];
    /** How much of the room for a result is left: 1, and 0 in the narrow cards beside the final. */
    room: number;
  }[];
  /** The lines from one column to the next, as SVG paths. */
  lines: string[];
  /** The soft edge on the sides where the tree goes on. */
  fade: { left: number; right: number };
};

const FADE = { left: 12, right: 24 };
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function treeFrame({ stops, columns }: TreeLayout, offset: number): TreeFrame {
  const last = stops.length - 1;
  let from = 0;
  while (from < last - 1 && offset >= stops[from + 1]) from++;
  const part = clamp((offset - stops[from]) / (stops[from + 1] - stops[from]), 0, 1);
  const at = (values: readonly number[]) => values[from] + (values[from + 1] - values[from]) * part;

  const drawn = columns.map((column) => {
    const [width, scale] = [at(column.width), at(column.scale)];
    const narrowest = Math.min(...column.width);
    return {
      left: column.right - width * scale,
      right: column.right,
      width,
      scale,
      y: column.cards.map((card) => at(card.y)),
      room: narrowest < TREE_CARD_WIDTH ? (width - narrowest) / (TREE_CARD_WIDTH - narrowest) : 1,
    };
  });
  return {
    columns: drawn,
    lines: drawn.slice(1).flatMap(({ left, y }, c) => {
      const before = drawn[c];
      const middle = before.right + TREE_LINE_GAP;
      return y.map(
        (to, i) =>
          `M${before.right} ${before.y[2 * i]}H${middle}V${before.y[2 * i + 1]}H${before.right}M${middle} ${to}H${left}`,
      );
    }),
    fade: {
      left: clamp(offset / 6, 0, FADE.left),
      right: FADE.right * clamp((stops[last] - offset) / 60, 0, 1),
    },
  };
}
