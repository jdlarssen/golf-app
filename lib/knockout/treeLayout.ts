// The measures of the tree on a phone (#3199), as in the sketch the owner approved:
// the cards of a column move together while it is dragged to the left edge, so every
// match in it is seen without dragging down. One home for web and app.
//
// The tree rests at one stop per column. Everything between two stops is a straight
// line from the one to the other, so the caller only needs the numbers at the stops.
//
// Pure file, no server imports: the app bundles it through Metro.

export const TREE_CARD_WIDTH = 218;
/** From one column to the next. */
const COLUMN_STEP = 254;
/** From the edge of the screen to the first card, and after the last. */
export const TREE_EDGE = 16;
/** The lines meet this far to the right of a card. */
export const TREE_LINE_GAP = 18;

/** From one card to the next in the first column, with the 6 between them the sketch has. */
const STEP = { min: 56, max: 76, gap: 6 };
const CARD = { min: 52, max: 64 };
/** On a low screen the cards are lower than in the sketch, and still high enough to tap. */
const LOW = { card: 44, gap: 4 };
/** Above and below the two lines of text, borders included. */
const CARD_PADDING = 4;
/** The semifinals beside the final are never narrower. */
const NARROWEST = 72;
/** What must be left of the semifinals when the final comes into view. */
const LAST_STOP_AFTER = 52;

export type TreeLayout = {
  /** Where the tree rests, from the left. */
  stops: number[];
  /** The whole tree, from edge to edge. */
  width: number;
  height: number;
  cardHeight: number;
  /** `width`, `scale` and `y` have one number per stop. A card shrinks towards its right side. */
  columns: { right: number; width: number[]; scale: number[]; cards: { y: number[] }[] }[];
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** What the heading under the tree takes, so a phone with room for it shows that there is more. */
const HEADING_UNDER = 40;

/** The height for the tree: the rest of the screen, less the heading when the cards keep the sketch's height. */
export function treeRoom(space: number, firstCount: number): number {
  return Math.max(space - HEADING_UNDER, Math.min(space, firstCount * STEP.min + 2));
}

/**
 * Where the tree rests when the finger lets go: the next stop the way it is thrown, and the
 * nearest one when it is not. As in the sketch, a throw never carries it past a column.
 */
export function stopAfter(stops: readonly number[], offset: number, velocity: number): number {
  const last = stops[stops.length - 1];
  if (velocity > 0) return stops.find((stop) => stop >= offset) ?? last;
  if (velocity < 0) return stops.filter((stop) => stop <= offset).pop() ?? stops[0];
  return stops.reduce((best, stop) => (Math.abs(stop - offset) < Math.abs(best - offset) ? stop : best));
}

export function treeLayout({
  counts,
  viewWidth,
  available,
  textHeight,
}: {
  /** The matches in each column, the first one first. */
  counts: readonly number[];
  viewWidth: number;
  /** The height the first column should fit in. */
  available: number;
  /** The two lines of text in a card. */
  textHeight: number;
}): TreeLayout {
  const last = counts.length - 1;
  const room = (available - 2) / counts[0];
  // Large text and a very low screen: the card is as high as it must be, and the page scrolls.
  const lowest = Math.max(LOW.card, textHeight + CARD_PADDING);
  const fits = Math.min(room, STEP.max);
  const drawn = Math.round(clamp(fits - STEP.gap, CARD.min, CARD.max));
  const cardHeight = Math.max(lowest, room < STEP.min ? Math.floor(Math.min(CARD.min, room - LOW.gap)) : drawn);
  const first = Math.max(fits, cardHeight + LOW.gap);
  const pressed = cardHeight + (first - cardHeight < 8 ? 8 : 12);

  const rightOf = (column: number) => TREE_EDGE + COLUMN_STEP * column + TREE_CARD_WIDTH;
  const width = rightOf(last) + TREE_EDGE;
  // The final cannot reach the left edge without an empty screen, so it rests beside the semifinals.
  const stops = counts.map((_, stop) =>
    stop < last
      ? COLUMN_STEP * stop
      : clamp(width - viewWidth, COLUMN_STEP * (last - 1) + LAST_STOP_AFTER, COLUMN_STEP * last),
  );

  const height = counts[0] * first - (first - cardHeight) + 2;
  const rest = (column: number, stop: number) => {
    if (stop === last && column === last - 1) {
      const seen = rightOf(column) - stops[stop] - TREE_EDGE;
      return { step: pressed, scale: 1, width: clamp(seen, NARROWEST, TREE_CARD_WIDTH) };
    }
    // At the last stop the columns before the semifinals stay as they were at the stop before.
    const at = stop === last && column < last - 1 ? last - 1 : stop;
    // A column that has slid out is halved, so its cards still sit on their lines side by side.
    const size = 2 ** (column - at);
    return { step: (stop === 0 ? first : pressed) * size, scale: Math.min(1, size), width: TREE_CARD_WIDTH };
  };

  return {
    stops,
    width,
    height,
    cardHeight,
    columns: counts.map((count, column) => {
      const at = stops.map((_, stop) => rest(column, stop));
      return {
        right: rightOf(column),
        width: at.map((r) => r.width),
        scale: at.map((r) => r.scale),
        cards: Array.from({ length: count }, (_, i) => ({
          y: at.map(({ step }) => height / 2 + (i - (count - 1) / 2) * step),
        })),
      };
    }),
  };
}
