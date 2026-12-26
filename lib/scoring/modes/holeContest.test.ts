// Type A tests for one hole in one match (#3209): who has the lowest score,
// given the sides with the players who are in on the hole.

import { describe, expect, it } from 'vitest';
import { holeContest, type HoleContest } from './holeContest';

describe('holeContest', () => {
  it.each<[string, (number | null)[][], HoleContest]>([
    // Singles
    ['singles: the lowest wins', [[4], [5]], { status: 'won', side: 0 }],
    ['singles: the lowest on side 2 wins', [[5], [4]], { status: 'won', side: 1 }],
    ['singles: level', [[4], [4]], { status: 'tied', sides: [0, 1] }],
    ['singles: one score is not enough', [[4], [null]], { status: 'open' }],
    ['singles: no scores', [[null], [null]], { status: 'open' }],
    // Best ball
    ['best ball: the best score on the team counts', [[6, 3], [4, 4]], { status: 'won', side: 0 }],
    ['best ball: one score per team is enough', [[null, 5], [4, null]], { status: 'won', side: 1 }],
    ['best ball: one score per team, level', [[4, null], [4, null]], { status: 'tied', sides: [0, 1] }],
    ['best ball: a team without a score', [[3, 3], [null, null]], { status: 'open' }],
    ['best ball: a partner who is out', [[4], [5, 5]], { status: 'won', side: 0 }],
    // All against all
    ['all: alone on the lowest', [[4], [5], [3], [4]], { status: 'won', side: 2 }],
    ['all: only those on the lowest are level', [[4], [3], [5], [3]], { status: 'tied', sides: [1, 3] }],
    ['all: one is missing', [[4], [3], [null], [5]], { status: 'open' }],
    ['all: the one who is out is not waited for', [[4], [3], [], [5]], { status: 'won', side: 1 }],
    // Withdrawn
    ['one side left wins with a score', [[], [9]], { status: 'won', side: 1 }],
    ['one side left waits for its score', [[], [null, null]], { status: 'open' }],
    ['nobody left', [[], []], { status: 'none' }],
    // A net score can be 0 or lower.
    ['a net score of 0 is a score', [[0], [1]], { status: 'won', side: 0 }],
    ['a net score below 0', [[0], [-1]], { status: 'won', side: 1 }],
  ])('%s', (_name, sides, expected) => {
    expect(holeContest(sides)).toStrictEqual(expected);
  });
});
