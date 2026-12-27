import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildSupabaseMock } from '@/tests/serverActionMocks';
import type { BragRound } from './notifyAchievementUnlocks';

/**
 * Type A (#2894): the notice to everyone. The rules (which shots, who is told)
 * have their own suite in `friendAchievements.test.ts`; here the point is the
 * sender: what it reads, who it leaves out, that it fails closed, that it never
 * throws and that at most 10 `notify` calls run at once.
 */

let round: BragRound | null;
vi.mock('@/lib/games/notifyAchievementUnlocks', () => ({
  readBragRound: async () => round,
}));

let league: { leagueId: string; memberIds: string[] } | null;
const readLeagueMock = vi.fn(async () => league);
vi.mock('@/lib/games/notifyFriendsOfAchievements', () => ({
  readLeague: () => readLeagueMock(),
}));

let admin: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => admin }));

const readFriendIdsMock = vi.fn<(userId: string) => Promise<string[]>>();
vi.mock('@/lib/friends/getFriendIds', () => ({
  readFriendIds: (userId: string) => readFriendIdsMock(userId),
}));

const blockedMock = vi.fn<(userId: string) => Promise<Set<string>>>();
vi.mock('@/lib/moderation/blockedPairs', () => ({
  getBlockedPairIds: (userId: string) => blockedMock(userId),
}));

const optOutsMock = vi.fn<() => Promise<Set<string>>>();
vi.mock('@/lib/stats/rareShotOptOuts', () => ({
  getRareShotOptOuts: () => optOutsMock(),
}));

const notifyMock = vi.fn<(opts: unknown) => Promise<{ shouldAlsoSendMail: boolean }>>();
vi.mock('@/lib/notifications/notify', () => ({
  notify: (opts: unknown) => notifyMock(opts),
}));

import { notifyEveryoneOfRareShots, RARE_SHOT_NOTIFY_CONCURRENCY } from './notifyEveryoneOfRareShots';

const GAME = '11111111-1111-1111-1111-111111111111';
const OLA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const KARI = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const PER = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const LIV = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const NILS = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
const SARA = 'ffffffff-ffff-ffff-ffff-ffffffffffff';

const hole = (holeNumber: number, strokes: number | null, par: number) => ({ holeNumber, strokes, par });

/** Ola aces 7 (par 3) and eagles 4; Kari plays to par. Both on the roster. */
function aceRound(mode: BragRound['game']['game_mode'] = 'stableford'): BragRound {
  return {
    game: {
      name: 'Lørdagsrunden',
      course_id: 'course-1',
      game_mode: mode,
      league_round_id: null,
      source_game_id: null,
    },
    rosterIds: [OLA, KARI],
    players: [
      { userId: OLA, holes: [hole(4, 2, 4), hole(7, 1, 3)] },
      { userId: KARI, holes: [hole(4, 4, 4), hole(7, 3, 3)] },
    ],
  };
}

const scorer = (id: string, name: string, extra: Partial<{ is_guest: boolean; deleted_at: string | null }> = {}) => ({
  id,
  name,
  nickname: null,
  is_guest: false,
  deleted_at: null,
  ...extra,
});

/** The course, the scorers and then the paged list of everyone. */
function adminWith(opts: {
  scorers?: unknown[];
  everyone?: string[];
  scorersError?: unknown;
  everyoneError?: unknown;
}) {
  return buildSupabaseMock([], {}, {
    byTable: {
      courses: [{ data: { name: 'Bogstad' }, error: null }],
      users: [
        { data: opts.scorersError ? null : (opts.scorers ?? [scorer(OLA, 'Ola Nordmann')]), error: opts.scorersError ?? null },
        {
          data: opts.everyoneError ? null : (opts.everyone ?? [OLA, KARI, PER, LIV, NILS, SARA]).map((id) => ({ id })),
          error: opts.everyoneError ?? null,
        },
      ],
    },
  });
}

const sentTo = () => notifyMock.mock.calls.map(([opts]) => (opts as { userId: string }).userId);

beforeEach(() => {
  notifyMock.mockReset().mockResolvedValue({ shouldAlsoSendMail: false });
  readFriendIdsMock.mockReset().mockResolvedValue([]);
  blockedMock.mockReset().mockResolvedValue(new Set());
  optOutsMock.mockReset().mockResolvedValue(new Set());
  readLeagueMock.mockClear();
  league = null;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('notifyEveryoneOfRareShots', () => {
  it('tells everyone else once, with the public name and only the hole-in-one', async () => {
    round = aceRound();
    admin = adminWith({});

    expect(await notifyEveryoneOfRareShots(GAME)).toBe(4);
    expect(sentTo()).toEqual([PER, LIV, NILS, SARA]);
    expect(notifyMock).toHaveBeenCalledWith({
      userId: PER,
      kind: 'rare_shot_shared',
      payload: {
        game_id: GAME,
        player_id: OLA,
        player_name: 'Ola N.',
        course_name: 'Bogstad',
        moments: [{ kind: 'hole_in_one', hole_number: 7 }],
      },
    });
  });

  it('a friend and a league player get friend_achievement instead, not this', async () => {
    round = { ...aceRound(), game: { ...aceRound().game, league_round_id: 'round-1' } };
    league = { leagueId: 'league-1', memberIds: [OLA, LIV] };
    admin = adminWith({});
    readFriendIdsMock.mockResolvedValue([PER]);

    expect(await notifyEveryoneOfRareShots(GAME)).toBe(2);
    expect(sentTo()).toEqual([NILS, SARA]);
  });

  it('nobody with a block with the player (#3019)', async () => {
    round = aceRound();
    admin = adminWith({});
    blockedMock.mockResolvedValue(new Set([NILS]));

    await notifyEveryoneOfRareShots(GAME);
    expect(blockedMock).toHaveBeenCalledWith(OLA);
    expect(sentTo()).toEqual([PER, LIV, SARA]);
  });

  it('an eagle alone, or a scramble ace, tells nobody and reads nothing more', async () => {
    round = { ...aceRound(), players: [{ userId: OLA, holes: [hole(4, 2, 4)] }] };
    admin = adminWith({});
    expect(await notifyEveryoneOfRareShots(GAME)).toBe(0);

    round = aceRound('texas_scramble');
    expect(await notifyEveryoneOfRareShots(GAME)).toBe(0);

    round = { ...aceRound(), game: { ...aceRound().game, source_game_id: 'host-game' } };
    expect(await notifyEveryoneOfRareShots(GAME)).toBe(0);

    expect(optOutsMock).not.toHaveBeenCalled();
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('a player who turned off «Del sjeldne slag med alle» is not told about', async () => {
    round = aceRound();
    admin = adminWith({});
    optOutsMock.mockResolvedValue(new Set([OLA]));

    expect(await notifyEveryoneOfRareShots(GAME)).toBe(0);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('a guest or a deleted player is not told about', async () => {
    round = aceRound();
    admin = adminWith({ scorers: [scorer(OLA, 'Ola Nordmann', { is_guest: true })] });
    expect(await notifyEveryoneOfRareShots(GAME)).toBe(0);

    admin = adminWith({ scorers: [scorer(OLA, 'Slettet bruker', { deleted_at: '2026-11-01T00:00:00Z' })] });
    expect(await notifyEveryoneOfRareShots(GAME)).toBe(0);

    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('fails closed: a failed read of the opt-outs, the players, the users or the league sends nothing', async () => {
    round = aceRound();
    admin = adminWith({});
    optOutsMock.mockRejectedValueOnce(new Error('boom'));
    expect(await notifyEveryoneOfRareShots(GAME)).toBe(0);

    admin = adminWith({ scorersError: { message: 'boom' } });
    expect(await notifyEveryoneOfRareShots(GAME)).toBe(0);

    admin = adminWith({ everyoneError: { message: 'boom' } });
    expect(await notifyEveryoneOfRareShots(GAME)).toBe(0);

    admin = adminWith({});
    readLeagueMock.mockRejectedValueOnce(new Error('boom'));
    expect(await notifyEveryoneOfRareShots(GAME)).toBe(0);

    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('a failed read of one player\'s friends or blocks costs only that player\'s notices', async () => {
    round = {
      ...aceRound(),
      players: [
        { userId: OLA, holes: [hole(7, 1, 3)] },
        { userId: KARI, holes: [hole(9, 2, 5)] },
      ],
    };
    admin = adminWith({ scorers: [scorer(OLA, 'Ola Nordmann'), scorer(KARI, 'Kari Holm')] });
    blockedMock.mockImplementation(async (id) => {
      if (id === OLA) throw new Error('boom');
      return new Set();
    });

    expect(await notifyEveryoneOfRareShots(GAME)).toBe(4);
    expect(notifyMock.mock.calls.every(([o]) => (o as { payload: { player_id: string } }).payload.player_id === KARI)).toBe(true);
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ player_name: 'Kari H.', moments: [{ kind: 'albatross', hole_number: 9 }] }),
      }),
    );
  });

  it('a failed notice does not stop the others, and the sender never throws', async () => {
    round = aceRound();
    admin = adminWith({});
    notifyMock.mockImplementation(async (opts) => {
      if ((opts as { userId: string }).userId === LIV) throw new Error('boom');
      return { shouldAlsoSendMail: false };
    });

    expect(await notifyEveryoneOfRareShots(GAME)).toBe(3);
    expect(sentTo()).toEqual([PER, LIV, NILS, SARA]);
  });

  it(`runs at most ${RARE_SHOT_NOTIFY_CONCURRENCY} notify calls at once`, async () => {
    const many = Array.from({ length: 35 }, (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`);
    round = aceRound();
    admin = adminWith({ everyone: many });
    let running = 0;
    let peak = 0;
    notifyMock.mockImplementation(async () => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running -= 1;
      return { shouldAlsoSendMail: false };
    });

    expect(await notifyEveryoneOfRareShots(GAME)).toBe(35);
    expect(peak).toBe(RARE_SHOT_NOTIFY_CONCURRENCY);
  });
});
