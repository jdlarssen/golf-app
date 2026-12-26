import { describe, expect, it } from 'vitest';
import { mixedRoundResult } from '@/lib/games/__fixtures__/mixedRound';
import { buildShareCardData } from '@/lib/games/buildShareCardData';
import { PLACE_TIER, medalRank, nobodyWon, podiumFor, podiumPlace, type PodiumRow } from './podium';
import { soloResultBoard, teamResultBoard } from './resultBoard';
import type {
  AceyDeuceyResult,
  BestBallResult,
  BingoBangoBongoResult,
  ModeResult,
  NassauResult,
  NinesResult,
  PatsomeResult,
  RoundRobinResult,
  ShambleResult,
  SkinsResult,
  SoloStrokeplayResult,
  StablefordSoloResult,
  StablefordTeamResult,
  TexasScrambleResult,
  WolfResult,
} from '@/lib/scoring/modes/types';

// Type A (#2756): the top of the finished board comes from the same fields as
// the format's own row, in the engine's order, with no sorting of its own.

const solo = (rows: [string, number, number, number?][]): StablefordSoloResult =>
  ({
    kind: 'stableford',
    variant: 'solo',
    holes: [],
    players: rows.map(([userId, totalPoints, rank, holesPlayed = 18]) => ({
      userId,
      totalPoints,
      rank,
      holesPlayed,
      tiedWith: [],
      decidedBy: null,
    })),
  }) as unknown as StablefordSoloResult;

const STABLEFORD = solo([
  ['a', 38, 1],
  ['b', 34, 2],
  ['c', 34, 2],
  ['d', 31, 4],
  ['e', 29, 5],
]);

const figures = (rows: readonly PodiumRow[] | undefined) => rows?.map((row) => row.total);

describe('podiumFor: the same number as the row', () => {
  it('solo stableford: the points the board shows', () => {
    const podium = podiumFor(STABLEFORD)!;
    const board = soloResultBoard(STABLEFORD, []);
    expect(figures(podium.rows)).toEqual(board.rows.slice(0, 3).map((row) => row.total));
    expect(podium.rows[0]).toMatchObject({ rank: 1, tied: false, memberIds: ['a'], unit: 'points', teamNumber: null });
  });

  it.each([
    ['net', 'gross_to_net' as const, 'net'],
    ['net to par', 'net_to_par' as const, 'toPar'],
  ])('solo strokeplay on %s', (_name, ranking, unit) => {
    const result = {
      kind: 'solo_strokeplay',
      ranking,
      holes: [],
      players: [
        { userId: 'a', rank: 1, holesPlayed: 18, totalNetStrokes: 68, netToPar: -4, tiedWith: [], decidedBy: null },
        { userId: 'b', rank: 2, holesPlayed: 18, totalNetStrokes: 70, netToPar: -2, tiedWith: [], decidedBy: null },
      ],
    } as unknown as SoloStrokeplayResult;
    const podium = podiumFor(result)!;
    expect(figures(podium.rows)).toEqual(soloResultBoard(result, []).rows.map((row) => row.total));
    expect(podium.rows[0].unit).toBe(unit);
  });

  const teamCases: [string, ModeResult, string][] = [
    [
      'texas',
      {
        kind: 'texas_scramble',
        holes: [],
        teams: [
          { teamNumber: 3, rank: 1, totalNet: 62, toPar: -10, teamHandicap: 7, members: [{ userId: 'a' }, { userId: 'b' }], holes: [{ strokes: 4 }], missingHoles: [], decidedBy: null },
          { teamNumber: 1, rank: 2, totalNet: 63, toPar: -9, teamHandicap: 8, members: [{ userId: 'c' }], holes: [{ strokes: 4 }], missingHoles: [], decidedBy: null },
        ],
      } as unknown as TexasScrambleResult,
      'net',
    ],
    [
      'best ball',
      {
        kind: 'best_ball',
        holes: [],
        teams: [
          { teamNumber: 2, rank: 1, total: 60, toPar: -12, playerIds: ['a', 'b'], holes: [{ bestNet: 4 }], missingHoles: [], decidedBy: null },
          { teamNumber: 1, rank: 2, total: 61, toPar: -11, playerIds: ['c', 'd'], holes: [{ bestNet: 4 }], missingHoles: [], decidedBy: null },
        ],
      } as unknown as BestBallResult,
      'net',
    ],
    [
      'shamble',
      {
        kind: 'shamble',
        scoring: 'gross',
        count: 2,
        holes: [],
        teams: [
          { teamNumber: 1, rank: 1, totalScore: 130, toPar: -14, members: ['a', 'b'], holesCounted: 18, decidedBy: null },
          { teamNumber: 2, rank: 2, totalScore: 133, toPar: -11, members: ['c', 'd'], holesCounted: 18, decidedBy: null },
        ],
      } as unknown as ShambleResult,
      'gross',
    ],
    [
      'team stableford',
      {
        kind: 'stableford',
        variant: 'team',
        holes: [],
        teams: [
          { teamNumber: 2, rank: 1, totalPoints: 71, playerIds: ['a', 'b'], holes: [{ players: [{ gross: 4 }] }], decidedBy: null },
          { teamNumber: 1, rank: 2, totalPoints: 66, playerIds: ['c', 'd'], holes: [{ players: [{ gross: 5 }] }], decidedBy: null },
        ],
      } as unknown as StablefordTeamResult,
      'points',
    ],
  ];

  it.each(teamCases)('%s: the team board\'s total, not the card\'s score', (_name, result, unit) => {
    const board = teamResultBoard(result as never, () => '');
    const podium = podiumFor(result)!;
    expect(figures(podium.rows)).toEqual(board.rows.map((row) => row.total));
    expect(podium.rows[0].unit).toBe(unit);
    expect(podium.rows[0].teamNumber).toBe(board.rows[0].teamNumber);
    expect(podium.rows[0].memberIds).toEqual(board.rows[0].memberIds);
  });

  it('a team strokeplay game: never the card\'s against-par figure', () => {
    // The card says −10 on this team; the board says 62 netto.
    const [, result] = teamCases[0];
    const card = buildShareCardData({
      result,
      nameByUserId: new Map(),
      sharerId: null,
      parByHole: new Map([[1, 72]]),
      sideWinners: [],
    });
    expect(card.podium[0].score.kind).toBe('vsPar');
    expect(podiumFor(result)!.rows[0]).toMatchObject({ total: 62, unit: 'net' });
  });

  const fieldCases: [string, ModeResult, number, string][] = [
    ['wolf', { kind: 'wolf', players: [{ userId: 'a', rank: 1, totalPoints: 14 }] } as unknown as WolfResult, 14, 'points'],
    ['bingo bango bongo', { kind: 'bingo_bango_bongo', players: [{ userId: 'a', rank: 1, totalPoints: 9 }] } as unknown as BingoBangoBongoResult, 9, 'points'],
    ['nines', { kind: 'nines', players: [{ userId: 'a', rank: 1, totalPoints: 40 }] } as unknown as NinesResult, 40, 'points'],
    ['round robin', { kind: 'round_robin', players: [{ userId: 'a', rank: 1, totalHoleWins: 7 }] } as unknown as RoundRobinResult, 7, 'holes'],
    ['acey deucey', { kind: 'acey_deucey', players: [{ userId: 'a', rank: 1, total: -3 }] } as unknown as AceyDeuceyResult, -3, 'points'],
    ['skins', { kind: 'skins', players: [{ userId: 'a', rank: 1, totalSkins: 6 }] } as unknown as SkinsResult, 6, 'skins'],
    ['nassau', { kind: 'nassau', players: [{ userId: 'a', rank: 1, units: 2 }] } as unknown as NassauResult, 2, 'points'],
    ['patsome', { kind: 'patsome', scoring: 'net', teams: [{ teamNumber: 4, rank: 1, totalPoints: 41, playerIds: ['a', 'b'] }] } as unknown as PatsomeResult, 41, 'points'],
  ];

  it.each(fieldCases)('%s: the field its view shows', (_name, result, total, unit) => {
    expect(podiumFor(result)!.rows[0]).toMatchObject({ total, unit, rank: 1 });
  });
});

describe('podiumFor: the rows', () => {
  it('stops at three rows, in the engine\'s order', () => {
    expect(podiumFor(STABLEFORD)!.rows.map((row) => row.memberIds[0])).toEqual(['a', 'b', 'c']);
  });

  it('marks a shared place from the rank, not the position (#1372)', () => {
    const { rows } = podiumFor(STABLEFORD)!;
    expect(rows.map((row) => [row.rank, row.tied])).toEqual([
      [1, false],
      [2, true],
      [2, true],
    ]);
  });

  it('names every winner, also past the third row', () => {
    const tied = solo([
      ['a', 36, 1],
      ['b', 36, 1],
      ['c', 36, 1],
      ['d', 36, 1],
      ['e', 30, 5],
    ]);
    const podium = podiumFor(tied)!;
    expect(podium.rows).toHaveLength(3);
    expect(podium.winners.map((row) => row.memberIds[0])).toEqual(['a', 'b', 'c', 'd']);
    expect(podium.winners.every((row) => row.tied)).toBe(true);
  });

  it('one or two rows give one or two rows, and nothing empty', () => {
    expect(podiumFor(solo([['a', 38, 1]]))!.rows).toHaveLength(1);
    expect(podiumFor(solo([['a', 38, 1], ['b', 34, 2]]))!.rows).toHaveLength(2);
  });
});

describe('podiumFor: Byttelag (#3209)', () => {
  const lines = (withdrawn: string[] = []) =>
    podiumFor(mixedRoundResult({ withdrawn }))!.rows.map((r) => [r.memberIds[0], r.rank, r.tied, r.total, r.unit]);

  it('the points with their half, and two with the same points share the place', () => {
    expect(lines()).toEqual([
      ['a', 1, false, 7.5, 'points'],
      ['c', 2, true, 5, 'points'],
      ['d', 2, true, 5, 'points'],
    ]);
  });

  it('a withdrawn player keeps the points and is not on it', () => {
    expect(lines(['a'])).toEqual([
      ['c', 1, true, 5, 'points'],
      ['d', 1, true, 5, 'points'],
      ['b', 3, false, 2.5, 'points'],
    ]);
    expect(podiumFor(mixedRoundResult({ withdrawn: ['a'] }))!.winners.map((r) => r.memberIds[0])).toEqual(['c', 'd']);
    expect(lines(['a', 'c']).map(([id]) => id)).toEqual(['d', 'b']);
  });
});

describe('podiumFor: no top to show', () => {
  it.each(['singles_matchplay', 'fourball_matchplay', 'foursomes_matchplay', 'mini_cup'])('%s', (kind) => {
    expect(podiumFor({ kind } as unknown as ModeResult)).toBeNull();
  });

  it('an empty field', () => {
    expect(podiumFor(solo([]))).toBeNull();
  });

  it('a league flight, alone or with others (#2712, #2850)', () => {
    const alone = solo([['a', 34, 1]]);
    const two = solo([['a', 34, 1], ['b', 30, 2]]);
    const four = solo([['a', 34, 1], ['b', 30, 2], ['c', 28, 3], ['d', 20, 4]]);
    expect(podiumFor(alone, { leagueFlight: true })).toBeNull();
    expect(podiumFor(two, { leagueFlight: true })).toBeNull();
    expect(podiumFor(four, { leagueFlight: true })).toBeNull();
    // Outside a league the same fields keep their podium.
    expect(podiumFor(alone, { leagueFlight: false })).not.toBeNull();
    expect(podiumFor(two)).not.toBeNull();
  });

  it('skins where nobody took a skin', () => {
    const result = {
      kind: 'skins',
      players: [
        { userId: 'a', rank: 1, totalSkins: 0 },
        { userId: 'b', rank: 1, totalSkins: 0 },
      ],
    } as unknown as SkinsResult;
    expect(podiumFor(result)).toBeNull();
  });

  it('nassau with every section halved', () => {
    const result = {
      kind: 'nassau',
      players: [
        { userId: 'a', rank: 1, units: 0 },
        { userId: 'b', rank: 1, units: 0 },
      ],
    } as unknown as NassauResult;
    expect(podiumFor(result)).toBeNull();
  });

  it('a to-par board with everyone on par still has a top', () => {
    const result = {
      kind: 'solo_strokeplay',
      ranking: 'net_to_par',
      holes: [],
      players: [
        { userId: 'a', rank: 1, holesPlayed: 18, totalNetStrokes: 72, netToPar: 0, tiedWith: [], decidedBy: null },
        { userId: 'b', rank: 1, holesPlayed: 18, totalNetStrokes: 72, netToPar: 0, tiedWith: [], decidedBy: null },
      ],
    } as unknown as SoloStrokeplayResult;
    expect(podiumFor(result)!.winners).toHaveLength(2);
  });

  it('bingo bango bongo with no points handed out', () => {
    const result = {
      kind: 'bingo_bango_bongo',
      players: [
        { userId: 'a', rank: 1, totalPoints: 0 },
        { userId: 'b', rank: 1, totalPoints: 0 },
      ],
    } as unknown as BingoBangoBongoResult;
    expect(podiumFor(result)).toBeNull();
  });
});

describe('nobodyWon (audit 2026-11-20): the podiums say «ingen vinner»', () => {
  it('is true when every competitor is on zero of something you win', () => {
    const skins = {
      kind: 'skins',
      players: [
        { userId: 'a', rank: 1, totalSkins: 0 },
        { userId: 'b', rank: 1, totalSkins: 0 },
      ],
    } as unknown as SkinsResult;
    expect(nobodyWon(skins)).toBe(true);
  });

  it('is false once one competitor has won something', () => {
    const skins = {
      kind: 'skins',
      players: [
        { userId: 'a', rank: 1, totalSkins: 1 },
        { userId: 'b', rank: 2, totalSkins: 0 },
      ],
    } as unknown as SkinsResult;
    expect(nobodyWon(skins)).toBe(false);
  });

  it('is false for everyone on par on a to-par board, and for a league flight', () => {
    const toPar = {
      kind: 'solo_strokeplay',
      ranking: 'net_to_par',
      holes: [],
      players: [
        { userId: 'a', rank: 1, holesPlayed: 18, totalNetStrokes: 72, netToPar: 0, tiedWith: [], decidedBy: null },
        { userId: 'b', rank: 1, holesPlayed: 18, totalNetStrokes: 72, netToPar: 0, tiedWith: [], decidedBy: null },
      ],
    } as unknown as SoloStrokeplayResult;
    expect(nobodyWon(toPar)).toBe(false);
    // A league flight has no podium, but somebody still won points.
    expect(nobodyWon(solo([['a', 34, 1], ['b', 30, 2]]))).toBe(false);
  });

  it('modified stableford: 0 is a real score (par), so everyone on 0 is a tie, not «Ingen vinner»', () => {
    const zeros = solo([['a', 0, 1], ['b', 0, 1]]);
    expect(nobodyWon(zeros, { modifiedStableford: true })).toBe(false);
    expect(podiumFor(zeros, { modifiedStableford: true })).not.toBeNull();
    // The standard table: 0 points is nothing won.
    expect(nobodyWon(zeros)).toBe(true);
    expect(podiumFor(zeros)).toBeNull();
  });

  it('is false for the match play family and an empty field', () => {
    const empty = solo([]);
    expect(nobodyWon(empty)).toBe(false);
  });
});

describe('the medallion follows the place', () => {
  it('clamps to the three places and gives the tier', () => {
    expect([1, 2, 3, 9].map(podiumPlace)).toEqual([1, 2, 3, 3]);
    expect(PLACE_TIER[podiumPlace(2)]).toBe('silver');
  });

  it('a row gets silver or bronze from its place, also a shared one', () => {
    expect([1, 2, 3, 4].map((rank) => medalRank(rank, true))).toEqual([null, 2, 3, null]);
    expect(medalRank(2, false)).toBeNull();
  });
});
