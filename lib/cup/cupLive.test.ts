// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { CupMatchSummary } from './computeCupLeaderboard';
import { buildCupLive, liveProgress, type CupRound } from './cupLive';
import type { RoundCardMatch } from './matchStanding';

// Type A (#3174): what a built round shows before the cup is finished. The rule
// that must not slip is `open`: every match reads a round card, none is hidden.

const HOLES = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 }));

const roundMatch = (id: string, from: number, to: number, over: Partial<RoundCardMatch> = {}): RoundCardMatch => ({
  id,
  gameMode: 'singles_matchplay',
  modeConfig: { kind: 'singles_matchplay', match_strokes: 'difference' },
  holes: { from, to },
  status: 'active',
  scoreVisibility: 'live',
  winPoints: 1,
  tiePoints: 0.5,
  withdrawal: null,
  players: [
    { userId: 'selma', team: 1, courseHandicap: 0, rawCourseHandicap: 0, teeGender: 'mens', withdrawnAt: null },
    { userId: 'tuva', team: 2, courseHandicap: 0, rawCourseHandicap: 0, teeGender: 'mens', withdrawnAt: null },
  ],
  ...over,
});

/** Selma 4, Tuva 5 on holes 1–`to`: Selma wins every hole. */
const strokes = (to: number) =>
  Array.from({ length: to }, (_, i) => i + 1).flatMap((holeNumber) => [
    { userId: 'selma', holeNumber, gross: 4 },
    { userId: 'tuva', holeNumber, gross: 5 },
  ]);

const round = (matches: RoundCardMatch[], played: number): CupRound => ({
  gameId: 'card-1',
  label: 'Gruppe 1',
  mode: 'solo_strokeplay',
  players: [
    { userId: 'selma', team: 1, name: 'Selma Lund', nickname: null, withdrawnAt: null },
    { userId: 'tuva', team: 2, name: 'Tuva Berg', nickname: null, withdrawnAt: null },
  ],
  holes: HOLES,
  scores: strokes(played),
  matches,
});

const summary = (gameId: string, over: Partial<CupMatchSummary> = {}): CupMatchSummary => ({
  gameId,
  matchLabel: null,
  team1PlayerName: 'Selma Lund',
  team2PlayerName: 'Tuva Berg',
  status: 'active',
  result: null,
  pointsTeam1: 0,
  pointsTeam2: 0,
  ...over,
});

const live = (
  rounds: CupRound[],
  matches: CupMatchSummary[],
  sideAwardPoints = { team1: 0, team2: 0 },
) =>
  buildCupLive(
    { rounds, leaderboard: { matches, sideAwardPoints } } as unknown as Parameters<typeof buildCupLive>[0],
    { userId: 'tuva', unknownLabel: 'Ukjent spiller' },
  );

describe('a built round while it is played', () => {
  it('gives the points of a decided match, and only the standing of the rest', () => {
    const matches = [roundMatch('m1', 1, 3, { winPoints: 2 }), roundMatch('m2', 1, 18), roundMatch('m3', 10, 18)];
    const answer = live([round(matches, 4)], matches.map((m) => summary(m.id)), { team1: 0, team2: 1 })!;

    expect(answer.score).toEqual({ team1: 2, team2: 1, decided: 1 });
    expect(liveProgress(answer)).toEqual({ played: 1, total: 3 });
    expect(answer.groups).toEqual([
      { label: 'Gruppe 1', names: ['Selma', 'Tuva'], through: 4, points: { team1: 2, team2: 0 }, mine: true, gameId: 'card-1' },
    ]);
    expect(answer.matches.m2).toMatchObject({ points: null, standing: { state: 'ongoing', lead: 4 }, side1: 'Selma' });
    expect(answer.matches.m3!.standing).toEqual({ state: 'not_started' });
  });

  // The line says «Etter hull 4», so the standing must be the one after hole 4.
  it('two players ahead of the group: the standing waits, a decided match does not', () => {
    const matches = [roundMatch('m1', 1, 18), roundMatch('m2', 1, 5), roundMatch('m3', 5, 9)];
    const base = round(matches, 5);
    const other = { team: 1, nickname: null, withdrawnAt: null };
    const group: CupRound = {
      ...base,
      players: [...base.players, { ...other, userId: 'even', name: 'Even Moe' }],
      scores: [...base.scores, ...[1, 2, 3, 4].map((holeNumber) => ({ userId: 'even', holeNumber, gross: 4 }))],
    };
    const answer = live([group], matches.map((m) => summary(m.id)))!;
    expect(answer.groups[0]!.through).toBe(4);
    expect(answer.matches.m1!.standing).toMatchObject({ state: 'ongoing', lead: 4 });
    expect(answer.matches.m1!.standingNow).toBeUndefined();
    // Hole 5 is the first one the match counts, and both have played it: the match is
    // on. «Not started» would stay for good if the third player stopped entering scores.
    expect(answer.matches.m3).toMatchObject({ standing: { state: 'ongoing', lead: 1 }, standingNow: true });
    expect(answer.matches.m2).toMatchObject({ standing: { state: 'decided' }, points: { team1: 1, team2: 0 } });
  });

  // The round started without the match, and the group entered strokes meanwhile.
  it('a match started late counts the strokes entered before it started', () => {
    const first = [{ userId: 'selma', holeNumber: 10, gross: 4 }, { userId: 'tuva', holeNumber: 10, gross: 5 }];
    const at = (status: 'scheduled' | 'active') =>
      live([{ ...round([roundMatch('m1', 10, 18, { status })], 0), scores: first }], [summary('m1', { status })])!.matches.m1!.standing;
    expect(at('scheduled')).toBeNull();
    expect(at('active')).toMatchObject({ state: 'ongoing', lead: 1 });
  });

  it('does not wait for a player who has delivered', () => {
    const base = round([roundMatch('m1', 1, 18)], 5);
    const even = { userId: 'even', team: 1, name: 'Even Moe', nickname: null, withdrawnAt: null };
    const at = (submittedAt: string | null) =>
      live([{ ...base, players: [...base.players, { ...even, submittedAt }] }], [summary('m1')])!;
    expect(at(null).groups[0]!.through).toBeNull();
    expect(at('2026-12-31T12:00:00Z').groups[0]!.through).toBe(5);
    expect(at('2026-12-31T12:00:00Z').matches.m1!.standing).toMatchObject({ lead: 5 });
  });

  it('a withdrawal gives the points the cup gives it', () => {
    const matches = [roundMatch('m1', 1, 18)];
    const withdrawal = { kind: 'walkover', winnerSide: 2 } as unknown as CupMatchSummary['withdrawal'];
    const answer = live(
      [round(matches, 0)],
      [summary('m1', { status: 'scheduled', withdrawal, pointsTeam2: 1 })],
    )!;
    expect(answer.score).toEqual({ team1: 0, team2: 1, decided: 1 });
    expect(answer.matches.m1!.standing).toBeNull();
  });

  it('a round stopped early gives no points for a match that was not decided', () => {
    const answer = live([round([roundMatch('m1', 1, 18)], 4)], [summary('m1', { status: 'finished' })])!;
    expect(answer.score).toEqual({ team1: 0, team2: 0, decided: 0 });
  });
});

describe('nothing leaves before the cup is finished when', () => {
  const nothing = (answer: ReturnType<typeof live>) => {
    expect(answer!.score).toBeNull();
    expect(liveProgress(answer)).toBeNull();
    expect(answer!.groups[0]).toMatchObject({ through: null, points: null });
    for (const match of Object.values(answer!.matches)) {
      expect(match).toMatchObject({ standing: null, points: null });
    }
  };

  it('one match is hidden', () => {
    const matches = [roundMatch('m1', 1, 3), roundMatch('m2', 1, 18, { scoreVisibility: 'reveal' })];
    nothing(live([round(matches, 4)], matches.map((m) => summary(m.id))));
  });

  it('the cup has a match outside the round', () => {
    nothing(live([round([roundMatch('m1', 1, 3)], 4)], [summary('m1'), summary('ordinary')]));
  });

  it('the cup has no built round', () => {
    expect(live([], [summary('ordinary')])).toBeNull();
  });
});
