import { describe, it, expect } from 'vitest';
import { computeStablefordPoints } from '@/lib/scoring/modes/stableford';
import { gridAtPlayingHandicap, playingHandicapAt, snapNetPercent } from './netPercent';

// #3042 K16-5 (addendum 2): the card at another net percentage.

// Byneset North (par 72) stroke indexes, as on staging.
const SI = [7, 13, 5, 1, 11, 17, 3, 15, 9, 18, 14, 8, 16, 6, 10, 12, 2, 4];
const PARS = [5, 3, 4, 4, 4, 3, 5, 3, 4, 5, 4, 4, 3, 4, 5, 4, 4, 4];
const STROKES = [6, 3, 6, 3, 4, 4, 6, 4, 4, 7, 5, 4, 4, 5, 8, 5, 4, 4]; // 86
const rows = PARS.map((par, i) => ({ holeNumber: i + 1, par, strokes: STROKES[i], strokeIndex: SI[i] }));

describe('playingHandicapAt', () => {
  // Per: unrounded course handicap 18.2487 (full 18), frozen 16 on 85 %.
  const per = { rawCourseHandicap: 18.2486725663717, fullCourseHandicap: 18, maxStrokes: null };

  it("the round's own percentage gives the frozen number", () => {
    expect(playingHandicapAt({ ...per, percent: 85 })).toBe(16);
  });

  it.each([
    [100, 18],
    [50, 9],
    [0, 0],
  ])('%i %% of 18.2487 rounds once: %i', (percent, expected) => {
    expect(playingHandicapAt({ ...per, percent })).toBe(expected);
  });

  it.each([
    [100, -3],
    [50, -2],
    [0, 0],
  ])('a plus handicap (−3.4): %i %% gives %i', (percent, expected) => {
    expect(playingHandicapAt({ rawCourseHandicap: -3.4, fullCourseHandicap: -3, maxStrokes: null, percent })).toBe(
      expected,
    );
  });

  it('falls back to the full integer when the round has no unrounded number', () => {
    expect(playingHandicapAt({ rawCourseHandicap: null, fullCourseHandicap: 18, maxStrokes: null, percent: 50 })).toBe(9);
  });

  // A league flight caps the strokes after the percentage (#2660): course
  // handicap 54 on 85 % with a cap of 32 froze 32, and every other
  // percentage keeps the cap.
  it.each([
    [85, 32],
    [80, 32],
    [50, 27],
    [0, 0],
  ])('a league cap of 32 on 54: %i %% gives %i', (percent, expected) => {
    expect(playingHandicapAt({ rawCourseHandicap: 54, fullCourseHandicap: 54, maxStrokes: 32, percent })).toBe(expected);
  });
});

describe('gridAtPlayingHandicap', () => {
  it('9 strokes: one on each hole with index 1–9, so net is 86 − 9', () => {
    const grid = gridAtPlayingHandicap({ rows, playingHandicap: 9, pointsFn: null });
    const extras = grid.halves.flatMap((half) => half.cells).map((cell) => cell.extra);
    expect(extras).toEqual(SI.map((si) => (si <= 9 ? 1 : 0)));
    expect(grid.totals.brutto).toBe(86);
    expect(grid.totals.netto).toBe(77);
  });

  it('16 strokes is the card the round froze: holes 6 and 10 (index 17 and 18) get none', () => {
    const grid = gridAtPlayingHandicap({ rows, playingHandicap: 16, pointsFn: null });
    const none = grid.halves.flatMap((half) => half.cells).filter((cell) => cell.extra === 0);
    expect(none.map((cell) => cell.holeNumber)).toEqual([6, 10]);
    expect(grid.totals.netto).toBe(70);
  });

  it('0 % is gross: no strokes, net equals gross', () => {
    const grid = gridAtPlayingHandicap({ rows, playingHandicap: 0, pointsFn: null });
    expect(grid.totals.netto).toBe(86);
  });

  it('a plus handicap gives strokes back on the easiest holes', () => {
    const grid = gridAtPlayingHandicap({ rows, playingHandicap: -2, pointsFn: null });
    const given = grid.halves.flatMap((half) => half.cells).filter((cell) => cell.extra === -1);
    expect(given.map((cell) => cell.holeNumber)).toEqual([6, 10]);
    expect(grid.totals.netto).toBe(88);
  });

  it('stableford points follow the strokes of the chosen percentage', () => {
    const at18 = gridAtPlayingHandicap({ rows, playingHandicap: 18, pointsFn: computeStablefordPoints });
    const at0 = gridAtPlayingHandicap({ rows, playingHandicap: 0, pointsFn: computeStablefordPoints });
    expect(at18.totals.points).toBeGreaterThan(at0.totals.points!);
  });
});

describe('snapNetPercent', () => {
  it.each([
    [-10, 0],
    [2, 0],
    [3, 5],
    [52, 50],
    [87.4, 85],
    [101, 100],
  ])('%d → %i', (value, expected) => {
    expect(snapNetPercent(value)).toBe(expected);
  });
});
