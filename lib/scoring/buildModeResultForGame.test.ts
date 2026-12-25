import { describe, it, expect } from 'vitest';
import {
  buildModeResultForGame,
  buildModeResultFromData,
  type GameForScoring,
} from './buildModeResultForGame';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';
import type { CourseHoleRow, ScoreRow } from '@/lib/supabase/queryFragments';
import type {
  BestBallResult,
  StablefordSoloResult,
  TexasScrambleResult,
} from './modes/types';
import { buildUniformContext } from './context/buildUniformContext';
import { compute as computeTexasScramble } from './modes/texasScramble';

// #1441: buildModeResultFromData scopes course_holes (and, defensively,
// scores) down to game.hole_segment before building the ScoringContext —
// so a front9/back9 HOST's own result summary reflects its 9 holes, and a
// DERIVED game's summary (built from the host's scores, redirected by the
// caller before this function ever sees them) does too.

const HOLES_18: CourseHoleRow[] = Array.from({ length: 18 }, (_, i) => ({
  hole_number: i + 1,
  par_mens: 4,
  par_ladies: 4,
  par_juniors: 4,
  stroke_index: i + 1,
}));

const player = (userId: string, teamNumber: number) => ({
  user_id: userId,
  team_number: teamNumber,
  flight_number: null,
  course_handicap: 0,
  tee_gender: 'mens' as const,
  withdrawn_at: null,
  users: { name: userId, nickname: null },
});

const scoreRow = (userId: string, holeNumber: number, strokes: number): ScoreRow => ({
  user_id: userId,
  hole_number: holeNumber,
  strokes,
});

const baseGame: GameForScoring = {
  id: 'game-1',
  game_mode: 'best_ball',
  mode_config: { team_size: 2 } as unknown as GameForScoring['mode_config'],
  course_id: 'course-1',
  hole_from: 1,
  hole_to: 18,
  source_game_id: null,
};

describe('buildModeResultFromData — #1441 hole_from, hole_to scoping', () => {
  it('omitting hole_from, hole_to behaves exactly like "full" — all 18 holes in scope', () => {
    const scores: ScoreRow[] = Array.from({ length: 18 }, (_, i) =>
      scoreRow('p1', i + 1, 4),
    ).concat(Array.from({ length: 18 }, (_, i) => scoreRow('p2', i + 1, 4)));

    const result = buildModeResultFromData(
      baseGame,
      [player('p1', 1), player('p2', 2)],
      HOLES_18,
      scores,
    ) as BestBallResult;

    expect(result.kind).toBe('best_ball');
    expect(result.teams[0].holes).toHaveLength(18);
    expect(result.teams[0].missingHoles).toEqual([]);
  });

  it('back9 scopes course_holes to 10-18 and ignores front-9 score rows', () => {
    const game: GameForScoring = { ...baseGame, hole_from: 10, hole_to: 18 };
    // Deliberately include front-9 rows too (as if callers forgot to
    // redirect/scope scores) — they must never leak into the back9 result.
    const scores: ScoreRow[] = [
      ...[1, 2, 3].map((h) => scoreRow('p1', h, 9)), // out-of-scope noise
      ...Array.from({ length: 9 }, (_, i) => scoreRow('p1', i + 10, 4)),
      ...Array.from({ length: 9 }, (_, i) => scoreRow('p2', i + 10, 4)),
    ];

    const result = buildModeResultFromData(
      game,
      [player('p1', 1), player('p2', 1)],
      HOLES_18,
      scores,
    ) as BestBallResult;

    expect(result.kind).toBe('best_ball');
    expect(result.teams[0].holes.map((h) => h.holeNumber)).toEqual([
      10, 11, 12, 13, 14, 15, 16, 17, 18,
    ]);
    expect(result.teams[0].missingHoles).toEqual([]);
  });

  it('front9 scopes course_holes to 1-9', () => {
    const game: GameForScoring = { ...baseGame, hole_from: 1, hole_to: 9 };
    const scores: ScoreRow[] = [
      ...Array.from({ length: 9 }, (_, i) => scoreRow('p1', i + 1, 4)),
      ...Array.from({ length: 9 }, (_, i) => scoreRow('p2', i + 1, 4)),
    ];

    const result = buildModeResultFromData(
      game,
      [player('p1', 1), player('p2', 1)],
      HOLES_18,
      scores,
    ) as BestBallResult;

    expect(result.teams[0].holes.map((h) => h.holeNumber)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9,
    ]);
  });
});

// #1894: the finish pipeline persists this result. A scores read cut at the
// PostgREST row cap (1 000) would score the last players on too few holes.
describe('buildModeResultForGame — scores past the row cap', () => {
  it('scores every player on all 18 holes when the game has 1 008 score rows', async () => {
    const userIds = Array.from({ length: 56 }, (_, i) => `p${i + 1}`);
    const scores = userIds.flatMap((id) =>
      Array.from({ length: 18 }, (_, h) => scoreRow(id, h + 1, 4)),
    );
    const fake = createAdminClientMock({
      respond: (op) => {
        if (op.table === 'game_players') return { data: userIds.map((id) => player(id, 0)) };
        if (op.table === 'course_holes') return { data: HOLES_18 };
        if (op.table === 'scores') {
          const [from, to] = op.range ?? [0, scores.length];
          return { data: scores.slice(from, Math.min(to + 1, from + 1000)) };
        }
        throw new Error(`unexpected query: ${op.table}`);
      },
    });

    const result = (await buildModeResultForGame(
      fake.client as unknown as Parameters<typeof buildModeResultForGame>[0],
      {
        ...baseGame,
        game_mode: 'stableford',
        mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' },
      },
    )) as StablefordSoloResult;

    expect(result.players.map((p) => p.holesPlayed)).toEqual(userIds.map(() => 18));
  });
});

// #2067: the result summary (and cup, league, stats) must show the same holes
// as the live board when a one-ball team's captain deleted their account
// mid-round (0174 marks the row withdrawn).
describe('buildModeResultFromData — withdrawn captain in a one-ball format (#2067)', () => {
  it('keeps the holes the team entered on the withdrawn captain, same as the board', () => {
    const game: GameForScoring = {
      ...baseGame,
      game_mode: 'texas_scramble',
      mode_config: {
        kind: 'texas_scramble',
        team_size: 2,
        teams_count: 2,
        team_handicap_pct: 25,
      },
      hole_from: 1,
      hole_to: 18,
      source_game_id: null,
    };
    const players = [
      { ...player('a', 1), withdrawn_at: '2026-09-17T10:00:00Z' },
      player('b', 1),
      player('c', 2),
      player('d', 2),
    ];
    const scores: ScoreRow[] = [
      ...Array.from({ length: 9 }, (_, i) => scoreRow('a', i + 1, 4)),
      ...Array.from({ length: 3 }, (_, i) => scoreRow('b', i + 10, 5)),
      ...Array.from({ length: 12 }, (_, i) => scoreRow('c', i + 1, 5)),
    ];

    const result = buildModeResultFromData(
      game,
      players,
      HOLES_18,
      scores,
    ) as TexasScrambleResult;
    const board = computeTexasScramble(
      buildUniformContext({
        gameId: game.id,
        gameMode: 'texas_scramble',
        sourceGameId: null,
        modeConfig: game.mode_config,
        players,
        holesRows: HOLES_18,
        scoresRows: scores,
      }),
    );

    const team1 = result.teams.find((t) => t.teamNumber === 1)!;
    expect(team1.missingHoles).toStrictEqual([13, 14, 15, 16, 17, 18]);
    expect(result).toStrictEqual(board);
  });
});

// #3174: the captain `a` is back after an undone withdrawal, and `b` entered the holes.
describe('buildModeResultFromData — a match that reads a round card', () => {
  const sideOneGross = (sourceGameId: string | null) => {
    const result = buildModeResultFromData(
      {
        ...baseGame,
        game_mode: 'foursomes_matchplay',
        mode_config: { kind: 'foursomes_matchplay', team_size: 2, teams_count: 2, allowance_pct: 50 },
        source_game_id: sourceGameId,
      },
      [player('a', 1), player('b', 1), player('c', 2), player('d', 2)],
      HOLES_18,
      [scoreRow('b', 1, 4), scoreRow('c', 1, 5)],
    );
    if (result?.kind !== 'foursomes_matchplay') throw new Error('expected a foursomes result');
    return result.holes[0].side1Gross;
  };

  it('counts the teammate’s strokes as the side’s', () => {
    expect(sideOneGross('card')).toBe(4);
  });

  it('an ordinary match reads the captain’s row only', () => {
    expect(sideOneGross(null)).toBeNull();
  });
});
