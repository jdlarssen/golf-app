// @vitest-environment node
import { createTranslator } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MiniCupT } from '@/lib/leaderboard/miniCupText';
import en from '@/messages/en.json';
import no from '@/messages/no.json';
import { createFakeKnockoutDb } from './testing/fakeKnockoutDb';
import { playersOf, seedKnockout, type BallInPlay } from './testing/playedKnockout';

const db = createFakeKnockoutDb();
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db.client }));

import { knockoutList, type KnockoutList } from './listText';
import { readKnockout } from './readKnockout';
import type { KnockoutRound2For, KnockoutSize } from './setup';

const NAMES: Record<string, string> = { a1: 'Anna', a2: 'Dina', a3: 'Bo', a4: 'Cato', b1: 'Eva', b2: 'Hanne', b3: 'Finn', b4: 'Geir' };
const t = createTranslator({ locale: 'no', messages: no, namespace: 'miniCup' }) as unknown as MiniCupT;

const round1 = (size: KnockoutSize, over: Partial<BallInPlay>[] = []): BallInPlay[] =>
  playersOf(size).map((players, i) => ({ round: 1, ball: i + 1, players, ...over[i] }));
const LOCKED = [{ places: ['a1', 'a3', 'a2', 'a4'] }, { places: ['b1', 'b3', 'b2', 'b4'] }];
const FINAL_BALL: BallInPlay = { round: 2, ball: 1, players: ['a1', 'b1', 'a3', 'b3'], status: 'scheduled' };
const PLACE_BALL: BallInPlay = { round: 2, ball: 2, players: ['a2', 'b2', 'a4', 'b4'], status: 'scheduled' };

beforeEach(() => db.reset());

async function listOf(
  balls: BallInPlay[],
  viewer: string | null = 'a1',
  { size = 8, round2For, canManage = false, drop }: { size?: KnockoutSize; round2For?: KnockoutRound2For; canManage?: boolean; drop?: string } = {},
): Promise<KnockoutList> {
  seedKnockout(db, { size, round2For, balls });
  if (drop) {
    for (const table of ['games', 'knockout_balls'] as const) {
      const rows = db.rows(table);
      rows.splice(rows.findIndex((r) => r.id === drop || r.game_id === drop), 1);
    }
  }
  const view = (await readKnockout('k1'))!;
  return knockoutList(view, {
    t,
    nameOf: (id) => NAMES[id] ?? id,
    viewerId: viewer,
    canManage,
    when: (iso) => ({ day: `dag ${iso.slice(8, 10)}`, clock: iso.slice(11, 16) }),
  });
}

/** «Finale: Anna mot Eva», as the row reads. */
const said = (list: KnockoutList, round: 1 | 2) =>
  list.rounds.find((r) => r.round === round)!.balls.map((ball) => [
    ball.title,
    ...ball.rows.map((row) => `${row.name} ${row.sides ? row.sides.map((s) => s.name).join(' mot ') : row.unknown}`),
  ]);

describe('the list for eight', () => {
  it('round 2 is set up: the own match, round 2 ball by ball, and round 1 folded', async () => {
    const list = await listOf([...round1(8, LOCKED), FINAL_BALL, PLACE_BALL]);
    expect(list.top).toEqual({ title: 'Du møter Eva i finalen', sub: 'Dag 02 · ball 1 · kl. 08:10' });
    expect(list.rounds.map((r) => [r.title, r.isFolded, r.summary])).toEqual([
      ['Runde 2', false, null],
      ['Runde 1', true, '8 matcher ferdige'],
    ]);
    expect(said(list, 2)).toEqual([
      ['Ball 1 · plass 1–4', 'Finale: Anna mot Eva', 'Bronsefinale: Bo mot Finn'],
      ['Ball 2 · plass 5–8', 'Om 5. plass: Dina mot Hanne', 'Om 7. plass: Cato mot Geir'],
    ]);
    expect(list.rounds[0].balls.map((b) => b.time)).toEqual(['kl. 08:10', 'kl. 08:20']);
    expect(list.rounds[0].balls[0].rows[0]).toMatchObject({ result: null, why: 'Hull 1–18', decide: null });
    expect(list.canSetUpRound2).toBe(false);
  });

  it('a ball that went out shows when it did, as the round page does, and not the plan', async () => {
    const startedAt = '2099-04-30T17:52:00+00:00';
    const list = await listOf(round1(8, [{ status: 'active', startedAt }, { status: 'scheduled' }]));
    expect(list.top?.sub).toBe('Dag 30 · ball A · kl. 17:52');
    expect(list.rounds.find((r) => r.round === 1)!.balls.map((b) => b.time)).toEqual(['kl. 17:52', 'kl. 08:20']);
  });

  it('round 1 before the start: nothing is folded, and round 2 says which place each comes from', async () => {
    const list = await listOf(round1(8, [{ status: 'scheduled' }, { status: 'scheduled' }]));
    expect(list.top).toEqual({ title: 'Du møter Dina i kvartfinalen', sub: 'Dag 01 · ball A · kl. 08:10' });
    // Round 1 stands first until round 2 is set up.
    expect(list.rounds.map((r) => [r.round, r.isFolded])).toEqual([[1, false], [2, false]]);
    expect(said(list, 1)[0]).toEqual([
      'Ball A',
      'Kvartfinale: Anna mot Dina',
      'Kvartfinale: Bo mot Cato',
      'Semifinale: vinnerne møtes',
      'Plasskamp: taperne møtes',
    ]);
    expect(said(list, 2)).toEqual([
      ['Ball 1 · plass 1–4', 'Finale: vinneren av ball A mot vinneren av ball B', 'Bronsefinale: nr. 2 i ball A mot nr. 2 i ball B'],
      ['Ball 2 · plass 5–8', 'Om 5. plass: nr. 3 i ball A mot nr. 3 i ball B', 'Om 7. plass: nr. 4 i ball A mot nr. 4 i ball B'],
    ]);
    expect(list.rounds.find((r) => r.round === 2)!.balls[0].time).toBeNull();
  });

  it('one ball is finished: its players have names, and the opponent is the winner of the other', async () => {
    const list = await listOf(round1(8, [{}, { status: 'active', holes: 3 }]));
    expect(list.top).toEqual({ title: 'Du møter vinneren av ball B i finalen', sub: 'Runde 2 er ikke satt opp ennå' });
    expect(said(list, 2)[0][1]).toBe('Finale: Anna mot vinneren av ball B');
    const [won] = list.rounds.find((r) => r.round === 1)!.balls[0].rows;
    expect(won).toMatchObject({ result: '5&4', why: 'Hull 1–9' });
    expect(won.sides!.map((s) => s.won)).toEqual([true, false]);
    expect(won.label).toBe('Kvartfinale: Anna mot Dina, Anna vant, 5&4, Hull 1–9');
    const [live] = list.rounds.find((r) => r.round === 1)!.balls[1].rows;
    expect(live).toMatchObject({ result: null, why: 'Hull 1–9 · Eva leder med 3 hull' });
  });

  it('level, decided by the tie rule and by the organiser', async () => {
    const list = await listOf(
      round1(8, [{ holes: { a1: 0 }, strokes: { a3: 4, a4: 4 }, awarded: [{ match: 'sf1', seat: 2 }] }, { status: 'active', holes: 2, strokes: { b1: 4, b2: 4 } }]),
    );
    const [ballA, ballB] = list.rounds.find((r) => r.round === 1)!.balls;
    expect(ballA.rows[0]).toMatchObject({ result: null, why: 'Avgjort av arrangøren' });
    expect(ballA.rows[1]).toMatchObject({ result: 'Likt', why: 'Bo står først i oppsettet.' });
    expect(ballB.rows[0].why).toBe('Hull 1–9 · likt');
  });

  it('everything is played: the place, and every result', async () => {
    const list = await listOf([...round1(8, LOCKED), { ...FINAL_BALL, status: 'finished' }, { ...PLACE_BALL, status: 'finished' }], 'b1');
    expect(list.top?.title).toMatch(/^Du fikk [12]\. plass$/);
    expect(list.rounds.flatMap((r) => r.balls.flatMap((b) => b.rows.filter((row) => row.sides?.some((s) => s.won)))).length).toBeGreaterThan(8);
  });

  it('the card of round 1 was corrected after round 2 was set up', async () => {
    const list = await listOf([...round1(8, [{ places: ['a3', 'a1', 'a2', 'a4'] }, LOCKED[1]]), FINAL_BALL, PLACE_BALL]);
    const [ballA, ballB] = list.rounds.find((r) => r.round === 1)!.balls;
    expect([ballA.note, ballB.note]).toEqual(['Rettet etter at runde 2 ble satt opp', null]);
  });
});

describe('only the top four play round 2', () => {
  it('the one who does not go on shares a place, but not before the ball is finished', async () => {
    const top_four = { round2For: 'top_four' } as const;
    const during = await listOf(round1(8, [{ status: 'active' , holes: 18 }, { status: 'active', holes: 3 }]), 'a4', top_four);
    expect(during.top).toEqual({
      title: 'Du er ferdig i ball A',
      sub: 'Resten er klart når ballen er avsluttet og alle matchene har en vinner.',
    });
    db.reset();
    const after = await listOf(round1(8, [{}, { status: 'active', holes: 3 }]), 'a4', top_four);
    expect(after.top).toEqual({ title: 'Ferdig. Delt 5. plass', sub: null });
    expect(said(after, 2).map(([title]) => title)).toEqual(['Ball 1 · plass 1–4']);
  });
});

describe('the list for sixteen', () => {
  it('the semifinals have names, and the matches after them say who meets', async () => {
    const list = await listOf(round1(16), 'a1', { size: 16 });
    expect(list.top?.title).toBe('Du møter Eva i semifinalen');
    expect(said(list, 2)).toHaveLength(4);
    expect(said(list, 2)[0]).toEqual([
      'Ball 1 · plass 1–4', 'Semifinale: Anna mot Eva', 'Semifinale: c1 mot d1', 'Finale: vinnerne møtes', 'Bronsefinale: taperne møtes',
    ]);
    expect(said(list, 2)[3]).toEqual([
      'Ball 4 · plass 13–16', 'Plasskamp: Cato mot Geir', 'Plasskamp: c4 mot d4', 'Om 13. plass: vinnerne møtes', 'Om 15. plass: taperne møtes',
    ]);
    expect(said(list, 1)[0][3]).toBe('Kvartfinale: Anna mot Bo');
  });
});

describe('what the organiser can do', () => {
  it('sets up round 2 when round 1 is done, and never a player', async () => {
    expect((await listOf(round1(8), 'a1', { canManage: true })).canSetUpRound2).toBe(true);
    db.reset();
    expect((await listOf(round1(8), 'a1')).canSetUpRound2).toBe(false);
  });

  it('decides a match with two players that nobody won on the course', async () => {
    const decideOf = (list: KnockoutList, ball: number) =>
      list.rounds.find((r) => r.round === 1)!.balls[ball].rows.map((row) => row.decide?.text ?? null);
    const balls = round1(8, [{ holes: { a1: 0 }, awarded: [{ match: 'sf1', seat: 2 }] }, { status: 'active' }]);
    const list = await listOf(balls, null, { canManage: true });
    expect(list.top).toBeNull();
    expect(decideOf(list, 0)[0]).toBe('Endre valget');
    expect(decideOf(list, 1)).toEqual(['Avgjør matchen', 'Avgjør matchen', null, null]);
    db.reset();
    const notStarted = await listOf(round1(8, [{ status: 'scheduled' }, { status: 'scheduled' }]), null, { canManage: true });
    expect(decideOf(notStarted, 0)).toEqual([null, null, null, null]);
    db.reset();
    const locked = await listOf(
      [...round1(8, [{ ...LOCKED[0], holes: { a1: 0 }, awarded: [{ match: 'sf1', seat: 1 }] }, LOCKED[1]]), { ...FINAL_BALL, status: 'active' }, PLACE_BALL],
      null,
      { canManage: true },
    );
    expect(decideOf(locked, 0)).toEqual([null, null, null, null]);
    expect(locked.rounds[0].balls[0].rows[0].decide?.text).toBe('Avgjør matchen');
  });
});

describe('which matches can be opened', () => {
  const opens = (list: KnockoutList, round: 1 | 2, ball: number) =>
    list.rounds.find((r) => r.round === round)!.balls[ball].rows.map((row) => row.open?.matchId ?? null);

  it('one with a hole both have strokes on, for everybody', async () => {
    const list = await listOf(round1(8, [{ status: 'active', holes: { a1: 1, a2: 1, a3: 3, a4: 0 } }]), 'a1');
    expect(opens(list, 1, 0)).toEqual(['sf1', null, null, null]);
    expect(opens(list, 1, 1)).toEqual(['sf1', 'sf2', 'final', 'bronze']);
    expect(list.rounds[0].balls[1].rows[2].open).toEqual({ gameId: 'r1-2', matchId: 'final' });
    expect(opens(list, 2, 0)).toEqual([null, null]);
  });

  it('the organiser opens one that can be decided, also without a stroke', async () => {
    const balls = round1(8, [{ status: 'active' }, { status: 'scheduled' }]);
    const list = await listOf(balls, null, { canManage: true });
    expect(opens(list, 1, 0)).toEqual(['sf1', 'sf2', null, null]);
    expect(opens(list, 1, 1)).toEqual([null, null, null, null]);
    expect(list.rounds[0].balls[0].rows[0].decide).toMatchObject({ text: 'Avgjør matchen', label: 'Avgjør matchen, Anna mot Dina' });
  });

  it('an answer without the holes opens nothing, and the organiser can still decide', async () => {
    seedKnockout(db, { balls: round1(8, [{ holes: { a1: 2 } }]) });
    const view = (await readKnockout('k1'))!;
    for (const match of view.balls.flatMap((ball) => ball.matches)) {
      delete match.holes;
      delete match.decidedOn;
    }
    const list = knockoutList(view, { t, nameOf: (id) => id, viewerId: 'a1', canManage: true, when: () => null });
    expect(opens(list, 1, 0)).toEqual([null, null, null, null]);
    expect(list.rounds[0].balls[0].rows[0].decide?.matchId).toBe('sf1');
  });
});

describe('a ball is deleted', () => {
  it('in round 1 before round 2: the knockout cannot go on', async () => {
    const list = await listOf(round1(8), 'a1', { drop: 'r1-2' });
    expect(list.note).toBe('En ball er slettet. Sluttspillet kan ikke fortsette.');
    expect(list.top).toBeNull();
    expect(list.rounds.map((r) => r.round)).toEqual([1]);
    expect(list.rounds[0].balls[1]).toMatchObject({ title: 'Ball B', note: 'Ballen er slettet', rows: [] });
  });

  it('in round 2: its places are never decided, and the rest stands', async () => {
    const list = await listOf([...round1(8, LOCKED), FINAL_BALL, PLACE_BALL], 'a1', { drop: 'r2-2' });
    expect(list.note).toBeNull();
    expect(list.rounds[0].balls[1]).toMatchObject({
      title: 'Ball 2 · plass 5–8',
      note: 'En ball er slettet. Plassene i den ballen avgjøres ikke.',
      rows: [],
    });
  });
});

it('the English sentences take the same values', () => {
  const english = createTranslator({ locale: 'en', messages: en, namespace: 'miniCup' }) as unknown as MiniCupT;
  expect(english('list.place', { place: 2 })).toBe('You got 2nd place');
  expect(english('list.shared', { place: 5 })).toBe('Done. Shared 5th place');
  expect(english('list.meets', { name: 'Eva', match: 'for_place', place: 5 })).toBe('You play Eva for 5th place');
  expect(Object.keys(en.miniCup.list)).toEqual(Object.keys(no.miniCup.list));
  expect(Object.keys(en.miniCup.sheet)).toEqual(Object.keys(no.miniCup.sheet));
  expect(Object.keys(en.miniCup.sheet.spoken)).toEqual(Object.keys(no.miniCup.sheet.spoken));
});
