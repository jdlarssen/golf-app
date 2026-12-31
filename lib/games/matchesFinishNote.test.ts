import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';

const { db } = vi.hoisted(() => ({ db: { client: null as unknown } }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db.client }));

const { getCupSnapshot } = vi.hoisted(() => ({ getCupSnapshot: vi.fn() }));
vi.mock('@/lib/cup/getCupSnapshot', () => ({ getCupSnapshot }));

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
  const named = (one: string, two: string) => {
    const row = match('Singel', 'scheduled');
    return { ...row, game_players: row.game_players.map((p, i) => ({ ...p, users: { name: [one, two][i], nickname: null } })) };
  };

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
    [
      'two with the same name that never started',
      [named('Kari', 'Per'), named('Selma', 'Nina')],
      null,
      'Disse matchene startet aldri og gir ingen poeng: Kari mot Per · Singel, Selma mot Nina · Singel. Skal de telle, må du starte dem først.',
    ],
    [
      'a match in a cup round',
      [{ ...match('Singel · hull 1–9', 'scheduled'), hole_from: 1, hole_to: 9 }],
      null,
      'Denne matchen startet aldri og gir ingen poeng: Singel · hull 1–9. Skal den telle, må du starte den først.',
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

  const undecided = (matchLabel: string, undecidedHoles: number[] | null, over: object = {}) => ({
    gameId: matchLabel, matchLabel, sourceGameId: 'round-1', status: 'active', undecidedHoles, ...over,
  });
  const ONE = 'Ikke avgjort: Singel 1 (hull 18 mangler slag). Avslutter du nå, gir matchen ingen poeng. Skal den telle, må hullet føres først. Er kortet levert, må du åpne det igjen.';
  it.each<[string, unknown, object[], string | null]>([
    ['a match on the round', { status: 'active' }, [undecided('Singel 1', [18]), undecided('Singel 2', null), undecided('Singel 9', [18], { sourceGameId: 'round-2' })], ONE],
    ['the game is the match, in a cup not started', { status: 'draft' }, [undecided('Singel 1', [18], { gameId: 'round-1', sourceGameId: null })], ONE],
    ['two holes', { status: 'active' }, [undecided('Singel 1', [17, 18])], ONE.replace('hull 18', 'hull 17, 18').replace('hullet', 'hullene')],
    [
      'one hole in each of two matches',
      { status: 'active' },
      [undecided('M1', [18]), undecided('M2', [18])],
      'Ikke avgjort:\n• M1 (hull 18 mangler slag)\n• M2 (hull 18 mangler slag)\nAvslutter du nå, gir matchene ingen poeng. Skal de telle, må hullene føres først. Er kortet levert, må du åpne det igjen.',
    ],
    [
      'one hole in all, and a match a withdrawal stopped',
      { status: 'active' },
      [undecided('M1', [18]), undecided('M2', [])],
      'Ikke avgjort:\n• M1 (hull 18 mangler slag)\n• M2\nAvslutter du nå, gir matchene ingen poeng. Skal de telle, må hullet føres først. Er kortet levert, må du åpne det igjen.',
    ],
    ['the round is stopped already', { status: 'active' }, [undecided('Singel 1', [18], { status: 'finished' })], `${ONE} Er runden avsluttet, må en administrator åpne den først.`],
    ['a player withdrew', { status: 'active' }, [undecided('Singel 1', [])], 'Ikke avgjort: Singel 1. Avslutter du nå, gir matchen ingen poeng.'],
    [
      'seven of them',
      { status: 'active' },
      [1, 2, 3, 4, 5, 6, 7].map((n) => undecided(`M${n}`, [])),
      'Ikke avgjort:\n• M1\n• M2\n• M3\n• M4\n• M5\n• og 2 til\nAvslutter du nå, gir matchene ingen poeng.',
    ],
    ['the players say which match', { status: 'active' }, [undecided('Singel', [], { sides: ['Selma', 'Nina'] })], 'Ikke avgjort: Selma mot Nina · Singel. Avslutter du nå, gir matchen ingen poeng.'],
    ['a finished cup', { status: 'finished' }, [undecided('Singel 1', [18])], null],
  ])('the matches without a result: %s', async (_what, tournament, matches, text) => {
    const fake = createAdminClientMock({
      tokens: {},
      respond: (op) => ({ data: op.filters.some((f) => f.column === 'id') ? { tournament_id: 'cup', tournament } : [], error: null }),
    });
    db.client = fake.client;
    getCupSnapshot.mockResolvedValue({ leaderboard: { matches } });
    expect(await matchesFinishNote('round-1')).toBe(text);
  });

  it('the ones without a result start on a line of their own', async () => {
    db.client = createAdminClientMock({
      tokens: {},
      respond: (op) => ({ data: op.filters.some((f) => f.column === 'id') ? { tournament_id: 'cup', tournament: null } : [playing], error: null }),
    }).client;
    getCupSnapshot.mockResolvedValue({ leaderboard: { matches: [undecided('Singel 1', []), undecided('Singel 2', [])] } });
    expect(await matchesFinishNote('round-1')).toBe(
      'Matchen på runden avsluttes samtidig.\nIkke avgjort:\n• Singel 1\n• Singel 2\nAvslutter du nå, gir matchene ingen poeng.',
    );
  });

  it('a cup that cannot be read leaves the rest of the note', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.client = createAdminClientMock({
      tokens: {},
      respond: (op) => ({ data: op.filters.some((f) => f.column === 'id') ? { tournament_id: 'cup', tournament: null } : [playing], error: null }),
    }).client;
    getCupSnapshot.mockRejectedValue(new Error('timeout'));
    expect(await matchesFinishNote('round-1')).toBe('Matchen på runden avsluttes samtidig.');
    expect(log).toHaveBeenCalledTimes(1);
  });
});
