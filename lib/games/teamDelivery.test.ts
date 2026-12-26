import { describe, it, expect } from 'vitest';
import type { GameMode } from '@/lib/scoring/modes/types';
import { deliveryCoversWholeTeam, queueGateCards } from './teamDelivery';

// Type A (#1453, #2200): in which formats one delivery marks the whole team.
// The delivery core's team cascade and the delivery-reminder sweep ask the
// same predicate, so a reminder never goes to someone who cannot deliver.
describe('deliveryCoversWholeTeam', () => {
  it.each([
    ['texas_scramble', true],
    ['florida_scramble', true],
    ['ambrose', true],
    ['greensome_matchplay', true],
    ['foursomes_matchplay', true],
    // Patsome switches between own ball and a shared ball; each player delivers.
    ['patsome', false],
    ['best_ball', false],
    ['stableford', false],
  ] as [GameMode, boolean][])('%s → %s', (mode, expected) => {
    expect(deliveryCoversWholeTeam(mode)).toBe(expected);
  });
});

// Type A (K11-3, #3042): the cards «Lever scorekort» waits on by owner, or
// `null` when the delivery locks a whole team's card (here, or in the front9
// sibling a back9 host also delivers, #1466) and every queued stroke counts.
// The web's submit page and the app's scorecard both ask this.
describe('queueGateCards (K11-3)', () => {
  const base = {
    userId: 'me',
    gameMode: 'singles_matchplay' as GameMode,
    modeConfig: {} as unknown,
    holeRange: { from: 1, to: 18 },
    sibling: null,
    mateIds: ['mate'],
    teamIds: [] as string[],
  };
  it.each([
    ['a plain game: my card and the mates in the delivery', base, ['me', 'mate']],
    ['a one-ball team format with my team: the whole team', { ...base, gameMode: 'greensome_matchplay' as GameMode, teamIds: ['me', 'other'] }, null],
    ['a one-ball team format without a team: my cards', { ...base, gameMode: 'greensome_matchplay' as GameMode }, ['me', 'mate']],
    [
      'a back9 host with a one-ball team sibling where I have a team: the whole team',
      { ...base, holeRange: { from: 10, to: 18 }, sibling: { gameMode: 'foursomes_matchplay' as GameMode, myTeamNumber: 2 } },
      null,
    ],
    [
      'a back9 host with a per-player sibling: my cards',
      { ...base, holeRange: { from: 10, to: 18 }, sibling: { gameMode: 'best_ball' as GameMode, myTeamNumber: 2 } },
      ['me', 'mate'],
    ],
    [
      'a back9 host with a team sibling where I have no team: my cards',
      { ...base, holeRange: { from: 10, to: 18 }, sibling: { gameMode: 'foursomes_matchplay' as GameMode, myTeamNumber: null } },
      ['me', 'mate'],
    ],
    [
      'a front9 game never cascades: my cards',
      { ...base, holeRange: { from: 1, to: 9 }, sibling: { gameMode: 'foursomes_matchplay' as GameMode, myTeamNumber: 2 } },
      ['me', 'mate'],
    ],
    [
      'patsome (#3174): the holes the team shares on a teammate\'s row too',
      { ...base, gameMode: 'patsome' as GameMode, mateIds: [], teamIds: ['me', 'mate'] },
      ['me', ...[7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18].map((hole) => `mate:${hole}`)],
    ],
    [
      'a round card with team ball (#3174): the stretch the team shares',
      {
        ...base,
        gameMode: 'solo_strokeplay' as GameMode,
        modeConfig: { team_ball: [{ from: 17, to: 18, format: 'foursomes_matchplay' }] },
        teamIds: ['me', 'other'],
      },
      ['me', 'mate', 'other:17', 'other:18'],
    ],
    ['own ball all the way: a teammate\'s card is not mine', { ...base, gameMode: 'best_ball' as GameMode, teamIds: ['me', 'other'] }, ['me', 'mate']],
  ])('%s', (_label, args, expected) => {
    expect(queueGateCards(args)).toEqual(expected);
  });
});
