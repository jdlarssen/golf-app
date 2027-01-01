import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

// Type A (#2200): the server read behind the flight delivery rule. The rule
// itself is tested in flightDelivery.test.ts; this pins what is read and that
// scores are only read for players who could be candidates.

let adminMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => adminMock,
}));

import { loadFlightDeliveryCards } from './loadFlightDelivery';

const GAME_ID = 'game-1';
const stableford = {
  game_mode: 'stableford' as const,
  mode_config: null,
  hole_from: 1,
  hole_to: 18,
  tournament_id: null,
  source_game_id: null, is_round_card: false,
};

function rosterRow(user_id: string, opts: Record<string, unknown> = {}) {
  return {
    user_id,
    team_number: null,
    flight_number: null,
    withdrawn_at: null,
    submitted_at: null,
    users: { name: `${user_id} navn`, is_guest: false },
    ...opts,
  };
}

function fullCard(user_id: string, entered_by: string) {
  return Array.from({ length: 18 }, (_, i) => ({
    user_id,
    hole_number: i + 1,
    strokes: 5,
    entered_by,
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('loadFlightDeliveryCards', () => {
  it('reads no scores when nobody could be a candidate', async () => {
    adminMock = buildSupabaseMock([
      {
        data: [rosterRow('kari'), rosterRow('ola', { submitted_at: '2026-09-27T10:00:00Z' })],
        error: null,
      },
    ]);

    await expect(loadFlightDeliveryCards(GAME_ID, 'kari', stableford)).resolves.toEqual([]);
    expect(adminMock.__fromCalls.some((c) => c.table === 'scores')).toBe(false);
  });

  it('reads the pool’s scores only, and returns names and the guest flag', async () => {
    adminMock = buildSupabaseMock([
      {
        data: [
          rosterRow('kari'),
          rosterRow('ola'),
          rosterRow('gjest', { users: { name: ' Gjest Gjestesen ', is_guest: true } }),
          rosterRow('per', { submitted_at: '2026-09-27T10:00:00Z' }),
        ],
        error: null,
      },
      { data: [...fullCard('ola', 'kari'), ...fullCard('gjest', 'ola')], error: null },
    ]);

    await expect(loadFlightDeliveryCards(GAME_ID, 'kari', stableford)).resolves.toEqual([
      { userId: 'ola', name: 'ola navn', isGuest: false, missingHoles: 0 },
      { userId: 'gjest', name: 'Gjest Gjestesen', isGuest: true, missingHoles: 0 },
    ]);
    const scoresIn = adminMock.__fromCalls.find(
      (c) => c.table === 'scores' && c.method === 'in',
    );
    expect(scoresIn?.args).toEqual(['user_id', ['ola', 'gjest']]);
  });

  // #3174: on team-ball holes the strokes sit on the captain's row. When the
  // captain is the one delivering, that row is not in the pool, and the partner's
  // card looked nine holes short.
  it('a round card with team ball: reads the captain’s row too, so the partner’s card is full', async () => {
    const row = (user_id: string, from: number, to: number) =>
      fullCard(user_id, 'kari').filter((s) => s.hole_number >= from && s.hole_number <= to);
    adminMock = buildSupabaseMock([
      {
        data: [
          rosterRow('kari', { team_number: 1 }),
          rosterRow('ola', { team_number: 1, users: { name: 'Ola', is_guest: true } }),
        ],
        error: null,
      },
      { data: [...row('kari', 1, 18), ...row('ola', 10, 18)], error: null },
    ]);

    await expect(
      loadFlightDeliveryCards(GAME_ID, 'kari', {
        ...stableford,
        game_mode: 'solo_strokeplay',
        mode_config: { kind: 'solo_strokeplay', team_size: 1, team_ball: [{ from: 1, to: 9, format: 'greensome_matchplay' }] },
      }),
    ).resolves.toEqual([{ userId: 'ola', name: 'Ola', isGuest: true, missingHoles: 0 }]);
    const scoresIn = adminMock.__fromCalls.find((c) => c.table === 'scores' && c.method === 'in');
    expect(scoresIn?.args).toEqual(['user_id', ['ola', 'kari']]);
  });

  it('throws when the roster read fails', async () => {
    adminMock = buildSupabaseMock([{ data: null, error: { message: 'nede' } }]);

    await expect(loadFlightDeliveryCards(GAME_ID, 'kari', stableford)).rejects.toThrow(
      /roster: nede/,
    );
  });

  describe('a split cup day', () => {
    const back9 = { game_mode: 'best_ball' as const, mode_config: null, hole_from: 10, hole_to: 18, tournament_id: 'cup', source_game_id: null, is_round_card: false };
    const guest = { users: { name: 'Gjest', is_guest: true } };
    const roster = [rosterRow('kari', { team_number: 1 }), rosterRow('gjest', { team_number: 2, ...guest }), rosterRow('ola', { team_number: 2 })];
    const half = (user_id: string, from: number) => fullCard(user_id, 'kari').filter((s) => s.hole_number >= from && s.hole_number < from + 9);
    const TEE = '2026-08-07T08:00:00Z';
    const hosts = [
      { id: GAME_ID, game_mode: 'best_ball', hole_from: 10, hole_to: 18, scheduled_tee_off_at: TEE, created_at: null },
      { id: 'front', game_mode: 'greensome_matchplay', hole_from: 1, hole_to: 9, scheduled_tee_off_at: TEE, created_at: null },
    ];
    const frontRow = (user_id: string, over: Record<string, unknown> = {}) => ({ game_id: 'front', user_id, team_number: user_id === 'kari' ? 1 : 2, withdrawn_at: null, submitted_at: null, ...over });
    const frontRoster = ['kari', 'gjest', 'ola'].map((user_id) => frontRow(user_id));
    type Day = { status?: string; frontScores?: ReturnType<typeof half>; front?: ReturnType<typeof frontRow>[]; mine?: string[]; fronts?: string[] };
    const reads = ({ status = 'active', frontScores = half('gjest', 1), front = frontRoster, mine = ['front'], fronts = ['front'] }: Day = {}) => {
      const games = [hosts[0]!, ...fronts.map((id) => ({ ...hosts[1]!, id, status }))];
      const strokes = (rows: ReturnType<typeof half>, game_id: string) => rows.map((s) => ({ ...s, game_id, updated_at: TEE, client_updated_at: TEE }));
      return buildSupabaseMock([], {}, {
        byTable: {
          games: [{ data: games, error: null }],
          game_players: [
            { data: roster, error: null },
            { data: mine.map((game_id) => ({ game_id, submitted_at: null, team_number: 1 })), error: null },
            { data: front.filter((p) => p.withdrawn_at == null), error: null },
            { data: front, error: null },
          ],
          scores: [{ data: half('gjest', 10), error: null }, { data: strokes(frontScores, 'front'), error: null }],
        },
      });
    };
    const card = { userId: 'gjest', name: 'Gjest', isGuest: true, missingHoles: 0 };

    it('every hole is in on both halves → the guest’s card', async () => {
      // The team's strokes on 1–9 sit on one row, here the guest's own (the first id).
      adminMock = reads();
      await expect(loadFlightDeliveryCards(GAME_ID, 'kari', back9)).resolves.toEqual([card]);
    });

    it('a hole short on 1–9 → no card', async () => {
      adminMock = reads({ frontScores: half('gjest', 1).slice(1) });
      await expect(loadFlightDeliveryCards(GAME_ID, 'kari', back9)).resolves.toEqual([]);
    });

    it('holes 1–9 are over → only 10–18 counts, and no stroke is read there', async () => {
      adminMock = reads({ status: 'finished', frontScores: [] });
      await expect(loadFlightDeliveryCards(GAME_ID, 'kari', back9)).resolves.toEqual([card]);
      expect(adminMock.__fromCalls.filter((c) => c.table === 'scores' && c.method === 'select')).toHaveLength(1);
    });

    it.each<[string, Day]>([
      ['I am in for holes 10–18 alone', { mine: [] }],
      ['I am in two games with holes 1–9 that day', { mine: ['front', 'front-2'], fronts: ['front', 'front-2'] }],
      ['the cup has no game with holes 1–9', { mine: [], fronts: [] }],
      ['the guest is not in my game with holes 1–9', { front: [frontRow('kari'), frontRow('ola')] }],
      ['the guest is withdrawn from it', { front: [frontRow('kari'), frontRow('ola'), frontRow('gjest', { withdrawn_at: TEE })] }],
    ])('%s → the guest stays, for nobody has looked at their holes 1–9', async (_name, day) => {
      adminMock = reads(day);
      await expect(loadFlightDeliveryCards(GAME_ID, 'kari', back9)).resolves.toEqual([]);
    });

    it('the guest’s card for 1–9 is in → only 10–18 counts', async () => {
      adminMock = reads({ frontScores: [], front: [frontRow('kari'), frontRow('ola'), frontRow('gjest', { submitted_at: TEE })] });
      await expect(loadFlightDeliveryCards(GAME_ID, 'kari', back9)).resolves.toEqual([card]);
    });

    it('no guest left → one read', async () => {
      adminMock = buildSupabaseMock([{ data: [rosterRow('kari'), rosterRow('ola'), rosterRow('gjest', { ...guest, submitted_at: TEE })], error: null }]);
      await expect(loadFlightDeliveryCards(GAME_ID, 'kari', back9)).resolves.toEqual([]);
      expect(adminMock.__fromCalls.filter((c) => c.method === 'select')).toHaveLength(1);
    });

    it('throws when the read of 1–9 fails', async () => {
      adminMock = buildSupabaseMock([
        { data: roster, error: null },
        { data: half('gjest', 10), error: null },
        { data: hosts, error: null },
        { data: [{ game_id: 'front', submitted_at: null, team_number: 1 }], error: null },
        { data: null, error: { message: 'nede' } },
      ]);
      await expect(loadFlightDeliveryCards(GAME_ID, 'kari', back9)).rejects.toThrow(/nede/);
    });
  });
});
