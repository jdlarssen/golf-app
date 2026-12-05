// Locks how the home chip dates a round before the rule moves to
// `effectiveDate` (#3042 K9-1): planned tee-off, else the end; an undated
// round is left out. Type A, Supabase stubbed at the PostgREST boundary.
import { describe, expect, it } from 'vitest';
import { recordingClient } from '@/tests/queryBuilderMock';
import { getUserStreak } from './getUserStreak';

const rows = [
  // Planned on Monday 1 June, ended weeks later: the plan dates it.
  { game_id: 'planned', games: { scheduled_tee_off_at: '2026-06-01T08:00:00Z', ended_at: '2026-07-20T12:00:00Z' } },
  // No plan: the end dates it, the week after.
  { game_id: 'ended', games: { scheduled_tee_off_at: null, ended_at: '2026-06-09T12:00:00Z' } },
  { game_id: 'undated', games: { scheduled_tee_off_at: null, ended_at: null } },
];

describe('getUserStreak', () => {
  it('dates a round by its plan, else its end, and leaves an undated one out', async () => {
    const db = recordingClient(() => ({ data: rows, error: null }));
    const streak = await getUserStreak(db.client as never, 'user-1', new Date('2026-06-10T12:00:00Z'));
    expect(streak).toMatchObject({ weeklyStreak: 2, roundsThisSeason: 2 });
  });
});
