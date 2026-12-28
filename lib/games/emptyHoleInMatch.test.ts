import { expect, it } from 'vitest';
import type { GameMode } from '@/lib/scoring/modes/types';
import { emptyHoleCanLeaveMatchOpen } from './emptyHoleInMatch';

// Type A (#3174, #3199): on which cards the delivery says what an empty hole does to a match.
it.each<[string, string | null, boolean, GameMode, boolean]>([
  ['the round card of a cup', 'cup', true, 'solo_strokeplay', true],
  ['a match in a cup', 'cup', false, 'greensome_matchplay', true],
  ['the best ball of a cup day', 'cup', false, 'best_ball', true],
  ['another game in a cup', 'cup', false, 'stableford', false],
  ['a match outside a cup', null, false, 'singles_matchplay', false],
  ['a knockout, which has no cup', null, false, 'mini_cup', true],
  ['another game without a cup', null, false, 'stableford', false],
  ['the round card of a deleted cup', null, true, 'solo_strokeplay', false],
])('%s', (_what, tournamentId, isRoundCard, gameMode, expected) => {
  expect(emptyHoleCanLeaveMatchOpen({ tournamentId, isRoundCard, gameMode })).toBe(expected);
});
