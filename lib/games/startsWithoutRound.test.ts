import { expect, it } from 'vitest';
import { startsWithoutRound } from './startsWithoutRound';

// #3174: the website and the app call it a match, and say why, by this rule.
it.each([
  ['a match its round started without', true, 'round-1', 'active', { why: 'match_left_behind' }],
  ['a match its finished round was played without', true, 'round-1', 'finished', { why: 'match_left_behind' }],
  ['a match whose round a withdrawal decided', true, 'round-1', 'scheduled', { why: 'match_round_decided' }],
  // An older app bundle, or a failed read: still a match, but nobody knows why.
  ['a match whose round is not read', true, 'round-1', null, { why: null }],
  ['a match that waits for its round', false, 'round-1', 'scheduled', null],
  // An ordinary round, a round in a cup and a ball in a knockout read no other round.
  ['a game that reads no round', true, null, undefined, null],
] as const)('%s', (_what, canStart, sourceGameId, roundStatus, expected) => {
  expect(startsWithoutRound({ canStart, sourceGameId, roundStatus })).toEqual(expected);
});
