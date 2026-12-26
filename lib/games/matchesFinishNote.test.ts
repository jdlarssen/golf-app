import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';

const { db } = vi.hoisted(() => ({ db: { client: null as unknown } }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db.client }));

import { matchesFinishNote } from './matchesFinishNote';

describe('what the finish of a round says about its matches (#3174)', () => {
  beforeEach(() => vi.restoreAllMocks());

  const match = (label: string | null, status: string, withdrawn: string | null = null) => ({
    status, tournament_match_label: label, game_mode: 'singles_matchplay', mode_config: {}, scheduled_tee_off_at: null,
    game_players: [
      { user_id: 'kari', team_number: 1, withdrawn_at: withdrawn },
      { user_id: 'ola', team_number: 2, withdrawn_at: null },
    ],
  });
  const playing = match('Singel 1', 'active');

  it.each([
    ['three matches', [playing, playing, playing], null, 'De 3 matchene på runden avsluttes samtidig.'],
    ['one match', [playing], null, 'Matchen på runden avsluttes samtidig.'],
    [
      'two being played and one that never started',
      [playing, playing, match('Singel 3', 'scheduled')],
      null,
      'De 2 matchene på runden avsluttes samtidig. Denne matchen startet aldri og gir ingen poeng: Singel 3. Skal den telle, må du starte den først.',
    ],
    [
      'only matches that never started',
      [match('Singel 1', 'scheduled'), match(null, 'draft')],
      null,
      'Disse matchene startet aldri og gir ingen poeng: Singel 1, Match. Skal de telle, må du starte dem først.',
    ],
    ['a match decided by a withdrawal', [playing, match('Singel 2', 'scheduled', '2026-12-20T10:00:00Z')], null, 'Matchen på runden avsluttes samtidig.'],
    ['an ordinary game', [], null, null],
    ['a failed read', [], { message: 'timeout' }, null],
  ])('%s', async (_what, rows, error, text) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fake = createAdminClientMock({ tokens: {}, respond: () => ({ data: error ? null : rows, error }) });
    db.client = fake.client;
    expect(await matchesFinishNote('round-1')).toBe(text);
    expect(fake.ops[0].filters).toMatchObject([{ column: 'source_game_id', value: 'round-1' }, { column: 'status' }]);
  });
});
