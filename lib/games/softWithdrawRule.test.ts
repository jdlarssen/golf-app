import { describe, it, expect } from 'vitest';
import { cardModeOf } from '@/lib/scoring/modes/types';
import { finishWithdrawalOffered, removalLockedCode, softWithdrawOpen, undoWithdrawOpen } from './softWithdrawRule';

/** Type A (#2752): when a withdrawal can be undone. The server and both buttons read this. */
describe('softWithdrawOpen', () => {
  it.each(['best_ball', 'stableford', 'modified_stableford', 'solo_strokeplay', 'mixed_round'] as const)(
    'et aktivt spill i %s: ja',
    (mode) => {
      expect(softWithdrawOpen({ status: 'active', mode })).toBe(true);
    },
  );

  it.each(['singles_matchplay', 'fourball_matchplay', 'foursomes_matchplay', 'wolf'] as const)(
    'et aktivt spill i %s, som ikke kjenner frafall: nei',
    (mode) => {
      expect(softWithdrawOpen({ status: 'active', mode })).toBe(false);
    },
  );

  // #3174: the captain's row holds the team's strokes, so nobody leaves midway.
  it('et rundekort med lagball på noen hull: nei', () => {
    const mode = cardModeOf('solo_strokeplay', {
      kind: 'solo_strokeplay',
      team_size: 1,
      team_ball: [{ from: 1, to: 6, format: 'foursomes_matchplay' }],
    });
    expect(softWithdrawOpen({ status: 'active', mode })).toBe(false);
  });

  it.each(['draft', 'scheduled', 'finished'])('et spill som er %s: nei', (status) => {
    expect(softWithdrawOpen({ status, mode: 'best_ball' })).toBe(false);
  });
});

/** #3174: the finish pages on the web, their action and the app read this. */
describe('finishWithdrawalOffered', () => {
  it.each([
    ['best_ball', null, true],
    ['best_ball', 'cup-1', false],
    ['singles_matchplay', null, false],
    ['singles_matchplay', 'cup-1', false],
  ] as const)('%s, cup %s: %s', (mode, tournamentId, offered) => {
    expect(finishWithdrawalOffered({ tournamentId, mode })).toBe(offered);
  });
});

describe('undoWithdrawOpen (#3209)', () => {
  it.each([
    ['mixed_round', 'active', 1, true],
    ['mixed_round', 'active', 4, true],
    ['mixed_round', 'active', null, false],
    ['mixed_round', 'active', 5, false],
    ['mixed_round', 'finished', 1, false],
    // No other format asks about the seat.
    ['best_ball', 'active', null, true],
    ['solo_strokeplay', 'active', null, true],
    ['wolf', 'active', 1, false],
  ] as const)('%s, %s, seat %s → %s', (mode, status, seat, open) => {
    expect(undoWithdrawOpen({ status, mode, seat })).toBe(open);
  });
});

describe('removalLockedCode (#3199)', () => {
  it.each([
    ['best_ball', 'roster_locked'],
    ['mini_cup', 'game_locked'],
    ['mixed_round', 'roster_locked'],
    ['singles_matchplay', 'game_locked'],
    ['skins', 'game_locked'],
  ] as const)('%s → %s', (mode, code) => {
    expect(removalLockedCode(mode)).toBe(code);
  });
});
