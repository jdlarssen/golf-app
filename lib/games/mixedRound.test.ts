// Type A tests for the setup of the round with new teams along the way (#3209):
// what the reader takes, what it refuses, and the two ready setups.

import { describe, expect, it } from 'vitest';
import {
  buildMixedRoundConfig,
  matchupsForPart,
  MIXED_ROUND_READY_SETUPS,
  readMixedRoundConfig,
  type MixedRoundConfig,
  type MixedRoundPart,
} from './mixedRound';

/** The example in the contract, as it is stored in `games.mode_config`. */
const STORED = {
  kind: 'mixed_round',
  team_size: 1,
  teams_count: 4,
  scoring: 'net',
  allowance: { best_ball: 90, own: 100 },
  withdrawal: 'play_on',
  parts: [
    { from: 1, to: 9, game: 'best_ball', pairing: '12-34', per: 'hole', points: 1 },
    { from: 10, to: 18, game: 'all', per: 'hole', tie: 'carry', points: 1 },
  ],
};

const BEST_BALL_1_9 = STORED.parts[0];
const ALL_10_18 = STORED.parts[1];
const SINGLES_10_18 = {
  from: 10,
  to: 18,
  game: 'singles',
  pairing: '13-24',
  per: 'hole',
  tie: 'none',
  points: 1,
};

const withParts = (...parts: unknown[]) => ({ ...STORED, parts });
/** The stored round with another second part. */
const withSecond = (part: unknown) => withParts(BEST_BALL_1_9, part);
const without = (value: object, key: string) =>
  Object.fromEntries(Object.entries(value).filter(([k]) => k !== key));

describe('readMixedRoundConfig', () => {
  it('gives the stored setup back unchanged', () => {
    expect(readMixedRoundConfig(STORED)).toBe(STORED);
  });

  it.each<[string, unknown]>([
    ['singles', withSecond(SINGLES_10_18)],
    ['half the points in singles', withSecond({ ...SINGLES_10_18, tie: 'half' })],
    ['one sum for the part', withSecond({ ...ALL_10_18, per: 'part', tie: 'half', points: 5 })],
    ['a part of one hole', withParts(
      BEST_BALL_1_9,
      { ...ALL_10_18, to: 10, tie: 'none' },
      { ...ALL_10_18, from: 11 },
    )],
    ['two equal parts next to each other', withParts(
      { ...BEST_BALL_1_9, to: 4 },
      { ...BEST_BALL_1_9, from: 5 },
      ALL_10_18,
    )],
    ['gross, 0 % and stop', {
      ...STORED,
      scoring: 'gross',
      allowance: { best_ball: 0, own: 0 },
      withdrawal: 'stop',
    }],
  ])('takes %s', (_name, raw) => {
    expect(readMixedRoundConfig(raw)).toBe(raw);
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['an array', [STORED]],
    ['another format', { ...STORED, kind: 'mini_cup' }],
    // A key or a value this build does not know.
    ['an unknown key at the top', { ...STORED, advance: 'last_hole_won' }],
    ['an unknown key in the allowance', {
      ...STORED,
      allowance: { ...STORED.allowance, foursomes: 50 },
    }],
    ['an unknown key in a part', withSecond({ ...ALL_10_18, advance: 'last_hole_won' })],
    ['foursomes', withParts({ ...BEST_BALL_1_9, game: 'foursomes' }, ALL_10_18)],
    ['an unknown scoring', { ...STORED, scoring: 'stableford' }],
    ['an unknown withdrawal rule', { ...STORED, withdrawal: 'pause' }],
    ['an unknown per', withSecond({ ...ALL_10_18, per: 'round' })],
    ['an unknown tie rule', withSecond({ ...ALL_10_18, tie: 'last_hole_won' })],
    // Who plays with whom.
    ['a pairing outside the three', withParts({ ...BEST_BALL_1_9, pairing: '21-34' }, ALL_10_18)],
    ['the pairing 0', withParts({ ...BEST_BALL_1_9, pairing: 0 }, ALL_10_18)],
    ['the winner of an earlier part', withSecond({ ...SINGLES_10_18, pairing: { winner_of: 0 } })],
    ['the loser of an earlier part', withSecond({ ...SINGLES_10_18, pairing: { loser_of: 0 } })],
    ['the key winner_of', withSecond({ ...SINGLES_10_18, winner_of: 0 })],
    ['the key loser_of', withSecond({ ...SINGLES_10_18, loser_of: 0 })],
    ['a missing pairing in best ball', withParts(without(BEST_BALL_1_9, 'pairing'), ALL_10_18)],
    ['a pairing when all play against all', withSecond({ ...ALL_10_18, pairing: '12-34' })],
    // The holes.
    ['a gap between two parts', withSecond({ ...ALL_10_18, from: 11 })],
    ['two parts on one hole', withSecond({ ...ALL_10_18, from: 9 })],
    ['missing holes at the start', withParts({ ...BEST_BALL_1_9, from: 2 }, ALL_10_18)],
    ['missing holes at the end', withSecond({ ...ALL_10_18, to: 17 })],
    ['a hole 19', withSecond({ ...ALL_10_18, to: 19 })],
    ['half a hole', withParts(
      { ...BEST_BALL_1_9, to: 8.5 },
      { ...ALL_10_18, from: 9.5 },
    )],
    ['a part that ends before it starts', withParts(
      BEST_BALL_1_9,
      { ...ALL_10_18, to: 9, tie: 'none' },
      ALL_10_18,
    )],
    ['parts that are not in order', withParts(ALL_10_18, BEST_BALL_1_9)],
    ['no parts', withParts()],
    ['parts that are not a list', { ...STORED, parts: { 0: BEST_BALL_1_9, 1: ALL_10_18 } }],
    // Rules that do not go together.
    ['moved points in singles', withSecond({ ...SINGLES_10_18, tie: 'carry' })],
    ['moved points in one sum', withSecond({ ...ALL_10_18, per: 'part' })],
    ['moved points on one hole', withParts(
      BEST_BALL_1_9,
      { ...ALL_10_18, to: 10 },
      { ...ALL_10_18, from: 11 },
    )],
    ['a tie rule in best ball', withParts({ ...BEST_BALL_1_9, tie: 'none' }, ALL_10_18)],
    ['a missing tie rule in singles', withSecond(without(SINGLES_10_18, 'tie'))],
    ['a missing tie rule when all play against all', withSecond(without(ALL_10_18, 'tie'))],
    ['one sum for one hole', withParts(
      BEST_BALL_1_9,
      { ...ALL_10_18, to: 10, tie: 'none', per: 'part' },
      { ...ALL_10_18, from: 11 },
    )],
    // The numbers.
    ['0 points', withSecond({ ...ALL_10_18, points: 0 })],
    ['6 points', withSecond({ ...ALL_10_18, points: 6 })],
    ['2.5 points', withSecond({ ...ALL_10_18, points: 2.5 })],
    ['101 %', { ...STORED, allowance: { best_ball: 90, own: 101 } }],
    ['a negative allowance', { ...STORED, allowance: { best_ball: -1, own: 100 } }],
    ['half a per cent', { ...STORED, allowance: { best_ball: 90.5, own: 100 } }],
    ['one missing allowance', { ...STORED, allowance: { best_ball: 90 } }],
    ['no allowance', without(STORED, 'allowance')],
    ['two per team', { ...STORED, team_size: 2 }],
    ['a missing number of teams', without(STORED, 'teams_count')],
  ])('refuses %s', (_name, raw) => {
    expect(readMixedRoundConfig(raw)).toBeNull();
  });
});

describe('buildMixedRoundConfig', () => {
  const parts = STORED.parts as MixedRoundPart[];

  it('gives the defaults for what is not chosen', () => {
    expect(buildMixedRoundConfig({ parts })).toStrictEqual(STORED);
  });

  it('gives the default for an allowance that is there without a value', () => {
    const own = buildMixedRoundConfig({ parts, allowance: { best_ball: undefined, own: 95 } });
    expect(own.allowance).toStrictEqual({ best_ball: 90, own: 95 });
    const bestBall = buildMixedRoundConfig({ parts, allowance: { best_ball: 0, own: undefined } });
    expect(bestBall.allowance).toStrictEqual({ best_ball: 0, own: 100 });
  });

  it('keeps every choice', () => {
    expect(
      buildMixedRoundConfig({
        parts,
        scoring: 'gross',
        allowance: { best_ball: 85, own: 95 },
        withdrawal: 'stop',
      }),
    ).toStrictEqual({
      ...STORED,
      scoring: 'gross',
      allowance: { best_ball: 85, own: 95 },
      withdrawal: 'stop',
    });
  });
});

describe('MIXED_ROUND_READY_SETUPS', () => {
  const bestBall = (from: number, to: number, pairing: string) => ({
    from,
    to,
    game: 'best_ball',
    pairing,
    per: 'hole',
    points: 1,
  });
  const all = (from: number, to: number) => ({
    from,
    to,
    game: 'all',
    per: 'hole',
    tie: 'none',
    points: 1,
  });

  it('6 + 6 + 6 is best ball with the three pairings in turn', () => {
    expect(MIXED_ROUND_READY_SETUPS.six_six_six).toStrictEqual({
      ...STORED,
      parts: [bestBall(1, 6, '12-34'), bestBall(7, 12, '13-24'), bestBall(13, 18, '14-23')],
    });
  });

  it('3 × 6 has the six parts of the table', () => {
    expect(MIXED_ROUND_READY_SETUPS.three_by_six).toStrictEqual({
      ...STORED,
      parts: [
        bestBall(1, 3, '12-34'),
        all(4, 6),
        bestBall(7, 9, '13-24'),
        {
          from: 10,
          to: 12,
          game: 'singles',
          pairing: '14-23',
          per: 'hole',
          tie: 'none',
          points: 1,
        },
        bestBall(13, 15, '14-23'),
        all(16, 18),
      ],
    });
  });

  it.each([
    ['six_six_six', 6],
    ['three_by_six', 3],
  ] as const)('%s can be stored, and every pair is a team on %i holes', (name, holes) => {
    const setup: MixedRoundConfig = MIXED_ROUND_READY_SETUPS[name];
    expect(readMixedRoundConfig(setup)).toBe(setup);

    const holesAsTeam: Record<string, number> = {};
    for (const part of setup.parts) {
      if (part.game !== 'best_ball') continue;
      for (const team of matchupsForPart(part)[0]) {
        const pair = team.join('+');
        holesAsTeam[pair] = (holesAsTeam[pair] ?? 0) + part.to - part.from + 1;
      }
    }
    expect(holesAsTeam).toStrictEqual({
      '1+2': holes, '3+4': holes, '1+3': holes, '2+4': holes, '1+4': holes, '2+3': holes,
    });
  });
});

describe('matchupsForPart', () => {
  const part = (fields: object) => ({ from: 1, to: 18, per: 'hole', points: 1, ...fields }) as MixedRoundPart;

  it.each<[string, MixedRoundPart, number[][][]]>([
    ['best ball 1', part({ game: 'best_ball', pairing: '12-34' }), [[[1, 2], [3, 4]]]],
    ['best ball 2', part({ game: 'best_ball', pairing: '13-24' }), [[[1, 3], [2, 4]]]],
    ['best ball 3', part({ game: 'best_ball', pairing: '14-23' }), [[[1, 4], [2, 3]]]],
    ['singles 1', part({ game: 'singles', pairing: '12-34', tie: 'none' }), [[[1], [2]], [[3], [4]]]],
    ['singles 3', part({ game: 'singles', pairing: '14-23', tie: 'none' }), [[[1], [4]], [[2], [3]]]],
    ['all against all', part({ game: 'all', tie: 'none' }), [[[1], [2], [3], [4]]]],
  ])('%s', (_name, given, matches) => {
    expect(matchupsForPart(given)).toStrictEqual(matches);
  });
});
