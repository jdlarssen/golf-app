// #3042 K7-1: regelen for brikka i hullstripa (Type A). Tallene er målt med
// Inter 400 på 11 pt: «10–18» er 28,2 pt, «10–» 16,9 pt, «1–9» 16,8 pt og «1–»
// 10,0 pt. Ni hull, mellomrom og kanter tar 376 pt før brikkas tekst.
import {
  alignFits,
  chipFit,
  DEFAULT_FIT,
  MIN_GAP,
  pageAfterDrag,
  pageForOffset,
  startPage,
  STRIP_EDGE,
  STRIP_GAP,
  stripHalves,
  SWIPE_DISTANCE,
} from './holeStripLayout';

const TEN = { oneLine: 28.2, twoLine: 16.9 };
const ONE = { oneLine: 16.8, twoLine: 10 };

describe('chipFit', () => {
  it.each([
    // [bredde, tekst, linjer, mellomrom, høyre kant]
    [440, TEN, 1, STRIP_GAP, STRIP_EDGE],
    [440, ONE, 1, STRIP_GAP, STRIP_EDGE],
    // 402 og 393: «10–18» får én linje når mellomrommene gir etter, ned til 2 pt.
    [402, TEN, 1, 3.5, STRIP_EDGE],
    [402, ONE, 1, STRIP_GAP, STRIP_EDGE],
    [393, TEN, 1, 2.5, STRIP_EDGE],
    [393, ONE, 1, STRIP_GAP, STRIP_EDGE],
    // 375: to linjer får ikke plass med 4 pt mellomrom; mellomrommene gir etter.
    [375, TEN, 2, 2, STRIP_EDGE],
    [375, ONE, 1, 2, STRIP_EDGE],
  ] as const)('%i pt %o: %i linje(r), %d pt mellomrom, %d pt kant', (width, text, lines, gap, end) => {
    expect(chipFit({ width, count: 9, ...text })).toEqual({ lines, gap, end });
  });

  it.each([375, 393, 402, 414, 430, 440])('går aldri ut over skjermkanten på %i pt, heller ikke med største tekst', (width) => {
    for (const text of [TEN, ONE, { oneLine: 33.8, twoLine: 20.3 }, { oneLine: 20.2, twoLine: 12 }]) {
      const fit = chipFit({ width, count: 9, ...text });
      const chip = fit.lines === 1 ? text.oneLine : text.twoLine;
      expect(STRIP_EDGE + 9 * 34 + 9 * fit.gap + 2 + chip + fit.end).toBeLessThanOrEqual(width);
    }
  });

  it('gir slipp på høyre kant først når ikke engang mellomrommene strekker til', () => {
    // 16 + 306 + 2 + 16,9 = 340,9: med 350 pt er 9,1 pt igjen til kanten.
    expect(chipFit({ width: 350, count: 9, ...TEN })).toEqual({ lines: 2, gap: 0, end: 9 });
    expect(chipFit({ width: 300, count: 9, ...TEN })).toEqual({ lines: 2, gap: 0, end: 0 });
  });

  it('står som i dag til bredden og teksten er målt', () => {
    expect(DEFAULT_FIT).toEqual({ lines: 2, gap: STRIP_GAP, end: STRIP_EDGE });
    expect(chipFit({ width: 0, count: 9, ...TEN })).toEqual(DEFAULT_FIT);
    expect(chipFit({ width: 440, count: 9, oneLine: 0, twoLine: 0 })).toEqual(DEFAULT_FIT);
  });
});

// #3042 funn 2: stripa kan dras sidelengs mellom halvdelene.
const ALL = Array.from({ length: 18 }, (_, i) => i + 1);

describe('alignFits', () => {
  it('gir begge halvdelene det minste mellomrommet, så hullene ikke hopper når du drar', () => {
    const fits = [chipFit({ width: 393, count: 9, ...TEN }), chipFit({ width: 393, count: 9, ...ONE })];
    expect(alignFits(fits)).toEqual([
      { lines: 1, gap: 2.5, end: STRIP_EDGE },
      { lines: 1, gap: 2.5, end: STRIP_EDGE },
    ]);
  });

  it('lar én halvdel stå som den er', () => {
    const fit = chipFit({ width: 440, count: 9, ...TEN });
    expect(alignFits([fit])).toEqual([fit]);
  });

  it('går aldri under MIN_GAP for én linje', () => {
    expect(MIN_GAP).toBe(2);
    expect(chipFit({ width: 375, count: 9, ...TEN }).lines).toBe(2);
  });
});

describe('stripHalves', () => {
  it('deler 18 hull i 1–9 og 10–18', () => {
    expect(stripHalves(ALL)).toEqual([ALL.slice(0, 9), ALL.slice(9)]);
  });

  it.each([
    ['første halvdel', ALL.slice(0, 9)],
    ['andre halvdel (#2752)', ALL.slice(9)],
  ])('gir ett spill på 9 hull bare én side (%s): ingenting å dra til', (_name, holes) => {
    expect(stripHalves(holes)).toEqual([holes]);
  });
});

describe('startPage', () => {
  it.each([
    [1, 0],
    [9, 0],
    [10, 1],
    [18, 1],
  ])('hull %i åpner side %i', (hole, page) => {
    expect(startPage(stripHalves(ALL), hole)).toBe(page);
  });

  it('har bare én side for et spill på andre halvdel', () => {
    expect(startPage(stripHalves(ALL.slice(9)), 12)).toBe(0);
  });
});

describe('pageForOffset', () => {
  it.each([
    [0, 0],
    [196, 0],
    [197, 1],
    [393, 1],
    [500, 1],
    [-30, 0],
  ])('rullet %i pt på 393 pt viser side %i', (x, page) => {
    expect(pageForOffset(x, 393, 2)).toBe(page);
  });

  it('står på første side før bredden er målt, og når det bare er én side', () => {
    expect(pageForOffset(200, 0, 2)).toBe(0);
    expect(pageForOffset(400, 393, 1)).toBe(0);
  });
});

describe('pageAfterDrag (redusert bevegelse)', () => {
  it.each([
    // [side, dx, ny side]
    [0, -SWIPE_DISTANCE, 1], // dra mot venstre: 10–18
    [1, SWIPE_DISTANCE, 0], // dra mot høyre: 1–9
    [0, SWIPE_DISTANCE, 0], // ingen side til venstre for 1–9
    [1, -SWIPE_DISTANCE, 1], // ingen side til høyre for 10–18
    [0, -(SWIPE_DISTANCE - 1), 0], // for kort drag
    [1, SWIPE_DISTANCE - 1, 1],
  ])('side %i, dx %i gir side %i', (page, dx, next) => {
    expect(pageAfterDrag(page, dx, 2)).toBe(next);
  });

  it('gjør ingenting for et spill på 9 hull', () => {
    expect(pageAfterDrag(0, -200, 1)).toBe(0);
    expect(pageAfterDrag(0, 200, 1)).toBe(0);
  });
});
