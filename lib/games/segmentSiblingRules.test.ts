import { describe, it, expect } from 'vitest';
import { afterFrontNine, frontNineLeft, isBroModus, type SegmentSibling } from './segmentSiblingRules';
import { FULL_ROUND, rangeForSegment } from '@/lib/scoring/holeSegment';

const FRONT9 = rangeForSegment('front9');
const BACK9 = rangeForSegment('back9');

// Type A per docs/test-discipline.md: the one rule web and app share for when
// a first half delivers nothing and bridges to hole 10 instead (#1466, #2752).
const sibling = (mySubmittedAt: string | null): SegmentSibling => ({
  gameId: 'back9-host',
  gameMode: 'best_ball',
  holeSegment: 'back9',
  mySubmittedAt,
  myTeamNumber: 1,
});

describe('isBroModus', () => {
  it('true on a front9 host while my back9 card is undelivered', () => {
    expect(isBroModus(FRONT9, sibling(null))).toBe(true);
  });

  it('false once the back9 card is delivered, so a rejected front9 card can be delivered again', () => {
    expect(isBroModus(FRONT9, sibling('2026-11-01T10:00:00Z'))).toBe(false);
  });

  it('false without a sibling: resolving nothing leaves the normal deliver button', () => {
    expect(isBroModus(FRONT9, null)).toBe(false);
  });

  it('false on a back9 host: the round is delivered there', () => {
    expect(isBroModus(BACK9, sibling(null))).toBe(false);
  });

  it('false on a full game', () => {
    expect(isBroModus(FULL_ROUND, null)).toBe(false);
  });
});

// #3174: a group that starts on hole 10 has holes 1–9 left in the other game, and one delivery locks both.
describe('frontNineLeft', () => {
  const nine = [1, 2, 3, 4, 5, 6, 7, 8, 9];

  it.each<[string, number[], number[]]>([
    ['none played', [], nine],
    ['some played', [1, 2, 3, 4, 6, 7, 8], [5, 9]],
    ['all played', nine, []],
  ])('the open holes on an undelivered first half, %s', (_what, filled, left) => {
    expect(frontNineLeft(BACK9, sibling(null), filled)).toEqual(left);
    // An answer without the status is from before it was sent.
    expect(frontNineLeft(BACK9, { ...sibling(null), status: 'active' }, filled)).toEqual(left);
    // Not started yet: the delivery locks it all the same, so its holes are missing.
    expect(frontNineLeft(BACK9, { ...sibling(null), status: 'scheduled' }, filled)).toEqual(left);
  });

  it.each([
    ['the first half is delivered', BACK9, sibling('2026-11-01T10:00:00Z'), []],
    ['there is no first half', BACK9, null, []],
    ['nobody knows its holes', BACK9, sibling(null), null],
    ['the organiser finished the first half', BACK9, { ...sibling(null), status: 'finished' as const }, []],
    ['the game is the first half itself', FRONT9, sibling(null), []],
    ['the game has all 18 holes', FULL_ROUND, null, []],
  ])('nothing is left when %s', (_what, range, other, filled) => {
    expect(frontNineLeft(range, other, filled)).toEqual([]);
  });
});

// #3174: a group that went out on hole 10 ends the day on hole 9. The delivery is in the game with 10–18.
describe('afterFrontNine', () => {
  const back = [10, 11, 12, 13, 14, 15, 16, 17, 18];
  const open = { mySubmittedAt: null };

  it.each<[string, number[] | null, ReturnType<typeof afterFrontNine>]>([
    ['none of 10–18 is played', [], { holeNumber: 10 }],
    ['10–12 are played', [10, 11, 12], { holeNumber: 13 }],
    ['hole 14 is skipped', back.filter((hole) => hole !== 14), { holeNumber: 14 }],
    ['10–18 are played', back, { holeNumber: 10, deliver: true }],
    ['nobody knows 10–18', null, { holeNumber: 10 }],
  ])('when %s', (_what, filled, next) => {
    expect(afterFrontNine(FRONT9, open, filled)).toEqual(next);
  });

  it.each([
    ['10–18 are delivered', FRONT9, { mySubmittedAt: '2027-01-01T10:00:00Z' }],
    ['there is no other half', FRONT9, null],
    ['the game is 10–18', BACK9, open],
  ])('is null when %s', (_what, range, sibling) => {
    expect(afterFrontNine(range, sibling, back)).toBeNull();
  });
});
