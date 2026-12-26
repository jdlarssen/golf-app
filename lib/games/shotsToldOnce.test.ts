import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Type A: a shot is told once, also when the round is reopened and finished
 * again. The three senders run for real, one finish after the other, against a
 * small store that keeps the notices they send. Which shots count, and who is
 * told, have their own suites.
 */

type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
let failNoticeReads: boolean;

/** Postgres' `@>` for the shapes a payload holds. */
function holds(value: unknown, part: unknown): boolean {
  if (Array.isArray(part)) return Array.isArray(value) && part.every((p) => value.some((v) => holds(v, p)));
  if (part && typeof part === 'object') {
    if (!value || typeof value !== 'object') return false;
    return Object.entries(part).every(([k, p]) => holds((value as Row)[k], p));
  }
  return value === part;
}

const cell = (row: Row, column: string) =>
  column.startsWith('payload->>') ? (row.payload as Row)[column.slice('payload->>'.length)] : (row[column] ?? null);

function query(table: string) {
  let rows = [...(tables[table] ?? [])];
  const done = () =>
    table === 'notifications' && failNoticeReads
      ? { data: null, error: { message: 'notices down' } }
      : { data: rows, error: null };
  const keep = (test: (row: Row) => boolean) => {
    rows = rows.filter(test);
    return chain;
  };
  const chain = {
    select: () => chain,
    order: () => chain,
    returns: () => chain,
    eq: (column: string, value: unknown) => keep((r) => cell(r, column) === value),
    is: (column: string, value: unknown) => keep((r) => cell(r, column) === value),
    in: (column: string, values: unknown[]) => keep((r) => values.includes(cell(r, column))),
    contains: (column: string, value: unknown) => keep((r) => holds(r[column], value)),
    range: (from: number, to: number) => {
      rows = rows.slice(from, to + 1);
      return chain;
    },
    limit: (n: number) => {
      rows = rows.slice(0, n);
      return chain;
    },
    single: async () => ({ data: rows[0] ?? null, error: null }),
    maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(done()).then(resolve),
  };
  return chain;
}

vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => ({ from: query }) }));
vi.mock('@/lib/notifications/notify', async () => {
  const { parseNotificationPayload } = await import('@/lib/notifications/types');
  return {
    notify: async (n: { userId: string; kind: 'friend_achievement'; payload: Row }) => {
      // The stored payload is what the schema lets through.
      parseNotificationPayload(n.kind, n.payload);
      tables.notifications.push({ id: tables.notifications.length, user_id: n.userId, kind: n.kind, payload: n.payload });
      return { shouldAlsoSendMail: false, inserted: true };
    },
  };
});
let friends: string[];
vi.mock('@/lib/friends/getFriendIds', () => ({ readFriendIds: async () => friends }));
vi.mock('@/lib/moderation/blockedPairs', () => ({ getBlockedPairIds: async () => new Set() }));
vi.mock('@/lib/stats/rareShotOptOuts', () => ({ getRareShotOptOuts: async () => new Set() }));

import { notifyAchievementUnlocks } from './notifyAchievementUnlocks';
import { notifyEveryoneOfRareShots } from './notifyEveryoneOfRareShots';
import { notifyFriendsOfAchievements } from './notifyFriendsOfAchievements';

const GAME = '11111111-1111-1111-1111-111111111111';
const OTHER_GAME = '22222222-2222-2222-2222-222222222222';
const OLA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const KARI = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const NILS = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const LIV = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const PER = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';

const user = (id: string, name: string) => ({ id, name, nickname: null, is_guest: false, deleted_at: null });

/** Ola's strokes per hole; every hole is a par 5, and a hole left out is a par. */
function setStrokes(strokes: Record<number, number>) {
  tables.scores = Array.from({ length: 9 }, (_, i) => ({
    id: i,
    game_id: GAME,
    user_id: OLA,
    hole_number: i + 1,
    strokes: strokes[i + 1] ?? 5,
  }));
}

/** Runs the three senders as the finish does, and gives back what was sent. */
async function finish() {
  const before = tables.notifications.length;
  await notifyAchievementUnlocks(GAME);
  await notifyFriendsOfAchievements(GAME);
  await notifyEveryoneOfRareShots(GAME);
  return tables.notifications.slice(before).map((n) => ({
    to: n.user_id,
    kind: n.kind,
    moments: ((n.payload as Row).moments as Row[]).map((m) => [m.kind, m.hole_number ?? m.count]),
  }));
}

beforeEach(() => {
  failNoticeReads = false;
  friends = [KARI];
  tables = {
    games: [
      {
        id: GAME,
        name: 'Lørdagsrunden',
        course_id: 'course-1',
        game_mode: 'stableford',
        mode_config: null,
        league_round_id: null,
        source_game_id: null,
      },
    ],
    game_players: [{ game_id: GAME, user_id: OLA, tee_gender: 'mens', withdrawn_at: null }],
    course_holes: Array.from({ length: 9 }, (_, i) => ({
      course_id: 'course-1',
      hole_number: i + 1,
      par_mens: 5,
      par_ladies: 5,
      par_juniors: 5,
      stroke_index: i + 1,
    })),
    courses: [{ id: 'course-1', name: 'Bogstad' }],
    users: [user(OLA, 'Ola Nordmann'), user(KARI, 'Kari Hansen'), user(NILS, 'Nils Berg')],
    notifications: [],
  };
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('a shot is told once', () => {
  it('Ola has an eagle: one notice to Ola and one to Kari, and none when the round is finished again', async () => {
    setStrokes({ 4: 3 });
    expect(await finish()).toEqual([
      { to: OLA, kind: 'achievement_unlocked', moments: [['eagle', 1]] },
      { to: KARI, kind: 'friend_achievement', moments: [['eagle', 4]] },
    ]);

    expect(await finish()).toEqual([]);
  });

  it('a hole-in-one is told to everyone else once', async () => {
    setStrokes({ 4: 1 });
    expect((await finish()).map((n) => [n.to, n.kind])).toEqual([
      [OLA, 'achievement_unlocked'],
      [KARI, 'friend_achievement'],
      [NILS, 'rare_shot_shared'],
    ]);

    expect(await finish()).toEqual([]);
  });

  it('a new eagle on hole 7 after the correction is told alone', async () => {
    setStrokes({ 4: 3 });
    await finish();
    setStrokes({ 4: 3, 7: 3 });

    expect(await finish()).toEqual([
      { to: OLA, kind: 'achievement_unlocked', moments: [['eagle', 1]] },
      { to: KARI, kind: 'friend_achievement', moments: [['eagle', 7]] },
    ]);
    // Both are told now.
    expect(await finish()).toEqual([]);
  });

  it('the eagle was on hole 7, not on hole 4: the one on 7 is told', async () => {
    setStrokes({ 4: 3 });
    await finish();
    setStrokes({ 7: 3 });

    expect(await finish()).toEqual([
      { to: OLA, kind: 'achievement_unlocked', moments: [['eagle', 1]] },
      { to: KARI, kind: 'friend_achievement', moments: [['eagle', 7]] },
    ]);
  });

  it('an eagle corrected to a hole-in-one is a new shot, for everyone', async () => {
    setStrokes({ 4: 3 });
    await finish();
    setStrokes({ 4: 1 });

    expect(await finish()).toEqual([
      { to: OLA, kind: 'achievement_unlocked', moments: [['hole_in_one', 1]] },
      { to: KARI, kind: 'friend_achievement', moments: [['hole_in_one', 4]] },
      { to: NILS, kind: 'rare_shot_shared', moments: [['hole_in_one', 4]] },
    ]);
  });

  it('three birdies in a row are told once, and a new run of three is told', async () => {
    setStrokes({ 1: 4, 2: 4, 3: 4 });
    expect(await finish()).toEqual([{ to: OLA, kind: 'achievement_unlocked', moments: [['turkey', 1]] }]);
    expect(await finish()).toEqual([]);

    setStrokes({ 1: 4, 2: 4, 3: 4, 6: 4, 7: 4, 8: 4 });
    expect(await finish()).toEqual([{ to: OLA, kind: 'achievement_unlocked', moments: [['turkey', 1]] }]);
  });

  it('a run of three that moves one hole is the same run', async () => {
    setStrokes({ 4: 4, 5: 4, 6: 4 });
    expect(await finish()).toHaveLength(1);
    setStrokes({ 3: 4, 4: 4, 5: 4 });
    expect(await finish()).toEqual([]);
  });

  it('someone who joined after the first finish does not hear about the old shot', async () => {
    setStrokes({ 4: 1 });
    await finish();
    friends = [KARI, LIV];
    tables.users.push(user(LIV, 'Liv Dahl'));

    expect(await finish()).toEqual([]);
  });

  it('Nils got the hole-in-one as one of everyone, then became a friend: he does not hear it again', async () => {
    friends = [];
    setStrokes({ 4: 1 });
    expect((await finish()).map((n) => [n.to, n.kind])).toEqual([
      [OLA, 'achievement_unlocked'],
      [KARI, 'rare_shot_shared'],
      [NILS, 'rare_shot_shared'],
    ]);
    friends = [NILS];

    expect(await finish()).toEqual([]);
  });

  it('Per turns out to have the same eagle on the same hole: that one is told too', async () => {
    tables.game_players.push({ game_id: GAME, user_id: PER, tee_gender: 'mens', withdrawn_at: null });
    setStrokes({ 4: 3 });
    await finish();
    tables.scores.push({ id: 100, game_id: GAME, user_id: PER, hole_number: 4, strokes: 3 });

    const sent = await finish();
    expect(sent.map((n) => [n.to, n.kind])).toEqual([
      [PER, 'achievement_unlocked'],
      [KARI, 'friend_achievement'],
    ]);
    expect((tables.notifications.at(-1)!.payload as Row).player_id).toBe(PER);
  });

  it('the same shot in another round is a shot of its own', async () => {
    setStrokes({ 4: 1 });
    await finish();
    for (const n of tables.notifications) n.payload = { ...(n.payload as Row), game_id: OTHER_GAME };

    expect((await finish()).map((n) => n.to)).toEqual([OLA, KARI, NILS]);
  });

  it('an old notice to the player says how many, not which holes: that many are told', async () => {
    setStrokes({ 4: 3 });
    tables.notifications.push({
      id: 0,
      user_id: OLA,
      kind: 'achievement_unlocked',
      payload: { game_id: GAME, game_name: 'Lørdagsrunden', moments: [{ kind: 'eagle', count: 1 }] },
    });
    expect((await finish()).map((n) => n.kind)).toEqual(['friend_achievement']);

    setStrokes({ 4: 3, 7: 3 });
    expect((await finish())[0]).toEqual({ to: OLA, kind: 'achievement_unlocked', moments: [['eagle', 1]] });
  });

  it('nothing is sent when the earlier notices cannot be read', async () => {
    setStrokes({ 4: 1 });
    failNoticeReads = true;

    expect(await finish()).toEqual([]);
  });
});
