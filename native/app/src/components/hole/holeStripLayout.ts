// #3042: reglene bak hullstripa (`HoleStrip`), uten React.
//
// K7-1 (eierens svar: «Ja, én linje»): brikka for de andre ni hullene står på
// én linje der teksten får plass, også når mellomrommene mellom hullene må gi
// etter ned til `MIN_GAP` (393 og 402 pt). Ellers står den på to linjer
// («10–» over «18»), som på 375 pt. Ingenting går ut over skjermkanten: får
// heller ikke to linjer plass, gir mellomrommene etter, og til slutt luften mot
// høyre kant. Hullene selv er like store (K7-2).

/** Mellomrommet mellom to hull, og luften fra kanten til det første. */
export const STRIP_GAP = 4;
export const STRIP_EDGE = 16;
/** Trykkflaten til ett hull i bredden. */
export const STRIP_HOLE_W = 34;
/** Brikkas egen marg mot hullet før. */
export const CHIP_MARGIN = 2;
/** Det minste mellomrommet mellom hullene som brikka får krympe til for å stå på én linje. */
export const MIN_GAP = 2;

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
  const oneLineGap = halfDown((width - fixed(oneLine)) / count);
  if (oneLineGap >= MIN_GAP) return { lines: 1, gap: oneLineGap, end: STRIP_EDGE };
  if (fixed(twoLine) + count * STRIP_GAP <= width) return DEFAULT_FIT;
  const room = width - fixed(twoLine);
  if (room >= 0) return { lines: 2, gap: halfDown(room / count), end: STRIP_EDGE };
  return { lines: 2, gap: 0, end: Math.max(0, halfDown(STRIP_EDGE + room)) };
}

/**
 * Begge halvdelene får det minste mellomrommet av de to, så hullene ikke
 * flytter seg når stripa dras fra den ene til den andre. Den andre halvdelen
 * har da mer plass enn den trengte, så linjevalget står.
 */
export function alignFits(fits: readonly ChipFit[]): ChipFit[] {
  if (fits.length < 2) return [...fits];
  const gap = Math.min(...fits.map((fit) => fit.gap));
  return fits.map((fit) => ({ ...fit, gap }));
}

// #3042 funn 2 (eierens ord: «bare gjør det mer smooth»): stripa kan dras
// sidelengs. Dra mot venstre viser 10–18, dra mot høyre viser 1–9. Hver
// halvdel er én side i en rullerad som låser seg på hele sider.

/** Hull 1–9 er første halvdel, 10–18 andre. */
export const HALF = 9;
/** Hvor langt et drag må gå før siden byttes med redusert bevegelse (som `HoleSwipe`). */
export const SWIPE_DISTANCE = 40;

/** Sidene i stripa: halvdelene som har hull. Et spill på 9 hull har én side. */
export function stripHalves(holes: readonly number[]): number[][] {
  const front = holes.filter((n) => n <= HALF);
  const back = holes.filter((n) => n > HALF);
  return [front, back].filter((half) => half.length > 0);
}

/** Siden med hullet du står på, slik at det er synlig når hullsiden åpnes. */
export function startPage(halves: readonly (readonly number[])[], holeNumber: number): number {
  return Math.max(0, halves.findIndex((half) => half.includes(holeNumber)));
}

/** Siden som står i midten etter at raden er rullet `x` pt, med sider på `width` pt. */
export function pageForOffset(x: number, width: number, count: number): number {
  if (!(width > 0) || count < 2) return 0;
  return Math.min(count - 1, Math.max(0, Math.round(x / width)));
}

/** Med redusert bevegelse: siden etter et drag på `dx` pt (negativ er mot venstre). */
export function pageAfterDrag(page: number, dx: number, count: number): number {
  if (dx <= -SWIPE_DISTANCE) return Math.min(count - 1, page + 1);
  if (dx >= SWIPE_DISTANCE) return Math.max(0, page - 1);
  return page;
}
