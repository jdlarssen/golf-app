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

import { knockoutList } from './listText';
import { readKnockout } from './readKnockout';
import type { KnockoutRound2For, KnockoutSize } from './setup';
import { knockoutTree, type KnockoutTree } from './treeText';

const NAMES: Record<string, string> = { a1: 'Anna', a2: 'Dina', a3: 'Bo', a4: 'Cato', b1: 'Eva', b2: 'Hanne', b3: 'Finn', b4: 'Geir' };
const t = createTranslator({ locale: 'no', messages: no, namespace: 'miniCup' }) as unknown as MiniCupT;

type Options = { size?: KnockoutSize; round2For?: KnockoutRound2For; canManage?: boolean; drop?: string[] };

const round1 = (size: KnockoutSize, over: Partial<BallInPlay>[] = []): BallInPlay[] =>
  playersOf(size).map((players, i) => ({ round: 1, ball: i + 1, players, ...over[i] }));
/** The four in a ball by place, as they stand when seat 1 beats 2 and seat 3 beats 4. */
const placesIn = (letter: string) => [1, 3, 2, 4].map((n) => `${letter}${n}`);
/** Round 2 as it is set up from those places. */
const round2 = (size: KnockoutSize, over: Partial<BallInPlay> = {}): BallInPlay[] => {
  const letters = 'abcd'.slice(0, size / 4).split('');
  const byRank = [0, 1, 2, 3].flatMap((rank) => letters.map((letter) => placesIn(letter)[rank]));
  return letters.map((_, i) => ({ round: 2, ball: i + 1, players: byRank.slice(i * 4, i * 4 + 4), status: 'scheduled', ...over }));
};
const locked = (size: KnockoutSize) => round1(size, 'abcd'.split('').map((letter) => ({ places: placesIn(letter) })));

beforeEach(() => db.reset());

async function read(balls: BallInPlay[], { size = 8, round2For, canManage = false, drop = [] }: Options = {}) {
  seedKnockout(db, { size, round2For, balls });
  for (const table of ['games', 'knockout_balls'] as const) {
    for (const id of drop) {
      const rows = db.rows(table);
      rows.splice(rows.findIndex((r) => r.id === id || r.game_id === id), 1);
    }
  }
  const view = (await readKnockout('k1'))!;
  const opts = {
    t,
    nameOf: (id: string) => NAMES[id] ?? id,
    viewerId: 'a1',
    canManage,
    when: (iso: string) => ({ day: '', clock: iso.slice(11, 16) }),
  };
  return { list: knockoutList(view, opts), tree: knockoutTree(view, opts) };
}
const treeOf = async (balls: BallInPlay[], opts?: Options) => (await read(balls, opts)).tree!;

/** The cards of a column as they read, «Anna / Dina». */
const cards = (tree: KnockoutTree, column: number) =>
  tree.columns[column].matches.map((match) => match.sides?.map((side) => side.name).join(' / ') ?? match.note);

describe('the columns', () => {
  it('eight: from the quarterfinals to the final, by the names of the columns', async () => {
    const tree = await treeOf([...locked(8), ...round2(8)]);
    expect(tree.columns.map((column) => column.title)).toEqual(['Kvartfinaler', 'Semifinaler', 'Finale']);
    expect([0, 1, 2].map((i) => cards(tree, i))).toEqual([
      ['Anna / Dina', 'Bo / Cato', 'Eva / Hanne', 'Finn / Geir'],
      ['Anna / Bo', 'Eva / Finn'],
      ['Anna / Eva'],
    ]);
  });

  it('sixteen: from the round of sixteen, and the final has the ones who can still get there', async () => {
    const tree = await treeOf([...locked(16), ...round2(16)], { size: 16 });
    expect(tree.columns.map((column) => column.title)).toEqual(['Åttedelsfinaler', 'Kvartfinaler', 'Semifinaler', 'Finale']);
    expect(tree.columns.map((column) => column.matches.length)).toEqual([8, 4, 2, 1]);
    expect(cards(tree, 2)).toEqual(['Anna / Eva', 'c1 / d1']);
    expect(cards(tree, 3)).toEqual(['Anna eller Eva / c1 eller d1']);
  });

  it.each([8, 16] as const)('%i: a player comes from one of the two cards its lines lead back to', async (size) => {
    const tree = await treeOf([...locked(size), ...round2(size, { status: 'finished' })], { size });
    tree.columns.slice(1).forEach((column, i) => {
      column.matches.forEach((match, n) => {
        const before = [2 * n, 2 * n + 1].map((from) => tree.columns[i].matches[from].sides!.find((side) => side.won)!.name);
        expect(match.sides!.map((side) => side.name).sort()).toEqual(before.sort());
      });
    });
  });
});

describe('a card', () => {
  it('has the winner on top with the result, also when the winner was drawn last', async () => {
    const tree = await treeOf(round1(8, [{ strokes: { a1: 6, a2: 3 } }, { status: 'active', holes: 3 }]));
    const [won, , live] = tree.columns[0].matches;
    expect(won).toMatchObject({
      sides: [{ name: 'Dina', won: true, isPlayer: true }, { name: 'Anna', won: false, isPlayer: true }],
      result: '5&4',
      open: { gameId: 'r1-1', matchId: 'sf1' },
      label: 'Kvartfinale: Anna mot Dina, Dina vant, 5&4, Hull 1–9, ball A, kl. 08:10',
    });
    // Nobody has won it yet, so the card has no result. The screen reader hears who leads.
    expect(live).toMatchObject({ result: null, label: 'Kvartfinale: Eva mot Hanne, Hull 1–9, Eva leder med 3 hull, ball B, kl. 08:20' });
  });

  it('says a sentence without its full stop when more comes after it', async () => {
    const tree = await treeOf(round1(8, [{ strokes: { a3: 4, a4: 4 } }]));
    expect(tree.columns[0].matches[1].label).toBe('Kvartfinale: Bo mot Cato, Bo vant, Likt, Hull 1–9, Bo står først i oppsettet, ball A, kl. 08:10');
  });

  it('says who the organiser chose, and leads to the choice', async () => {
    const balls = round1(8, [{ status: 'active', holes: 0, awarded: [{ match: 'sf1', seat: 2 }] }, { status: 'active' }]);
    const [chosen, open] = (await treeOf(balls, { canManage: true })).columns[0].matches;
    expect(chosen).toMatchObject({ result: null, label: 'Kvartfinale: Anna mot Dina, Dina vant, Hull 1–9, Avgjort av arrangøren, ball A, kl. 08:10' });
    expect(chosen.sides![0]).toMatchObject({ name: 'Dina', won: true });
    expect(open.decide).toMatchObject({ gameId: 'r1-1', matchId: 'sf2', text: 'Avgjør matchen' });
  });
});

describe('players nobody knows yet', () => {
  it('eight, before a stroke: who can win in the same ball, and which ball the final waits for', async () => {
    const tree = await treeOf(round1(8, [{ status: 'scheduled' }, { status: 'scheduled' }]));
    expect(cards(tree, 1)).toEqual(['Anna eller Dina / Bo eller Cato', 'Eva eller Hanne / Finn eller Geir']);
    expect(cards(tree, 2)).toEqual(['vinneren av ball A / vinneren av ball B']);
    expect(tree.columns[1].matches[0]).toMatchObject({
      sides: [{ isPlayer: false }, { isPlayer: false }],
      label: 'Semifinale: Anna eller Dina mot Bo eller Cato, Hull 10–18, ball A, kl. 08:10',
    });
  });

  it('eight: one side is known, and the other is not', async () => {
    const tree = await treeOf(round1(8, [{ holes: { a1: 9, a2: 9, a3: 3, a4: 3 }, status: 'active' }, {}]));
    expect(cards(tree, 1)[0]).toBe('Anna / Bo eller Cato');
    expect(tree.columns[1].matches[0].sides!.map((side) => side.isPlayer)).toEqual([true, false]);
    expect(cards(tree, 2)).toEqual(['vinneren av ball A / Eva']);
  });

  it('sixteen: the final names both balls, and a name comes before a ball', async () => {
    const waiting = { status: 'active', holes: 3 } as const;
    const none = await treeOf(round1(16, [waiting, waiting, waiting, waiting]), { size: 16 });
    expect(cards(none, 2)).toEqual(['vinneren av ball A / vinneren av ball B', 'vinneren av ball C / vinneren av ball D']);
    expect(cards(none, 3)).toEqual(['vinneren av ball A eller B / vinneren av ball C eller D']);
    db.reset();
    const some = await treeOf(round1(16, [{}, waiting, waiting, {}]), { size: 16 });
    expect(cards(some, 3)).toEqual(['Anna eller vinneren av ball B / d1 eller vinneren av ball C']);
  });

  it('a seat nobody has', async () => {
    const tree = await treeOf([{ ...round1(8)[0], players: ['a1', 'a2', 'a3'], status: 'scheduled' }, round1(8)[1]]);
    expect(cards(tree, 0)[1]).toBe('Bo / Ledig plass');
    expect(cards(tree, 1)[0]).toBe('Anna eller Dina / Bo eller ledig plass');
  });
});

describe('the matches for places', () => {
  it('eight: round 2 by ball, and those of round 1 on a row of their own', async () => {
    const { places, placings } = await treeOf([...locked(8), ...round2(8)]);
    expect(places.balls.map((ball) => [ball.title, ...ball.rows.map((row) => row.label)])).toEqual([
      ['Ball 1 · plass 1–4', 'Bronsefinale: Bo mot Finn, Hull 1–18'],
      ['Ball 2 · plass 5–8', 'Om 5. plass: Dina mot Hanne, Hull 1–18', 'Om 7. plass: Cato mot Geir, Hull 1–18'],
    ]);
    expect(places.title).toBe('Matchene om plass');
    expect(placings).toMatchObject({ title: 'Plasskampene i runde 1', summary: '2 matcher ferdige' });
    expect(placings.balls.map((ball) => [ball.title, ...ball.rows.map((row) => row.name)])).toEqual([
      ['Ball A', 'Plasskamp:'],
      ['Ball B', 'Plasskamp:'],
    ]);
  });

  it('sixteen: the bronze final says which matches it waits for, and the others keep the words of the list', async () => {
    const { places } = await treeOf(round1(16), { size: 16 });
    expect(places.balls[0].rows).toHaveLength(1);
    expect(places.balls[0].rows[0]).toMatchObject({
      name: 'Bronsefinale:',
      unknown: 'taperne i semifinalene',
      label: 'Bronsefinale: taperne i semifinalene, Hull 10–18',
    });
    expect(places.balls[1].rows.map((row) => row.unknown)).toEqual([null, null, 'vinnerne møtes', 'taperne møtes']);
  });

  const sizes = [8, 16] as const;
  it.each(sizes.flatMap((size) => (['all', 'top_four'] as const).map((round2For) => ({ size, round2For }))))(
    '$size players, round 2 for $round2For: the tree and the places have the matches of the list, once each, with the same names',
    async ({ size, round2For }) => {
      const later = round2(size, { status: 'finished' });
      const balls = [...locked(size), ...(round2For === 'all' ? later : later.slice(0, 1))];
      const { list, tree } = await read(balls, { size, round2For });
      const inList = list.rounds.flatMap((round) => round.balls.flatMap((ball) => ball.rows.map((row) => `${row.key} ${row.label}`)));
      const shown = [
        ...tree!.columns.flatMap((column) => column.matches),
        ...[...tree!.places.balls, ...tree!.placings.balls].flatMap((ball) => ball.rows),
      ].map(({ key, label }) => `${key} ${label.replace(/, ball [A-D], kl\. 08:\d\d$/, '')}`);
      expect(shown.sort()).toEqual(inList.sort());
      expect(shown).toHaveLength(size === 8 ? (round2For === 'all' ? 12 : 10) : round2For === 'all' ? 32 : 20);
    },
  );
});

describe('the balls of round 1', () => {
  const note = (tree: KnockoutTree) => tree.placings.balls.map((ball) => ball.note);

  it('who plays together and when, for as long as nobody knows the match for places', async () => {
    const tree = await treeOf(round1(8, [{ status: 'active' }, {}]));
    expect(tree.placings.balls.map((ball) => [ball.title, ball.time])).toEqual([['Ball A', 'kl. 08:10'], ['Ball B', 'kl. 08:20']]);
    expect(note(tree)).toEqual(['Anna, Dina, Bo, Cato', null]);
  });

  it('a seat nobody has is not a name', async () => {
    const tree = await treeOf(round1(8, [{ status: 'scheduled', players: ['a1', 'a2', 'a3'] }, {}]));
    expect(note(tree)[0]).toBe('Anna, Dina, Bo');
  });

  it('the row is open until the last ball of round 1 is finished', async () => {
    const isOpen = async (over: Partial<BallInPlay>[], later: BallInPlay[] = []) => {
      db.reset();
      return (await treeOf([...round1(8, over), ...later])).placings.isOpen;
    };
    expect(await isOpen([{ status: 'scheduled' }, { status: 'scheduled' }])).toBe(true);
    expect(await isOpen([{ status: 'active' }, {}])).toBe(true);
    expect(await isOpen([])).toBe(false);
    expect(await isOpen([{ places: placesIn('a') }, { places: placesIn('b') }], round2(8))).toBe(false);
  });

  it('a card says which ball it is in, and a card of round 2 does not', async () => {
    const tree = await treeOf([...locked(8), ...round2(8)]);
    expect(tree.columns.map((column) => column.matches.at(-1)!.label)).toEqual([
      'Kvartfinale: Finn mot Geir, Finn vant, 5&4, Hull 1–9, ball B, kl. 08:20',
      'Semifinale: Eva mot Finn, Eva vant, 5&4, Hull 10–18, ball B, kl. 08:20',
      'Finale: Anna mot Eva, Hull 1–18',
    ]);
  });
});

describe('a ball corrected after round 2 was set up', () => {
  it('is named above the tree and on its cards, and the others are not', async () => {
    // Dina won with the corrected card, and Anna stands in the final.
    const [first, second] = locked(8);
    const tree = await treeOf([{ ...first, strokes: { a1: 9 } }, second, ...round2(8)]);
    expect(tree.corrected).toEqual(['Ball A · Rettet etter at runde 2 ble satt opp']);
    const labels = tree.columns.flatMap((column) => column.matches).map((match) => match.label);
    expect(labels.map((label) => label.endsWith(', kl. 08:10, Rettet etter at runde 2 ble satt opp'))).toEqual(
      [true, true, false, false, true, false, false],
    );
  });

  it('nothing when no ball is corrected', async () => {
    expect((await treeOf([...locked(8), ...round2(8)])).corrected).toEqual([]);
  });
});

describe('what waits for the organiser', () => {
  const waiting = (tree: KnockoutTree) =>
    tree.undecided.map((ball) => [ball.title, ...ball.rows.map((row) => `${row.name} ${row.sides!.map((s) => s.name).join(' mot ')}`)]);
  // Dina and Cato went home, so nobody won their matches.
  const LEFT = { holes: { a2: 3, a4: 3 } };

  it('a finished ball with matches nobody won: they stand above the tree, and the placings are open', async () => {
    const tree = await treeOf(round1(8, [LEFT]), { canManage: true });
    expect(waiting(tree)).toEqual([['Ball A', 'Kvartfinale: Anna mot Dina', 'Kvartfinale: Bo mot Cato']]);
    expect(tree.undecided[0].rows[0].decide?.text).toBe('Avgjør matchen');
    expect(tree.placings.isOpen).toBe(false);

    db.reset();
    const awarded: BallInPlay['awarded'] = [{ match: 'sf1', seat: 1 }, { match: 'sf2', seat: 3 }, { match: 'final', seat: 1 }];
    const placing = await treeOf(round1(8, [{ ...LEFT, awarded }]), { canManage: true });
    expect(waiting(placing)).toEqual([['Ball A', 'Plasskamp: Dina mot Cato']]);
    expect(placing.placings.isOpen).toBe(true);
  });

  it('nothing while the ball is played, and nothing for a player', async () => {
    const playing = await treeOf(round1(8, [{ ...LEFT, status: 'active' }]), { canManage: true });
    expect(playing.undecided).toEqual([]);
    db.reset();
    expect((await treeOf(round1(8, [LEFT]))).undecided).toEqual([]);
  });
});

describe('a ball is deleted', () => {
  it('before round 2: there is no way to a final, so there is no tree', async () => {
    expect((await read(round1(8), { drop: ['r1-2'] })).tree).toBeNull();
  });

  it('the first ball of round 2: the names come from round 1, and the places say it is gone', async () => {
    const eight = await treeOf([...locked(8), ...round2(8)], { drop: ['r2-1'] });
    expect(cards(eight, 2)).toEqual(['Anna / Eva']);
    expect(eight.columns[2].matches[0]).toMatchObject({ open: null, decide: null, result: null, label: 'Finale: Anna mot Eva, Hull 1–18' });
    expect(eight.places.balls[0]).toMatchObject({ note: 'En ball er slettet. Plassene i den ballen avgjøres ikke.', rows: [] });
    db.reset();
    const sixteen = await treeOf([...locked(16), ...round2(16)], { size: 16, drop: ['r2-1'] });
    expect([cards(sixteen, 2), cards(sixteen, 3)]).toEqual([['Anna / Eva', 'c1 / d1'], ['Anna eller Eva / c1 eller d1']]);
  });

  it('a ball of round 1 after round 2 was set up: its cards say so, and the rest stands', async () => {
    const tree = await treeOf([...locked(8), ...round2(8)], { drop: ['r1-2'] });
    expect(cards(tree, 0)).toEqual(['Anna / Dina', 'Bo / Cato', 'Ballen er slettet', 'Ballen er slettet']);
    expect(cards(tree, 1)).toEqual(['Anna / Bo', 'Ballen er slettet']);
    expect(cards(tree, 2)).toEqual(['Anna / Eva']);
    expect(tree.columns[1].matches[1]).toMatchObject({ sides: null, label: 'Semifinale: Ballen er slettet' });
  });
});

it('the English sentences take the same values', () => {
  const english = createTranslator({ locale: 'en', messages: en, namespace: 'miniCup' }) as unknown as MiniCupT;
  expect(english('tree.column', { match: 'quarter_final' })).toBe('Quarterfinals');
  expect(english('tree.either', { a: 'Anna', b: 'Eva' })).toBe('Anna or Eva');
  expect(english('tree.winnerOfEither', { a: 'A', b: 'B' })).toBe('the winner of ball A or B');
  expect(Object.keys(en.miniCup.tree)).toEqual(Object.keys(no.miniCup.tree));
});
