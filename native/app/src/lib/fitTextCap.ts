// #3044: how far a word in the top bar can grow with large text before it is cut. The words
// that tell two pages apart often stand last («Steg 4 av 5», «Lag 2»).

/** Inter 600 in parts of the font size, rounded up: the estimate is 3 to 9 % above the real width. */
const NARROW = 0.29;
const SMALL = 0.42;
const WIDE = 0.92;
const CAPITAL = 0.72;
const OTHER = 0.62;

function charWidth(char: string): number {
  if (" .,·'’:;!|ijlI".includes(char)) return NARROW;
  if ('frt-1'.includes(char)) return SMALL;
  if ('mwMWæÆ@'.includes(char)) return WIDE;
  return char !== char.toLowerCase() ? CAPITAL : OTHER;
}

/** A name too long for the line is cut, and still grows this much. */
const LEAST = 1.4;

/** `maxFontSizeMultiplier` for one line of `text` in `room`. */
export function fitTextCap(text: string, fontSize: number, room: number): number {
  const width = Array.from(text).reduce((sum, char) => sum + charWidth(char), 0) * fontSize;
  return Math.max(LEAST, room / width);
}
