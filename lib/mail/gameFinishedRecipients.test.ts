import { describe, it, expect, beforeEach, vi } from 'vitest';
import { buildSupabaseMock } from '@/tests/serverActionMocks';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';
import { buildGameFinishedRecipients } from './gameFinishedRecipients';
import type { GameModeConfig } from '@/lib/scoring/modes/types';
import { computeLeaderboard } from '@/lib/scoring';

// #2207: users.email is read with the admin client (getPrivateUserFields), for
// the rows the caller's client returned. The fixtures below keep the address
// on the joined user — where the database holds it — and the admin double
// answers the id lookup from those same fixtures (`rosterClient`).
const fixtureEmails = new Map<string, string | null>();
const adminFake = createAdminClientMock({
  respond: (op) => {
    const ids = (op.filters.find((f) => f.op === 'in')?.value ?? []) as string[];
    return {
      data: ids
        .filter((id) => fixtureEmails.has(id))
        .map((id) => ({ id, email: fixtureEmails.get(id), friend_code: 'k0de' })),
    };
  },
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => adminFake.client }));

/** `buildSupabaseMock`, plus: every fixture row's address is known to the admin double. */
function rosterClient(...args: Parameters<typeof buildSupabaseMock>) {
  for (const entry of args[0]) {
    if (!Array.isArray(entry.data)) continue;
    for (const row of entry.data as Array<Record<string, unknown>>) {
      const users = row.users as { email?: string | null } | null | undefined;
      if (typeof row.user_id === 'string' && users && 'email' in users) {
        fixtureEmails.set(row.user_id, users.email ?? null);
      }
    }
  }
  return buildSupabaseMock(...args);
}

beforeEach(() => {
  fixtureEmails.clear();
  adminFake.reset();
});

const BEST_BALL_CONFIG: GameModeConfig = {
  kind: 'best_ball',
  team_size: 2,
  teams_count: 4,
};

const STABLEFORD_CONFIG: GameModeConfig = {
  kind: 'stableford',
  team_size: 1,
  points_table: 'standard',
};

const FULL_ROUND = { hole_from: 1, hole_to: 18, source_game_id: null };

describe('buildGameFinishedRecipients', () => {
  it('reads no e-post on the caller\'s client, and looks up only the rows it returned (#2207)', async () => {
    const supabase = rosterClient([
      {
        data: [
          { user_id: 'u1', team_number: null, course_handicap: 18, users: { email: 'a@example.test', name: 'Ada' } },
          { user_id: 'u3', team_number: null, course_handicap: 10, users: null },
        ],
        error: null,
      },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-1',
      { course_id: 'c1', ...FULL_ROUND, game_mode: 'best_ball', mode_config: BEST_BALL_CONFIG },
    );

    const select = supabase.__fromCalls.find((c) => c.table === 'game_players' && c.method === 'select');
    expect(String(select?.args[0])).not.toMatch(/email/);
    expect(adminFake.ops.map((op) => op.filters)).toEqual([[{ op: 'in', column: 'id', value: ['u1'] }]]);
    expect(recipients.map((r) => r.email)).toEqual(['a@example.test']);
  });

  it('best_ball: returnerer email/name uten mode-info', async () => {
    const supabase = rosterClient([
      {
        // game_players-fetchen (eneste queryen for best-ball)
        data: [
          {
            user_id: 'u1',
            team_number: null,
            course_handicap: 18,
            users: { email: 'a@example.com', name: 'Ada' },
          },
          {
            user_id: 'u2',
            team_number: null,
            course_handicap: 14,
            users: { email: 'b@example.com', name: 'Bjørn' },
          },
        ],
        error: null,
      },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-1',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'best_ball',
        mode_config: BEST_BALL_CONFIG,
      },
    );

    expect(recipients).toHaveLength(2);
    expect(recipients[0]).toEqual({
      userId: 'u1',
      email: 'a@example.com',
      name: 'Ada',
      locale: null,
    });
    expect(recipients[1]).toEqual({
      userId: 'u2',
      email: 'b@example.com',
      name: 'Bjørn',
      locale: null,
    });
    expect(recipients.every((r) => r.mode === undefined)).toBe(true);
  });

  it('best_ball: dropper spillere uten email', async () => {
    const supabase = rosterClient([
      {
        data: [
          {
            user_id: 'u1',
            team_number: null,
            course_handicap: 18,
            users: { email: 'a@example.com', name: 'Ada' },
          },
          {
            user_id: 'u2',
            team_number: null,
            course_handicap: 14,
            users: { email: null, name: 'Bjørn uten email' }, // dropp
          },
          {
            user_id: 'u3',
            team_number: null,
            course_handicap: 10,
            users: null, // dropp
          },
        ],
        error: null,
      },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-1',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'best_ball',
        mode_config: BEST_BALL_CONFIG,
      },
    );

    expect(recipients).toHaveLength(1);
    expect(recipients[0]!.email).toBe('a@example.com');
  });

  it('stableford: regner ut rank + poeng per spiller og legger på mode-info', async () => {
    // To spillere, 2 hull, alle par 4, ingen ekstra-slag (CH=0):
    //   u1: gross 4, 3 → netto par + birdie → 2 + 3 = 5 poeng
    //   u2: gross 5, 4 → netto bogey + par → 1 + 2 = 3 poeng
    const supabase = rosterClient([
      {
        // game_players-fetchen
        data: [
          {
            user_id: 'u1',
            team_number: null,
            course_handicap: 0,
            users: { email: 'a@example.com', name: 'Ada' },
          },
          {
            user_id: 'u2',
            team_number: null,
            course_handicap: 0,
            users: { email: 'b@example.com', name: 'Bjørn' },
          },
        ],
        error: null,
      },
      {
        // scores-fetchen (Promise.all → første)
        data: [
          { user_id: 'u1', hole_number: 1, strokes: 4 },
          { user_id: 'u1', hole_number: 2, strokes: 3 },
          { user_id: 'u2', hole_number: 1, strokes: 5 },
          { user_id: 'u2', hole_number: 2, strokes: 4 },
        ],
        error: null,
      },
      {
        // course_holes-fetchen (Promise.all → andre)
        data: [
          { hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 },
          { hole_number: 2, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 2 },
        ],
        error: null,
      },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-1',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'stableford',
        mode_config: STABLEFORD_CONFIG,
      },
    );

    expect(recipients).toHaveLength(2);
    const u1 = recipients.find((r) => r.email === 'a@example.com');
    const u2 = recipients.find((r) => r.email === 'b@example.com');
    expect(u1?.mode).toEqual({
      kind: 'stableford',
      variant: 'solo',
      rank: 1,
      totalPoints: 5,
      totalPlayers: 2,
    });
    expect(u2?.mode).toEqual({
      kind: 'stableford',
      variant: 'solo',
      rank: 2,
      totalPoints: 3,
      totalPlayers: 2,
    });
  });

  it('modified stableford: mail rank and points match the leaderboard, not plain stableford', async () => {
    // Two players, 2 holes, par 4, CH 0. The tables rank them opposite ways:
    //   u1: gross 1, 6 → albatross + double → plain 5 + 0 = 5, modified 8 − 3 = 5
    //   u2: gross 3, 3 → birdie + birdie    → plain 3 + 3 = 6, modified 2 + 2 = 4
    const players = [
      { user_id: 'u1', team_number: null, course_handicap: 0, users: { email: 'a@example.com', name: 'Ada' } },
      { user_id: 'u2', team_number: null, course_handicap: 0, users: { email: 'b@example.com', name: 'Bjørn' } },
    ];
    const scores = [
      { user_id: 'u1', hole_number: 1, strokes: 1 },
      { user_id: 'u1', hole_number: 2, strokes: 6 },
      { user_id: 'u2', hole_number: 1, strokes: 3 },
      { user_id: 'u2', hole_number: 2, strokes: 3 },
    ];
    const holes = [
      { hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 },
      { hole_number: 2, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 2 },
    ];
    const config: GameModeConfig = { kind: 'modified_stableford', team_size: 1, points_table: 'modified' };
    const supabase = rosterClient([
      { data: players, error: null },
      { data: scores, error: null },
      { data: holes, error: null },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-1',
      { course_id: 'c1', ...FULL_ROUND, game_mode: 'modified_stableford', mode_config: config },
    );

    // The results page runs the same mode router with the game's own mode.
    const board = computeLeaderboard({
      game: { id: 'game-1', game_mode: 'modified_stableford', mode_config: config },
      players: players.map((p) => ({
        userId: p.user_id, teamNumber: null, flightNumber: null, courseHandicap: 0,
      })),
      holes: holes.map((h) => ({
        number: h.hole_number,
        par: h.par_mens,
        parByGender: { mens: h.par_mens, ladies: h.par_ladies, juniors: h.par_juniors },
        strokeIndex: h.stroke_index,
      })),
      scores: scores.map((s) => ({ userId: s.user_id, holeNumber: s.hole_number, gross: s.strokes })),
    });
    if (board.kind !== 'stableford' || board.variant !== 'solo') throw new Error('unexpected board');
    for (const line of board.players) {
      const mail = recipients.find((r) => r.userId === line.userId)?.mode;
      expect(mail).toMatchObject({ rank: line.rank, totalPoints: line.totalPoints });
    }
    expect(recipients.find((r) => r.userId === 'u1')?.mode).toMatchObject({ rank: 1, totalPoints: 5 });
    expect(recipients.find((r) => r.userId === 'u2')?.mode).toMatchObject({ rank: 2, totalPoints: 4 });
  });

  it('stableford: dropper spillere uten email (mode-info gjelder kun rendret resultat)', async () => {
    const supabase = rosterClient([
      {
        data: [
          {
            user_id: 'u1',
            team_number: null,
            course_handicap: 0,
            users: { email: 'a@example.com', name: 'Ada' },
          },
          {
            user_id: 'u2',
            team_number: null,
            course_handicap: 0,
            users: null, // dropp
          },
        ],
        error: null,
      },
      {
        data: [
          { user_id: 'u1', hole_number: 1, strokes: 4 },
          { user_id: 'u2', hole_number: 1, strokes: 5 },
        ],
        error: null,
      },
      {
        data: [{ hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 }],
        error: null,
      },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-1',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'stableford',
        mode_config: STABLEFORD_CONFIG,
      },
    );

    expect(recipients).toHaveLength(1);
    // totalPlayers reflekterer FULL turnering (2), ikke kun de med mail.
    expect(recipients[0]!.mode).toMatchObject({
      kind: 'stableford',
      variant: 'solo',
      totalPlayers: 2,
    });
  });

  // ────────────────────────────────────────────────────────────────
  // Par-stableford (team_size: 2) — bygger per-spiller mottakerliste
  // med lag-rank + partnernavn. Hver spiller på et lag får SAMME
  // teamRank/teamTotalPoints men sin egen partner-name.
  // ────────────────────────────────────────────────────────────────

  const TEAM_STABLEFORD_CONFIG: GameModeConfig = {
    kind: 'stableford',
    team_size: 2,
    points_table: 'standard',
  };

  it('team-stableford: 4 spillere på 2 lag — alle får mail med team-payload', async () => {
    // Lag 1 (u1+u2) og lag 2 (u3+u4), 1 hull par 4, CH=0:
    //   u1 gross 3 → birdie → 3 poeng; u2 gross 4 → par → 2 poeng → lag 1 teamPoints = 3
    //   u3 gross 5 → bogey → 1 poeng; u4 gross 4 → par → 2 poeng → lag 2 teamPoints = 2
    // → Lag 1 vinner (rank 1), Lag 2 (rank 2).
    const supabase = rosterClient([
      {
        data: [
          {
            user_id: 'u1',
            team_number: 1,
            course_handicap: 0,
            users: { email: 'ada@example.com', name: 'Ada Olsen' },
          },
          {
            user_id: 'u2',
            team_number: 1,
            course_handicap: 0,
            users: { email: 'bjorn@example.com', name: 'Bjørn Hansen' },
          },
          {
            user_id: 'u3',
            team_number: 2,
            course_handicap: 0,
            users: { email: 'cecilie@example.com', name: 'Cecilie Berg' },
          },
          {
            user_id: 'u4',
            team_number: 2,
            course_handicap: 0,
            users: { email: 'david@example.com', name: 'David Knutsen' },
          },
        ],
        error: null,
      },
      {
        data: [
          { user_id: 'u1', hole_number: 1, strokes: 3 },
          { user_id: 'u2', hole_number: 1, strokes: 4 },
          { user_id: 'u3', hole_number: 1, strokes: 5 },
          { user_id: 'u4', hole_number: 1, strokes: 4 },
        ],
        error: null,
      },
      {
        data: [{ hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 }],
        error: null,
      },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-1',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'stableford',
        mode_config: TEAM_STABLEFORD_CONFIG,
      },
    );

    expect(recipients).toHaveLength(4);

    // Lag 1 — vinneren. Ada og Bjørn har hverandre som partner.
    const ada = recipients.find((r) => r.email === 'ada@example.com');
    const bjorn = recipients.find((r) => r.email === 'bjorn@example.com');
    expect(ada?.mode).toEqual({
      kind: 'stableford',
      variant: 'team',
      teamRank: 1,
      teamTotalPoints: 3,
      teamPartnerName: 'Bjørn', // partnerens fornavn
      totalTeams: 2,
    });
    expect(bjorn?.mode).toEqual({
      kind: 'stableford',
      variant: 'team',
      teamRank: 1,
      teamTotalPoints: 3,
      teamPartnerName: 'Ada', // partnerens fornavn
      totalTeams: 2,
    });

    // Lag 2 — rank 2. Cecilie og David er partnere.
    const cecilie = recipients.find((r) => r.email === 'cecilie@example.com');
    const david = recipients.find((r) => r.email === 'david@example.com');
    expect(cecilie?.mode).toEqual({
      kind: 'stableford',
      variant: 'team',
      teamRank: 2,
      teamTotalPoints: 2,
      teamPartnerName: 'David',
      totalTeams: 2,
    });
    expect(david?.mode).toEqual({
      kind: 'stableford',
      variant: 'team',
      teamRank: 2,
      teamTotalPoints: 2,
      teamPartnerName: 'Cecilie',
      totalTeams: 2,
    });
  });

  it('team-stableford: totalTeams reflekterer antall lag i resultatet (ikke spillere)', async () => {
    // 4 lag à 2 spillere = 8 spillere, men totalTeams skal være 4 (ikke 8).
    const players = Array.from({ length: 8 }, (_, i) => ({
      user_id: `u${i + 1}`,
      team_number: Math.floor(i / 2) + 1, // 1,1,2,2,3,3,4,4
      course_handicap: 0,
      users: {
        email: `u${i + 1}@example.com`,
        name: `Spiller ${i + 1}`,
      },
    }));
    const scores = players.map((p) => ({
      user_id: p.user_id,
      hole_number: 1,
      strokes: 4, // alle får par = 2 poeng → alle lag teamPoints=2
    }));

    const supabase = rosterClient([
      { data: players, error: null },
      { data: scores, error: null },
      {
        data: [{ hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 }],
        error: null,
      },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-1',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'stableford',
        mode_config: TEAM_STABLEFORD_CONFIG,
      },
    );

    expect(recipients).toHaveLength(8);
    for (const r of recipients) {
      expect(r.mode).toMatchObject({
        kind: 'stableford',
        variant: 'team',
        totalTeams: 4,
      });
    }
  });

  it('team-stableford: dropper spillere uten email, men beholder team-totaler', async () => {
    // Lag 1 (u1+u2 hvor u2 mangler email), lag 2 (u3+u4). 1 hull par 4.
    const supabase = rosterClient([
      {
        data: [
          {
            user_id: 'u1',
            team_number: 1,
            course_handicap: 0,
            users: { email: 'a@example.com', name: 'Ada Olsen' },
          },
          {
            user_id: 'u2',
            team_number: 1,
            course_handicap: 0,
            users: { email: null, name: 'Bjørn Hansen' }, // ingen mail
          },
          {
            user_id: 'u3',
            team_number: 2,
            course_handicap: 0,
            users: { email: 'c@example.com', name: 'Cecilie Berg' },
          },
          {
            user_id: 'u4',
            team_number: 2,
            course_handicap: 0,
            users: { email: 'd@example.com', name: 'David Knutsen' },
          },
        ],
        error: null,
      },
      {
        data: [
          { user_id: 'u1', hole_number: 1, strokes: 4 },
          { user_id: 'u2', hole_number: 1, strokes: 4 },
          { user_id: 'u3', hole_number: 1, strokes: 4 },
          { user_id: 'u4', hole_number: 1, strokes: 4 },
        ],
        error: null,
      },
      {
        data: [{ hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 }],
        error: null,
      },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-1',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'stableford',
        mode_config: TEAM_STABLEFORD_CONFIG,
      },
    );

    // 3 mottakere (u2 droppet pga manglende mail), men 2 lag i totaltallene.
    expect(recipients).toHaveLength(3);
    const ada = recipients.find((r) => r.email === 'a@example.com');
    // Ada beholder lag 1-konteksten + partnernavnet selv om partner ikke får mail.
    expect(ada?.mode).toEqual({
      kind: 'stableford',
      variant: 'team',
      teamRank: 1, // tied — begge lag har 2 poeng → minste rank først
      teamTotalPoints: 2,
      teamPartnerName: 'Bjørn',
      totalTeams: 2,
    });
  });

  // ────────────────────────────────────────────────────────────────
  // Singles matchplay (epic #45) — 1v1 hull-for-hull. Hver av de to
  // spillerne får per-spiller payload med motspillerens navn og
  // matchresultat sett FRA mottakeren ('won' / 'lost' / 'tied').
  // ────────────────────────────────────────────────────────────────

  const MATCHPLAY_CONFIG: GameModeConfig = {
    kind: 'singles_matchplay',
    team_size: 1,
    teams_count: 2,
  };

  it('matchplay: side 1 vinner — side 1 får won, side 2 får lost; begge ser motspillerens fornavn', async () => {
    // side 1 (u1) birdier hull 1+2, pars resten; side 2 (u2) pars alle 18. CH=0.
    // Etter hull 17: side1Wins=2, side2Wins=0, holesUp=2, remaining=1 → |2|>1 = mat-em.
    // Golf-korrekt resultat: «2&1» (avgjort etter hull 17 med 1 hull igjen, #800).
    // Hull 18 tastes inn (tied), men avgjørelsen var allerede fanget.
    const holes = Array.from({ length: 18 }, (_, i) => ({
      hole_number: i + 1,
      par_mens: 4,
      par_ladies: 4,
      par_juniors: 4,
      stroke_index: i + 1,
    }));
    const scores: { user_id: string; hole_number: number; strokes: number }[] =
      [];
    for (let h = 1; h <= 18; h++) {
      // u1 (side 1) birdie på hull 1+2, par på resten
      scores.push({
        user_id: 'u1',
        hole_number: h,
        strokes: h <= 2 ? 3 : 4,
      });
      scores.push({ user_id: 'u2', hole_number: h, strokes: 4 });
    }

    const supabase = rosterClient([
      {
        data: [
          {
            user_id: 'u1',
            team_number: 1,
            course_handicap: 0,
            users: { email: 'alice@example.com', name: 'Alice Olsen' },
          },
          {
            user_id: 'u2',
            team_number: 2,
            course_handicap: 0,
            users: { email: 'bjorn@example.com', name: 'Bjørn Hansen' },
          },
        ],
        error: null,
      },
      { data: scores, error: null },
      { data: holes, error: null },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-mp1',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'singles_matchplay',
        mode_config: MATCHPLAY_CONFIG,
      },
    );

    expect(recipients).toHaveLength(2);
    const alice = recipients.find((r) => r.email === 'alice@example.com');
    const bjorn = recipients.find((r) => r.email === 'bjorn@example.com');

    expect(alice?.mode).toEqual({
      kind: 'singles_matchplay',
      matchResult: 'won',
      formattedResult: '2&1',
      opponentName: 'Bjørn',
      selfSide: 1,
    });
    expect(bjorn?.mode).toEqual({
      kind: 'singles_matchplay',
      matchResult: 'lost',
      formattedResult: '2&1',
      opponentName: 'Alice',
      selfSide: 2,
    });
  });

  it('matchplay: side 2 vinner mat-em (3&2) — side 2 får won, side 1 får lost', async () => {
    // Side 2 vinner 3 hull foran med 2 igjen (3&2 etter hull 16).
    // Scenario: side 2 birdier hull 1-3, side 1 pars alle. Resten av hullene
    // (4-16) blir par/par tied. På hull 16 er status: side2 leder 3up med
    // 2 hull igjen → mat-em 3&2.
    const holes = Array.from({ length: 18 }, (_, i) => ({
      hole_number: i + 1,
      par_mens: 4,
      par_ladies: 4,
      par_juniors: 4,
      stroke_index: i + 1,
    }));
    const scores: { user_id: string; hole_number: number; strokes: number }[] =
      [];
    for (let h = 1; h <= 16; h++) {
      // u1 (side 1) par alle hull 1-16
      scores.push({ user_id: 'u1', hole_number: h, strokes: 4 });
      // u2 (side 2) birdie på hull 1-3, par resten
      scores.push({
        user_id: 'u2',
        hole_number: h,
        strokes: h <= 3 ? 3 : 4,
      });
    }
    // Hull 17-18: kun side 1 har spilt (uplayed for side 2) → uplayed totalt.
    // Scoring-laget skal allikevel se mat-em 3&2 etter hull 16.

    const supabase = rosterClient([
      {
        data: [
          {
            user_id: 'u1',
            team_number: 1,
            course_handicap: 0,
            users: { email: 'a@example.com', name: 'Alice' },
          },
          {
            user_id: 'u2',
            team_number: 2,
            course_handicap: 0,
            users: { email: 'b@example.com', name: 'Bjørn' },
          },
        ],
        error: null,
      },
      { data: scores, error: null },
      { data: holes, error: null },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-mp2',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'singles_matchplay',
        mode_config: MATCHPLAY_CONFIG,
      },
    );

    const alice = recipients.find((r) => r.email === 'a@example.com');
    const bjorn = recipients.find((r) => r.email === 'b@example.com');

    expect(alice?.mode).toMatchObject({
      kind: 'singles_matchplay',
      matchResult: 'lost',
      formattedResult: '3&2',
      opponentName: 'Bjørn',
      selfSide: 1,
    });
    expect(bjorn?.mode).toMatchObject({
      kind: 'singles_matchplay',
      matchResult: 'won',
      formattedResult: '3&2',
      opponentName: 'Alice',
      selfSide: 2,
    });
  });

  // #3174: the organiser can end one match from its own page. Its strokes are on
  // the round card, which holds all 18 holes and the whole group.
  it('matchplay on a round card: reads the card, and only the holes of the match', async () => {
    const both = (strokes1: number, strokes2: number, from: number) =>
      Array.from({ length: 9 }, (_, i) => [
        { user_id: 'u1', hole_number: from + i, strokes: strokes1 },
        { user_id: 'u2', hole_number: from + i, strokes: strokes2 },
      ]).flat();
    const supabase = rosterClient([
      {
        data: [
          { user_id: 'u1', team_number: 1, course_handicap: 0, withdrawn_at: null, users: { email: 'a@example.com', name: 'Ada' } },
          { user_id: 'u2', team_number: 2, course_handicap: 0, withdrawn_at: null, users: { email: 'b@example.com', name: 'Bjørn' } },
        ],
        error: null,
      },
      // Side 2 wins every hole on the front nine, side 1 every hole of the match.
      { data: [...both(5, 4, 1), ...both(4, 5, 10), { user_id: 'u3', hole_number: 10, strokes: 2 }], error: null },
      {
        data: Array.from({ length: 18 }, (_, i) => ({ hole_number: i + 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: i + 1 })),
        error: null,
      },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'match-1',
      { course_id: 'c1', game_mode: 'singles_matchplay', mode_config: MATCHPLAY_CONFIG, hole_from: 10, hole_to: 18, source_game_id: 'round-card' },
    );

    expect(recipients.find((r) => r.userId === 'u1')?.mode).toMatchObject({ matchResult: 'won', formattedResult: '5&4' });
    expect(recipients.find((r) => r.userId === 'u2')?.mode).toMatchObject({ matchResult: 'lost' });
    expect(supabase.__fromCalls.find((c) => c.table === 'scores' && c.method === 'eq')?.args).toEqual(['game_id', 'round-card']);
  });

  // #3198: a match of its own over nine holes has strokes on those nine only.
  // Counted over 18 it is never decided, and the mail loses its result line.
  it.each([
    { half: 'front', from: 1 },
    { half: 'back', from: 10 },
  ])('matchplay over the $half nine, not on a round card: the mail has the result', async ({ from }) => {
    const nine = Array.from({ length: 9 }, (_, i) => from + i);
    const supabase = rosterClient([
      {
        data: [
          { user_id: 'u1', team_number: 1, course_handicap: 0, withdrawn_at: null, users: { email: 'a@example.com', name: 'Ada' } },
          { user_id: 'u2', team_number: 2, course_handicap: 0, withdrawn_at: null, users: { email: 'b@example.com', name: 'Bjørn' } },
        ],
        error: null,
      },
      // Side 1 wins the first hole of the match. The rest are halved.
      {
        data: nine.flatMap((hole) => [
          { user_id: 'u1', hole_number: hole, strokes: hole === from ? 3 : 4 },
          { user_id: 'u2', hole_number: hole, strokes: 4 },
        ]),
        error: null,
      },
      {
        data: Array.from({ length: 18 }, (_, i) => ({ hole_number: i + 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: i + 1 })),
        error: null,
      },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // The double answers only the reads this function makes.
      supabase as never,
      'match-9',
      { course_id: 'c1', game_mode: 'singles_matchplay', mode_config: MATCHPLAY_CONFIG, hole_from: from, hole_to: from + 8, source_game_id: null },
    );

    expect(recipients.map((r) => r.mode)).toMatchObject([
      { kind: 'singles_matchplay', matchResult: 'won', formattedResult: '1up', opponentName: 'Bjørn' },
      { kind: 'singles_matchplay', matchResult: 'lost', formattedResult: '1up', opponentName: 'Ada' },
    ]);
    expect(supabase.__fromCalls.find((c) => c.table === 'scores' && c.method === 'eq')?.args).toEqual(['game_id', 'match-9']);
  });

  it('matchplay: tied etter 18 hull (AS) — begge får tied', async () => {
    // Alle 18 hull spilles par/par → side1Wins=0, side2Wins=0, holesUp=0,
    // holesPlayed=18 → AS.
    const holes = Array.from({ length: 18 }, (_, i) => ({
      hole_number: i + 1,
      par_mens: 4,
      par_ladies: 4,
      par_juniors: 4,
      stroke_index: i + 1,
    }));
    const scores: { user_id: string; hole_number: number; strokes: number }[] =
      [];
    for (let h = 1; h <= 18; h++) {
      scores.push({ user_id: 'u1', hole_number: h, strokes: 4 });
      scores.push({ user_id: 'u2', hole_number: h, strokes: 4 });
    }

    const supabase = rosterClient([
      {
        data: [
          {
            user_id: 'u1',
            team_number: 1,
            course_handicap: 0,
            users: { email: 'a@example.com', name: 'Alice' },
          },
          {
            user_id: 'u2',
            team_number: 2,
            course_handicap: 0,
            users: { email: 'b@example.com', name: 'Bjørn' },
          },
        ],
        error: null,
      },
      { data: scores, error: null },
      { data: holes, error: null },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-mp3',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'singles_matchplay',
        mode_config: MATCHPLAY_CONFIG,
      },
    );

    const alice = recipients.find((r) => r.email === 'a@example.com');
    const bjorn = recipients.find((r) => r.email === 'b@example.com');

    expect(alice?.mode).toEqual({
      kind: 'singles_matchplay',
      matchResult: 'tied',
      formattedResult: 'AS',
      opponentName: 'Bjørn',
      selfSide: 1,
    });
    expect(bjorn?.mode).toEqual({
      kind: 'singles_matchplay',
      matchResult: 'tied',
      formattedResult: 'AS',
      opponentName: 'Alice',
      selfSide: 2,
    });
  });

  it('matchplay: dropper spiller uten email — den andre beholder mode-payload', async () => {
    const holes = Array.from({ length: 18 }, (_, i) => ({
      hole_number: i + 1,
      par_mens: 4,
      par_ladies: 4,
      par_juniors: 4,
      stroke_index: i + 1,
    }));
    const scores: { user_id: string; hole_number: number; strokes: number }[] =
      [];
    for (let h = 1; h <= 18; h++) {
      scores.push({ user_id: 'u1', hole_number: h, strokes: 4 });
      scores.push({ user_id: 'u2', hole_number: h, strokes: 4 });
    }

    const supabase = rosterClient([
      {
        data: [
          {
            user_id: 'u1',
            team_number: 1,
            course_handicap: 0,
            users: { email: 'a@example.com', name: 'Alice' },
          },
          {
            user_id: 'u2',
            team_number: 2,
            course_handicap: 0,
            users: { email: null, name: 'Bjørn' }, // dropp
          },
        ],
        error: null,
      },
      { data: scores, error: null },
      { data: holes, error: null },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-mp4',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'singles_matchplay',
        mode_config: MATCHPLAY_CONFIG,
      },
    );

    expect(recipients).toHaveLength(1);
    expect(recipients[0]!.email).toBe('a@example.com');
    // Alice ser fortsatt motspillerens navn selv om Bjørn ikke får mail.
    expect(recipients[0]!.mode).toMatchObject({
      kind: 'singles_matchplay',
      matchResult: 'tied',
      opponentName: 'Bjørn',
      selfSide: 1,
    });
  });

  it('matchplay: motspiller uten navn → opponentName: null', async () => {
    const holes = Array.from({ length: 18 }, (_, i) => ({
      hole_number: i + 1,
      par_mens: 4,
      par_ladies: 4,
      par_juniors: 4,
      stroke_index: i + 1,
    }));
    const scores: { user_id: string; hole_number: number; strokes: number }[] =
      [];
    for (let h = 1; h <= 18; h++) {
      scores.push({ user_id: 'u1', hole_number: h, strokes: 4 });
      scores.push({ user_id: 'u2', hole_number: h, strokes: 4 });
    }

    const supabase = rosterClient([
      {
        data: [
          {
            user_id: 'u1',
            team_number: 1,
            course_handicap: 0,
            users: { email: 'a@example.com', name: 'Alice' },
          },
          {
            user_id: 'u2',
            team_number: 2,
            course_handicap: 0,
            users: { email: 'b@example.com', name: null }, // ingen navn
          },
        ],
        error: null,
      },
      { data: scores, error: null },
      { data: holes, error: null },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-mp5',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'singles_matchplay',
        mode_config: MATCHPLAY_CONFIG,
      },
    );

    const alice = recipients.find((r) => r.email === 'a@example.com');
    expect(alice?.mode).toMatchObject({
      kind: 'singles_matchplay',
      opponentName: null,
    });
  });

  it('matchplay: match ikke avgjort (live midt i runden) — faller tilbake til nøytral copy uten mode', async () => {
    // Kun 5 hull spilte par/par → holesPlayed=5, holesRemaining=13, holesUp=0.
    // Ingen mat-em (|0| > 13 er falsk), ikke spilt 18 hull. result === null.
    const holes = Array.from({ length: 18 }, (_, i) => ({
      hole_number: i + 1,
      par_mens: 4,
      par_ladies: 4,
      par_juniors: 4,
      stroke_index: i + 1,
    }));
    const scores: { user_id: string; hole_number: number; strokes: number }[] =
      [];
    for (let h = 1; h <= 5; h++) {
      scores.push({ user_id: 'u1', hole_number: h, strokes: 4 });
      scores.push({ user_id: 'u2', hole_number: h, strokes: 4 });
    }

    const supabase = rosterClient([
      {
        data: [
          {
            user_id: 'u1',
            team_number: 1,
            course_handicap: 0,
            users: { email: 'a@example.com', name: 'Alice' },
          },
          {
            user_id: 'u2',
            team_number: 2,
            course_handicap: 0,
            users: { email: 'b@example.com', name: 'Bjørn' },
          },
        ],
        error: null,
      },
      { data: scores, error: null },
      { data: holes, error: null },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-mp6',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'singles_matchplay',
        mode_config: MATCHPLAY_CONFIG,
      },
    );

    expect(recipients).toHaveLength(2);
    for (const r of recipients) {
      // Fallback til nøytral copy — ingen mode-payload satt.
      expect(r.mode).toBeUndefined();
    }
  });

  // ────────────────────────────────────────────────────────────────
  // Solo strokeplay (epic #46) — klassisk slagspill. Hver
  // spiller får per-spiller payload med rank + totalNetStrokes +
  // totalGrossStrokes + totalPlayers. Speilet solo-stableford-pattern.
  // ────────────────────────────────────────────────────────────────

  const SOLO_STROKEPLAY_CONFIG: GameModeConfig = {
    kind: 'solo_strokeplay',
    team_size: 1,
  };

  it('solo strokeplay: regner ut rank + slag per spiller og legger på mode-info', async () => {
    // 2 spillere, 2 hull par 4, CH=0:
    //   u1 gross 4, 3 → totalNet 7, totalGross 7
    //   u2 gross 5, 4 → totalNet 9, totalGross 9
    // → u1 rank 1, u2 rank 2 (lavest vinner).
    const supabase = rosterClient([
      {
        data: [
          {
            user_id: 'u1',
            team_number: null,
            course_handicap: 0,
            users: { email: 'a@example.com', name: 'Ada' },
          },
          {
            user_id: 'u2',
            team_number: null,
            course_handicap: 0,
            users: { email: 'b@example.com', name: 'Bjørn' },
          },
        ],
        error: null,
      },
      {
        data: [
          { user_id: 'u1', hole_number: 1, strokes: 4 },
          { user_id: 'u1', hole_number: 2, strokes: 3 },
          { user_id: 'u2', hole_number: 1, strokes: 5 },
          { user_id: 'u2', hole_number: 2, strokes: 4 },
        ],
        error: null,
      },
      {
        data: [
          { hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 },
          { hole_number: 2, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 2 },
        ],
        error: null,
      },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-sp1',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'solo_strokeplay',
        mode_config: SOLO_STROKEPLAY_CONFIG,
      },
    );

    expect(recipients).toHaveLength(2);
    const ada = recipients.find((r) => r.email === 'a@example.com');
    const bjorn = recipients.find((r) => r.email === 'b@example.com');
    expect(ada?.mode).toEqual({
      kind: 'solo_strokeplay',
      rank: 1,
      totalNetStrokes: 7,
      totalGrossStrokes: 7,
      totalPlayers: 2,
    });
    expect(bjorn?.mode).toEqual({
      kind: 'solo_strokeplay',
      rank: 2,
      totalNetStrokes: 9,
      totalGrossStrokes: 9,
      totalPlayers: 2,
    });
  });

  it('solo strokeplay: dropper spillere uten email (mode-info gjelder kun rendret resultat)', async () => {
    const supabase = rosterClient([
      {
        data: [
          {
            user_id: 'u1',
            team_number: null,
            course_handicap: 0,
            users: { email: 'a@example.com', name: 'Ada' },
          },
          {
            user_id: 'u2',
            team_number: null,
            course_handicap: 0,
            users: { email: null, name: 'Bjørn uten email' }, // dropp
          },
          {
            user_id: 'u3',
            team_number: null,
            course_handicap: 0,
            users: null, // dropp
          },
        ],
        error: null,
      },
      {
        data: [
          { user_id: 'u1', hole_number: 1, strokes: 4 },
          { user_id: 'u2', hole_number: 1, strokes: 5 },
          { user_id: 'u3', hole_number: 1, strokes: 5 },
        ],
        error: null,
      },
      {
        data: [{ hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 }],
        error: null,
      },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-sp2',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'solo_strokeplay',
        mode_config: SOLO_STROKEPLAY_CONFIG,
      },
    );

    expect(recipients).toHaveLength(1);
    expect(recipients[0]!.email).toBe('a@example.com');
    // totalPlayers reflekterer FULL turnering (3), ikke kun de med mail.
    expect(recipients[0]!.mode).toMatchObject({
      kind: 'solo_strokeplay',
      rank: 1,
      totalPlayers: 3,
    });
  });

  it('solo strokeplay: brutto-totalen reflekterer faktiske slag (ikke netto)', async () => {
    // Spiller med CH=18 og 1 hull par 4 stroke_index=1:
    //   strokesForHole(18, 1) = 1 ekstra → netto = gross − 1
    //   gross 5 → netto 4
    const supabase = rosterClient([
      {
        data: [
          {
            user_id: 'u1',
            team_number: null,
            course_handicap: 18,
            users: { email: 'a@example.com', name: 'Ada' },
          },
        ],
        error: null,
      },
      {
        data: [{ user_id: 'u1', hole_number: 1, strokes: 5 }],
        error: null,
      },
      {
        data: [{ hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 }],
        error: null,
      },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-sp3',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'solo_strokeplay',
        mode_config: SOLO_STROKEPLAY_CONFIG,
      },
    );

    expect(recipients).toHaveLength(1);
    expect(recipients[0]!.mode).toEqual({
      kind: 'solo_strokeplay',
      rank: 1,
      totalNetStrokes: 4,
      totalGrossStrokes: 5,
      totalPlayers: 1,
    });
  });

  it('team-stableford: faller tilbake til partnernavn=null hvis partner mangler navn', async () => {
    // Edge-case: en spiller på laget har null `name` (pre-completion-profile).
    // Da returnerer firstName(null) = null, og mailen skal droppe partner-
    // setningen heller enn å si «Du og null satt sammen».
    const supabase = rosterClient([
      {
        data: [
          {
            user_id: 'u1',
            team_number: 1,
            course_handicap: 0,
            users: { email: 'a@example.com', name: 'Ada Olsen' },
          },
          {
            user_id: 'u2',
            team_number: 1,
            course_handicap: 0,
            users: { email: 'b@example.com', name: null }, // ingen navn
          },
        ],
        error: null,
      },
      {
        data: [
          { user_id: 'u1', hole_number: 1, strokes: 4 },
          { user_id: 'u2', hole_number: 1, strokes: 4 },
        ],
        error: null,
      },
      {
        data: [{ hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 }],
        error: null,
      },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-1',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'stableford',
        mode_config: TEAM_STABLEFORD_CONFIG,
      },
    );

    const ada = recipients.find((r) => r.email === 'a@example.com');
    expect(ada?.mode).toMatchObject({
      kind: 'stableford',
      variant: 'team',
      teamPartnerName: null,
    });
  });

  // ────────────────────────────────────────────────────────────────
  // Texas scramble (issue #44) — én ball per lag, n medlemmer (2 eller 4).
  // Hver spiller på et lag får samme teamRank/teamTotalNet, men sin egen
  // partner-liste (alle lag-medlemmer minus seg selv).
  // ────────────────────────────────────────────────────────────────

  const TEXAS_2_CONFIG: GameModeConfig = {
    kind: 'texas_scramble',
    team_size: 2,
    teams_count: 2,
    team_handicap_pct: 25,
  };

  it('texas 2-mannslag: alle får team-payload med partner-liste', async () => {
    // 2 lag × 2 spillere, 1 hull par 4, team_handicap_pct=0 (gross):
    //   Lag 1 (u1=kaptein lex-min, u2): kapteinens gross 4 → netto 4
    //   Lag 2 (u3=kaptein, u4): kapteinens gross 5 → netto 5
    //   → Lag 1 vinner (rank 1, 4 slag), Lag 2 (rank 2, 5 slag)
    const supabase = rosterClient([
      {
        data: [
          {
            user_id: 'u1',
            team_number: 1,
            course_handicap: 0,
            users: { email: 'ada@example.com', name: 'Ada Olsen' },
          },
          {
            user_id: 'u2',
            team_number: 1,
            course_handicap: 0,
            users: { email: 'bjorn@example.com', name: 'Bjørn Hansen' },
          },
          {
            user_id: 'u3',
            team_number: 2,
            course_handicap: 0,
            users: { email: 'cecilie@example.com', name: 'Cecilie Berg' },
          },
          {
            user_id: 'u4',
            team_number: 2,
            course_handicap: 0,
            users: { email: 'david@example.com', name: 'David Knutsen' },
          },
        ],
        error: null,
      },
      {
        data: [
          // Kapteinen er lex-min (u1, u3). Score lagres på kaptein.
          { user_id: 'u1', hole_number: 1, strokes: 4 },
          { user_id: 'u3', hole_number: 1, strokes: 5 },
        ],
        error: null,
      },
      {
        data: [{ hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 }],
        error: null,
      },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-1',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'texas_scramble',
        mode_config: { ...TEXAS_2_CONFIG, team_handicap_pct: 0 },
      },
    );

    expect(recipients).toHaveLength(4);

    const ada = recipients.find((r) => r.email === 'ada@example.com');
    const bjorn = recipients.find((r) => r.email === 'bjorn@example.com');
    const cecilie = recipients.find((r) => r.email === 'cecilie@example.com');

    expect(ada?.mode).toEqual({
      kind: 'texas_scramble',
      teamRank: 1,
      teamTotalNet: 4,
      teamTotalGross: 4,
      teamPartnerNames: ['Bjørn'],
      totalTeams: 2,
    });
    expect(bjorn?.mode).toEqual({
      kind: 'texas_scramble',
      teamRank: 1,
      teamTotalNet: 4,
      teamTotalGross: 4,
      teamPartnerNames: ['Ada'],
      totalTeams: 2,
    });
    expect(cecilie?.mode).toMatchObject({
      teamRank: 2,
      teamTotalNet: 5,
      teamPartnerNames: ['David'],
    });
  });

  it('texas 4-mannslag: hver spiller får 3 partnernavn', async () => {
    const supabase = rosterClient([
      {
        data: [
          {
            user_id: 'u1',
            team_number: 1,
            course_handicap: 0,
            users: { email: 'ada@example.com', name: 'Ada Olsen' },
          },
          {
            user_id: 'u2',
            team_number: 1,
            course_handicap: 0,
            users: { email: 'bjorn@example.com', name: 'Bjørn Hansen' },
          },
          {
            user_id: 'u3',
            team_number: 1,
            course_handicap: 0,
            users: { email: 'cecilie@example.com', name: 'Cecilie Berg' },
          },
          {
            user_id: 'u4',
            team_number: 1,
            course_handicap: 0,
            users: { email: 'david@example.com', name: 'David Knutsen' },
          },
        ],
        error: null,
      },
      {
        data: [{ user_id: 'u1', hole_number: 1, strokes: 4 }],
        error: null,
      },
      {
        data: [{ hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 }],
        error: null,
      },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-1',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'texas_scramble',
        mode_config: {
          kind: 'texas_scramble',
          team_size: 4,
          teams_count: 1,
          team_handicap_pct: 10,
        },
      },
    );

    expect(recipients).toHaveLength(4);

    const ada = recipients.find((r) => r.email === 'ada@example.com');
    expect(ada?.mode).toMatchObject({
      kind: 'texas_scramble',
      teamRank: 1,
      teamPartnerNames: ['Bjørn', 'Cecilie', 'David'],
    });
    const david = recipients.find((r) => r.email === 'david@example.com');
    expect(david?.mode).toMatchObject({
      teamPartnerNames: ['Ada', 'Bjørn', 'Cecilie'],
    });
  });

  it('texas: spiller uten email droppes; resten beholder mode-payload', async () => {
    const supabase = rosterClient([
      {
        data: [
          {
            user_id: 'u1',
            team_number: 1,
            course_handicap: 0,
            users: { email: 'ada@example.com', name: 'Ada Olsen' },
          },
          {
            user_id: 'u2',
            team_number: 1,
            course_handicap: 0,
            users: { email: null, name: 'Bjørn Hansen' },
          },
        ],
        error: null,
      },
      {
        data: [{ user_id: 'u1', hole_number: 1, strokes: 4 }],
        error: null,
      },
      {
        data: [{ hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 }],
        error: null,
      },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-1',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'texas_scramble',
        mode_config: { ...TEXAS_2_CONFIG, team_handicap_pct: 0 },
      },
    );

    expect(recipients).toHaveLength(1);
    const ada = recipients[0];
    expect(ada.email).toBe('ada@example.com');
    expect(ada.mode).toMatchObject({
      kind: 'texas_scramble',
      teamPartnerNames: ['Bjørn'],
    });
  });

  it('texas (#2067): kapteinen slettet kontoen midt i runden — lagets hull og plassering står', async () => {
    // 2 lag × 2 spillere, 2 hull par 4, gross. Lag 1: kaptein u1 er TRUKKET
    // (kontosletting, 0174) og førte hull 1 (4), makker u2 førte hull 2 (4) på
    // sin rad. Lag 2: kaptein u3 5 + 5. Lagets hull følger laget → lag 1 = 8
    // og vinner. Den trukne får nøytral mail, og makkerens partnerliste tar ikke med den trukne.
    const supabase = rosterClient([
      {
        data: [
          { user_id: 'u1', team_number: 1, course_handicap: 0, withdrawn_at: '2026-09-17T10:00:00Z', users: { email: 'slettet@example.com', name: 'Slettet bruker' } },
          { user_id: 'u2', team_number: 1, course_handicap: 0, withdrawn_at: null, users: { email: 'bjorn@example.com', name: 'Bjørn Hansen' } },
          { user_id: 'u3', team_number: 2, course_handicap: 0, withdrawn_at: null, users: { email: 'cecilie@example.com', name: 'Cecilie Berg' } },
          { user_id: 'u4', team_number: 2, course_handicap: 0, withdrawn_at: null, users: { email: 'david@example.com', name: 'David Knutsen' } },
        ],
        error: null,
      },
      {
        data: [
          { user_id: 'u1', hole_number: 1, strokes: 4 },
          { user_id: 'u2', hole_number: 2, strokes: 4 },
          { user_id: 'u3', hole_number: 1, strokes: 5 },
          { user_id: 'u3', hole_number: 2, strokes: 5 },
        ],
        error: null,
      },
      {
        data: [
          { hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 },
          { hole_number: 2, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 2 },
        ],
        error: null,
      },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-1',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'texas_scramble',
        mode_config: { ...TEXAS_2_CONFIG, team_handicap_pct: 0 },
      },
    );

    expect(recipients.find((r) => r.userId === 'u2')?.mode).toEqual({
      kind: 'texas_scramble',
      teamRank: 1,
      teamTotalNet: 8,
      teamTotalGross: 8,
      teamPartnerNames: [],
      totalTeams: 2,
    });
    expect(recipients.find((r) => r.userId === 'u3')?.mode).toMatchObject({
      teamRank: 2,
      teamTotalNet: 10,
    });
    expect(recipients.find((r) => r.userId === 'u1')?.mode).toBeUndefined();
  });

  // #2057: en spiller som har trukket seg (withdrawn_at satt) skal ikke
  // rangeres i mailen, ikke telle i totalen og ikke dra laget ned — samme
  // regel som resultatsiden (buildUniformContext). Den trukne får fortsatt
  // mail, men med nøytral copy (mode: undefined).
  const WD_HOLES = [
    { hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 },
    { hole_number: 2, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 2 },
  ];

  it('stableford (#2057): trukket spiller rangeres ikke og teller ikke i totalPlayers', async () => {
    // u3 har trukket seg men har best poengsum (gross 3, 3 → 6 poeng).
    const supabase = rosterClient([
      {
        data: [
          { user_id: 'u1', team_number: null, course_handicap: 0, withdrawn_at: null, users: { email: 'a@example.com', name: 'Ada' } },
          { user_id: 'u2', team_number: null, course_handicap: 0, withdrawn_at: null, users: { email: 'b@example.com', name: 'Bjørn' } },
          { user_id: 'u3', team_number: null, course_handicap: 0, withdrawn_at: '2026-09-17T10:00:00Z', users: { email: 'c@example.com', name: 'Cecilie' } },
        ],
        error: null,
      },
      {
        data: [
          { user_id: 'u1', hole_number: 1, strokes: 4 },
          { user_id: 'u1', hole_number: 2, strokes: 3 },
          { user_id: 'u2', hole_number: 1, strokes: 5 },
          { user_id: 'u2', hole_number: 2, strokes: 4 },
          { user_id: 'u3', hole_number: 1, strokes: 3 },
          { user_id: 'u3', hole_number: 2, strokes: 3 },
        ],
        error: null,
      },
      { data: WD_HOLES, error: null },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-1',
      { course_id: 'c1', ...FULL_ROUND, game_mode: 'stableford', mode_config: STABLEFORD_CONFIG },
    );

    expect(recipients).toHaveLength(3);
    expect(recipients.find((r) => r.userId === 'u1')?.mode).toEqual({
      kind: 'stableford',
      variant: 'solo',
      rank: 1,
      totalPoints: 5,
      totalPlayers: 2,
    });
    expect(recipients.find((r) => r.userId === 'u2')?.mode).toEqual({
      kind: 'stableford',
      variant: 'solo',
      rank: 2,
      totalPoints: 3,
      totalPlayers: 2,
    });
    const withdrawn = recipients.find((r) => r.userId === 'u3');
    expect(withdrawn?.email).toBe('c@example.com');
    expect(withdrawn?.mode).toBeUndefined();
  });

  it('team-stableford (#2057): trukket spillers slag teller ikke i lagsummen', async () => {
    // 1 hull par 4, CH=0. Lag 1: u1 gross 5 (1 poeng) + u2 TRUKKET gross 3
    // (ville gitt 3). Lag 2: u3 og u4 gross 4 (2 poeng). Uten u2 → lag 1 = 1,
    // lag 2 = 2 → lag 2 vinner.
    const supabase = rosterClient([
      {
        data: [
          { user_id: 'u1', team_number: 1, course_handicap: 0, withdrawn_at: null, users: { email: 'ada@example.com', name: 'Ada Olsen' } },
          { user_id: 'u2', team_number: 1, course_handicap: 0, withdrawn_at: '2026-09-17T10:00:00Z', users: { email: 'bjorn@example.com', name: 'Bjørn Hansen' } },
          { user_id: 'u3', team_number: 2, course_handicap: 0, withdrawn_at: null, users: { email: 'cecilie@example.com', name: 'Cecilie Berg' } },
          { user_id: 'u4', team_number: 2, course_handicap: 0, withdrawn_at: null, users: { email: 'david@example.com', name: 'David Knutsen' } },
        ],
        error: null,
      },
      {
        data: [
          { user_id: 'u1', hole_number: 1, strokes: 5 },
          { user_id: 'u2', hole_number: 1, strokes: 3 },
          { user_id: 'u3', hole_number: 1, strokes: 4 },
          { user_id: 'u4', hole_number: 1, strokes: 4 },
        ],
        error: null,
      },
      { data: [WD_HOLES[0]], error: null },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-1',
      { course_id: 'c1', ...FULL_ROUND, game_mode: 'stableford', mode_config: TEAM_STABLEFORD_CONFIG },
    );

    expect(recipients).toHaveLength(4);
    expect(recipients.find((r) => r.userId === 'u1')?.mode).toEqual({
      kind: 'stableford',
      variant: 'team',
      teamRank: 2,
      teamTotalPoints: 1,
      teamPartnerName: null,
      totalTeams: 2,
    });
    expect(recipients.find((r) => r.userId === 'u3')?.mode).toEqual({
      kind: 'stableford',
      variant: 'team',
      teamRank: 1,
      teamTotalPoints: 2,
      teamPartnerName: 'David',
      totalTeams: 2,
    });
    expect(recipients.find((r) => r.userId === 'u2')?.mode).toBeUndefined();
  });

  it('solo strokeplay (#2057): trukket spiller rangeres ikke og teller ikke i totalPlayers', async () => {
    // u3 har trukket seg men har lavest netto (gross 3, 3 → 6).
    const supabase = rosterClient([
      {
        data: [
          { user_id: 'u1', team_number: null, course_handicap: 0, withdrawn_at: null, users: { email: 'a@example.com', name: 'Ada' } },
          { user_id: 'u2', team_number: null, course_handicap: 0, withdrawn_at: null, users: { email: 'b@example.com', name: 'Bjørn' } },
          { user_id: 'u3', team_number: null, course_handicap: 0, withdrawn_at: '2026-09-17T10:00:00Z', users: { email: 'c@example.com', name: 'Cecilie' } },
        ],
        error: null,
      },
      {
        data: [
          { user_id: 'u1', hole_number: 1, strokes: 4 },
          { user_id: 'u1', hole_number: 2, strokes: 3 },
          { user_id: 'u2', hole_number: 1, strokes: 5 },
          { user_id: 'u2', hole_number: 2, strokes: 4 },
          { user_id: 'u3', hole_number: 1, strokes: 3 },
          { user_id: 'u3', hole_number: 2, strokes: 3 },
        ],
        error: null,
      },
      { data: WD_HOLES, error: null },
    ]);

    const recipients = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase as any,
      'game-sp1',
      { course_id: 'c1', ...FULL_ROUND, game_mode: 'solo_strokeplay', mode_config: SOLO_STROKEPLAY_CONFIG },
    );

    expect(recipients).toHaveLength(3);
    expect(recipients.find((r) => r.userId === 'u1')?.mode).toEqual({
      kind: 'solo_strokeplay',
      rank: 1,
      totalNetStrokes: 7,
      totalGrossStrokes: 7,
      totalPlayers: 2,
    });
    expect(recipients.find((r) => r.userId === 'u2')?.mode).toEqual({
      kind: 'solo_strokeplay',
      rank: 2,
      totalNetStrokes: 9,
      totalGrossStrokes: 9,
      totalPlayers: 2,
    });
    expect(recipients.find((r) => r.userId === 'u3')?.mode).toBeUndefined();
  });

  // #2712 (owner 31.10): a league flight has no placement and no win, so the
  // «Resultatet er klart» mail takes the neutral line, never
  // «1. plass av 1 … Gratulerer med seieren!».
  it.each([
    { game_mode: 'stableford' as const, mode_config: STABLEFORD_CONFIG },
    { game_mode: 'solo_strokeplay' as const, mode_config: { kind: 'solo_strokeplay', team_size: 1 } },
  ])('ligaflight alene ($game_mode): ingen plassering i mailen', async ({ game_mode, mode_config }) => {
    const fixture = () => [
      {
        data: [{ user_id: 'u1', team_number: null, course_handicap: 0, users: { email: 'a@example.com', name: 'Ada' } }],
        error: null,
      },
      { data: [{ user_id: 'u1', hole_number: 1, strokes: 4 }, { user_id: 'u1', hole_number: 2, strokes: 4 }], error: null },
      {
        data: [
          { hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 },
          { hole_number: 2, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 2 },
        ],
        error: null,
      },
    ];
    const league = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      rosterClient(fixture()) as any,
      'game-1',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { course_id: 'c1', ...FULL_ROUND, game_mode, mode_config: mode_config as any, league_round_id: 'runde-1' },
    );
    expect(league).toHaveLength(1);
    expect(league[0].mode).toBeUndefined();

    // The same round outside a league keeps its placement.
    const plain = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      rosterClient(fixture()) as any,
      'game-1',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { course_id: 'c1', ...FULL_ROUND, game_mode, mode_config: mode_config as any, league_round_id: null },
    );
    expect(plain[0].mode).toMatchObject({ rank: 1, totalPlayers: 1 });
  });

  // #2850 (owner 12.11): a league flight of several has no placement either.
  it.each<{ game_mode: 'stableford' | 'solo_strokeplay'; mode_config: GameModeConfig }>([
    { game_mode: 'stableford' as const, mode_config: STABLEFORD_CONFIG },
    { game_mode: 'solo_strokeplay' as const, mode_config: { kind: 'solo_strokeplay', team_size: 1 } },
  ])('ligaflight på to ($game_mode): ingen plassering i mailen', async ({ game_mode, mode_config }) => {
    const fixture = () => [
      {
        data: [
          { user_id: 'u1', team_number: null, course_handicap: 0, users: { email: 'a@example.com', name: 'Ada' } },
          { user_id: 'u2', team_number: null, course_handicap: 0, users: { email: 'b@example.com', name: 'Bo' } },
        ],
        error: null,
      },
      {
        data: [
          { user_id: 'u1', hole_number: 1, strokes: 4 },
          { user_id: 'u1', hole_number: 2, strokes: 4 },
          { user_id: 'u2', hole_number: 1, strokes: 6 },
          { user_id: 'u2', hole_number: 2, strokes: 6 },
        ],
        error: null,
      },
      {
        data: [
          { hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 },
          { hole_number: 2, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 2 },
        ],
        error: null,
      },
    ];
    const league = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      rosterClient(fixture()) as any,
      'game-1',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { course_id: 'c1', ...FULL_ROUND, game_mode, mode_config: mode_config as any, league_round_id: 'runde-1' },
    );
    expect(league).toHaveLength(2);
    expect(league.map((r) => r.mode)).toEqual([undefined, undefined]);

    // #3174: nobody wins a cup group's scorecard either.
    const card = await buildGameFinishedRecipients(
      // The double answers only the reads this function makes.
      rosterClient(fixture()) as never,
      'game-1',
      { course_id: 'c1', ...FULL_ROUND, game_mode, mode_config, is_round_card: true },
    );
    expect(card.map((r) => r.mode)).toEqual([undefined, undefined]);

    // Its cup is deleted: the flag is cleared, the team-ball holes stay.
    const orphan = await buildGameFinishedRecipients(
      // The double answers only the reads this function makes.
      rosterClient(fixture()) as never,
      'game-1',
      {
        course_id: 'c1',
        ...FULL_ROUND,
        game_mode: 'solo_strokeplay',
        mode_config: { kind: 'solo_strokeplay', team_size: 1, team_ball: [{ from: 1, to: 6, format: 'foursomes_matchplay' }] },
        is_round_card: false,
      },
    );
    expect(orphan.map((r) => r.mode)).toEqual([undefined, undefined]);

    // Two outside a league keep their placement.
    const plain = await buildGameFinishedRecipients(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      rosterClient(fixture()) as any,
      'game-1',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { course_id: 'c1', ...FULL_ROUND, game_mode, mode_config: mode_config as any, league_round_id: null },
    );
    expect(plain.map((r) => (r.mode as { rank: number }).rank)).toEqual([1, 2]);
  });
});
