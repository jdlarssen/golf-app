import { describe, it, expect } from 'vitest';
import { cardModeOf } from '@/lib/scoring/modes/types';
import {
  completeHoles,
  computeMatchStanding,
  latestCompleteHole,
  matchStrokesOnHole,
  resultForSide,
  standingAtLatestHole,
  seatStrokesOnHole,
  standingThrough,
  tallyStandings,
  type RoundCardMatch,
} from './matchStanding';

// Type A: the standing and the strokes of the matches on one scorecard (#3174).
// Contract criteria 3 (overlapping matches), 10 (best ball both ways) and 16
// (strokes in some matches, not all).

/** 18 holes, par 4, stroke index = hole number. */
const HOLES = Array.from({ length: 18 }, (_, i) => ({
  number: i + 1,
  par: 4,
  strokeIndex: i + 1,
  parByGender: { mens: 4, ladies: 4, juniors: 4 },
}));

type Card = Record<string, number[]>;
const scores = (card: Card) =>
  Object.entries(card).flatMap(([userId, strokes]) =>
    strokes.map((gross, i) => ({ userId, holeNumber: i + 1, gross })),
  );

const HANDICAPS: Record<string, number> = { selma: 0, aksel: 0, tuva: 0, even: 0 };

function match(
  gameMode: string,
  from: number,
  to: number,
  side1: string[],
  side2: string[],
  over: Partial<RoundCardMatch> & { handicaps?: Record<string, number | null> } = {},
): RoundCardMatch {
  const { handicaps = HANDICAPS, ...rest } = over;
  const player = (team: 1 | 2) => (userId: string) => ({
    userId,
    team,
    courseHandicap: handicaps[userId] ?? null,
    rawCourseHandicap: handicaps[userId] ?? null,
    teeGender: 'mens',
    withdrawnAt: null,
  });
  return {
    id: `${gameMode}-${from}-${to}-${side1}-${side2}`,
    gameMode,
    modeConfig:
      gameMode === 'best_ball'
        ? { kind: gameMode, team_size: 2, teams_count: 2 }
        : {
            kind: gameMode,
            match_strokes: 'difference',
            par_strokes: 'difference',
            ...(gameMode === 'fourball_matchplay' ? { allowance_pct: 90 } : {}),
          },
    holes: { from, to },
    status: 'active',
    scoreVisibility: 'live',
    winPoints: 1,
    tiePoints: 0.5,
    withdrawal: null,
    players: [...side1.map(player(1)), ...side2.map(player(2))],
    ...rest,
  };
}

const standing = (m: RoundCardMatch, card: Card, through = 18) =>
  computeMatchStanding(m, HOLES, scores(card), through);

describe('computeMatchStanding', () => {
  it('overlapping matches read the same strokes and get their own result', () => {
    // Selma wins holes 1-3, Even wins 4-6.
    const card = { selma: [3, 3, 3, 5, 5, 5], even: [4, 4, 4, 4, 4, 4] };
    expect(standing(match('singles_matchplay', 1, 3, ['selma'], ['even']), card)).toMatchObject({
      state: 'decided', winnerSide: 1, formatted: '2&1',
    });
    expect(standing(match('singles_matchplay', 1, 6, ['selma'], ['even']), card)).toMatchObject({
      state: 'decided', winnerSide: 'tied',
    });
    expect(standing(match('singles_matchplay', 4, 6, ['selma'], ['even']), card)).toMatchObject({
      state: 'decided', winnerSide: 2,
    });
    expect(standing(match('singles_matchplay', 1, 18, ['selma'], ['even']), card)).toEqual({
      state: 'ongoing', unit: 'holes', lead: 0,
    });
  });

  it('counts only the holes up to the one asked for', () => {
    const card = { selma: [3, 3, 5, 5], even: [4, 4, 4, 4] };
    const m = match('singles_matchplay', 1, 9, ['selma'], ['even']);
    expect(standing(m, card, 2)).toEqual({ state: 'ongoing', unit: 'holes', lead: 2 });
    expect(standing(m, card, 4)).toEqual({ state: 'ongoing', unit: 'holes', lead: 0 });
    expect(standing(m, card, 0)).toEqual({ state: 'not_started' });
  });

  it('best ball by holes and by strokes can have different winners', () => {
    // Side 1 wins two holes by one stroke, side 2 wins one hole by three.
    const card = { selma: [3, 3, 7], aksel: [6, 6, 7], tuva: [4, 4, 4], even: [6, 6, 6] };
    const sides = [['selma', 'aksel'], ['tuva', 'even']] as const;
    expect(
      standing(match('fourball_matchplay', 1, 3, [...sides[0]], [...sides[1]]), card),
    ).toMatchObject({ state: 'decided', winnerSide: 1 });
    expect(standing(match('best_ball', 1, 3, [...sides[0]], [...sides[1]]), card)).toEqual({
      state: 'decided', unit: 'strokes', winnerSide: 2, margin: 1, formatted: '13–12',
    });
    expect(standing(match('best_ball', 1, 9, [...sides[0]], [...sides[1]]), card)).toEqual({
      state: 'ongoing', unit: 'strokes', lead: -1,
    });
  });

  it('a hidden match says nothing until it is finished', () => {
    const card = { selma: [3, 3, 3], even: [4, 4, 4] };
    const hidden = { scoreVisibility: 'reveal' } as const;
    expect(standing(match('singles_matchplay', 1, 3, ['selma'], ['even'], hidden), card)).toEqual({
      state: 'hidden',
    });
    expect(
      standing(match('singles_matchplay', 1, 3, ['selma'], ['even'], { ...hidden, status: 'finished' }), card),
    ).toMatchObject({ state: 'decided' });
  });

  it('handicaps that are not set yet give no standing, never one on zero strokes', () => {
    const card = { selma: [4], even: [5] };
    const m = match('singles_matchplay', 1, 9, ['selma'], ['even'], { handicaps: { selma: 0, even: null } });
    expect(standing(m, card)).toEqual({ state: 'unknown' });
  });
});

describe('strokes on a hole', () => {
  // Singles from the difference: even gets 4 on selma, tuva gets 2.
  const handicaps = { selma: 10, aksel: 12, tuva: 12, even: 14 };
  const h = { handicaps };

  it('are worked out per match, from the lowest in that match', () => {
    const vsSelma = match('singles_matchplay', 1, 18, ['selma'], ['even'], h);
    const vsAksel = match('singles_matchplay', 1, 18, ['aksel'], ['even'], h);
    expect(matchStrokesOnHole(vsSelma, 'even', HOLES, 4)).toBe(1);
    expect(matchStrokesOnHole(vsAksel, 'even', HOLES, 4)).toBe(0);
    expect(matchStrokesOnHole(vsSelma, 'selma', HOLES, 4)).toBe(0);
  });

  it('the same in every match is one number', () => {
    const matches = [
      match('singles_matchplay', 1, 9, ['selma'], ['even'], h),
      match('singles_matchplay', 1, 6, ['aksel'], ['even'], h),
    ];
    expect(seatStrokesOnHole(matches, 'even', HOLES, 2)).toEqual({ kind: 'same', strokes: 1 });
    expect(seatStrokesOnHole(matches, 'even', HOLES, 6)).toEqual({ kind: 'same', strokes: 0 });
  });

  it('different numbers say how many matches, counting only matches on the hole', () => {
    const matches = [
      match('singles_matchplay', 1, 9, ['selma'], ['even'], h),
      match('singles_matchplay', 1, 6, ['aksel'], ['even'], h),
      match('singles_matchplay', 10, 18, ['selma'], ['even'], h),
    ];
    expect(seatStrokesOnHole(matches, 'even', HOLES, 4)).toEqual({
      kind: 'some', min: 1, max: 1, matches: 1, of: 2,
    });
  });

  it('one stroke in one match and two in another is a span', () => {
    const matches = [
      match('singles_matchplay', 1, 9, ['selma'], ['even'], { handicaps: { selma: 0, even: 20 } }),
      match('singles_matchplay', 1, 9, ['aksel'], ['even'], { handicaps: { aksel: 10, even: 20 } }),
    ];
    expect(seatStrokesOnHole(matches, 'even', HOLES, 1)).toEqual({
      kind: 'some', min: 1, max: 2, matches: 2, of: 2,
    });
  });

  it('no match on the hole, or a handicap not set yet, is unknown', () => {
    const m = match('singles_matchplay', 1, 3, ['selma'], ['even'], { handicaps: { selma: 0, even: null } });
    expect(seatStrokesOnHole([m], 'even', HOLES, 1)).toBeNull();
    expect(seatStrokesOnHole([m], 'even', HOLES, 9)).toBeNull();
  });

  it('a match decided by a withdrawal is not played, so it does not count in the row', () => {
    const played = match('singles_matchplay', 1, 9, ['selma'], ['even'], { handicaps: { selma: 0, even: 1 } });
    expect(seatStrokesOnHole([played, decidedByWithdrawal(1)], 'even', HOLES, 1)).toEqual({ kind: 'same', strokes: 1 });
    expect(seatStrokesOnHole([decidedByWithdrawal(1)], 'even', HOLES, 1)).toBeNull();
  });
});

/** Tuva withdrew before the start: the match never starts, so no handicap is set. */
const decidedByWithdrawal = (winnerSide: 1 | 2 | 'tied', over: Partial<RoundCardMatch> = {}) =>
  match('fourball_matchplay', 1, 18, ['selma', 'aksel'], ['tuva', 'even'], {
    status: 'scheduled',
    handicaps: { selma: null, aksel: null, tuva: null, even: null },
    withdrawal: { winnerSide, withdrawnUserIds: ['tuva'], playOnPending: false },
    ...over,
  });

describe('a match decided by a withdrawal before the start', () => {
  it('has its outcome at once, whatever is scored on the card', () => {
    expect(standing(decidedByWithdrawal(1), {})).toEqual({ state: 'withdrawn', winnerSide: 1 });
    expect(standing(decidedByWithdrawal('tied'), { even: [3, 3], selma: [5, 5], aksel: [5, 5] })).toEqual({
      state: 'withdrawn',
      winnerSide: 'tied',
    });
  });

  it('is not kept hidden: no stroke says anything about it', () => {
    expect(standing(decidedByWithdrawal(1, { scoreVisibility: 'reveal' }), {}).state).toBe('withdrawn');
  });

  it('counts as won, tied or lost, with the points the cup room gives', () => {
    const rows = ([1, 'tied', 2] as const).map((winnerSide) => {
      const m = decidedByWithdrawal(winnerSide);
      return { match: m, standing: standing(m, {}), side: 1 as const };
    });
    expect(tallyStandings(rows)).toEqual({ won: 1, tied: 1, lost: 1, points: 1.5 });
  });
});

describe('for one side', () => {
  it('turns the lead and the winner round for side 2', () => {
    expect(resultForSide({ state: 'ongoing', unit: 'holes', lead: 2 }, 2)).toBe('behind');
    expect(resultForSide({ state: 'ongoing', unit: 'holes', lead: 0 }, 1)).toBe('level');
    expect(
      resultForSide({ state: 'decided', unit: 'holes', winnerSide: 2, margin: 3, formatted: '3&2' }, 2),
    ).toBe('won');
  });

  it('adds up won, tied and lost, with the points of each match', () => {
    const won = { state: 'decided', unit: 'holes', winnerSide: 1, margin: 1, formatted: '1up' } as const;
    const tied = { state: 'decided', unit: 'holes', winnerSide: 'tied', margin: 0, formatted: 'AS' } as const;
    const m = match('singles_matchplay', 1, 9, ['selma'], ['even'], { winPoints: 2, tiePoints: 1 });
    expect(
      tallyStandings([
        { match: m, standing: won, side: 1 },
        { match: m, standing: tied, side: 1 },
        { match: m, standing: won, side: 2 },
        { match: m, standing: { state: 'not_started' }, side: 1 },
      ]),
    ).toEqual({ won: 1, tied: 1, lost: 1, points: 3 });
  });

  it('three matches at 0.7 are 2.1 points, not 2.0999999999999996', () => {
    const won = { state: 'decided', unit: 'holes', winnerSide: 1, margin: 1, formatted: '1up' } as const;
    const m = match('singles_matchplay', 1, 9, ['selma'], ['even'], { winPoints: 0.7 });
    const row = { match: m, standing: won, side: 1 as const };
    expect(tallyStandings([row, row, row]).points).toBe(2.1);
  });
});

describe('which hole the standing is after', () => {
  const holes = (...from: number[]) => new Set(from);

  const seats = (...of: [string, number][]) => of.map(([userId, team]) => ({ userId, team, withdrawnAt: null }));

  it('counts a hole when everyone in the group has scored it', () => {
    const card = scores({ selma: [4, 4, 4], even: [5, 5] });
    const two = seats(['selma', 1], ['even', 2]);
    expect(completeHoles(card, two, 'solo_strokeplay')).toEqual(holes(1, 2));
    expect(completeHoles([...card, { userId: 'even', holeNumber: 3, gross: null }], two, 'solo_strokeplay')).toEqual(holes(1, 2));
    expect(completeHoles(card, [], 'solo_strokeplay')).toEqual(holes());
  });

  it('needs one score per team where the teams share a ball, and one each after that', () => {
    const mode = cardModeOf('solo_strokeplay', {
      kind: 'solo_strokeplay',
      team_size: 1,
      team_ball: [{ from: 1, to: 2, format: 'foursomes_matchplay' }],
    });
    const four = seats(['selma', 1], ['aksel', 1], ['tuva', 2], ['even', 2]);
    // The captains (aksel, even) have holes 1-3; the partners nothing.
    const card = scores({ aksel: [4, 4, 4], even: [5, 5, 5] });
    expect(completeHoles(card, four, mode)).toEqual(holes(1, 2));
    expect(completeHoles(card, four, 'solo_strokeplay')).toEqual(holes());
  });

  // Everyone plays `played`; `ahead` are holes only one of them has entered.
  const latest = (played: number[], ahead: number[] = [], lacking: number[] = []) => {
    const card = [
      ...[...played, ...ahead].map((holeNumber) => ({ userId: 'selma', holeNumber, gross: 4 })),
      ...played.filter((hole) => !lacking.includes(hole)).map((holeNumber) => ({ userId: 'even', holeNumber, gross: 4 })),
    ];
    return latestCompleteHole(card, completeHoles(card, seats(['selma', 1], ['even', 2]), 'solo_strokeplay'));
  };
  /** The first `count` holes of a round that starts on `start`. */
  const from = (start: number, count: number) => Array.from({ length: count }, (_, i) => ((start - 1 + i) % 18) + 1);

  const scoresOn = (full: number[], ahead: number[] = []) => [
    ...[...full, ...ahead].map((holeNumber) => ({ userId: 'selma', holeNumber, gross: 4 })),
    ...full.map((holeNumber) => ({ userId: 'even', holeNumber, gross: 4 })),
  ];

  it('is null before the first full hole', () => {
    expect(latest([])).toBeNull();
    expect(latest([], [1])).toBeNull();
  });

  it.each([1, 3, 5, 10, 16])('a start on hole %i: the hole the group is on, or none, never a wrong one', (start) => {
    for (let count = 1; count <= 18; count += 1) {
      const on = from(start, count).at(-1);
      // From hole 1 the empty holes are the last on the course until all 18 are begun.
      const known = start === 1 ? count < 18 : count <= 15;
      expect([count, latest(from(start, count))]).toEqual([count, known ? on : null]);
    }
  });

  it.each([
    ['three', [5, 6, 7]],
    ['four', [5, 6, 7, 8]],
  ])('one player lacks %s holes in a row: the group is still on its hole', (_label, lacking) => {
    for (const hole of [15, 16, 17]) expect(latest(from(1, hole), [], lacking)).toBe(hole);
    expect(latest(from(1, 18), [], lacking)).toBeNull();
  });

  it('a hole everyone skipped: the group is past it, or no hole is named', () => {
    const past = (to: number, ...skipped: number[]) => from(1, to).filter((hole) => !skipped.includes(hole));
    expect(latest(past(15, 14))).toBe(15);
    // From here 14 and the last holes could also be a group that started on hole 15.
    for (const hole of [16, 17, 18]) expect(latest(past(hole, 14))).toBeNull();
    expect(latest(past(15, 13, 14))).toBe(15);
    for (const hole of [16, 17, 18]) expect(latest(past(hole, 13, 14))).toBeNull();
  });

  it('three holes nobody scored, since the match was won: the group is not back on hole 6', () => {
    const past = (to: number) => from(1, to).filter((hole) => hole < 7 || hole > 9);
    for (const hole of [10, 14, 15]) expect([hole, latest(past(hole))]).toEqual([hole, hole]);
    for (const hole of [16, 17]) expect([hole, latest(past(hole))]).toEqual([hole, null]);
  });

  it('two players one hole ahead do not move the group', () => {
    expect(latest(from(1, 4), [5])).toBe(4);
    expect(latest(from(1, 16), [17])).toBe(16);
    expect(latest(from(10, 9), [1])).toBe(18);
  });

  it('does not wait for a player who has delivered, or has withdrawn', () => {
    const card = scores({ selma: [4, 4, 4], even: [5, 5], tuva: [4] });
    const three = (over: object) => [
      ...seats(['selma', 1], ['even', 2]),
      { ...seats(['tuva', 2])[0]!, ...over },
    ];
    expect(completeHoles(card, three({}), 'solo_strokeplay')).toEqual(holes(1));
    expect(completeHoles(card, three({ submittedAt: '2026-12-31T12:00:00Z' }), 'solo_strokeplay')).toEqual(holes(1, 2));
    expect(completeHoles(card, three({ withdrawnAt: '2026-12-31T12:00:00Z' }), 'solo_strokeplay')).toEqual(holes(1, 2));
  });

  it('everyone has delivered: every hole someone played counts', () => {
    const card = scores({ selma: [4, 4, 4], even: [5, 5] });
    const both = seats(['selma', 1], ['even', 2]).map((p) => ({ ...p, submittedAt: '2026-12-31T12:00:00Z' }));
    expect(completeHoles(card, both, 'solo_strokeplay')).toEqual(holes(1, 2, 3));
  });

  it('is the viewed hole once it is scored, else the one before', () => {
    // Everyone has scored `full`, and Selma alone `ahead`.
    const through = (viewed: number, full: number[], ahead: number[] = []) =>
      standingThrough(viewed, scoresOn(full, ahead), holes(...full));
    expect(through(5, [1, 2, 3, 4])).toBe(4);
    expect(through(4, [1, 2, 3, 4])).toBe(4);
    expect(through(2, [1, 2, 3, 4])).toBe(2);
    expect(through(1, [])).toBe(0);
    expect(through(12, [])).toBe(0);
    expect(through(5, [1, 2, 3, 4], [5])).toBe(4);
    // The group's last full hole is more than one behind the hole on screen.
    expect(through(12, [1, 2, 3, 4])).toBeNull();
    expect(through(6, [1, 2, 3, 4], [5])).toBeNull();
    // Started on hole 10, or a hole is missing: «etter hull N» would be wrong.
    expect(through(11, [10])).toBeNull();
    expect(through(4, [1, 3])).toBeNull();
    // Started on hole 17, and only Selma has scored 17 and 18.
    expect(through(1, [1], [17, 18])).toBeNull();
    // Every hole is in, and the round can have begun on any of them.
    expect(through(9, from(1, 18))).toBeNull();
  });
});

describe('the standing next to «Etter hull N»', () => {
  const whole = match('singles_matchplay', 1, 18, ['selma'], ['tuva']);
  const selmaWins = (...played: number[]) =>
    played.flatMap((holeNumber) => [
      { userId: 'selma', holeNumber, gross: 4 },
      { userId: 'tuva', holeNumber, gross: 5 },
    ]);
  // The third in the group has the complete holes, so those are always begun.
  const group = (complete: number[]) => complete.map((holeNumber) => ({ userId: 'even', holeNumber, gross: 4 }));
  const at = (played: number[], complete: number[]) =>
    standingAtLatestHole(whole, HOLES, [...selmaWins(...played), ...group(complete)], new Set(complete));
  const lead = (played: number[], complete: number[]) => at(played, complete).standing;

  it('leaves out the holes the rest of the group has not played yet', () => {
    expect(lead([1, 2, 3, 4], [1, 2, 3])).toMatchObject({ lead: 3 });
    // A hole someone else picked up on is behind the group, so it counts.
    expect(lead([1, 2, 3, 4], [1, 3])).toMatchObject({ lead: 3 });
    // Started on hole 17: 17, 18 and 1 are played, hole 2 is ahead.
    expect(lead([17, 18, 1, 2], [17, 18, 1])).toMatchObject({ lead: 3 });
  });

  it('is the standing now before the first full hole, and once the match is decided', () => {
    expect(lead([1], [])).toMatchObject({ lead: 1 });
    expect(lead([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [1, 2])).toMatchObject({ state: 'decided' });
  });

  it('counts a hole behind the group that is empty for someone else', () => {
    // Hole 14 lacks a score in the group, but these two have played it.
    const played = [10, 11, 12, 13, 14, 15, 16, 17, 18, 1];
    const halved = played.flatMap((holeNumber) => [
      { userId: 'selma', holeNumber, gross: 4 },
      { userId: 'tuva', holeNumber, gross: holeNumber === 14 ? 5 : 4 },
    ]);
    const complete = new Set(played.filter((hole) => hole !== 14));
    expect(standingAtLatestHole(whole, HOLES, halved, complete)).toEqual({
      standing: { state: 'ongoing', unit: 'holes', lead: 1 },
      now: false,
    });
  });

  it('the start is not known: every stroke counts, and no hole is named', () => {
    // 10–18 and 1–7 from hole 10, or a group from hole 1 that skipped 8 and 9.
    const played = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14, 15, 16, 17, 18];
    const halved = played.flatMap((holeNumber) => [
      { userId: 'selma', holeNumber, gross: 4 },
      { userId: 'tuva', holeNumber, gross: holeNumber === 7 ? 5 : 4 },
    ]);
    expect(standingAtLatestHole(whole, HOLES, halved, new Set(played.filter((hole) => hole !== 7)))).toEqual({
      standing: { state: 'ongoing', unit: 'holes', lead: 1 },
      now: true,
    });
  });

  it('one player lacks 5–7: the others keep their strokes there', () => {
    const played = Array.from({ length: 16 }, (_, i) => i + 1);
    const card = played.flatMap((holeNumber) => [
      { userId: 'selma', holeNumber, gross: 4 },
      { userId: 'tuva', holeNumber, gross: holeNumber === 5 || holeNumber === 6 ? 5 : 4 },
    ]);
    const complete = new Set(played.filter((hole) => hole < 5 || hole > 7));
    expect(standingAtLatestHole(match('singles_matchplay', 1, 18, ['selma'], ['tuva']), HOLES, card, complete)).toEqual({
      standing: { state: 'ongoing', unit: 'holes', lead: 2 },
      now: false,
    });
  });

  it('a match that is on is never «not started»: then it is the standing now', () => {
    const late = match('singles_matchplay', 5, 9, ['selma'], ['tuva']);
    expect(standingAtLatestHole(late, HOLES, selmaWins(1, 2, 3, 4, 5), new Set([1, 2, 3, 4]))).toEqual({
      standing: { state: 'ongoing', unit: 'holes', lead: 1 },
      now: true,
    });
    expect(standingAtLatestHole(late, HOLES, selmaWins(1, 2, 3, 4), new Set([1, 2, 3, 4]))).toEqual({
      standing: { state: 'not_started' },
      now: false,
    });
  });
});

describe('foursomes and greensome on the scorecard', () => {
  const HCP = { aksel: 4, selma: 16, even: 6, tuva: 26 };
  const foursomes = match('foursomes_matchplay', 1, 6, ['aksel', 'selma'], ['even', 'tuva'], {
    handicaps: HCP,
    modeConfig: { kind: 'foursomes_matchplay', team_size: 2, teams_count: 2, allowance_pct: 50 },
  });

  it('gives both on a team the team’s strokes: half of the difference', () => {
    // 32 against 20: 6 strokes, on index 1-6.
    for (const id of ['even', 'tuva']) expect(matchStrokesOnHole(foursomes, id, HOLES, 6)).toBe(1);
    for (const id of ['aksel', 'selma']) expect(matchStrokesOnHole(foursomes, id, HOLES, 6)).toBe(0);
  });

  it('greensome counts 60 per cent of the lowest and 40 of the highest', () => {
    const greensome = match('greensome_matchplay', 1, 9, ['aksel', 'selma'], ['even', 'tuva'], {
      handicaps: HCP,
      modeConfig: { kind: 'greensome_matchplay', team_size: 2, teams_count: 2, allowance_pct: 100 },
    });
    // 8.8 against 14: the difference of 5.2 gives 5 strokes.
    expect(matchStrokesOnHole(greensome, 'tuva', HOLES, 5)).toBe(1);
    expect(matchStrokesOnHole(greensome, 'tuva', HOLES, 6)).toBe(0);
  });

  it('stands on the captain’s row, also for the partner', () => {
    expect(standing(foursomes, { aksel: [4, 4], even: [4, 6] })).toEqual({ state: 'ongoing', unit: 'holes', lead: 0 });
  });

  it('reads the partner’s row where the captain has none: the captain’s withdrawal was undone', () => {
    expect(standing(foursomes, { selma: [4, 4], tuva: [4, 6] })).toEqual({ state: 'ongoing', unit: 'holes', lead: 0 });
    // The captain's own 3 wins over the partner's 6: hole 1 is halved (3 against 4, less one stroke).
    expect(standing(foursomes, { aksel: [3], selma: [6, 4], tuva: [4, 6] })).toEqual({ state: 'ongoing', unit: 'holes', lead: 1 });
  });

  it('a captain who deleted the account has the holes from before that', () => {
    const left = {
      ...foursomes,
      players: foursomes.players.map((p) => (p.userId === 'aksel' ? { ...p, withdrawnAt: '2026-12-01T10:00:00Z' } : p)),
    };
    const card = [
      ...scores({ aksel: [3], even: [5, 5] }),
      { userId: 'selma', holeNumber: 2, gross: 3 },
    ];
    expect(computeMatchStanding(left, HOLES, card)).toEqual({ state: 'ongoing', unit: 'holes', lead: 2 });
  });
});
