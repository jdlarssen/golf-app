// #3042: reglene bak hullstripa (`HoleStrip`), uten React.
//
// K7-1 (eierens svar: «Ja, én linje»): brikka for de andre ni hullene står på
// én linje der teksten får plass uten at noe annet krymper, og på to linjer
// («10–» over «18») der den ikke får plass. Ingenting går ut over skjermkanten:
// får heller ikke to linjer plass (375 pt), gir mellomrommene mellom hullene
// etter, og til slutt luften mot høyre kant. Hullene selv er like store (K7-2).

/** Mellomrommet mellom to hull, og luften fra kanten til det første. */
export const STRIP_GAP = 4;
export const STRIP_EDGE = 16;
/** Trykkflaten til ett hull i bredden. */
export const STRIP_HOLE_W = 34;
/** Brikkas egen marg mot hullet før. */
export const CHIP_MARGIN = 2;

export type ChipFit = {
  /** Brikkas tekst på én eller to linjer. */
  lines: 1 | 2;
  /** Mellomrommet mellom hullene, og mellom det siste hullet og brikka. */
  gap: number;
  /** Luften fra brikka til høyre skjermkant. */
  end: number;
};

/** Slik stripa står før noe er målt, og slik den stod før #3042. */
export const DEFAULT_FIT: ChipFit = { lines: 2, gap: STRIP_GAP, end: STRIP_EDGE };

const halfDown = (n: number) => Math.floor(n * 2) / 2;

/**
 * Hvordan raden med `count` hull og brikka får plass i `width` pt.
 * `oneLine` og `twoLine` er brikkas tekst målt på én og på to linjer.
 */
export function chipFit({
  width,
  count,
  oneLine,
  twoLine,
}: {
  width: number;
  count: number;
  oneLine: number;
  twoLine: number;
}): ChipFit {
  if (!(width > 0 && oneLine > 0 && twoLine > 0)) return DEFAULT_FIT;
  // Alt unntatt mellomrommene: kantene, hullene, brikkas marg og teksten.
  const fixed = (text: number) => STRIP_EDGE + count * STRIP_HOLE_W + CHIP_MARGIN + text + STRIP_EDGE;
  // `count` mellomrom: mellom hullene, og ett før brikka.
  if (fixed(oneLine) + count * STRIP_GAP <= width) return { lines: 1, gap: STRIP_GAP, end: STRIP_EDGE };
  if (fixed(twoLine) + count * STRIP_GAP <= width) return DEFAULT_FIT;
  const room = width - fixed(twoLine);
  if (room >= 0) return { lines: 2, gap: halfDown(room / count), end: STRIP_EDGE };
  return { lines: 2, gap: 0, end: Math.max(0, halfDown(STRIP_EDGE + room)) };
}
