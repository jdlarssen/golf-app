import { describe, it, expect } from 'vitest';
import { allowanceExample, type AllowanceExamplePlayer } from './allowanceExample';
import { applyAllowance, calculateCourseHandicap, playingHandicap } from '@/lib/scoring/courseHandicap';
import type { TeeBoxRatings } from './teeRating';

// Type A (#2455): the numbers in «Slik blir det på … tee». They must be the
// ones the game freezes at start, so every expected value is checked against
// `playingHandicap` as well as written out.

const GUL: TeeBoxRatings = {
  slope_mens: 130,
  course_rating_mens: 71.2,
  par_total_mens: 72,
  slope_ladies: 128,
  course_rating_ladies: 73.5,
  par_total_ladies: 72,
  slope_juniors: 120,
  course_rating_juniors: 69.0,
  par_total_juniors: 72,
};

const GUL_MENS_ONLY: TeeBoxRatings = {
  ...GUL,
  slope_ladies: null,
  course_rating_ladies: null,
  par_total_ladies: null,
  slope_juniors: null,
  course_rating_juniors: null,
  par_total_juniors: null,
};

const tee = { name: 'Gul', ratings: GUL };

const marte: AllowanceExamplePlayer = { id: 'marte', name: 'Marte', hcpIndex: 18.4, gender: 'ladies' };
const jonas: AllowanceExamplePlayer = { id: 'jonas', name: 'Jonas', hcpIndex: 9.4, gender: 'mens' };
const ola: AllowanceExamplePlayer = { id: 'ola', name: 'Ola', hcpIndex: 12.0, gender: 'mens' };
const kari: AllowanceExamplePlayer = { id: 'kari', name: 'Kari', hcpIndex: 12.0, gender: 'mens' };
const plus: AllowanceExamplePlayer = { id: 'plus', name: 'Pro', hcpIndex: -2.0, gender: 'mens' };
const junior: AllowanceExamplePlayer = { id: 'junior', name: 'Junior', hcpIndex: 30.0, gender: 'juniors' };

function strokes(rows: { playerId: string; strokes: number; strokesAtFull: number }[]) {
  return rows.map((r) => [r.playerId, r.strokes, r.strokesAtFull]);
}

describe('allowanceExample', () => {
  it('(a) matches playingHandicap at the chosen share and at 100 %', () => {
    const result = allowanceExample({ players: [jonas, marte], tee, pct: 85 });
    expect(result?.teeName).toBe('Gul');
    expect(strokes(result!.rows)).toEqual([
      ['marte', 19, 22],
      ['jonas', 9, 10],
    ]);
    for (const [player, set] of [
      [marte, { slope: 128, courseRating: 73.5, par: 72 }],
      [jonas, { slope: 130, courseRating: 71.2, par: 72 }],
    ] as const) {
      const row = result!.rows.find((r) => r.playerId === player.id)!;
      expect(row.strokes).toBe(
        playingHandicap({ hcpIndex: player.hcpIndex, ...set, allowancePct: 85 }),
      );
      expect(row.strokesAtFull).toBe(
        playingHandicap({ hcpIndex: player.hcpIndex, ...set, allowancePct: 100 }),
      );
    }
  });

  it('#2924: the share is taken of the unrounded course handicap, rounded once', () => {
    // Gul, men: 4.4 × 130 / 113 + (71.2 − 72) = 4.262. At 85 % that is 3.62 → 4.
    // Rounding the course handicap first (4 × 85 % = 3.4) would show 3.
    const lowHcp: AllowanceExamplePlayer = { id: 'low', name: 'Low', hcpIndex: 4.4, gender: 'mens' };
    const result = allowanceExample({ players: [lowHcp], tee, pct: 85 });
    expect(strokes(result!.rows)).toEqual([['low', 4, 4]]);
    const set = { hcpIndex: 4.4, slope: 130, courseRating: 71.2, par: 72 };
    expect(applyAllowance(calculateCourseHandicap(set), 85)).toBe(3);
  });

  it('at 100 % the strokes and the full strokes are the same', () => {
    const result = allowanceExample({ players: [jonas, marte], tee, pct: 100 });
    expect(strokes(result!.rows)).toEqual([
      ['marte', 22, 22],
      ['jonas', 10, 10],
    ]);
  });

  it('(b) picks the lowest and the highest handicap, highest first (more than four players)', () => {
    const result = allowanceExample({ players: [ola, marte, jonas, kari, { ...ola, id: 'ola2' }], tee, pct: 95 });
    expect(result!.rows.map((r) => r.playerId)).toEqual(['marte', 'jonas']);
    expect(strokes(result!.rows)).toEqual([
      ['marte', 21, 22],
      ['jonas', 10, 10],
    ]);
  });

  it('carries name and handicap index through for the label', () => {
    const result = allowanceExample({ players: [marte], tee, pct: 85 });
    expect(result!.rows[0]).toMatchObject({ name: 'Marte', hcpIndex: 18.4 });
  });

  it('(c) one player gives one row', () => {
    const result = allowanceExample({ players: [jonas], tee, pct: 85 });
    expect(strokes(result!.rows)).toEqual([['jonas', 9, 10]]);
  });

  it('(d) no players gives null', () => {
    expect(allowanceExample({ players: [], tee, pct: 85 })).toBeNull();
  });

  it('no tee, or a tee without ratings, gives null', () => {
    expect(allowanceExample({ players: [jonas], tee: null, pct: 85 })).toBeNull();
    expect(allowanceExample({ players: [jonas], tee: { name: 'Gul' }, pct: 85 })).toBeNull();
  });

  it('(e) a player whose rating set is missing is skipped', () => {
    const result = allowanceExample({
      players: [marte, jonas, junior],
      tee: { name: 'Gul', ratings: GUL_MENS_ONLY },
      pct: 85,
    });
    expect(strokes(result!.rows)).toEqual([['jonas', 9, 10]]);
  });

  it('(e) null when no player has a rating set on the tee', () => {
    expect(
      allowanceExample({
        players: [marte, junior],
        tee: { name: 'Gul', ratings: GUL_MENS_ONLY },
        pct: 85,
      }),
    ).toBeNull();
  });

  it('a non-finite handicap index is skipped', () => {
    const broken = { ...ola, id: 'broken', hcpIndex: Number.NaN };
    const result = allowanceExample({ players: [broken, jonas], tee, pct: 85 });
    expect(strokes(result!.rows)).toEqual([['jonas', 9, 10]]);
  });

  it('(f) a plus handicap gives the negative course handicap the freeze stores', () => {
    // -2.0 × 130 / 113 + (71.2 − 72) = -3.101; 50 % = -1.55 → -2 (#2924:
    // one rounding; rounding the course handicap first gave -3 → -1.5 → -1).
    const result = allowanceExample({ players: [plus, jonas], tee, pct: 50 });
    expect(strokes(result!.rows)).toEqual([
      ['jonas', 5, 10],
      ['plus', -2, -3],
    ]);
  });

  it('(f) a plus handicap rounding to zero reads 0, not -0', () => {
    const result = allowanceExample({ players: [plus], tee, pct: 5 });
    expect(result!.rows[0].strokes).toBe(0);
  });

  it('(g) ladies and juniors use their own rating set', () => {
    const result = allowanceExample({ players: [junior, { ...jonas, gender: 'ladies' }], tee, pct: 85 });
    expect(strokes(result!.rows)).toEqual([
      ['junior', 25, 29],
      ['jonas', 10, 12],
    ]);
  });

  it('equal handicaps (more than four players): the first two in selected order', () => {
    const same = (id: string) => ({ ...ola, id });
    const result = allowanceExample({
      players: [kari, ola, same('o2'), same('o3'), same('o4')],
      tee,
      pct: 85,
    });
    expect(result!.rows.map((r) => r.playerId)).toEqual(['kari', 'ola']);
  });
});

// #3105: a player with their own tee gets the strokes from that tee's numbers.
describe('allowanceExample — spillerens egen tee (#3105)', () => {
  const RED: TeeBoxRatings = { ...GUL, slope_mens: 112, course_rating_mens: 64.6, par_total_mens: 72 };
  const YELLOW: TeeBoxRatings = { ...GUL, slope_mens: 125, course_rating_mens: 70.1, par_total_mens: 72 };

  it('index 23,6 from red: 16 at 100 %; the round\'s yellow would give 24', () => {
    const fromRed = { id: 'kari', name: 'Kari', hcpIndex: 23.6, gender: 'mens' as const, ratings: RED };
    const onYellow = { id: 'ola', name: 'Ola', hcpIndex: 8.1, gender: 'mens' as const };
    const result = allowanceExample({ players: [fromRed, onYellow], tee: { name: 'Gul', ratings: YELLOW }, pct: 100 });
    expect(strokes(result!.rows)).toEqual(strokes([
      { playerId: 'kari', strokes: 16, strokesAtFull: 16 },
      { playerId: 'ola', strokes: 7, strokesAtFull: 7 },
    ]));
    const withoutOwn = allowanceExample({ players: [{ ...fromRed, ratings: undefined }], tee: { name: 'Gul', ratings: YELLOW }, pct: 100 });
    expect(withoutOwn!.rows[0]!.strokes).toBe(24);
  });
});

// #2455 (19.12): up to 4 selected players all show; more than 4 show the
// highest and the lowest, and say how many are left out.
describe('allowanceExample — opptil fire spillere vises alle', () => {
  const p = (id: string, hcpIndex: number): AllowanceExamplePlayer => ({
    id,
    name: id,
    hcpIndex,
    gender: 'mens',
  });
  const four = [p('a', 12.0), p('b', 25.0), p('c', 5.0), p('d', 18.0)];

  it('1, 3, 4 and 5 players give 1, 3, 4 and 2 rows', () => {
    const rows = (n: number) =>
      allowanceExample({ players: [...four, p('e', 30.0)].slice(0, n), tee, pct: 90 })!.rows.length;
    expect([rows(1), rows(3), rows(4), rows(5)]).toEqual([1, 3, 4, 2]);
  });

  it('shows all four, highest handicap first', () => {
    const result = allowanceExample({ players: four, tee, pct: 90 });
    expect(result!.rows.map((r) => r.playerId)).toEqual(['b', 'd', 'a', 'c']);
    expect(result!.hiddenCount).toBe(0);
  });

  it('equal indexes keep the selected order', () => {
    const result = allowanceExample({
      players: [p('x', 12.0), p('y', 20.0), p('z', 12.0)],
      tee,
      pct: 90,
    });
    expect(result!.rows.map((r) => r.playerId)).toEqual(['y', 'x', 'z']);
  });

  it('more than four: the highest and the lowest, and the rest counted', () => {
    const result = allowanceExample({
      players: [...four, p('e', 30.0), p('f', 8.0)],
      tee,
      pct: 90,
    });
    expect(result!.rows.map((r) => r.playerId)).toEqual(['e', 'c']);
    expect(result!.hiddenCount).toBe(4);
  });

  it('the cap counts players with numbers: an unrated fifth does not hide anyone', () => {
    const noRating = { ...p('e', 30.0), ratings: { ...GUL_MENS_ONLY, slope_mens: null } };
    const result = allowanceExample({ players: [...four, noRating], tee, pct: 90 });
    expect(result!.rows).toHaveLength(4);
    expect(result!.hiddenCount).toBe(0);
  });

  it('one or two players give hiddenCount 0', () => {
    expect(allowanceExample({ players: [jonas], tee, pct: 90 })!.hiddenCount).toBe(0);
    expect(allowanceExample({ players: [jonas, marte], tee, pct: 90 })!.hiddenCount).toBe(0);
  });
});
