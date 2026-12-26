import { describe, it, expect } from 'vitest';
import {
  buildContextForMode,
  buildModeResultFromData,
  type GameForScoring,
} from './buildModeResultFromData';
import { buildUniformContext } from './context/buildUniformContext';
import type { CourseHoleRow, ScoreRow } from '@/lib/supabase/queryFragments';
import { buildKnockoutBallConfig, buildMiniCupConfig, type MiniCupAward } from '@/lib/games/miniCup';
import { MIXED_ROUND_SCORES, MIXED_ROUND_SETUP, mixedRoundResult } from '@/lib/games/__fixtures__/mixedRound';
import type { MiniCupResult } from './modes/miniCup';
import type { BestBallResult, GameModeConfig } from './modes/types';

// #2228: the format switch has one home outside `server-only`, so the native
// app calls it instead of keeping its own copy.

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
  course_handicap: 0,
  tee_gender: 'mens' as const,
  withdrawn_at: null as string | null,
  users: { name: userId, nickname: null },
});

const scoreRow = (userId: string, holeNumber: number, strokes: number): ScoreRow => ({
  user_id: userId,
  hole_number: holeNumber,
  strokes,
});

describe('buildContextForMode', () => {
  it('builds a wolf context with an empty choice list when no choices are passed', () => {
    const ctx = buildContextForMode({
      gameId: 'game-1',
      gameMode: 'wolf',
      sourceGameId: null,
      modeConfig: { kind: 'wolf', wolf_scoring: 'net' } as GameModeConfig,
      players: [player('a', 1), player('b', 2), player('c', 3)],
      holesRows: HOLES_18,
      scoresRows: [],
      extras: {},
    });

    expect(ctx.game.game_mode).toBe('wolf');
    expect(ctx.wolfChoices).toStrictEqual([]);
  });

  it('gives texas scramble the same context as buildUniformContext', () => {
    const modeConfig: GameModeConfig = {
      kind: 'texas_scramble',
      team_size: 2,
      teams_count: 2,
      team_handicap_pct: 25,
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

    const ctx = buildContextForMode({
      gameId: 'game-1',
      gameMode: 'texas_scramble',
      sourceGameId: null,
      modeConfig,
      players,
      holesRows: HOLES_18,
      scoresRows: scores,
      extras: {},
    });

    expect(ctx).toStrictEqual(
      buildUniformContext({
        gameId: 'game-1',
        gameMode: 'texas_scramble',
        sourceGameId: null,
        modeConfig,
        players,
        holesRows: HOLES_18,
        scoresRows: scores,
      }),
    );
  });
});

describe('buildModeResultFromData', () => {
  it('back9 scopes course_holes to 10-18 and ignores front-9 score rows', () => {
    const game: GameForScoring = {
      id: 'game-1',
      game_mode: 'best_ball',
      mode_config: { team_size: 2 } as unknown as GameForScoring['mode_config'],
      course_id: 'course-1',
      hole_from: 10,
      hole_to: 18,
      source_game_id: null,
    };
    const scores: ScoreRow[] = [
      ...[1, 2, 3].map((h) => scoreRow('p1', h, 9)),
      ...Array.from({ length: 9 }, (_, i) => scoreRow('p1', i + 10, 4)),
      ...Array.from({ length: 9 }, (_, i) => scoreRow('p2', i + 10, 4)),
    ];

    const result = buildModeResultFromData(
      game,
      [
        { ...player('p1', 1), flight_number: null },
        { ...player('p2', 1), flight_number: null },
      ],
      HOLES_18,
      scores,
    ) as BestBallResult;

    expect(result.kind).toBe('best_ball');
    expect(result.teams[0].holes.map((h) => h.holeNumber)).toEqual([
      10, 11, 12, 13, 14, 15, 16, 17, 18,
    ]);
    expect(result.teams[0].missingHoles).toEqual([]);
  });

  const SOLO_GAME: GameForScoring = {
    id: 'game-1',
    game_mode: 'solo_strokeplay',
    mode_config: { kind: 'solo_strokeplay', team_size: 1 },
    course_id: 'course-1',
    hole_from: 1,
    hole_to: 18,
    source_game_id: null,
  };
  const solo = { ...player('p1', 1), team_number: null, flight_number: null };

  it('gives no result without holes in scope or without players', () => {
    expect(buildModeResultFromData(SOLO_GAME, [solo], [], [])).toBeNull();
    expect(buildModeResultFromData(SOLO_GAME, [], HOLES_18, [])).toBeNull();
  });

  it('gives a result for one player on one hole', () => {
    const result = buildModeResultFromData(SOLO_GAME, [solo], HOLES_18.slice(0, 1), [scoreRow('p1', 1, 4)]);
    expect(result?.kind).toBe('solo_strokeplay');
  });

  it('never puts a player without a team on team 1 (#844: the column is nullable)', () => {
    const game: GameForScoring = {
      id: 'game-1',
      game_mode: 'best_ball',
      mode_config: { kind: 'best_ball', team_size: 2, teams_count: 2 },
      course_id: 'course-1',
      hole_from: 1,
      hole_to: 18,
      source_game_id: null,
    };
    const result = buildModeResultFromData(
      game,
      [
        { ...player('p1', 1), flight_number: null },
        { ...player('p2', 2), flight_number: null },
        { ...player('p3', 1), team_number: null, flight_number: null },
      ],
      HOLES_18,
      [],
    ) as BestBallResult;
    expect(result.teams.find((t) => t.teamNumber === 1)?.playerIds).toEqual(['p1']);
  });

  it('finds the minicup finals from the rows of one game (#3199)', () => {
    const game: GameForScoring = {
      id: 'game-1',
      game_mode: 'mini_cup',
      mode_config: buildMiniCupConfig(),
      course_id: 'course-1',
      hole_from: 1,
      hole_to: 18,
      source_game_id: null,
    };
    // The finalists are 9 apart, which gives no stroke on holes 10–18. On the
    // full handicap p1 would get one on every hole there, and halve the final.
    const seated = (id: string, seat: number) => ({
      ...player(id, seat),
      flight_number: 1,
      course_handicap: seat <= 2 ? 18 : 9,
    });
    // Seat 1 beats 2 and 3 beats 4 on the front nine; 3 beats 1 and 2 beats 4 on the back.
    const card = (id: string, front: number, back: number) =>
      HOLES_18.map((h) => scoreRow(id, h.hole_number, h.hole_number <= 9 ? front : back));
    const result = buildModeResultFromData(
      game,
      // p4's account is deleted midway: the row stays, so the matches keep both sides.
      [seated('p1', 1), seated('p2', 2), seated('p3', 3), { ...seated('p4', 4), withdrawn_at: '2026-12-25T10:00:00Z' }],
      HOLES_18,
      [...card('p1', 4, 5), ...card('p2', 5, 4), ...card('p3', 4, 4), ...card('p4', 5, 5)],
    ) as MiniCupResult;

    expect(result.kind).toBe('mini_cup');
    expect(result.matches.map((m) => [m.id, m.winnerUserId])).toEqual([
      ['sf1', 'p1'],
      ['sf2', 'p3'],
      ['final', 'p3'],
      ['bronze', 'p2'],
    ]);
    expect(result.matches[2].match?.result?.formatted).toBe('5&4');
    expect(result.players.map((p) => p.userId)).toEqual(['p3', 'p1', 'p2', 'p4']);
  });

  it('the organiser decides a match where one player is gone (#3199)', () => {
    const build = (awarded: MiniCupAward[]) =>
      buildModeResultFromData(
        {
          id: 'game-1',
          game_mode: 'mini_cup',
          mode_config: { ...buildKnockoutBallConfig({ bracket: { size: 8, round: 2, ball: 1 } }), awarded },
          course_id: 'course-1',
          hole_from: 1,
          hole_to: 18,
          source_game_id: null,
        },
        [1, 2, 3, 4].map((seat) => ({
          ...player(`p${seat}`, seat),
          flight_number: 1,
          withdrawn_at: seat === 2 ? '2026-12-27T10:00:00Z' : null,
        })),
        HOLES_18,
        ['p1', 'p3', 'p4'].flatMap((id) => HOLES_18.map((h) => scoreRow(id, h.hole_number, id === 'p3' ? 4 : 5))),
      ) as MiniCupResult;

    expect(build([]).matches.map((m) => m.winnerUserId)).toEqual([null, 'p3']);
    // Also when it is the player who left that is let through.
    expect(build([{ match: 'final', seat: 1 }]).matches.map((m) => m.winnerUserId)).toEqual(['p1', 'p3']);
    expect(build([{ match: 'final', seat: 2 }]).matches.map((m) => m.winnerUserId)).toEqual(['p2', 'p3']);
  });
});

describe('Byttelag from the rows of one game (#3209)', () => {
  const game: GameForScoring = {
    id: 'game-1',
    game_mode: 'mixed_round',
    mode_config: MIXED_ROUND_SETUP,
    course_id: 'course-1',
    hole_from: 1,
    hole_to: 18,
    source_game_id: null,
  };
  const FOUR = ['a', 'b', 'c', 'd'].map((id, i) => ({ ...player(id, i + 1), flight_number: 1 }));
  const SCORES = MIXED_ROUND_SCORES.map((s) => scoreRow(s.userId, s.holeNumber, s.gross));
  const AWAY = '2026-12-25T10:00:00Z';

  it('is the engine’s own result', () => {
    expect(buildModeResultFromData(game, FOUR, HOLES_18, SCORES)).toEqual(mixedRoundResult());
  });

  it('a withdrawn player stays in the result with the points they won, and has no place', () => {
    const rows = FOUR.map((p) => (p.user_id === 'a' ? { ...p, withdrawn_at: AWAY } : p));
    const result = buildModeResultFromData(game, rows, HOLES_18, SCORES);
    expect(result).toEqual(mixedRoundResult({ withdrawn: ['a'] }));
    expect(result).toMatchObject({
      players: [{ userId: 'c' }, { userId: 'd' }, { userId: 'b' }, { userId: 'a', points: 7.5, rank: null, withdrawn: true }],
    });
  });

  it('a fifth player who withdrew before the start and has no seat changes nothing', () => {
    const rows = [...FOUR, { ...player('e', 0), team_number: null, flight_number: null, withdrawn_at: AWAY }];
    expect(buildModeResultFromData(game, rows, HOLES_18, SCORES)).toEqual(mixedRoundResult());
  });
});
