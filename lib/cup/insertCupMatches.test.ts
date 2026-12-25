import { cardModeOf } from '@/lib/scoring/modes/types';
import { describe, it, expect } from 'vitest';
import { cupMatchModeConfig, roundGameColumns } from './insertCupMatches';
import type { RoundMatchInsert } from './roundPlan';
import type { CupAllowancePcts } from './cupMatchAllowance';

const PCTS: CupAllowancePcts = {
  singles: 100,
  fourball: 90,
  foursomes: 50,
  greensome: 100,
  chapman: 100,
  gruesome: 50,
  bestBall: 85,
};

describe('cupMatchModeConfig — singles (audit 2026-11-20)', () => {
  it('a new cup singles match gives the higher handicap the difference', () => {
    expect(cupMatchModeConfig('singles_matchplay', PCTS)).toEqual({
      kind: 'singles_matchplay',
      team_size: 1,
      match_strokes: 'difference',
      par_strokes: 'difference',
    });
  });

  it('a new cup four-ball match gives the share of the difference to the lowest (#2997)', () => {
    expect(cupMatchModeConfig('fourball_matchplay', PCTS)).toEqual({
      kind: 'fourball_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 90,
      match_strokes: 'difference',
      par_strokes: 'difference',
    });
  });

  it('the other two-a-side cup formats are not stamped with the difference rule (#2997)', () => {
    expect(cupMatchModeConfig('foursomes_matchplay', PCTS)).not.toHaveProperty('match_strokes');
  });

  it('every cup match format gives the higher par extra strokes (#2941)', () => {
    for (const format of ['singles_matchplay', 'fourball_matchplay', 'foursomes_matchplay', 'greensome_matchplay'] as const) {
      expect(cupMatchModeConfig(format, PCTS)).toHaveProperty('par_strokes', 'difference');
    }
    expect(cupMatchModeConfig('best_ball', PCTS)).not.toHaveProperty('par_strokes');
  });

  it('cup best ball keeps the original ranking rule (contract #2625)', () => {
    expect(cupMatchModeConfig('best_ball', PCTS)).not.toHaveProperty('ranking');
  });
});

describe('roundGameColumns — a built round (#3174)', () => {
  const match = (over: Partial<RoundMatchInsert>): RoundMatchInsert => ({
    kind: 'roundMatch',
    id: 'm',
    sourceId: 'card',
    label: 'Match',
    side1: ['a'],
    side2: ['b'],
    flightIndex: 1,
    format: 'singles_matchplay',
    holes: { from: 4, to: 6 },
    winPoints: 2,
    tiePoints: 1,
    allowancePct: 90,
    ...over,
  });

  it('the scorecard is stroke play on the full handicap, marked as a scorecard', () => {
    expect(
      roundGameColumns({ kind: 'roundCard', id: 'c', label: 'Gruppe 1', side1: ['a'], side2: ['b'], flightIndex: 1, teamBall: [] }),
    ).toEqual({
      game_mode: 'solo_strokeplay',
      mode_config: { kind: 'solo_strokeplay', team_size: 1 },
      hcp_allowance_pct: 100,
      is_round_card: true,
    });
  });

  it('the scorecard says on which holes the team shares a ball', () => {
    const teamBall = [{ from: 1, to: 6, format: 'foursomes_matchplay' as const }];
    const row = roundGameColumns({
      kind: 'roundCard', id: 'c', label: 'Gruppe 1', side1: ['a'], side2: ['b'], flightIndex: 1, teamBall,
    });
    expect(cardModeOf('solo_strokeplay', row.mode_config)).toEqual({ mode: 'solo_strokeplay', teamBall });
  });

  // The share has one home per match type: taken twice, a player loses strokes.
  it.each([
    ['singles_matchplay', 90, undefined],
    ['best_ball', 90, undefined],
    ['fourball_matchplay', 100, 90],
  ] as const)('%s keeps its share in one place', (format, column, inConfig) => {
    const row = roundGameColumns(match({ format }));
    expect(row.hcp_allowance_pct).toBe(column);
    expect((row.mode_config as { allowance_pct?: number }).allowance_pct).toBe(inConfig);
    expect(row).toMatchObject({ cup_win_points: 2, cup_tie_points: 1 });
    expect(row).not.toHaveProperty('score_visibility');
  });
});
