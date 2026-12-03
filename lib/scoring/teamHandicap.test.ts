import { describe, it, expect } from 'vitest';
import {
  NGF_SCRAMBLE_WEIGHTS,
  ngfWeightedTeamHandicap,
  scrambleTeamHandicap,
  scrambleHandicapConfig,
  scrambleTeamHandicapFor,
  sideHandicap,
} from './teamHandicap';
import { ambroseDefaultPct } from './modes/ambrose';
import type { GameModeConfig } from './modes/types';
import { averagePctToSumPct } from '@/lib/games/teamHandicapUnit';

// `team_handicap_pct` is stored as a percentage of the SUM, worked out for
// `mode_config.team_size` (#2009, #2566): 80 % of the average at 4 players is
// 20 % of the sum. A team of 3 (#2569) keeps the organiser's «percent of the
// average», so its sum percentage is scaled by configured / actual size.

// The exact answer in integers, as in courseHandicap.test.ts: round half up of
// n / d (d > 0) is floor((2n + d) / (2d)). The rounding goes toward +∞, so
// −2,5 gives −2 (F10).
const roundHalfUpExact = (n: number, d: number): number => Math.floor((2 * n + d) / (2 * d));

describe('scrambleTeamHandicap — full team', () => {
  it.each([
    // combined, sumPct, size → round(combined × sumPct / 100)
    { combined: 100, sumPct: 20, size: 4, expected: 20 },
    { combined: 100, sumPct: 10, size: 4, expected: 10 },
    { combined: 60, sumPct: 25, size: 2, expected: 15 },
    { combined: 30, sumPct: 100, size: 3, expected: 30 },
    { combined: 77, sumPct: 12.5, size: 4, expected: 10 }, // 9.625 → 10
    { combined: 0, sumPct: 20, size: 4, expected: 0 },
  ])('$size players, $sumPct % of sum, CH sum $combined → $expected', (c) => {
    expect(scrambleTeamHandicap(c.combined, c.sumPct, c.size, c.size)).toBe(c.expected);
  });

  // #3061: compares with the exact answer, not with `Math.round`, which lost
  // a half in floating point (F35).
  it('gives combined × pct / 100 rounded half up for any full team', () => {
    // [pct, the same pct as tenths]
    const pcts: [number, number][] = [
      [0, 0], [10, 100], [12.5, 125], [15, 150], [20, 200], [25, 250], [33.3, 333], [100, 1000],
    ];
    for (let combined = 0; combined <= 160; combined += 7) {
      for (const [pct, pctTenths] of pcts) {
        for (const size of [2, 3, 4]) {
          expect(scrambleTeamHandicap(combined, pct, size, size)).toBe(
            roundHalfUpExact(combined * pctTenths, 1000),
          );
        }
      }
    }
  });
});

describe('scrambleTeamHandicap — short team keeps the percent of the average', () => {
  it('4-player game, 80 % of average (stored 20): team of 4 on 10/20/30/40 → 20', () => {
    expect(scrambleTeamHandicap(100, 20, 4, 4)).toBe(20);
  });

  it('4-player game, 80 % of average (stored 20): team of 3 on 10/20/30 → 16 (average 20 × 0.8)', () => {
    expect(scrambleTeamHandicap(60, 20, 4, 3)).toBe(16);
  });

  it('Ambrose default at 4 (12.5 %): team of 3 gets exactly the Ambrose rule for 3', () => {
    // 12.5 % of sum at 4 = 50 % of average = ambroseDefaultPct(3) of the sum (16.67 %).
    const combined = 66;
    expect(scrambleTeamHandicap(combined, ambroseDefaultPct(4), 4, 3)).toBe(
      Math.round((combined * ambroseDefaultPct(3)) / 100),
    );
    expect(scrambleTeamHandicap(combined, ambroseDefaultPct(4), 4, 3)).toBe(11);
  });

  it('3-player game, team of 2: 100 % of average is the average × 1', () => {
    // stored 33.33 % of sum at 3 = 100 % of average; team of 2 on 12/18 → 15
    expect(scrambleTeamHandicap(30, 100 / 3, 3, 2)).toBe(15);
  });

  it('Texas NGF 10 % of sum at 4 is NOT swapped for the 3-player table: stays 40 % of average', () => {
    // 40 % of average 20 = 8, not NGF's 15 % of sum (9)
    expect(scrambleTeamHandicap(60, 10, 4, 3)).toBe(8);
  });

  it('0 % stays 0 (gross mode) for a short team', () => {
    expect(scrambleTeamHandicap(60, 0, 4, 3)).toBe(0);
  });
});

describe('scrambleTeamHandicap — defensive input', () => {
  it('an empty team (0 actual players) gives 0 rather than NaN/Infinity', () => {
    expect(scrambleTeamHandicap(0, 20, 4, 0)).toBe(0);
  });

  it('falls back to the plain expression when the configured size is missing/invalid', () => {
    expect(scrambleTeamHandicap(60, 20, 0, 3)).toBe(12);
  });
});

// #2997 (F16/F25): a team's handicap is taken of the unrounded course
// handicaps when the start froze them for every player, and rounded once at
// the end (NGF 6.2a, avklaring 6.2a/1, s. 55). A team with an integer only
// keeps today's rule.
describe('sideHandicap — unrounded when every player has the frozen value (#2997)', () => {
  const p = (courseHandicap: number, rawCourseHandicap?: number | null) => ({
    courseHandicap,
    rawCourseHandicap,
  });

  it('sums the unrounded values without rounding: 9,513 + 11,394', () => {
    expect(sideHandicap('sum', [p(10, 9.513), p(11, 11.394)])).toBeCloseTo(20.907, 9);
  });

  it('takes 60/40 of the unrounded values without rounding: 8,4 and 14,4 give 10,8', () => {
    expect(sideHandicap('sixtyForty', [p(8, 8.4), p(14, 14.4)])).toBeCloseTo(10.8, 9);
  });

  it('rounds 60/40 of the integers when a player has no frozen value (today)', () => {
    // 0,6 × 8 + 0,4 × 14 = 10,4 → 10, as before the column.
    expect(sideHandicap('sixtyForty', [p(8, 8.4), p(14, null)])).toBe(10);
    expect(sideHandicap('sixtyForty', [p(8), p(14)])).toBe(10);
  });

  it('sums the integers when a player has no frozen value (today)', () => {
    expect(sideHandicap('sum', [p(10, 9.513), p(11)])).toBe(21);
  });

  it('is 0 for an empty team, and takes 60/40 over the lowest and highest of a draft team', () => {
    expect(sideHandicap('sum', [])).toBe(0);
    expect(sideHandicap('sixtyForty', [])).toBe(0);
    expect(sideHandicap('sixtyForty', [p(10), p(30), p(20)])).toBe(18);
  });

  it('keeps a plus handicap negative', () => {
    expect(sideHandicap('sum', [p(-4, -4.2), p(16, 16.1)])).toBeCloseTo(11.9, 9);
  });

  // #2799: a Texas pair one player short is a team of one. Mutation testing
  // showed no test of that team with the frozen value.
  it('takes the unrounded value for a team of one: 9,6 stays 9,6', () => {
    expect(sideHandicap('sum', [p(10, 9.6)])).toBeCloseTo(9.6, 9);
  });
});

describe('scrambleTeamHandicap on the unrounded sum (#2997, F25)', () => {
  // Texas, two players at 25 %: 9,6 and 11,5 are frozen as 10 and 12. The
  // integers give 25 % of 22 = 5,5 → 6; the rule gives 25 % of 21,1 = 5,275 → 5.
  it('gives the rule’s number for a pair where the integer and the unrounded differ', () => {
    const team = [{ courseHandicap: 10, rawCourseHandicap: 9.6 }, { courseHandicap: 12, rawCourseHandicap: 11.5 }];
    expect(scrambleTeamHandicap(sideHandicap('sum', team), 25, 2, 2)).toBe(5);
    expect(scrambleTeamHandicap(22, 25, 2, 2)).toBe(6);
  });
});

// #3061 (F35): NGF 6.2a (s. 55) rounds a half up, and a plus handicap moves
// toward zero (vedlegg C, s. 76, F10). The Ambrose formula for three stores
// 100 / 6, so a team that is plus 15 together lands on −2,5. In floating
// point that is −2,5000000000000004, which `Math.round` gave as −3.
describe('scrambleTeamHandicap rounds a half up (#3061, F35)', () => {
  it('a team at −15 on the Ambrose formula for three gets −2', () => {
    expect(scrambleTeamHandicap(-15, 100 / 6, 3, 3)).toBe(-2);
  });

  it('a team at −27 at 100 / 6 % gets −4', () => {
    expect(scrambleTeamHandicap(-27, 100 / 6, 4, 4)).toBe(-4);
  });

  it('a team at 15 on the Ambrose formula for three still gets 3', () => {
    expect(scrambleTeamHandicap(15, 100 / 6, 3, 3)).toBe(3);
  });

  // The shares a game can store: whole percent, what `averagePctToSumPct`
  // stores for an average the organiser types (two decimals), and the Ambrose
  // formula for three. Each as an exact fraction [numerator, denominator].
  const shares = new Map<number, [number, number]>();
  for (let pct = 1; pct <= 99; pct++) shares.set(pct, [pct, 1]);
  for (let size = 2; size <= 4; size++) {
    for (let average = 1; average <= 100; average++) {
      const pct = averagePctToSumPct(average, size);
      shares.set(pct, [Math.round(pct * 100), 100]);
    }
  }
  shares.set(ambroseDefaultPct(3), [100, 6]);

  // [configured, actual]: full teams of 4, 3 and 2, and a team one short.
  const SIZES: [number, number][] = [[4, 4], [3, 3], [2, 2], [4, 3], [3, 2], [2, 1]];

  it('matches the exact answer for a whole sum −40 to 216, every share and size', () => {
    let mismatches = 0;
    let checked = 0;
    for (const [pct, [num, den]] of shares) {
      for (const [configured, actual] of SIZES) {
        for (let sum = -40; sum <= 216; sum++) {
          const exact = roundHalfUpExact(sum * num * configured, den * actual * 100);
          if (scrambleTeamHandicap(sum, pct, configured, actual) !== exact) mismatches++;
          checked++;
        }
      }
    }
    expect(checked).toBe(shares.size * 6 * 257);
    expect(mismatches).toBe(0);
  });

  // `sideHandicap` gives the sum of the unrounded course handicaps (#2997),
  // which is a whole number of 1/1130 (index in tenths × slope / 113).
  it('matches the exact answer for an unrounded sum −40 to 60 in steps of 1/1130', () => {
    // 181 million calls. A local binding skips the module's getter on each
    // call, which takes the test from 1,7 s to under one second.
    const teamHandicap = scrambleTeamHandicap;
    let mismatches = 0;
    let checked = 0;
    for (const [pct, [num, den]] of shares) {
      for (const [configured, actual] of SIZES) {
        for (let n = -40 * 1130; n <= 60 * 1130; n++) {
          const exact = roundHalfUpExact(n * num * configured, 1130 * den * actual * 100);
          if (teamHandicap(n / 1130, pct, configured, actual) !== exact) mismatches++;
          checked++;
        }
      }
    }
    expect(checked).toBe(shares.size * 6 * (100 * 1130 + 1));
    expect(mismatches).toBe(0);
  });
});

// #3002 (F23): NGF vedlegg C s. 75 weighs each scramble player, from the
// lowest to the highest handicap: four players 25/20/15/10 %, three 30/20/10 %,
// two 35/15 %. Rounded once, at the end.
describe('ngfWeightedTeamHandicap — NGF vedlegg C, scramble (#3002, F23)', () => {
  it('holds the three rows of the table', () => {
    expect(NGF_SCRAMBLE_WEIGHTS).toEqual({ 2: [35, 15], 3: [30, 20, 10], 4: [25, 20, 15, 10] });
  });

  it.each([
    // 2,5 + 3,6 + 4,05 + 3,9 = 14,05
    { bases: [10, 18, 27, 39], expected: 14 },
    // the order the players come in does not matter
    { bases: [39, 10, 27, 18], expected: 14 },
    // 3 + 3,6 + 2,7 = 9,3
    { bases: [10, 18, 27], expected: 9 },
    // 3,5 + 2,7 = 6,2
    { bases: [10, 18], expected: 6 },
    // four on 20: 20 × 70 % = 14
    { bases: [20, 20, 20, 20], expected: 14 },
    // a plus handicap counts with its sign: −0,7 + 1,5 = 0,8
    { bases: [-2, 10], expected: 1 },
  ])('$bases → $expected', ({ bases, expected }) => {
    expect(ngfWeightedTeamHandicap(bases)).toBe(expected);
  });

  it('rounds half up once: 10 and 11 give 3,5 + 1,65 = 5,15 → 5, 11 and 11 give 5,5 → 6', () => {
    expect(ngfWeightedTeamHandicap([10, 11])).toBe(5);
    expect(ngfWeightedTeamHandicap([11, 11])).toBe(6);
  });

  // #2799: just under a half stays down, so the sum starts at 0.
  it('rounds 4,49 down: 8,5 and 10,1 give 2,975 + 1,515', () => {
    expect(ngfWeightedTeamHandicap([8.5, 10.1])).toBe(4);
  });

  it('has no row for one player or for five: null', () => {
    expect(ngfWeightedTeamHandicap([10])).toBeNull();
    expect(ngfWeightedTeamHandicap([10, 12, 14, 16, 18])).toBeNull();
    expect(ngfWeightedTeamHandicap([])).toBeNull();
  });
});

describe('scrambleTeamHandicapFor — the rule the game was created with (#3002, F23)', () => {
  const p = (courseHandicap: number, rawCourseHandicap?: number | null) => ({
    courseHandicap,
    rawCourseHandicap,
  });
  const four = [p(10), p(18), p(27), p(39)];

  it("'ngf_weighted' weighs each player: 10, 18, 27 and 39 give 14", () => {
    expect(
      scrambleTeamHandicapFor({ team_size: 4, team_handicap_pct: 10, team_handicap_rule: 'ngf_weighted' }, four),
    ).toBe(14);
  });

  it('without the key: today’s share of the sum, 10 % of 94 = 9', () => {
    expect(scrambleTeamHandicapFor({ team_size: 4, team_handicap_pct: 10 }, four)).toBe(9);
    expect(
      scrambleTeamHandicapFor({ team_size: 4, team_handicap_pct: 10, team_handicap_rule: 'sum_pct' }, four),
    ).toBe(9);
  });

  it('a team of three in a game of four takes the row for three: 30/20/10', () => {
    expect(
      scrambleTeamHandicapFor(
        { team_size: 4, team_handicap_pct: 10, team_handicap_rule: 'ngf_weighted' },
        [p(10), p(18), p(27)],
      ),
    ).toBe(9);
  });

  it('a team of two in a game of three takes the row for two: 35/15', () => {
    expect(
      scrambleTeamHandicapFor(
        { team_size: 3, team_handicap_pct: 15, team_handicap_rule: 'ngf_weighted' },
        [p(10), p(18)],
      ),
    ).toBe(6);
  });

  it('weighs the unrounded course handicaps when the start froze them', () => {
    // 9,6 and 19,6: 3,36 + 2,94 = 6,3 → 6. The integers 10 and 20 the start
    // froze give 3,5 + 3 = 6,5 → 7.
    const rule = { team_size: 2, team_handicap_pct: 25, team_handicap_rule: 'ngf_weighted' as const };
    expect(scrambleTeamHandicapFor(rule, [p(10, 9.6), p(20, 19.6)])).toBe(6);
    expect(scrambleTeamHandicapFor(rule, [p(10), p(20)])).toBe(7);
  });

  it('a team outside 2–4 (a draft) keeps the stored share, never divides by zero', () => {
    const rule = { team_size: 4, team_handicap_pct: 10, team_handicap_rule: 'ngf_weighted' as const };
    expect(scrambleTeamHandicapFor(rule, [])).toBe(0);
    expect(scrambleTeamHandicapFor(rule, [p(20)])).toBe(Math.round((20 * 10 * 4) / (1 * 100)));
    expect(scrambleTeamHandicapFor(rule, [p(10), p(10), p(10), p(10), p(10)])).toBe(
      scrambleTeamHandicap(50, 10, 4, 5),
    );
  });
});

// #2799: mutation testing showed no test of this function at all.
describe('scrambleHandicapConfig — the scramble keys for the views', () => {
  it.each<{ config: GameModeConfig; expected: object }>([
    {
      config: { kind: 'texas_scramble', team_size: 2, teams_count: 2, team_handicap_pct: 25, team_handicap_rule: 'ngf_weighted' },
      expected: { team_size: 2, team_handicap_pct: 25, team_handicap_rule: 'ngf_weighted' },
    },
    {
      config: { kind: 'ambrose', team_size: 4, teams_count: 2, team_handicap_pct: 12.5, team_handicap_rule: 'sum_pct' },
      expected: { team_size: 4, team_handicap_pct: 12.5, team_handicap_rule: 'sum_pct' },
    },
    {
      config: { kind: 'florida_scramble', team_size: 3, teams_count: 2, team_handicap_pct: 15, team_handicap_rule: 'sum_pct' },
      expected: { team_size: 3, team_handicap_pct: 15, team_handicap_rule: 'sum_pct' },
    },
  ])('$config.kind keeps its size, percentage and rule', ({ config, expected }) => {
    expect(scrambleHandicapConfig(config)).toEqual(expected);
  });

  it('reads another kind as gross: 0 %', () => {
    const config: GameModeConfig = { kind: 'stableford', team_size: 2, points_table: 'standard' };
    expect(scrambleHandicapConfig(config)).toEqual({ team_size: 2, team_handicap_pct: 0 });
  });
});
