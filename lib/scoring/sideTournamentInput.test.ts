import { describe, it, expect } from 'vitest';
import { buildCourseArrays, buildSideTournamentInput, mapSideWinners, playerParsByHole } from './sideTournamentInput';
import type { TeamLine } from '@/lib/leaderboard';
import type { SideWinnerRow } from '@/app/[locale]/games/[id]/leaderboard/leaderboardTypes';

// Dense 18-hole course fixture: par cycles 3/4/5, SI = hole number reversed
// enough to be non-trivial (SI = 19 - holeNumber → SI 1 on hole 18).
const dense = Array.from({ length: 18 }, (_, i) => ({
  holeNumber: i + 1,
  par: [3, 4, 5][i % 3],
  strokeIndex: 19 - (i + 1),
}));

describe('buildCourseArrays', () => {
  it('builds dense 18-element arrays indexed by hole-1', () => {
    const { coursePars, courseStrokeIndices, siByHole } = buildCourseArrays(dense);
    expect(coursePars).toHaveLength(18);
    expect(courseStrokeIndices).toHaveLength(18);
    // coursePars[0] is hole 1's par.
    expect(coursePars[0]).toBe(3);
    expect(coursePars[1]).toBe(4);
    expect(coursePars[2]).toBe(5);
    // courseStrokeIndices[17] is hole 18's SI (= 1 here).
    expect(courseStrokeIndices[17]).toBe(1);
    expect(siByHole.get(18)).toBe(1);
    expect(siByHole.size).toBe(18);
  });

  it('resolves by hole-number regardless of row order', () => {
    const shuffled = [dense[5], dense[0], dense[17], ...dense.slice(1, 5), ...dense.slice(6, 17)];
    const { coursePars, courseStrokeIndices } = buildCourseArrays(shuffled);
    // Same result as the sorted input — position in the array follows hole-number.
    expect(coursePars).toEqual(buildCourseArrays(dense).coursePars);
    expect(courseStrokeIndices).toEqual(buildCourseArrays(dense).courseStrokeIndices);
  });

  it('falls back to par 4 and SI = hole-number for missing holes', () => {
    // Drop hole 5 (index 4).
    const sparse = dense.filter((h) => h.holeNumber !== 5);
    const { coursePars, courseStrokeIndices, siByHole } = buildCourseArrays(sparse);
    expect(coursePars[4]).toBe(4); // par fallback
    expect(courseStrokeIndices[4]).toBe(5); // SI fallback = the hole's own number
    expect(siByHole.has(5)).toBe(false); // raw map leaves the gap (no baked fallback)
  });

  it('handles an empty course: all pars 4, SI = 1..18, empty map', () => {
    const { coursePars, courseStrokeIndices, siByHole } = buildCourseArrays([]);
    expect(coursePars).toEqual(new Array(18).fill(4));
    expect(courseStrokeIndices).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    expect(siByHole.size).toBe(0);
  });
});

describe('mapSideWinners', () => {
  const row = (
    category: 'longest_drive' | 'closest_to_pin',
    position: number,
    winner: string | null,
  ): SideWinnerRow => ({ category, position, winner_user_id: winner });

  it('keeps only position 1 and 2 rows', () => {
    const rows = [
      row('longest_drive', 0, 'u0'),
      row('longest_drive', 1, 'u1'),
      row('closest_to_pin', 2, 'u2'),
      row('closest_to_pin', 3, 'u3'),
    ];
    const result = mapSideWinners(rows);
    expect(result).toHaveLength(2);
    expect(result.map((w) => w.position)).toEqual([1, 2]);
  });

  it('maps snake_case winner_user_id to camelCase winnerUserId', () => {
    expect(mapSideWinners([row('longest_drive', 1, 'user-abc')])).toEqual([
      { category: 'longest_drive', position: 1, winnerUserId: 'user-abc' },
    ]);
  });

  it('preserves a null winner', () => {
    expect(mapSideWinners([row('closest_to_pin', 2, null)])).toEqual([
      { category: 'closest_to_pin', position: 2, winnerUserId: null },
    ]);
  });

  it('returns an empty array for no qualifying rows', () => {
    expect(mapSideWinners([])).toEqual([]);
    expect(mapSideWinners([row('longest_drive', 0, 'u0')])).toEqual([]);
  });
});

describe('playerParsByHole (audit 2026-11-20)', () => {
  const holes = [
    { holeNumber: 2, parMens: 4, parLadies: 4, parJuniors: 3 },
    { holeNumber: 1, parMens: 4, parLadies: 5, parJuniors: 4 },
  ];

  it("picks the player's own tee par per hole, indexed by hole-1", () => {
    const pars = playerParsByHole(holes, 'ladies');
    expect(pars).toHaveLength(18);
    expect(pars.slice(0, 2)).toEqual([5, 4]);
    expect(playerParsByHole(holes, 'juniors').slice(0, 2)).toEqual([4, 3]);
    expect(playerParsByHole(holes, 'mens').slice(0, 2)).toEqual([4, 4]);
  });

  it("falls back to the men's par for an unknown tee, and to 4 for a missing hole", () => {
    const pars = playerParsByHole(holes, null);
    expect(pars.slice(0, 2)).toEqual([4, 4]);
    // Same fallback as `buildCourseArrays`' coursePars.
    expect(pars[17]).toBe(4);
  });
});

describe('buildSideTournamentInput', () => {
  const cell = (userId: string, gross: number, net: number, par: number) => ({
    userId,
    gross,
    extraStrokes: gross - net,
    net,
    isContributor: true,
    par,
  });
  const line = (teamNumber: number, userId: string, holes: TeamLine['holes']): TeamLine => ({
    teamNumber,
    players: [{ userId, name: userId, nickname: null, teamNumber, courseHandicap: 0 }],
    holes,
    total: 0,
    missingHoles: [],
    toPar: null,
    rank: teamNumber,
    tiedWith: [],
  });
  const row = (holeNumber: number, teamNet: number, cells: ReturnType<typeof cell>[]) => ({
    holeNumber,
    par: 4,
    strokeIndex: holeNumber,
    teamNet,
    contributorIds: cells.map((c) => c.userId),
    players: cells,
  });
  const nulls = (n: number) => Array<null>(n).fill(null);

  it('builds the input in team order, by hole number, with a net of 0 kept as 0', () => {
    // Team 2 comes first. Team 1 (a) has played holes 1 and 2, net 0 on hole 2 (par 3);
    // team 2 (b) has played hole 1 from a tee where it is par 5.
    const input = buildSideTournamentInput({
      nettoLines: [
        line(2, 'b', [row(1, 4, [cell('b', 4, 4, 5)])]),
        line(1, 'a', [row(1, 4, [cell('a', 5, 4, 4)]), row(2, 0, [cell('a', 1, 0, 3)])]),
      ],
      holes: dense,
      ldCount: 1,
      ctpCount: 0,
      disabledCategories: [],
      sideWinnerRows: [],
    });
    expect(input).toEqual({
      config: { enabled: true, ldCount: 1, ctpCount: 0, disabledCategories: [] },
      teams: [
        { teamId: 1, userIds: ['a'] },
        { teamId: 2, userIds: ['b'] },
      ],
      coursePars: dense.map((h) => h.par),
      courseStrokeIndices: dense.map((h) => h.strokeIndex),
      playerScoresPerHole: [
        { userId: 'a', perHoleGross: [5, 1, ...nulls(16)], perHoleNetto: [4, 0, ...nulls(16)], perHolePar: [4, 3, ...dense.slice(2).map((h) => h.par)] },
        { userId: 'b', perHoleGross: [4, ...nulls(17)], perHoleNetto: [4, ...nulls(17)], perHolePar: [5, ...dense.slice(1).map((h) => h.par)] },
      ],
      nettoBestBallPerHole: [
        { teamId: 1, perHoleNetto: [4, 0, ...nulls(16)] },
        { teamId: 2, perHoleNetto: [4, ...nulls(17)] },
      ],
      sideWinners: [],
    });
  });
});
