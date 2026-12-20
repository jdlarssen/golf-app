import { describe, it, expect } from 'vitest';
import { formatVsPar } from '@/lib/leaderboard/vsPar';
import { cardVsPar, fullHandicapNet } from './cardStats';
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

// #3042 K16-5: netto med fullt handicap, som en ekstra sum når runden ble
// spilt med mindre enn 100 %.
describe('fullHandicapNet', () => {
  const full = grid(round(14)); // 86 strokes, all 18 holes
  const base = { grid: full, courseHandicap: 16, fullCourseHandicap: 19, teamCard: false, wholeRound: true };

  it('best ball on 85 %: gross minus the full course handicap', () => {
    expect(fullHandicapNet(base)).toBe(86 - 19);
  });

  it('a plus handicap adds the strokes back', () => {
    expect(fullHandicapNet({ ...base, grid: grid(round(-2)), courseHandicap: -2, fullCourseHandicap: -3 })).toBe(73);
  });

  it.each([
    ['the round was played on 100 %', { courseHandicap: 19 }],
    ['the full number is missing (an older round)', { fullCourseHandicap: null }],
    ['the full number was never read (a cached bundle)', { fullCourseHandicap: undefined }],
    ['the playing handicap is not frozen', { courseHandicap: null }],
    ['the team hands in one card', { teamCard: true }],
    ['the round is half a round', { wholeRound: false }],
    ['a hole is not played', { grid: grid(round(14).map((s, i) => (i === 17 ? null : s))) }],
    ['no hole is played', { grid: grid([]) }],
  ])('no sum when %s', (_case, change) => {
    expect(fullHandicapNet({ ...base, ...change })).toBeNull();
  });
});
