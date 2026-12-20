import { describe, it, expect } from 'vitest';
import { formatVsPar } from '@/lib/leaderboard/vsPar';
import { cardVsPar } from './cardStats';
import { buildScorecardGrid, type ScorecardGridRow } from './scorecardGrid';

/** Par 72: four par-3s, ten par-4s and four par-5s. */
const PARS = [4, 5, 4, 5, 3, 4, 4, 3, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5];

function grid(strokes: (number | null)[]) {
  const rows: ScorecardGridRow[] = PARS.map((par, i) => ({
    holeNumber: i + 1,
    par,
    strokes: strokes[i] ?? null,
    extra: 1,
  }));
  return buildScorecardGrid({ rows, pointsFn: null });
}

/** Par on every hole, then `extra` strokes added to the first holes. */
function round(overPar: number) {
  return PARS.map((par, i) => par + (overPar > 0 ? (i < overPar ? 1 : 0) : i < -overPar ? -1 : 0));
}

// #3042 K16-1: gross to par from the card's own cells.
describe('cardVsPar', () => {
  it.each([
    ['86 strokes on par 72', 14, '+14'],
    ['72 strokes', 0, 'E'],
    ['70 strokes, with a true minus', -2, '−2'],
  ])('%s', (_case, overPar, text) => {
    const card = grid(round(overPar));
    expect(card.totals.brutto).toBe(72 + overPar);
    expect(cardVsPar(card)).toBe(overPar);
    expect(formatVsPar(cardVsPar(card))).toBe(text);
  });

  it('has no value without a played hole', () => {
    expect(cardVsPar(grid([]))).toBeNull();
    expect(cardVsPar(buildScorecardGrid({ rows: [], pointsFn: null }))).toBeNull();
  });

  it('counts only the played holes: 9 holes, par 36, 40 strokes is +4', () => {
    const front = [5, 6, 4, 5, 4, 5, 4, 3, 4];
    expect(front.reduce((a, b) => a + b, 0)).toBe(40);
    expect(cardVsPar(grid(front))).toBe(4);
  });
});
