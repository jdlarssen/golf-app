import { describe, expect, it } from 'vitest';
import {
  buildKnockoutBallConfig,
  buildMiniCupConfig,
  MINI_CUP_TIE_RULES,
  readMiniCupConfig,
  type MiniCupConfig,
} from './miniCup';
import { isUnknownMiniCupSetup as olderBuildCannotRead } from './__fixtures__/miniCupReaderBeforeBrackets';
import { stampNewGameModeConfig } from './modeConfigEdit';
import {
  KNOCKOUT_ROUNDS,
  KNOCKOUT_SIZES,
  knockoutBallCount,
  type KnockoutBracket,
} from '@/lib/knockout/setup';

// A ball in a knockout for eight or sixteen (#3199): the setup of an ordinary
// minicup with `bracket`, and `awarded` when the organiser decided a match.

const EVERY_BALL: KnockoutBracket[] = KNOCKOUT_SIZES.flatMap((size) =>
  KNOCKOUT_ROUNDS.flatMap((round) =>
    Array.from({ length: knockoutBallCount(size, round, 'all') }, (_, i) => ({ size, round, ball: i + 1 })),
  ),
);
const stored = (config: unknown): unknown => JSON.parse(JSON.stringify(config));

/** The setup of a ball with one thing changed, as it could stand in the database. */
function edited(bracket: KnockoutBracket, edit: (config: MiniCupConfig) => void): unknown {
  const config = structuredClone(buildKnockoutBallConfig({ bracket }));
  edit(config);
  return config;
}
const ROUND_1: KnockoutBracket = { size: 8, round: 1, ball: 1 };
const LAST_ROUND: KnockoutBracket = { size: 8, round: 2, ball: 2 };

describe('buildKnockoutBallConfig', () => {
  it('eight in round 2: two matches over 18 holes, seat 1 v 2 and 3 v 4', () => {
    expect(buildKnockoutBallConfig({ bracket: LAST_ROUND, tie: 'fewest_strokes' })).toEqual({
      kind: 'mini_cup',
      team_size: 1,
      teams_count: 4,
      tie: 'fewest_strokes',
      match_strokes: 'difference',
      matches: [
        { id: 'final', from: 1, to: 18, sides: [{ seat: 1 }, { seat: 2 }] },
        { id: 'bronze', from: 1, to: 18, sides: [{ seat: 3 }, { seat: 4 }] },
      ],
      bracket: { size: 8, round: 2, ball: 2 },
    });
  });

  it('every other ball: the setup for four, and the bracket', () => {
    const others = EVERY_BALL.filter((b) => !(b.size === 8 && b.round === 2));
    expect(others).toHaveLength(10);
    for (const bracket of others) {
      expect(buildKnockoutBallConfig({ bracket })).toEqual({ ...buildMiniCupConfig(), bracket });
    }
  });
});

describe('readMiniCupConfig with a bracket', () => {
  it('reads every ball that is built, as a new game stores it', () => {
    expect(EVERY_BALL).toHaveLength(12);
    for (const bracket of EVERY_BALL) {
      for (const tie of MINI_CUP_TIE_RULES) {
        const config = stampNewGameModeConfig(buildKnockoutBallConfig({ bracket, tie }));
        expect(readMiniCupConfig(stored(config))).toEqual(config);
      }
    }
  });

  it('reads what the organiser decided', () => {
    for (const bracket of [ROUND_1, LAST_ROUND]) {
      const config = {
        ...buildKnockoutBallConfig({ bracket }),
        awarded: [{ match: 'final', seat: 2 }, { match: 'bronze', seat: 3 }],
      };
      expect(readMiniCupConfig(stored(config))).toEqual(config);
      expect(readMiniCupConfig(stored({ ...config, awarded: [] }))).not.toBeNull();
    }
  });

  it('two matches are read for eight in round 2 only', () => {
    const two = buildKnockoutBallConfig({ bracket: LAST_ROUND }).matches;
    const four = buildMiniCupConfig().matches;
    expect(readMiniCupConfig({ ...buildMiniCupConfig(), matches: two })).toBeNull();
    for (const bracket of EVERY_BALL) {
      const hasTwo = bracket.size === 8 && bracket.round === 2;
      const swapped = { ...buildKnockoutBallConfig({ bracket }), matches: hasTwo ? four : two };
      expect(readMiniCupConfig(swapped)).toBeNull();
    }
  });

  it.each<[string, unknown]>([
    ['another size', edited(ROUND_1, (c) => Object.assign(c.bracket!, { size: 4 }))],
    ['a round after the last', edited(ROUND_1, (c) => Object.assign(c.bracket!, { round: 3 }))],
    ['ball 0', edited(ROUND_1, (c) => Object.assign(c.bracket!, { ball: 0 }))],
    ['a third ball with eight', edited(ROUND_1, (c) => Object.assign(c.bracket!, { ball: 3 }))],
    ['a fifth ball with sixteen', edited({ size: 16, round: 1, ball: 1 }, (c) => Object.assign(c.bracket!, { ball: 5 }))],
    ['half a ball', edited(ROUND_1, (c) => Object.assign(c.bracket!, { ball: 1.5 }))],
    ['a number as text', edited(ROUND_1, (c) => Object.assign(c.bracket!, { ball: '1' }))],
    ['a key it does not know in the bracket', edited(ROUND_1, (c) => Object.assign(c.bracket!, { tree: 'x' }))],
    ['an empty bracket', edited(ROUND_1, (c) => Object.assign(c, { bracket: {} }))],
    ['a bracket that is null', edited(ROUND_1, (c) => Object.assign(c, { bracket: null }))],
    ['two seats changed in round 2', edited(LAST_ROUND, (c) => {
      c.matches[0].sides = [{ seat: 1 }, { seat: 3 }];
      c.matches[1].sides = [{ seat: 2 }, { seat: 4 }];
    })],
    ['a final over nine holes', edited(LAST_ROUND, (c) => Object.assign(c.matches[0], { from: 10 }))],
    ['a decision without a bracket', { ...buildMiniCupConfig(), awarded: [{ match: 'sf1', seat: 1 }] }],
    ['a decision that is no list', edited(ROUND_1, (c) => Object.assign(c, { awarded: { match: 'sf1', seat: 1 } }))],
    ['decisions that are null', edited(ROUND_1, (c) => Object.assign(c, { awarded: null }))],
    ['a decision in a match the ball does not have', edited(LAST_ROUND, (c) => { c.awarded = [{ match: 'sf1', seat: 1 }]; })],
    ['seat 5', edited(ROUND_1, (c) => { c.awarded = [{ match: 'sf1', seat: 5 }]; })],
    ['two decisions in one match', edited(ROUND_1, (c) => { c.awarded = [{ match: 'sf1', seat: 1 }, { match: 'sf1', seat: 2 }]; })],
    ['a key it does not know in a decision', edited(ROUND_1, (c) => { c.awarded = [Object.assign({ match: 'sf1' as const, seat: 1 }, { why: 'x' })]; })],
  ])('refuses %s', (_what, config) => {
    expect(readMiniCupConfig(config)).toBeNull();
  });
});

describe('an app build that only knows four players', () => {
  // The fixture is the reader as it was before `bracket`. It is never changed.
  it('says that it does not know the setup, in every ball', () => {
    for (const bracket of EVERY_BALL) {
      const config = stored(stampNewGameModeConfig(buildKnockoutBallConfig({ bracket })));
      expect(olderBuildCannotRead('mini_cup', config)).toBe(true);
    }
  });

  it('still reads the setup for four', () => {
    expect(olderBuildCannotRead('mini_cup', stored(stampNewGameModeConfig(buildMiniCupConfig())))).toBe(false);
  });
});
