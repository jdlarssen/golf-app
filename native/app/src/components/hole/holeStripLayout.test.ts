// #3042 K7-1: regelen for brikka i hullstripa (Type A). Tallene er målt med
// Inter 400 på 11 pt: «10–18» er 28,2 pt, «10–» 16,9 pt, «1–9» 16,8 pt og «1–»
// 10,0 pt. Ni hull, mellomrom og kanter tar 376 pt før brikkas tekst.
import { chipFit, DEFAULT_FIT, STRIP_EDGE, STRIP_GAP } from './holeStripLayout';

const TEN = { oneLine: 28.2, twoLine: 16.9 };
const ONE = { oneLine: 16.8, twoLine: 10 };

describe('chipFit', () => {
  it.each([
    // [bredde, tekst, linjer, mellomrom, høyre kant]
    [440, TEN, 1, STRIP_GAP, STRIP_EDGE],
    [440, ONE, 1, STRIP_GAP, STRIP_EDGE],
    [402, TEN, 2, STRIP_GAP, STRIP_EDGE],
    [402, ONE, 1, STRIP_GAP, STRIP_EDGE],
    // 393 er bredden designet er tegnet for: to linjer går akkurat opp.
    [393, TEN, 2, STRIP_GAP, STRIP_EDGE],
    [393, ONE, 1, STRIP_GAP, STRIP_EDGE],
    // 375: to linjer får ikke plass med 4 pt mellomrom; mellomrommene gir etter.
    [375, TEN, 2, 2, STRIP_EDGE],
    [375, ONE, 2, 2.5, STRIP_EDGE],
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
