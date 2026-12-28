// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeKnockoutDb } from './testing/fakeKnockoutDb';
import { gameIdOf, playersOf, seedKnockout, type BallInPlay } from './testing/playedKnockout';

const db = createFakeKnockoutDb();
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db.client }));

import { readKnockout, readKnockouts } from './readKnockout';
import { knockoutStepFor } from './knockoutStep';

const [A, B] = playersOf(8);
const round1 = (over: Partial<BallInPlay>[] = []): BallInPlay[] =>
  playersOf(8).map((players, i) => ({ round: 1, ball: i + 1, players, ...over[i] }));
/** Round 2 for eight when both balls ended 1, 3, 2, 4 by seat: the winners, those in second place, and so on. */
const FINAL_BALL: BallInPlay = { round: 2, ball: 1, players: ['a1', 'b1', 'a3', 'b3'] };
const PLACE_BALL: BallInPlay = { round: 2, ball: 2, players: ['a2', 'b2', 'a4', 'b4'] };
const LOCKED = [{ places: ['a1', 'a3', 'a2', 'a4'] }, { places: ['b1', 'b3', 'b2', 'b4'] }];

beforeEach(() => db.reset());
const read = async () => (await readKnockout('k1'))!;
const stepOf = async (userId: string) => knockoutStepFor(await read(), userId);

describe('the whole knockout', () => {
  it('one that does not exist', async () => {
    expect(await readKnockout('k1')).toBeNull();
  });

  it('round 1 before anybody has played: every match, and round 2 by place in the ball', async () => {
    seedKnockout(db, { balls: round1([{ status: 'scheduled' }, { status: 'scheduled' }]) });
    const view = await read();
    expect(view).toMatchObject({ id: 'k1', name: 'Vårcupen', size: 8, round2For: 'all', state: 'round1', places: [], missing: [] });
    expect(view.players.a2).toEqual({ name: 'Navn a2' });
    expect(view.balls.map((b) => [b.round, b.ball, b.gameId, b.status])).toEqual([
      [1, 1, 'r1-1', 'scheduled'],
      [1, 2, 'r1-2', 'scheduled'],
    ]);
    expect(view.balls[0].matches.map((m) => [m.name.name, m.from, m.to, m.sides, m.status])).toEqual([
      ['quarter_final', 1, 9, ['a1', 'a2'], 'playing'],
      ['quarter_final', 1, 9, ['a3', 'a4'], 'playing'],
      ['semifinal', 10, 18, [null, null], 'waiting'],
      ['placing', 10, 18, [null, null], 'waiting'],
    ]);
    expect(view.upcoming).toEqual([
      [{ rank: 1, ball: 1 }, { rank: 1, ball: 2 }, { rank: 2, ball: 1 }, { rank: 2, ball: 2 }],
      [{ rank: 3, ball: 1 }, { rank: 3, ball: 2 }, { rank: 4, ball: 1 }, { rank: 4, ball: 2 }],
    ]);
  });

  it('it holds the results and the strokes hole by hole, and nothing else from the engine', async () => {
    seedKnockout(db, { balls: round1() });
    const [match] = (await read()).balls[0].matches;
    const { holes, ...rest } = match;
    expect(rest).toEqual({
      id: 'sf1', name: { name: 'quarter_final' }, from: 1, to: 9, status: 'decided', sides: ['a1', 'a2'],
      winnerUserId: 'a1', decision: { by: 'play' }, isSeatEmpty: false,
      score: { holesUp: 9, holesPlayed: 9, holesRemaining: 0, result: '5&4' }, openHoles: [], decidedOn: 5,
    });
    expect(holes).toHaveLength(9);
    expect(holes![4]).toEqual({ hole: 5, par: [4, 4], strokes: [4, 5], gets: [0, 0], won: 0, up: 5 });
    expect(holes![5]).toEqual({ hole: 6, par: [4, 4], strokes: [4, 5], gets: [0, 0], won: null, up: null });
  });

  it('an open match says which holes lack a score, and one without players none', async () => {
    seedKnockout(db, { balls: round1([{ holes: { a1: 7 } }, {}]) });
    const { matches } = (await read()).balls[0];
    expect(matches.map((m) => m.openHoles)).toEqual([[8, 9], [], [10, 11, 12, 13, 14, 15, 16, 17, 18], []]);
    db.reset();
    seedKnockout(db, { balls: round1([{ holes: { a1: 3 }, status: 'active' }, {}]) });
    expect((await read()).balls[0].matches[0].openHoles).toEqual([4, 5, 6, 7, 8, 9]);
    expect((await read()).balls[0].matches[2].openHoles).toEqual([]);
  });

  it('one ball is finished: its players have names in round 2', async () => {
    seedKnockout(db, { balls: round1([{}, { status: 'active', holes: 9 }]) });
    const view = await read();
    expect(view.state).toBe('round1');
    expect(view.upcoming[0]).toEqual([{ userId: 'a1' }, { rank: 1, ball: 2 }, { userId: 'a3' }, { rank: 2, ball: 2 }]);
  });

  it('round 1 is done when every ball is finished and every match has a winner', async () => {
    seedKnockout(db, { balls: round1() });
    expect((await read()).state).toBe('round1_done');
    db.reset();
    seedKnockout(db, { balls: round1([{ holes: { a2: 3 } }]) });
    expect((await read()).state).toBe('round1');
  });

  it('places 1–8 when round 2 is finished', async () => {
    seedKnockout(db, { balls: [...round1(LOCKED), FINAL_BALL, PLACE_BALL] });
    const view = await read();
    expect(view.state).toBe('finished');
    expect(view.upcoming).toEqual([]);
    expect(view.balls[2].matches.map((m) => m.name)).toEqual([{ name: 'final' }, { name: 'bronze_final' }]);
    // The same number is all square to the end, and then the first one listed goes through.
    expect(view.places).toEqual([
      { userId: 'a1', place: 1, shared: false },
      { userId: 'b1', place: 2, shared: false },
      { userId: 'a3', place: 3, shared: false },
      { userId: 'b3', place: 4, shared: false },
      { userId: 'a2', place: 5, shared: false },
      { userId: 'b2', place: 6, shared: false },
      { userId: 'a4', place: 7, shared: false },
      { userId: 'b4', place: 8, shared: false },
    ]);
  });

  it('a ball in round 2 gives no place before it is finished', async () => {
    seedKnockout(db, { balls: [...round1(LOCKED), { ...FINAL_BALL, status: 'active', holes: 18 }, PLACE_BALL] });
    const view = await read();
    expect(view.state).toBe('round2');
    expect(view.places.map((p) => p.place)).toEqual([5, 6, 7, 8]);
  });

  it('only the top four play on: the others share fifth place as soon as their own ball is finished', async () => {
    seedKnockout(db, { round2For: 'top_four', balls: round1([{}, { status: 'active', holes: 18 }]) });
    const view = await read();
    expect(view.upcoming).toHaveLength(1);
    expect(view.places).toEqual([
      { userId: 'a2', place: 5, shared: true },
      { userId: 'a4', place: 5, shared: true },
    ]);
  });

  it('sixteen: the shared places are 5, 9 and 13', async () => {
    seedKnockout(db, {
      size: 16,
      round2For: 'top_four',
      balls: playersOf(16).map((players, i) => ({ round: 1, ball: i + 1, players })),
    });
    const places = (await read()).places.filter((p) => p.userId.startsWith('c'));
    expect(places).toEqual([
      { userId: 'c3', place: 5, shared: true },
      { userId: 'c2', place: 9, shared: true },
      { userId: 'c4', place: 13, shared: true },
    ]);
  });

  it('a card is corrected after round 2 was set up: the locked order stands, and the ball says so', async () => {
    seedKnockout(db, {
      round2For: 'top_four',
      balls: [...round1([{ ...LOCKED[0], strokes: { a1: 9 } }, LOCKED[1]]), { ...FINAL_BALL, status: 'scheduled' }],
    });
    const view = await read();
    expect(view.balls.map((b) => b.changedAfterLock)).toEqual([true, false, false]);
    expect(view.places.map((p) => p.userId).sort()).toEqual(['a2', 'a4', 'b2', 'b4']);
  });

  it('a ball in round 1 is deleted: the knockout cannot go on', async () => {
    seedKnockout(db, { balls: round1().slice(1) });
    const view = await read();
    expect(view).toMatchObject({ state: 'stopped', missing: [{ round: 1, ball: 1 }], upcoming: [] });
  });

  it('a ball in round 2 is deleted: the others play on', async () => {
    seedKnockout(db, { balls: [...round1(LOCKED), { ...PLACE_BALL, status: 'active' }] });
    expect(await read()).toMatchObject({ state: 'round2', missing: [{ round: 2, ball: 1 }] });
  });

  it('every ball in round 2 is deleted: it can be set up again', async () => {
    seedKnockout(db, { balls: round1(LOCKED) });
    expect(await read()).toMatchObject({ state: 'round1_done', missing: [] });
    db.reset();
    // The lock goes with round 2, so a card that is corrected counts again.
    seedKnockout(db, { balls: round1([{ ...LOCKED[0], strokes: { a1: 9 } }, LOCKED[1]]) });
    const [ball] = (await read()).balls;
    expect(ball).toMatchObject({ order: ['a2', 'a3', 'a4', 'a1'], changedAfterLock: false });
  });

  it('the one who made it has no account any more', async () => {
    seedKnockout(db, { balls: round1() });
    db.rows('users').find((u) => u.id === 'a1')!.deleted_at = '2099-05-02';
    expect((await read()).organiserGone).toBe(true);
  });

  it('many at once: each is what it is alone, in every state', async () => {
    const seeds: Record<string, Parameters<typeof seedKnockout>[1]> = {
      planned: { balls: round1([{ status: 'scheduled' }, { status: 'scheduled' }]) },
      playing: { balls: round1([{ status: 'active', holes: 9 }, { status: 'active', holes: { b1: 3 }, strokes: { b2: 2 } }]) },
      undecided: { balls: round1([{ holes: { a2: 5 } }]) },
      done: { balls: round1() },
      round2: { balls: [...round1(LOCKED), { ...FINAL_BALL, status: 'active', holes: 6 }, { ...PLACE_BALL, status: 'scheduled' }] },
      corrected: { balls: [...round1([{ ...LOCKED[0], strokes: { a1: 9 } }, LOCKED[1]]), FINAL_BALL, PLACE_BALL] },
      four: { round2For: 'top_four', balls: [...round1(LOCKED), FINAL_BALL] },
      finished: { balls: [...round1(LOCKED), FINAL_BALL, PLACE_BALL] },
      stopped: { balls: [round1()[0]] },
      empty: { balls: [] },
      sixteen: { size: 16, balls: playersOf(16).map((players, i) => ({ round: 1, ball: i + 1, players })) },
    };
    for (const [id, seed] of Object.entries(seeds)) seedKnockout(db, { id, ...seed });
    const together = await readKnockouts([...Object.keys(seeds), 'unknown']);
    expect(together.map((k) => [k.view.id, k.view.state])).toEqual([
      ['planned', 'round1'], ['playing', 'round1'], ['undecided', 'round1'], ['done', 'round1_done'], ['round2', 'round2'],
      ['corrected', 'finished'], ['four', 'finished'], ['finished', 'finished'], ['stopped', 'stopped'], ['empty', 'stopped'], ['sixteen', 'round1_done'],
    ]);
    // Alone, with nothing else in the database.
    for (const { view } of together) {
      db.reset();
      seedKnockout(db, { id: view.id, ...seeds[view.id] });
      expect(view).toEqual(await readKnockout(view.id));
    }
  });

  it.each(['select knockouts', 'select knockout_balls', 'select games', 'select course_holes', 'select users'] as const)(
    '%s fails: an error, never a knockout with something missing',
    async (step) => {
      seedKnockout(db, { balls: round1() });
      db.failNext(step);
      await expect(readKnockout('k1')).rejects.toBeTruthy();
    },
  );
});

describe('what comes next for one player', () => {
  it('the first match, before the start', async () => {
    seedKnockout(db, { balls: round1([{ status: 'scheduled' }]) });
    expect(await stepOf('a2')).toEqual({
      kind: 'match', round: 1, ball: 1, gameId: gameIdOf(1, 1), matchId: 'sf1', name: { name: 'quarter_final' }, opponent: { userId: 'a1' },
    });
  });

  it('the semifinal, before the other match in the ball is decided', async () => {
    seedKnockout(db, { balls: round1([{ status: 'active', holes: { a1: 9, a2: 9, a3: 2, a4: 2 } }]) });
    expect(await stepOf('a1')).toMatchObject({ kind: 'match', matchId: 'final', name: { name: 'semifinal' }, opponent: { open: 'undecided' } });
    expect(await stepOf('a2')).toMatchObject({ matchId: 'bronze', name: { name: 'placing' }, opponent: { open: 'undecided' } });
  });

  it('the final, while the other ball is out', async () => {
    seedKnockout(db, { balls: round1([{}, { status: 'active', holes: 3 }]) });
    expect(await stepOf('a1')).toEqual({
      kind: 'match', round: 2, ball: 1, gameId: null, matchId: 'final', name: { name: 'final' }, opponent: { rank: 1, ball: 2 },
    });
    expect(await stepOf('a4')).toMatchObject({ ball: 2, matchId: 'bronze', name: { name: 'for_place', place: 7 }, opponent: { rank: 4, ball: 2 } });
  });

  it('sixteen: the first match in round 2 is a semifinal', async () => {
    seedKnockout(db, { size: 16, balls: playersOf(16).map((players, i) => ({ round: 1, ball: i + 1, players })) });
    expect(await stepOf('c1')).toMatchObject({ round: 2, matchId: 'sf2', name: { name: 'semifinal' }, opponent: { userId: 'd1' } });
  });

  it('round 2 is set up', async () => {
    seedKnockout(db, { balls: [...round1(LOCKED), { ...FINAL_BALL, status: 'scheduled' }, PLACE_BALL] });
    expect(await stepOf('b3')).toMatchObject({ kind: 'match', gameId: gameIdOf(2, 1), matchId: 'bronze', opponent: { userId: 'a3' } });
    expect(await stepOf('b2')).toEqual({ kind: 'done', place: 6, shared: false });
  });

  it('not in the top four: a shared place', async () => {
    seedKnockout(db, { round2For: 'top_four', balls: round1([{}, { status: 'active' }]) });
    expect(await stepOf('a4')).toEqual({ kind: 'done', place: 5, shared: true });
  });

  it.each([
    ['the card is full, but the ball is not finished', { status: 'active', holes: 18 } as const],
    ['the ball is finished, and the match has no winner', { holes: { a1: 12 } } as const],
  ])('%s: wait', async (_name, ball) => {
    seedKnockout(db, { balls: round1([ball]) });
    expect(await stepOf('a1')).toEqual({ kind: 'waiting' });
  });

  it('nobody sits on the other seat: that is not a match that waits for another', async () => {
    seedKnockout(db, { balls: round1([{ status: 'scheduled' }]) });
    db.rows('game_players').splice(db.rows('game_players').findIndex((p) => p.user_id === 'a2'), 1);
    expect(await stepOf('a1')).toMatchObject({ kind: 'match', matchId: 'sf1', opponent: { open: 'empty_seat' } });
    expect((await read()).balls[0].matches.map((m) => m.isSeatEmpty)).toEqual([true, false, false, false]);
  });

  it('the final for eight with an empty seat', async () => {
    seedKnockout(db, { balls: [...round1(LOCKED), { ...FINAL_BALL, players: ['a1'], status: 'scheduled' }, PLACE_BALL] });
    expect(await stepOf('a1')).toMatchObject({ matchId: 'final', opponent: { open: 'empty_seat' } });
  });

  it('a player who came in later has no seat yet', async () => {
    seedKnockout(db, { balls: round1([{ status: 'scheduled' }]) });
    db.rows('game_players').find((p) => p.user_id === 'a2')!.team_number = null;
    expect(await stepOf('a2')).toEqual({ kind: 'no_seat' });
  });

  it('a player who takes a seat in the last four has one place, and it is not shared', async () => {
    const stepIn = { ...FINAL_BALL, players: ['a1', 'b1', 'b2', 'b3'] };
    seedKnockout(db, { round2For: 'top_four', balls: [...round1(LOCKED), { ...stepIn, status: 'active' }] });
    expect(await stepOf('b2')).toMatchObject({ kind: 'match', round: 2, matchId: 'bronze', opponent: { userId: 'b3' } });
    expect((await read()).places.map((p) => p.userId).sort()).toEqual(['a2', 'a4', 'b4']);
    db.reset();
    seedKnockout(db, { round2For: 'top_four', balls: [...round1(LOCKED), stepIn] });
    expect(await stepOf('b2')).toEqual({ kind: 'done', place: 3, shared: false });
    expect((await read()).places.filter((p) => p.userId === 'b2')).toHaveLength(1);
  });

  it('the ball in round 2 is deleted: it is not somebody else who plays', async () => {
    seedKnockout(db, { balls: [...round1(LOCKED), PLACE_BALL] });
    expect(await stepOf('a1')).toEqual({ kind: 'stopped' });
  });

  it('somebody else plays round 2 in the player’s place', async () => {
    seedKnockout(db, { balls: [...round1(LOCKED), { ...FINAL_BALL, players: ['a1', 'b1', 'a3', 'b2'] }] });
    expect(await stepOf('b3')).toEqual({ kind: 'out' });
  });

  it('a stranger, and a knockout that cannot go on', async () => {
    seedKnockout(db, { balls: [round1()[0]] });
    expect(await stepOf('x')).toBeNull();
    expect(await stepOf('a1')).toEqual({ kind: 'stopped' });
  });

  it('the players in ball B get the same answers', async () => {
    seedKnockout(db, { balls: round1() });
    expect(await stepOf(B[2])).toMatchObject({ kind: 'match', round: 2, matchId: 'bronze', opponent: { userId: A[2] } });
  });
});
