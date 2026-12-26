import { describe, expect, it } from 'vitest';
import { FULL_ROUND } from '@/lib/scoring/holeSegment';
import { MODE_LABELS, supportsHoleSegment, type GameMode } from '@/lib/scoring/modes/types';
import {
  fitHoleChoice,
  holeChoiceLabelKey,
  holeChoicesFor,
  holeColumns,
  holeRangeForSave,
  holeRangeUnder,
  modeHasHoleChoice,
  newRoundHoles,
  roundHolesLabelKey,
  storedRoundHoles,
  type HoleRule,
} from './holeChoice';

// Type A (#3198). «Hull» in «Nytt spill»: one rule for the web, the app and the save.

const MODES = Object.keys(MODE_LABELS) as GameMode[];
const FRONT = { from: 1, to: 9 };
const BACK = { from: 10, to: 18 };
const CHOICE: HoleRule = { kind: 'choice', choice: 'full' };

describe('who has the choice', () => {
  it('the six match play formats, and no other', () => {
    expect(MODES.filter(modeHasHoleChoice).sort()).toEqual([
      'chapman_matchplay',
      'foursomes_matchplay',
      'fourball_matchplay',
      'greensome_matchplay',
      'gruesome_matchplay',
      'singles_matchplay',
    ].sort());
  });

  it('never offers a stretch the database refuses for the format (0274)', () => {
    expect(MODES.filter((mode) => modeHasHoleChoice(mode) && !supportsHoleSegment(mode))).toEqual([]);
  });

  it('a round of its own chooses; a cup match, a league round and a derived game do not', () => {
    expect(newRoundHoles({ tournamentId: '' })).toEqual(CHOICE);
    for (const links of [{ tournamentId: 't' }, { leagueRoundId: 'l' }, { sourceGameId: 's' }]) {
      expect(newRoundHoles(links)).toEqual({ kind: 'fixed', range: FULL_ROUND });
    }
  });
});

describe('what a course offers', () => {
  it('all 18, the front or the back on 18 holes; once or twice round on nine', () => {
    expect(holeChoicesFor(false).map((c) => holeChoiceLabelKey(c, false))).toEqual([
      'holesAll',
      'holesFront',
      'holesBack',
    ]);
    expect(holeChoicesFor(true).map((c) => holeChoiceLabelKey(c, true))).toEqual(['holesNine', 'holesEighteen']);
  });
});

describe('roundHolesLabelKey', () => {
  it.each([
    ['the front nine', FRONT, false, 'holesFront'],
    ['the back nine', BACK, false, 'holesBack'],
    ['the nine of a nine-hole course', FRONT, true, 'holesNine'],
    ['all 18 have no name of their own', FULL_ROUND, false, null],
    ['nor does a stretch that is not a half', { from: 4, to: 6 }, false, null],
  ])('%s', (_label, range, nineHoles, expected) => {
    expect(roundHolesLabelKey(range, nineHoles)).toBe(expected);
  });
});

describe('fitHoleChoice', () => {
  it.each([
    ['a format without the choice is all 18', 'front9', 'stableford', false, 'full'],
    ['so is best ball, which only the cup plays over nine', 'back9', 'best_ball', false, 'full'],
    ['no format yet keeps it, so a new player count does not lose it', 'front9', null, false, 'front9'],
    ['no format on a nine-hole course still has no back nine', 'back9', null, true, 'full'],
    ['another match play format keeps it', 'back9', 'greensome_matchplay', false, 'back9'],
    ['the back nine is all 18 on a nine-hole course', 'back9', 'singles_matchplay', true, 'full'],
    ['the front nine is kept on a nine-hole course', 'front9', 'singles_matchplay', true, 'front9'],
  ] as const)('%s', (_name, choice, mode, nineHoles, expected) => {
    expect(fitHoleChoice(choice, { mode, nineHoles })).toBe(expected);
  });
});

describe('holeRangeForSave', () => {
  it('reads the posted choice', () => {
    expect(holeRangeForSave('front9', 'singles_matchplay', CHOICE)).toEqual(FRONT);
    expect(holeRangeForSave('back9', 'fourball_matchplay', CHOICE)).toEqual(BACK);
    expect(holeRangeForSave('full', 'singles_matchplay', { kind: 'choice', choice: 'back9' })).toEqual(FULL_ROUND);
  });

  it.each(['', 'range', 'middle6', '9', 'FRONT9'])('an unknown value %j is all 18', (raw) => {
    expect(holeRangeForSave(raw, 'singles_matchplay', { kind: 'choice', choice: 'front9' })).toEqual(FULL_ROUND);
  });

  it('a form without the field keeps what the round has', () => {
    expect(holeRangeForSave(null, 'singles_matchplay', { kind: 'choice', choice: 'back9' })).toEqual(BACK);
    expect(holeRangeForSave(null, 'singles_matchplay', CHOICE)).toEqual(FULL_ROUND);
  });

  it('the back nine posted for a nine-hole course is all 18; the front nine and a kept stretch stand', () => {
    expect(holeRangeForSave('back9', 'singles_matchplay', CHOICE, true)).toEqual(FULL_ROUND);
    expect(holeRangeForSave(null, 'singles_matchplay', { kind: 'choice', choice: 'back9' }, true)).toEqual(FULL_ROUND);
    expect(holeRangeForSave('front9', 'singles_matchplay', CHOICE, true)).toEqual(FRONT);
    expect(holeRangeForSave('back9', 'singles_matchplay', { kind: 'fixed', range: BACK }, true)).toEqual(BACK);
  });

  it('a posted choice for another format is all 18', () => {
    for (const mode of MODES.filter((m) => !modeHasHoleChoice(m))) {
      expect(holeRangeForSave('front9', mode, CHOICE), mode).toEqual(FULL_ROUND);
    }
  });

  it('a kept stretch does not listen to the form, and lets go when the format cannot hold it', () => {
    const cup: HoleRule = { kind: 'fixed', range: BACK };
    expect(holeRangeForSave('front9', 'singles_matchplay', cup)).toEqual(BACK);
    expect(holeRangeForSave('full', 'best_ball', cup)).toEqual(BACK);
    expect(holeRangeForSave('full', 'stableford', cup)).toEqual(FULL_ROUND);
  });
});

describe('storedRoundHoles', () => {
  const stored = (from: number, to: number) => ({ hole_from: from, hole_to: to });

  it('a match of its own on a named stretch is the organiser\'s to change', () => {
    expect(storedRoundHoles(stored(10, 18), 'singles_matchplay', {})).toEqual({ kind: 'choice', choice: 'back9' });
    expect(storedRoundHoles(stored(1, 18), 'stableford', {})).toEqual({ kind: 'choice', choice: 'full' });
  });

  it.each([
    ['a cup match', stored(10, 18), 'singles_matchplay', { tournamentId: 't' }, BACK],
    ['a cup match on all 18', stored(1, 18), 'singles_matchplay', { tournamentId: 't' }, FULL_ROUND],
    ['a stretch without a name', stored(4, 9), 'singles_matchplay', {}, { from: 4, to: 9 }],
    ['a best ball on a half', stored(10, 18), 'best_ball', {}, BACK],
  ] as const)('%s keeps what is stored', (_name, row, mode, links, range) => {
    expect(storedRoundHoles(row, mode, links)).toEqual({ kind: 'fixed', range });
  });
});

describe('the columns', () => {
  it('are all three, with the name the CHECK wants', () => {
    expect(holeColumns(holeRangeUnder({ kind: 'choice', choice: 'back9' }, 'singles_matchplay'))).toEqual({
      hole_from: 10,
      hole_to: 18,
      hole_segment: 'back9',
    });
    expect(holeColumns(FULL_ROUND)).toEqual({ hole_from: 1, hole_to: 18, hole_segment: 'full' });
    expect(holeColumns({ from: 4, to: 9 })).toEqual({ hole_from: 4, hole_to: 9, hole_segment: 'range' });
  });
});
