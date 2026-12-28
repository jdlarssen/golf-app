// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeKnockoutDb } from './testing/fakeKnockoutDb';
import { gameIdOf, playersOf, seedKnockout } from './testing/playedKnockout';

// A ball where nobody has an account (#3199). Round 2 follows from the results,
// so it can happen there. Nobody enters a score, and the organiser decides the
// matches: the real start, the real decisions and the real finish, in order.

const db = createFakeKnockoutDb();
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db.client }));
vi.mock('@/lib/games/expireGameCache', () => ({ expireGameCache: vi.fn() }));
vi.mock('@/lib/i18n/revalidateLocalePath', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/games/roundBundle', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/games/roundBundle')>()),
  openRoundOf: async () => null,
}));
// The notices and the report have their own tests. The places are stored as they are there.
vi.mock('@/lib/games/runFinishPipeline', () => ({
  runFinishPipeline: async (_: unknown, { game }: { game: { id: string } }) => {
    expect(await storeMiniCupResult(game.id)).toBe(true);
  },
}));

import { endGameCore } from '@/lib/games/endGameCore';
import { startScheduledGameCore } from '@/lib/games/startScheduledGameCore';
import { storeMiniCupResult } from '@/lib/games/storeMiniCupResult';
import { awardMatch } from './awardMatch';
import { readKnockout } from './readKnockout';

const GUESTS = ['a2', 'b2', 'a4', 'b4'];
const FINAL_BALL = ['a1', 'b1', 'a3', 'b3'];

const TEE = { slope_mens: 113, course_rating_mens: 72, par_total_mens: 72 };

beforeEach(() => {
  db.reset();
  db.rpcs.incomplete_profile_ids = () => ({ data: [] });
});

describe('a ball in round 2 with only guests', () => {
  it.each([8, 16] as const)('%i players: starts, is decided without a stroke, ends, and the knockout is finished', async (size) => {
    const round1 = playersOf(size);
    // Ball by ball, the winners of round 1 first. The last ball has only guests.
    const seats = size === 8 ? [FINAL_BALL, GUESTS] : [0, 2, 1, 3].map((seat) => round1.map((ball) => ball[seat]));
    const last = seats.length;
    const guests = seats[last - 1];
    seedKnockout(db, {
      size,
      balls: [
        ...round1.map((players, i) => ({ round: 1 as const, ball: i + 1, players })),
        ...seats.map((players, i) => ({
          round: 2 as const, ball: i + 1, players,
          strokes: Object.fromEntries(players.map((id, n) => [id, n + 3])),
          status: i + 1 === last ? ('scheduled' as const) : ('finished' as const),
        })),
      ],
    });
    for (const user of db.rows('users')) Object.assign(user, { is_guest: guests.includes(user.id as string), hcp_index: 12 });
    // What the start reads, and the seeded balls do not have.
    for (const game of db.rows('games')) Object.assign(game, { name: String(game.id), tee_box_id: 'tee', tee_boxes: TEE });
    for (const row of db.rows('game_players')) Object.assign(row, { approved_at: null, submitted_at: null, accepted_at: null });
    const gameId = gameIdOf(2, last);
    const read = async () => (await readKnockout('k1'))!;
    const ball = async () => (await read()).balls.find((b) => b.gameId === gameId)!;

    expect(await startScheduledGameCore(db.client as never, gameId)).toMatchObject({ ok: true, started: true });
    expect((await ball()).players.map((p) => p.userId)).toEqual(guests);

    // The winner of each match is the lower seat, first the open ones, then those they lead to.
    const decided: string[] = [];
    for (;;) {
      const open = (await ball()).matches.find((m) => m.status === 'playing');
      if (!open) break;
      const winnerUserId = open.sides[0]!;
      expect(
        await awardMatch({ actorId: 'a1', isAdmin: false, knockoutId: 'k1', gameId, matchId: open.id, winnerUserId, shownWinnerUserId: null }),
      ).toEqual({ ok: true, resultUpdated: true });
      decided.push(open.id);
    }
    expect(decided).toHaveLength((await ball()).matches.length);
    expect((await read()).state).toBe('round2');

    expect(
      await endGameCore(db.client as never, gameId, { id: 'a1', name: 'Navn a1' }, { allowMissing: true }),
    ).toMatchObject({ ok: true, alreadyFinished: false });

    const done = await read();
    expect(done.state).toBe('finished');
    expect(done.places.map((p) => p.place).sort((x, y) => x! - y!)).toEqual(Array.from({ length: size }, (_, i) => i + 1));
    expect(db.rows('scores').filter((s) => s.game_id === gameId)).toEqual([]);
  });
});
