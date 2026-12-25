import { describe, expect, it } from 'vitest';
import { calculateSideTournament } from '../scoring/sideTournament';
import { ALL_CATEGORY_IDS, type SideCategoryId } from '../scoring/sideTournamentConfig';
import type { HoleRange } from '../scoring/holeSegment';
import { hasSideTournament, sideCategoriesOff } from './sideCategories';

const FULL = { from: 1, to: 18 };
const FRONT = { from: 1, to: 9 };
const BACK = { from: 10, to: 18 };

/** Player a wins every hole of the match with a birdie, b takes par. */
function resultOver(range: HoleRange) {
  const card = (strokes: number) =>
    Array.from({ length: 18 }, (_, i) => (i + 1 >= range.from && i + 1 <= range.to ? strokes : null));
  const perHolePar = Array.from({ length: 18 }, () => 4);
  return calculateSideTournament({
    config: { enabled: true, ldCount: 1, ctpCount: 1, disabledCategories: sideCategoriesOff([], range) },
    teams: [
      { teamId: 1, userIds: ['a'] },
      { teamId: 2, userIds: ['b'] },
    ],
    coursePars: perHolePar,
    courseStrokeIndices: Array.from({ length: 18 }, (_, i) => i + 1),
    playerScoresPerHole: [
      { userId: 'a', perHoleGross: card(3), perHoleNetto: card(3), perHolePar },
      { userId: 'b', perHoleGross: card(4), perHoleNetto: card(4), perHolePar },
    ],
    nettoBestBallPerHole: [
      { teamId: 1, perHoleNetto: card(3) },
      { teamId: 2, perHoleNetto: card(4) },
    ],
    sideWinners: [
      { category: 'longest_drive', position: 1, winnerUserId: 'a' },
      { category: 'closest_to_pin', position: 1, winnerUserId: 'b' },
    ],
  });
}

describe('the side tournament of a round that is not 18 holes', () => {
  it.each([
    ['the front nine', FRONT],
    ['the back nine', BACK],
    ['three holes', { from: 4, to: 6 }],
  ])('%s: only the hole contests give points', (_label, range) => {
    const awards = resultOver(range).teamStandings.flatMap((team) =>
      team.awards.map((award) => `${team.teamId}:${award.category}`),
    );
    expect(awards.sort()).toEqual(['1:longest_drive', '2:closest_to_pin']);
  });

  it('all 18 holes keep every category', () => {
    const awards = resultOver(FULL).teamStandings.flatMap((team) => team.awards.map((a) => a.category));
    expect(awards).toEqual(expect.arrayContaining(['best_netto_18', 'hole_win', 'longest_drive']));
  });
});

describe('sideCategoriesOff', () => {
  it('keeps what the game stored, on 18 holes and on nine', () => {
    const stored: SideCategoryId[] = ['longest_drive'];
    expect(sideCategoriesOff(stored, FULL)).toEqual(['longest_drive']);
    const on = ALL_CATEGORY_IDS.filter((id) => !sideCategoriesOff(stored, BACK).includes(id));
    expect(on).toEqual(['closest_to_pin']);
  });
});

describe('hasSideTournament', () => {
  const side = { enabled: true, ldCount: 0, ctpCount: 0 };
  it.each([
    ['18 holes without contests: the categories are enough', side, FULL, true],
    ['nine holes without contests: nothing to win', side, FRONT, false],
    ['nine holes with a longest drive', { ...side, ldCount: 1 }, FRONT, true],
    ['nine holes with a closest to pin', { ...side, ctpCount: 1 }, BACK, true],
    ['switched off', { enabled: false, ldCount: 1, ctpCount: 1 }, FULL, false],
  ])('%s', (_label, given, range, expected) => {
    expect(hasSideTournament(given, range)).toBe(expected);
  });
});
