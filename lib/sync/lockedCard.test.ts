import { describe, it, expect } from 'vitest';
import { isConfirmedLock, isTeamDelivery, type LockStateRow } from './lockedCard';

describe('isConfirmedLock (p18)', () => {
  const active = { status: 'active', game_mode: 'best_ball' as const, mode_config: {} };
  it.each([
    ['delivered card', { submitted_at: 'x', withdrawn_at: null, games: active }, true],
    ['withdrawn player', { submitted_at: null, withdrawn_at: 'x', games: active }, true],
    ['round finished', { submitted_at: null, withdrawn_at: null, games: { ...active, status: 'finished' } }, true],
    ['still playing', { submitted_at: null, withdrawn_at: null, games: active }, false],
    ['game unreadable', { submitted_at: null, withdrawn_at: null, games: null }, false],
    ['no player row', null, false],
  ])('%s → %s', (_label, row, expected) => {
    expect(isConfirmedLock(row && { team_number: 1, ...row })).toBe(expected);
  });
});

describe('isTeamDelivery (#3174)', () => {
  const round = { status: 'active', game_mode: 'patsome' as const, mode_config: {} };
  const row = (over: Partial<LockStateRow> = {}): LockStateRow => ({
    submitted_at: 'x', withdrawn_at: null, team_number: 1, games: round, ...over,
  });
  const card = {
    ...round,
    game_mode: 'solo_strokeplay' as const,
    mode_config: { team_ball: [{ from: 10, to: 18, format: 'foursomes_matchplay' }] },
  };
  it.each([
    ['patsome, shared hole', row(), 14, true],
    ['patsome, own ball', row(), 6, false],
    ['round card, shared hole', row({ games: card }), 14, true],
    ['round card, own ball', row({ games: card }), 9, false],
    ['round finished', row({ games: { ...round, status: 'finished' } }), 14, false],
    ['the row\'s player has withdrawn', row({ withdrawn_at: 'x' }), 14, false],
    ['not delivered', row({ submitted_at: null }), 14, false],
    ['no team', row({ team_number: null }), 14, false],
  ])('%s', (_label, value, hole, expected) => {
    expect(isTeamDelivery(value, hole)).toBe(expected);
  });
});
