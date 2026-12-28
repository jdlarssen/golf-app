import { describe, expect, it } from 'vitest';
import { createAdminClientMock, type QueryOp } from '@/lib/supabase/testing/adminClientMock';
import en from '@/messages/en.json';
import no from '@/messages/no.json';
import { ROUND_BUNDLE_CODES, bundleLock, cupTimeLock, inBundle, matchIdsOn, openRoundOf, removalLocked, scheduledDoors, waitsForItsRound, withRoundDeliveries } from './roundBundle';

// #3174: a cup group's scorecard and the matches that read its strokes change
// together. Every refusal says where the change is made instead.
describe('a round and the matches that read it', () => {
  it.each([
    [{ is_round_card: true, source_game_id: null }, 'round_card_locked'],
    [{ is_round_card: false, source_game_id: 'card-1' }, 'derived_match_locked'],
    [{ is_round_card: false, source_game_id: null }, null],
    [{}, null],
  ])('%o → %s', (game, code) => {
    expect(bundleLock(game)).toBe(code);
  });

  it.each(ROUND_BUNDLE_CODES)('%s has a sentence in both languages', (code) => {
    for (const messages of [no, en]) expect(messages.admin.game.errors[code].length).toBeGreaterThan(40);
  });

  it('a match on a group\'s scorecard is changed in the app, and the refusal says so', () => {
    expect(no.admin.game.errors.derived_match_locked).toMatch(/scorekortet til en gruppe.*appen/);
    expect(en.admin.game.errors.derived_match_locked).toMatch(/scorecard of a group.*the app/);
  });

  // The link is called «Sett starttid» until the round has a time, and it is
  // not there at all while the cup is a draft.
  it('no sentence names the link that moves the round', () => {
    for (const messages of [no, en]) {
      const { moveGameLink, setTeeOffLink } = messages.game.home;
      for (const code of ROUND_BUNDLE_CODES) {
        expect(messages.admin.game.errors[code]).not.toContain(moveGameLink);
        expect(messages.admin.game.errors[code]).not.toContain(setTeeOffLink);
      }
    }
  });
});

describe('what a game is to its round', () => {
  type Row = { id: string; status?: string; source_game_id?: string | null; tournaments?: { status: string } } & Record<string, unknown>;
  /** Answers as the table would: by id, or the games that read `source_game_id`. */
  function games(rows: Row[], error: { message: string } | null = null) {
    const fake = createAdminClientMock({
      tokens: {},
      respond: (op: QueryOp) => {
        const [filter] = op.filters;
        const hits = rows.filter((r) => r[filter.column as keyof Row] === filter.value);
        return { data: op.single ? (hits[0] ?? null) : hits, error };
      },
    });
    return { client: fake.client as never, ops: fake.ops };
  }
  const HOST = {
    id: 'front-9',
    game_mode: 'best_ball',
    mode_config: { team_size: 2 },
    is_round_card: false,
    tournament_id: 'cup',
    scheduled_tee_off_at: null,
    game_players: [
      { user_id: 'kari', team_number: 1, withdrawn_at: null },
      { user_id: 'nina', team_number: 2, withdrawn_at: null as string | null },
    ],
  };
  const BACK = { ...HOST, id: 'back-9', game_mode: 'singles_matchplay', mode_config: { team_size: 1 }, source_game_id: 'front-9' };

  it('the matches on a round are the games that read its strokes', async () => {
    expect(await matchIdsOn(games([HOST, BACK, { id: 'x', source_game_id: 'other' }]).client, 'front-9')).toEqual(['back-9']);
    await expect(matchIdsOn(games([], { message: 'timeout' }).client, 'front-9')).rejects.toMatchObject({ message: 'timeout' });
  });

  it.each([
    ['a group\'s scorecard', { is_round_card: true, tournament_id: 'cup' }, [], true, 0],
    ['a match on another round', { source_game_id: 'front-9', tournament_id: 'cup' }, [], true, 0],
    ['the round others read', { tournament_id: 'cup' }, [HOST, BACK], true, 1],
    ['an ordinary cup match', { tournament_id: 'cup' }, [HOST], false, 1],
    ['a round outside a cup', { tournament_id: null }, [HOST], false, 0],
  ])('%s: part of a bundle or not', async (_what, game, rows, expected, reads) => {
    const db = games(rows);
    expect(await inBundle(db.client, 'front-9', game)).toBe(expected);
    expect(db.ops).toHaveLength(reads);
  });

  it.each([
    ['draft', 'card_time_in_setup'],
    ['active', null],
    ['finished', 'finished_cup_time'],
  ])('in a cup that is %s the time of a round is locked by: %s', (status, code) => {
    expect(cupTimeLock({ tournaments: { status } })).toBe(code);
    expect(cupTimeLock({ tournaments: null })).toBeNull();
  });

  it.each([
    ['draft', true, false],
    ['scheduled', true, false],
    ['active', false, true],
    ['finished', false, false],
  ])('a match whose round is %s: waits to start %s, ends with it %s', async (status, waits, ends) => {
    const db = games([{ ...HOST, status }, BACK]);
    expect(await waitsForItsRound(db.client, 'back-9')).toBe(waits);
    expect(await waitsForItsRound(db.client, 'front-9')).toBe(false);
    expect(await openRoundOf(db.client, { source_game_id: 'front-9' })).toBe(ends ? 'front-9' : null);
    expect(await openRoundOf(db.client, { source_game_id: null })).toBeNull();
  });

  it.each([
    ['a round in a cup under way', 'front-9', 'active', { start: true, time: true, closed: null, alone: null }],
    ['a round in a cup that is a draft', 'front-9', 'draft', { start: true, time: false, closed: null, alone: null }],
    ['a round in a finished cup', 'front-9', 'finished', { start: false, time: false, closed: 'cup_finished', alone: null }],
    ['a match that waits for its round', 'back-9', 'active', { start: false, time: true, closed: null, alone: null }],
  ])('%s: what the organiser can do with it now', async (_what, id, cup, doors) => {
    const inCup = { status: 'scheduled', tournaments: { status: cup } };
    expect(await scheduledDoors(games([{ ...HOST, ...inCup }, { ...BACK, ...inCup }]).client, id)).toEqual(doors);
  });

  it('a match left behind by a round under way can be started, and has no time to set', async () => {
    const db = games([{ ...HOST, status: 'active' }, { ...BACK, status: 'scheduled', tournaments: { status: 'active' } }]);
    expect(await scheduledDoors(db.client, 'back-9')).toEqual({ start: true, time: false, closed: null, alone: { why: 'match_left_behind' } });
  });

  it('a match a withdrawal decided is never started', async () => {
    const [kari, nina] = BACK.game_players;
    const decided = { ...BACK, source_game_id: null, status: 'scheduled', tournaments: { status: 'active' }, game_players: [kari, { ...nina, withdrawn_at: '2026-12-20T10:00:00Z' }] };
    expect(await scheduledDoors(games([decided]).client, 'back-9')).toMatchObject({ start: false, closed: 'decided_by_withdrawal' });
  });

  // Nina withdrew from a four-ball. Whether Jon plays on alone is the organiser's
  // choice, and until it is made nobody says that the match is decided.
  it.each([
    ['no choice yet', {}, 'active', 'jon', { start: false, closed: 'play_on_pending' }],
    ['the partner plays alone', { withdrawal_play_on: true }, 'active', 'jon', { start: true, closed: null }],
    ['the organiser said no', { withdrawal_play_on: false }, 'active', 'jon', { start: false, closed: 'decided_by_withdrawal' }],
    ['no partner is left', {}, 'active', null, { start: false, closed: 'decided_by_withdrawal' }],
    // The choice is made in a cup under way.
    ['the cup is a draft', {}, 'draft', 'jon', { start: false, closed: 'decided_by_withdrawal' }],
  ])('a four-ball with a withdrawal, %s', async (_what, config, cup, partner, doors) => {
    const row = (user_id: string, team_number: number, withdrawn_at: string | null = null) => ({ user_id, team_number, withdrawn_at });
    const fourball = {
      ...BACK, source_game_id: null, status: 'scheduled', tournaments: { status: cup }, game_mode: 'fourball_matchplay', mode_config: { team_size: 2, ...config },
      game_players: [row('per', 1), row('ola', 1), row('nina', 2, '2026-12-20T10:00:00Z'), row('jon', 2, partner ? null : '2026-12-20T10:00:00Z')],
    };
    expect(await scheduledDoors(games([fourball]).client, 'back-9')).toMatchObject(doors);
  });

  it('the round the four-ball reads is finished: the choice is gone (#3174)', async () => {
    const row = (user_id: string, team_number: number, withdrawn_at: string | null = null) => ({ user_id, team_number, withdrawn_at });
    const fourball = {
      ...BACK, status: 'scheduled', tournaments: { status: 'active' }, game_mode: 'fourball_matchplay', mode_config: { team_size: 2 },
      game_players: [row('per', 1), row('ola', 1), row('nina', 2, '2026-12-20T10:00:00Z'), row('jon', 2)],
    };
    const doors = (status: string) => scheduledDoors(games([{ ...HOST, status }, fourball]).client, 'back-9');
    expect((await doors('active')).closed).toBe('play_on_pending');
    expect((await doors('finished')).closed).toBe('decided_by_withdrawal');
  });

  // Nina withdrew before the start. The best ball is decided and never starts, so
  // the other match on it is started on its own.
  it('a match whose round a withdrawal decided: started on its own, and its time follows the round', async () => {
    const [kari, nina] = HOST.game_players;
    const decided = { ...HOST, status: 'scheduled', game_players: [kari, { ...nina, withdrawn_at: '2026-12-20T10:00:00Z' }] };
    const back = { ...BACK, status: 'scheduled', tournaments: { status: 'active' } };
    const db = games([decided, back]);
    expect(await waitsForItsRound(db.client, 'back-9')).toBe(false);
    expect(await scheduledDoors(db.client, 'back-9')).toEqual({ start: true, time: true, closed: null, alone: { why: 'match_round_decided' } });
    // The scorecard of a group starts for those who are left.
    expect(await waitsForItsRound(games([{ ...decided, is_round_card: true }, back]).client, 'back-9')).toBe(true);
  });

  // Kari signed up on a cup round and is in none of its matches. The round can
  // not start with Kari on it, and a withdrawal in the cup does not reach the row.
  describe('who can be taken off a cup game before the start', () => {
    const KARI = { game_id: 'round', user_id: 'kari', team_number: null };
    const PER = { game_id: 'round', user_id: 'per', team_number: 1 };
    const OLA = { game_id: 'round', user_id: 'ola', team_number: 3 };
    const PER_IN_MATCH = { game_id: 'match', user_id: 'per', team_number: 1 };
    type PlayerRow = typeof KARI | typeof PER;
    async function locked(game: object, matches: string[], players: PlayerRow[], userId: string, isAdmin: boolean) {
      const fake = createAdminClientMock({
        tokens: {},
        respond: (op: QueryOp) => {
          const [{ value }] = op.filters;
          if (op.table === 'games') return { data: matches.map((id) => ({ id })), error: null };
          const ids = Array.isArray(value) ? value : [value];
          return { data: players.filter((p) => ids.includes(p.game_id)), error: null };
        },
      });
      return removalLocked(fake.client as never, 'round', { tournament_id: 'cup', ...game }, userId, isAdmin);
    }

    it.each([
      ['the host, no side', {}, 'kari', false],
      ['the host, on a side', {}, 'per', true],
      // «Fordel på lag» offers a third team, and a match has two sides.
      ['the host, on team 3', {}, 'ola', false],
      ['a scorecard, in no match', { is_round_card: true }, 'kari', false],
      ['a scorecard, in a match', { is_round_card: true }, 'per', true],
    ])('on %s, locked: also for an admin', async (_what, game, userId, expected) => {
      for (const isAdmin of [false, true]) {
        expect(await locked(game, ['match'], [KARI, PER, OLA, PER_IN_MATCH], userId, isAdmin)).toBe(expected);
      }
    });

    it('a side on the scorecard alone does not put a player in a match', async () => {
      expect(await locked({ is_round_card: true }, ['match'], [PER], 'per', false)).toBe(false);
    });

    it('a match on another round: only a row without a side in it', async () => {
      expect(await locked({ source_game_id: 'card' }, [], [KARI, PER], 'kari', false)).toBe(false);
      expect(await locked({ source_game_id: 'card' }, [], [KARI, PER], 'per', true)).toBe(true);
    });

    // Moved there in the app: removed, the match could never start.
    it('a match on another round, on team 3: in the match, also for an admin', async () => {
      for (const isAdmin of [false, true]) {
        expect(await locked({ source_game_id: 'card' }, [], [OLA, PER], 'ola', isAdmin)).toBe(true);
      }
    });

    it('on team 3 of the round, but on a match that reads it: in a match', async () => {
      expect(await locked({}, ['match'], [OLA, { ...PER_IN_MATCH, user_id: 'ola' }], 'ola', false)).toBe(true);
    });

    it('a cup match nobody reads: an admin, and the organiser only one without a side; outside a cup everybody', async () => {
      expect(await locked({}, [], [KARI, PER], 'kari', false)).toBe(false);
      expect(await locked({}, [], [KARI, PER], 'per', false)).toBe(true);
      // Moved to team 3, still the match's player.
      expect(await locked({}, [], [OLA, PER], 'ola', false)).toBe(true);
      expect(await locked({}, [], [KARI, PER], 'per', true)).toBe(false);
      expect(await locked({ tournament_id: null }, [], [PER], 'per', false)).toBe(false);
    });
  });

  // The rows of a match never carry a delivery.
  it('the deliveries of a match are those of its round; an ordinary game keeps its own', async () => {
    const own = (user_id: string, withdrawn_at: string | null = null) => ({ user_id, submitted_at: null as string | null, withdrawn_at, name: user_id });
    const fake = (error: { message: string } | null = null) =>
      createAdminClientMock({
        tokens: {},
        respond: () => ({ data: [{ user_id: 'kari', submitted_at: 'T1', approved_at: 'T2' }, { user_id: 'nina', submitted_at: null, withdrawn_at: 'W1' }, { user_id: 'ola', withdrawn_at: null }], error }),
      });
    const match = fake();
    expect(await withRoundDeliveries(match.client as never, { source_game_id: 'round' }, [own('kari'), own('nina'), own('ola', 'W2')])).toEqual([
      { ...own('kari'), submitted_at: 'T1', approved_at: 'T2' },
      // Withdrawn on the round or on the match: out of the match either way.
      own('nina', 'W1'),
      own('ola', 'W2'),
    ]);
    expect(match.ops[0].filters).toMatchObject([{ column: 'game_id', value: 'round' }]);

    const ordinary = fake();
    expect(await withRoundDeliveries(ordinary.client as never, { source_game_id: null }, [own('kari')])).toEqual([own('kari')]);
    expect(ordinary.ops).toEqual([]);
    await expect(withRoundDeliveries(fake({ message: 'timeout' }).client as never, { source_game_id: 'round' }, [])).rejects.toMatchObject({ message: 'timeout' });
  });

  it('a failed read of the round is an error, not «no round»', async () => {
    await expect(openRoundOf(games([], { message: 'timeout' }).client, { source_game_id: 'front-9' })).rejects.toMatchObject({ message: 'timeout' });
  });
});
