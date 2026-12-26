import { describe, it, expect } from 'vitest';
import {
  toFinishedEntries,
  cupDayFinishedBadge,
} from './finishedEntries';
import type { FinishedGame, FinishedTournament } from './getFinishedGamesForUser';

/**
 * Type A coverage for the finished cup-day fold (#1449): the two host halves of
 * one split cup day merge into one cup entry; a lone finished host is suppressed
 * (its sibling is still active); plain games pass through. Badge maps persisted
 * cup truth to won/lost/delt without recomputing anything.
 */

function game(over: Partial<FinishedGame> & { id: string }): FinishedGame {
  return {
    name: 'Runde',
    ended_at: '2026-06-12T18:00:00Z',
    game_mode: 'best_ball',
    mode_config: { kind: 'best_ball', team_size: 2 } as FinishedGame['mode_config'],
    courses: { name: 'Byneset' },
    result_summary: null,
    tournament_id: null,
    hole_from: 1,
    hole_to: 18,
    team_number: null,
    scheduled_tee_off_at: null,
    tournament: null,
    league_round_id: null,
    ...over,
  };
}

const CUP: FinishedTournament = {
  name: 'Ryder-kompisene',
  status: 'finished',
  winner_team: 1,
  team_1_name: 'Blå',
  team_2_name: 'Rød',
};

describe('toFinishedEntries', () => {
  it('a plain game passes through as a game entry', () => {
    const entries = toFinishedEntries([game({ id: 'a' })]);
    expect(entries).toEqual([
      expect.objectContaining({ kind: 'game', ended_at: '2026-06-12T18:00:00Z' }),
    ]);
  });

  it('folds both host halves of a split cup day into one cupDay entry', () => {
    const entries = toFinishedEntries([
      game({ id: 'f', hole_from: 1, hole_to: 9, tournament_id: 't1', team_number: 2, tournament: CUP }),
      game({ id: 'b', hole_from: 10, hole_to: 18, tournament_id: 't1', team_number: 2, tournament: CUP }),
    ]);
    expect(entries).toHaveLength(1);
    const entry = entries[0];
    expect(entry.kind).toBe('cupDay');
    if (entry.kind === 'cupDay') {
      expect(entry.tournamentId).toBe('t1');
      expect(entry.cupName).toBe('Ryder-kompisene');
      expect(entry.teamNumber).toBe(2);
      expect(entry.front9.id).toBe('f');
      expect(entry.back9.id).toBe('b');
    }
  });

  it('suppresses a lone finished split-day host (sibling still active → shown in the active list)', () => {
    const entries = toFinishedEntries([
      game({ id: 'f', hole_from: 1, hole_to: 9, tournament_id: 't1', tournament: CUP }),
    ]);
    expect(entries).toEqual([]);
  });

  // #3174: the withdrawal decided the first half too, so no sibling ever finishes.
  it('shows a finished match that started without its round, alone or in the cup day', () => {
    const singles = game({
      id: 's',
      hole_from: 10,
      hole_to: 18,
      tournament_id: 't1',
      tournament: CUP,
      mode_config: { kind: 'singles_matchplay', team_size: 1, teams_count: 2, left_round_id: 'best' } as FinishedGame['mode_config'],
    });
    const front = game({ id: 'f', hole_from: 1, hole_to: 9, tournament_id: 't1', tournament: CUP });
    expect(toFinishedEntries([singles])).toEqual([expect.objectContaining({ kind: 'game', game: singles })]);
    expect(toFinishedEntries([singles, front]).map((e) => e.kind)).toEqual(['cupDay']);
  });

  it('a full-segment cup match (not split) stays a plain game entry', () => {
    const entries = toFinishedEntries([
      game({ id: 'm', hole_from: 1, hole_to: 18, tournament_id: 't1', tournament: CUP }),
    ]);
    expect(entries.map((e) => e.kind)).toEqual(['game']);
  });

  it('keeps plain games alongside a cup day, newest-first order preserved', () => {
    const entries = toFinishedEntries([
      game({ id: 'newer', ended_at: '2026-06-20T10:00:00Z' }),
      game({ id: 'f', hole_from: 1, hole_to: 9, tournament_id: 't1', tournament: CUP }),
      game({ id: 'b', hole_from: 10, hole_to: 18, tournament_id: 't1', tournament: CUP }),
    ]);
    expect(entries.map((e) => e.kind)).toEqual(['game', 'cupDay']);
  });

  it('#1449 round-1: two halves finished across midnight still pair (scheduled-tee-off anchor)', () => {
    // Both hosts share a 2026-06-12 tee-off (Oslo), but the admin finishes them
    // on either side of midnight: front9 at 22:00 Oslo (06-12), back9 at 00:30
    // Oslo (06-13). Anchoring on `ended_at` would split them into two buckets and
    // suppress BOTH; anchoring on scheduled_tee_off_at keeps one cup day.
    const entries = toFinishedEntries([
      game({
        id: 'f',
        hole_from: 1,
        hole_to: 9,
        tournament_id: 't1',
        tournament: CUP,
        scheduled_tee_off_at: '2026-06-12T08:00:00Z',
        ended_at: '2026-06-12T20:00:00Z',
      }),
      game({
        id: 'b',
        hole_from: 10,
        hole_to: 18,
        tournament_id: 't1',
        tournament: CUP,
        scheduled_tee_off_at: '2026-06-12T08:00:00Z',
        ended_at: '2026-06-12T22:30:00Z',
      }),
    ]);
    expect(entries).toHaveLength(1);
    expect(entries[0].kind).toBe('cupDay');
  });

  it('#1449 round-1 belt: two finished halves that fail to bucket render as singles, never vanish', () => {
    // No tee-off set → the anchor falls back to `ended_at`, and these two finish
    // on different Oslo days, so they don't pair. The belt keeps both visible as
    // single cards rather than suppressing (and vanishing) the whole day.
    const entries = toFinishedEntries([
      game({
        id: 'f',
        hole_from: 1,
        hole_to: 9,
        tournament_id: 't1',
        tournament: CUP,
        scheduled_tee_off_at: null,
        ended_at: '2026-06-12T20:00:00Z',
      }),
      game({
        id: 'b',
        hole_from: 10,
        hole_to: 18,
        tournament_id: 't1',
        tournament: CUP,
        scheduled_tee_off_at: null,
        ended_at: '2026-06-12T22:30:00Z',
      }),
    ]);
    expect(entries.map((e) => e.kind)).toEqual(['game', 'game']);
    expect(entries.map((e) => (e.kind === 'game' ? e.game.id : null))).toEqual([
      'f',
      'b',
    ]);
  });

  it('#1449 round-2: a PAIRED day-1 back9 never rescues day-2s lone front9 (belt is singles-scoped)', () => {
    // Two-day cup, normal Sunday state: day-1 fully finished (pairs), day-2
    // front9 finished but back9 still active (absent here). The day-1 back9 is
    // an opposite-half host in the set, but it is PAIRED — day-2s lone front9
    // must stay suppressed (its day shows as the merged ACTIVE card), or the
    // day would appear in both lists.
    const entries = toFinishedEntries([
      game({
        id: 'd2f',
        hole_from: 1,
        hole_to: 9,
        tournament_id: 't1',
        tournament: CUP,
        scheduled_tee_off_at: '2026-06-13T08:00:00Z',
        ended_at: '2026-06-13T12:00:00Z',
      }),
      game({
        id: 'd1f',
        hole_from: 1,
        hole_to: 9,
        tournament_id: 't1',
        tournament: CUP,
        scheduled_tee_off_at: '2026-06-12T08:00:00Z',
        ended_at: '2026-06-12T12:00:00Z',
      }),
      game({
        id: 'd1b',
        hole_from: 10,
        hole_to: 18,
        tournament_id: 't1',
        tournament: CUP,
        scheduled_tee_off_at: '2026-06-12T08:00:00Z',
        ended_at: '2026-06-12T13:00:00Z',
      }),
    ]);
    expect(entries.map((e) => e.kind)).toEqual(['cupDay']);
  });
});

describe('cupDayFinishedBadge', () => {
  it('unfinished cup → no badge (neutral card)', () => {
    expect(
      cupDayFinishedBadge({ status: 'active', winnerTeam: null, teamNumber: 1 }),
    ).toBeNull();
  });

  it('finished, my team won → gold-accent won badge', () => {
    expect(
      cupDayFinishedBadge({ status: 'finished', winnerTeam: 2, teamNumber: 2 }),
    ).toEqual({ key: 'cup.won', isWin: true });
  });

  it('finished, my team lost → muted lost badge', () => {
    expect(
      cupDayFinishedBadge({ status: 'finished', winnerTeam: 1, teamNumber: 2 }),
    ).toEqual({ key: 'cup.lost', isWin: false });
  });

  it('finished, tied (no winner) → delt badge', () => {
    expect(
      cupDayFinishedBadge({ status: 'finished', winnerTeam: null, teamNumber: 1 }),
    ).toEqual({ key: 'cup.tied', isWin: false });
  });

  it('finished but my side unknown → neutral finished badge', () => {
    expect(
      cupDayFinishedBadge({ status: 'finished', winnerTeam: 1, teamNumber: null }),
    ).toEqual({ key: 'cup.finished', isWin: false });
  });
});
