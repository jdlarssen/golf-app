import { describe, it, expect } from 'vitest';
import { supportsHoleSegment } from '@/lib/scoring/modes/types';
import {
  ROUND_MATCH_TYPES,
  suggestMatchPoints,
  validateRoundSetup,
  type RoundGroup,
  type RoundMatch,
  type RoundSetup,
} from './roundBuild';

// Type A (docs/test-discipline.md): the rules for a cup round built from
// matches on any stretch of holes (#3174).

const match = (id: string, overrides: Partial<RoundMatch> = {}): RoundMatch => ({
  id,
  type: 'singles_matchplay',
  holes: { from: 1, to: 18 },
  winPoints: 2,
  tiePoints: 1,
  allowancePct: 100,
  ...overrides,
});

/** Four players, a1/a2 for cup team 1 and b1/b2 for cup team 2. */
const group = (sides: RoundGroup['sides'], suffix = ''): RoundGroup => ({
  players: [
    { userId: `a1${suffix}`, team: 1 },
    { userId: `a2${suffix}`, team: 1 },
    { userId: `b1${suffix}`, team: 2 },
    { userId: `b2${suffix}`, team: 2 },
  ],
  sides,
});

const PAIRS = { side1: ['a1', 'a2'], side2: ['b1', 'b2'] };

const setup = (overrides: Partial<RoundSetup> = {}): RoundSetup => ({
  teamBall: [],
  matches: [match('m1')],
  groups: [group({ m1: { side1: ['a1'], side2: ['b1'] } })],
  ...overrides,
});

const codes = (value: RoundSetup) => validateRoundSetup(value).map((e) => e.code);

describe('validateRoundSetup', () => {
  it('accepts the round the case started with: two best balls and four singles', () => {
    const front = { from: 1, to: 9 };
    const back = { from: 10, to: 18 };
    expect(
      validateRoundSetup({
        teamBall: [],
        matches: [
          match('bb-front', { type: 'fourball_matchplay', holes: front, winPoints: 1, tiePoints: 0.5 }),
          match('bb-back', { type: 'best_ball', holes: back, winPoints: 1, tiePoints: 0.5 }),
          match('s1', { holes: front, winPoints: null, tiePoints: null }),
          match('s2', { holes: front }),
          match('s3', { holes: back }),
          match('s4', { holes: back }),
        ],
        groups: [
          group({
            'bb-front': PAIRS,
            'bb-back': PAIRS,
            s1: { side1: ['a1'], side2: ['b1'] },
            s2: { side1: ['a2'], side2: ['b2'] },
            s3: { side1: ['a1'], side2: ['b2'] },
            s4: { side1: ['a2'], side2: ['b1'] },
          }),
        ],
      }),
    ).toEqual([]);
  });

  it('accepts matches that overlap and a match on one hole', () => {
    const sides = { side1: ['a1'], side2: ['b1'] };
    expect(
      codes(
        setup({
          matches: [
            match('hele'),
            match('halve', { holes: { from: 1, to: 9 } }),
            match('ett', { holes: { from: 7, to: 7 }, winPoints: 1, tiePoints: 0.5 }),
          ],
          groups: [group({ hele: sides, halve: sides, ett: sides })],
        }),
      ),
    ).toEqual([]);
  });

  it('a round without matches', () => {
    expect(codes(setup({ matches: [], groups: [] }))).toEqual(['no_matches']);
  });

  it.each([
    ['fra etter til', { from: 9, to: 1 }],
    ['hull 0', { from: 0, to: 9 }],
    ['hull 19', { from: 10, to: 19 }],
    ['et halvt hull', { from: 1.5, to: 9 }],
    ['ikke et tall', { from: Number.NaN, to: 9 }],
  ])('holes outside the round: %s', (_label, holes) => {
    expect(codes(setup({ matches: [match('m1', { holes })] }))).toEqual(['holes_invalid']);
    expect(codes(setup({ teamBall: [{ ...holes, format: 'greensome_matchplay' }] }))).toEqual([
      'holes_invalid',
    ]);
  });

  it.each([
    ['seier 0', { winPoints: 0 }, 'win_points'],
    ['seier med to desimaler', { winPoints: 1.25 }, 'win_points'],
    ['seier uten tall', { winPoints: Number.NaN }, 'win_points'],
    ['delt under 0', { tiePoints: -1 }, 'tie_points'],
    ['delt med to desimaler', { tiePoints: 0.25 }, 'tie_points'],
  ])('points: %s', (_label, points, code) => {
    expect(codes(setup({ matches: [match('m1', points)] }))).toEqual([code]);
  });

  it('points: 0 for a tie and one decimal are fine', () => {
    expect(codes(setup({ matches: [match('m1', { winPoints: 1.5, tiePoints: 0 })] }))).toEqual([]);
  });

  it.each([-1, 101, 90.5, Number.NaN])('a handicap share of %s', (allowancePct) => {
    expect(codes(setup({ matches: [match('m1', { allowancePct })] }))).toEqual(['allowance']);
  });

  it('a gross match (0 %) is fine', () => {
    expect(codes(setup({ matches: [match('m1', { allowancePct: 0 })] }))).toEqual([]);
  });

  describe('one type of ball per hole', () => {
    const lagball = (from: number, to: number, format: 'greensome_matchplay' | 'foursomes_matchplay' = 'greensome_matchplay') => ({
      from,
      to,
      format,
    });
    const withMatch = (type: RoundMatch['type'], from: number, to: number, teamBall: RoundSetup['teamBall']) =>
      setup({
        teamBall,
        matches: [match('m1', { type, holes: { from, to } })],
        groups: [
          group({ m1: type === 'singles_matchplay' ? { side1: ['a1'], side2: ['b1'] } : PAIRS }),
        ],
      });

    it.each<[string, RoundSetup, string[]]>([
      ['singel på hull med lagball', withMatch('singles_matchplay', 1, 9, [lagball(1, 9)]), ['needs_own_ball']],
      ['best ball over én delt grense', withMatch('fourball_matchplay', 1, 10, [lagball(10, 18)]), ['needs_own_ball']],
      ['sum slag på lagball', withMatch('best_ball', 1, 18, [lagball(1, 9)]), ['needs_own_ball']],
      ['singel ved siden av lagball', withMatch('singles_matchplay', 10, 18, [lagball(1, 9)]), []],
      ['greensome på egen ball', withMatch('greensome_matchplay', 1, 9, []), ['needs_team_ball']],
      ['greensome delvis utenfor', withMatch('greensome_matchplay', 1, 10, [lagball(1, 9)]), ['needs_team_ball']],
      ['greensome på foursomes-hull', withMatch('greensome_matchplay', 1, 9, [lagball(1, 9, 'foursomes_matchplay')]), ['needs_team_ball']],
      ['greensome på hele strekket', withMatch('greensome_matchplay', 1, 9, [lagball(1, 9)]), []],
      ['greensome på en del av strekket', withMatch('greensome_matchplay', 3, 5, [lagball(1, 9)]), []],
      ['foursomes på foursomes', withMatch('foursomes_matchplay', 10, 18, [lagball(10, 18, 'foursomes_matchplay')]), []],
      ['to lagball-strekk på samme hull', withMatch('singles_matchplay', 10, 18, [lagball(1, 6), lagball(6, 9)]), ['team_ball_overlap']],
    ])('%s', (_label, value, expected) => {
      expect(codes(value)).toEqual(expected);
    });
  });

  describe('who plays whom', () => {
    const withSides = (sides: { side1: string[]; side2: string[] }, type: RoundMatch['type'] = 'singles_matchplay') =>
      setup({
        matches: [match('m1', { type })],
        groups: [group({ m1: sides }), group({ m1: { side1: ['a1x'], side2: ['b1x'] } }, 'x')],
      });

    it('a match between two groups is refused, with the reason in Norwegian', () => {
      const errors = validateRoundSetup(withSides({ side1: ['a1'], side2: ['b1x'] }));
      expect(errors).toMatchObject([{ code: 'not_same_group', matchId: 'm1', groupIndex: 0 }]);
      expect(errors[0].message).toContain('samme gruppe');
    });

    it('a match inside one cup team is refused, with the reason in Norwegian', () => {
      const errors = validateRoundSetup(withSides({ side1: ['a1'], side2: ['a2'] }));
      expect(errors).toMatchObject([{ code: 'not_opposing_teams', matchId: 'm1', groupIndex: 0 }]);
      expect(errors[0].message).toContain('hvert sitt lag');
    });

    it.each([
      ['begge sider byttet', { side1: ['b1'], side2: ['a1'] }, ['not_opposing_teams']],
      ['tom side', { side1: ['a1'], side2: [] }, ['side_size']],
      ['to på en singelside', { side1: ['a1', 'a2'], side2: ['b1'] }, ['side_size']],
    ])('singles: %s', (_label, sides, expected) => {
      expect(codes(withSides(sides))).toEqual(expected);
    });

    it.each([
      ['én spiller på en side', { side1: ['a1'], side2: ['b1', 'b2'] }, ['side_size']],
      ['samme spiller to ganger', { side1: ['a1', 'a1'], side2: ['b1', 'b2'] }, ['side_size']],
      ['makkere fra hvert sitt lag', { side1: ['a1', 'b1'], side2: ['a2', 'b2'] }, ['not_opposing_teams']],
    ])('best ball: %s', (_label, sides, expected) => {
      expect(
        codes(
          setup({
            matches: [match('m1', { type: 'fourball_matchplay' })],
            groups: [group({ m1: sides })],
          }),
        ),
      ).toEqual(expected);
    });

    it('a match no one is set up for in a group', () => {
      expect(codes(setup({ groups: [group({})] }))).toEqual(['side_size']);
    });

    it('a player in two groups', () => {
      const sides = { m1: { side1: ['a1'], side2: ['b1'] } };
      expect(codes(setup({ groups: [group(sides), group(sides)] }))).toContain('player_in_two_groups');
    });
  });

  it('every match type can count any stretch in the database', () => {
    expect(ROUND_MATCH_TYPES.filter((type) => !supportsHoleSegment(type))).toEqual([]);
  });
});

describe('suggestMatchPoints', () => {
  it.each([
    [18, 2, 1],
    [14, 2, 1],
    [13, 1, 0.5],
    [9, 1, 0.5],
    [6, 1, 0.5],
    [3, 1, 0.5],
    [1, 1, 0.5],
  ])('%i holes: %f for a win, %f each for a tie', (count, winPoints, tiePoints) => {
    expect(suggestMatchPoints({ from: 1, to: count })).toEqual({ winPoints, tiePoints });
  });
});
