import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import no from '@/messages/no.json';
import { knockoutBall } from '@/lib/games/__fixtures__/miniCupRound';
import type { KnockoutBracket } from '@/lib/knockout/setup';
import {
  miniCupBoard,
  miniCupHero,
  miniCupHoleLine,
  miniCupPlaces,
  miniCupResultSections,
  miniCupSeatLine,
  type MiniCupSection,
  type MiniCupT,
} from './miniCupText';

// A ball in a knockout for eight or sixteen, in the words of the drawings
// «Hullsiden og tavla» and «Resultatet». Anna (seat 1) wins every hole, Bo
// (seat 2) loses every hole to her, and Cato beats Dina on hole 1 and hole 10.
const NAMES: Record<string, string> = { a: 'Anna', b: 'Bo', c: 'Cato', d: 'Dina' };
const t = createTranslator({ locale: 'no', messages: no, namespace: 'miniCup' }) as unknown as MiniCupT;
const text = { t, nameOf: (id: string) => NAMES[id] };

const ball = (
  size: KnockoutBracket['size'],
  round: KnockoutBracket['round'],
  number: number,
  opts: Omit<Parameters<typeof knockoutBall>[0], 'bracket'> = {},
) => knockoutBall({ bracket: { size, round, ball: number }, bLeavesAfter: 18, ...opts });

type Ball = ReturnType<typeof ball>;
const line = (result: Ball, userId: string, holeNumber: number, finished = false) =>
  miniCupHoleLine(result, { ...text, userId, holeNumber, finished });
const seat = (result: Ball, userId: string, viewerId: string, holeNumber: number) =>
  miniCupSeatLine(result, { ...text, userId, viewerId, holeNumber });
const rows = (sections: MiniCupSection[]) =>
  sections.map((s) => ({
    title: s.title,
    note: s.note,
    rows: s.rows.map((r) => [
      r.sides.map((side) => (side.won ? `*${side.name}` : side.name)).join('–'),
      r.result,
      r.why,
    ]),
  }));

describe('the hole page in round 1', () => {
  it.each([
    [8, 'Kvartfinale mot Bo'],
    [16, 'Åttedelsfinale mot Bo'],
  ] as const)('with %i players: names the match, and promises only that there is another', (size, title) => {
    expect(line(ball(size, 1, 1, { through: 4 }), 'a', 5)).toEqual({
      title,
      sub: 'Du leder med 4 hull etter hull 4',
      side: ['Hull 10:', 'neste match'],
    });
  });

  it.each([
    [8, 'Du er i semifinalen', 'Du vant kvartfinalen 5&4 på hull 5', 'semifinale', 'Du tapte kvartfinalen 5&4 på hull 5'],
    [16, 'Du er i kvartfinalen', 'Du vant åttedelsfinalen 5&4 på hull 5', 'kvartfinale', 'Du tapte åttedelsfinalen 5&4 på hull 5'],
  ] as const)('with %i players: names what comes once the match is decided', (size, title, sub, next, lost) => {
    const result = ball(size, 1, 1, { through: 6 });
    expect(line(result, 'a', 7)).toEqual({ title, sub, side: ['Hull 10:', next] });
    expect(line(result, 'b', 7)).toEqual({ title: 'Du spiller plasskamp', sub: lost, side: ['Hull 10:', 'plasskamp'] });
  });

  it('names both matches on hole 10, and which holes they are played over', () => {
    const result = ball(8, 1, 1, { through: 9 });
    expect(line(result, 'a', 10)).toEqual({
      title: 'Semifinale mot Cato',
      sub: 'Cato vant kvartfinalen 1 opp',
      side: ['Hull 10–18'],
    });
    expect(line(result, 'd', 10)).toEqual({
      title: 'Plasskamp mot Bo',
      sub: 'Bo tapte kvartfinalen 5&4',
      side: ['Hull 10–18'],
    });
    expect(seat(result, 'c', 'a', 10)).toBe('Møter deg');
    expect(seat(result, 'd', 'a', 10)).toBe('Plasskamp mot Bo');
    expect(seat(result, 'a', 'd', 10)).toBe('Semifinale mot Cato');
    expect(line(ball(16, 1, 1, { through: 9 }), 'a', 10)?.title).toBe('Kvartfinale mot Cato');
  });

  it('says which match lacks a score while hole 10 waits', () => {
    const open = ball(8, 1, 1, { bLeavesAfter: 3 });
    expect(line(open, 'a', 10)).toEqual({
      title: 'Neste match venter',
      sub: 'Kvartfinalen din mangler slag på hull 4.',
      side: null,
    });
    expect(line(open, 'c', 10)).toEqual({
      title: 'Semifinalen venter',
      sub: 'Kvartfinalen mellom Anna og Bo mangler slag på hull 4.',
      side: null,
    });
    expect(line(open, 'd', 10)?.title).toBe('Plasskampen venter');
  });

  it('says who won, with the name of the match', () => {
    const over = ball(16, 1, 1);
    expect(line(over, 'a', 18, true)).toMatchObject({ title: 'Du vant kvartfinalen', sub: '5&4 mot Cato på hull 14' });
    expect(line(over, 'a', 3, true)).toMatchObject({ title: 'Du vant åttedelsfinalen', side: null });
    expect(line(over, 'b', 18, true)?.title).toBe('Du tapte plasskampen');
  });
});

describe('the hole page in round 2', () => {
  it('with eight players it is one match over 18 holes', () => {
    const final = ball(8, 2, 1, { through: 4 });
    expect(line(final, 'a', 5)).toEqual({
      title: 'Finale mot Bo',
      sub: 'Du leder med 4 hull etter hull 4',
      side: ['Hull 1–18'],
    });
    expect(line(final, 'a', 14)?.title).toBe('Finale mot Bo');
    expect(line(ball(8, 2, 1, { through: 0 }), 'a', 1)?.sub).toBe('Matchen starter nå');
    expect(seat(final, 'c', 'a', 5)).toBe('Bronsefinale mot Dina');

    const places = ball(8, 2, 2, { through: 4 });
    expect(line(places, 'a', 5)?.title).toBe('Kamp om 5. plass mot Bo');
    expect(line(places, 'd', 5)?.title).toBe('Kamp om 7. plass mot Cato');
    expect(seat(places, 'd', 'a', 5)).toBe('Om 7. plass mot Cato');
  });

  it('a round that stopped before the first stroke does not say that the match starts', () => {
    expect(line(ball(8, 2, 1, { through: 0 }), 'a', 1, true)?.sub).toBe('Ikke avgjort');
  });

  it('with sixteen players ball 1 has semifinals and finals, as with four', () => {
    expect(line(ball(16, 2, 1, { through: 4 }), 'a', 5)).toMatchObject({
      title: 'Semifinale mot Bo',
      side: ['Hull 10:', 'finaler'],
    });
    expect(line(ball(16, 2, 1, { through: 6 }), 'a', 7)?.title).toBe('Du er i finalen');
    expect(line(ball(16, 2, 1, { through: 9 }), 'a', 10)).toMatchObject({ title: 'Finale mot Cato', side: ['Hull 10–18'] });
  });

  it('with sixteen players the other balls play for places', () => {
    const early = ball(16, 2, 3, { through: 4 });
    expect(line(early, 'a', 5)).toMatchObject({ title: 'Plasskamp mot Bo', side: ['Hull 10:', 'neste match'] });
    const decided = ball(16, 2, 3, { through: 6 });
    expect(line(decided, 'a', 7)).toEqual({
      title: 'Du spiller om 9. plass',
      sub: 'Du vant plasskampen 5&4 på hull 5',
      side: ['Hull 10:', 'om 9. plass'],
    });
    expect(line(decided, 'b', 7)?.title).toBe('Du spiller om 11. plass');
    const later = ball(16, 2, 4, { through: 12 });
    expect(line(later, 'a', 13)).toEqual({
      title: 'Kamp om 13. plass mot Cato',
      sub: 'Du leder med 3 hull etter hull 12',
      side: ['Hull 10–18'],
    });
    expect(line(ball(16, 2, 4), 'a', 18)?.title).toBe('Du vant kampen om 13. plass');
    const open = ball(16, 2, 2, { bLeavesAfter: 3 });
    expect(line(open, 'c', 10)).toMatchObject({
      title: 'Kampen om 5. plass venter',
      sub: 'Plasskampen mellom Anna og Bo mangler slag på hull 4.',
    });
  });
});

describe('the board', () => {
  const board = (result: Ball) => rows(miniCupBoard(result, { ...text, anyStrokes: true }).sections);

  it('names the matches in round 1', () => {
    expect(board(ball(8, 1, 1, { through: 13 }))).toEqual([
      { title: 'Semifinale · hull 10–18', note: null, rows: [['Anna–Cato', '4 opp', 'Anna leder etter hull 13']] },
      { title: 'Plasskamp · hull 10–18', note: null, rows: [['Bo–Dina', '3 opp', 'Dina leder etter hull 13']] },
      {
        title: 'Kvartfinaler · hull 1–9',
        note: null,
        rows: [['*Anna–Bo', '5&4', null], ['*Cato–Dina', '1 opp', null]],
      },
    ]);
    expect(board(ball(16, 1, 2, { through: 13 })).map((s) => s.title)).toEqual([
      'Kvartfinale · hull 10–18',
      'Plasskamp · hull 10–18',
      'Åttedelsfinaler · hull 1–9',
    ]);
  });

  it('says when the matches from hole 10 are set up', () => {
    const waiting = (...args: Parameters<typeof ball>) => board(ball(...args)).at(-1);
    expect(waiting(8, 1, 1, { through: 4 })).toEqual({
      title: 'Hull 10–18',
      note: 'Matchene settes opp når begge kvartfinalene er avgjort.',
      rows: [],
    });
    expect(waiting(16, 1, 1, { through: 4 })?.note).toBe('Matchene settes opp når begge åttedelsfinalene er avgjort.');
    expect(waiting(16, 2, 2, { through: 4 })?.note).toBe('Matchene settes opp når begge plasskampene er avgjort.');
    expect(waiting(16, 2, 1, { through: 4 })).toMatchObject({
      title: 'Finaler · hull 10–18',
      note: 'Finalene settes opp når begge semifinalene er avgjort.',
    });
  });

  it('is one part when the matches go over 18 holes', () => {
    expect(board(ball(8, 2, 1, { through: 0 }))).toEqual([
      {
        title: 'Hull 1–18',
        note: null,
        rows: [
          ['Anna–Bo', null, 'Finale · starter på hull 1'],
          ['Cato–Dina', null, 'Bronsefinale · starter på hull 1'],
        ],
      },
    ]);
    expect(board(ball(8, 2, 1, { through: 5 }))[0].rows).toEqual([
      ['Anna–Bo', '5 opp', 'Finale · Anna leder etter hull 5'],
      ['Cato–Dina', '1 opp', 'Bronsefinale · Cato leder etter hull 5'],
    ]);
    const over = ball(8, 2, 2, { bLeavesAfter: 3, awarded: [{ match: 'final', seat: 1 }] });
    expect(board(over)[0].rows).toEqual([
      ['*Anna–Bo', null, 'Om 5. plass · Avgjort av arrangøren'],
      ['*Cato–Dina', '2&1', 'Om 7. plass'],
    ]);
  });

  it('the names for sixteen in round 2', () => {
    expect(board(ball(16, 2, 1, { through: 13 })).map((s) => s.title)).toEqual([
      'Finale · hull 10–18',
      'Bronsefinale · hull 10–18',
      'Semifinaler · hull 1–9',
    ]);
    expect(board(ball(16, 2, 2, { through: 13 })).map((s) => s.title)).toEqual([
      'Om 5. plass · hull 10–18',
      'Om 7. plass · hull 10–18',
      'Plasskamper · hull 1–9',
    ]);
  });
});

describe('the finished ball', () => {
  const sections = (result: Ball) => rows(miniCupResultSections(result, text));

  it('names each match in the row when the part holds different ones', () => {
    expect(sections(ball(8, 1, 1))).toEqual([
      {
        title: 'Hull 10–18',
        note: null,
        rows: [['*Anna–Cato', '5&4', 'Semifinale'], ['Bo–*Dina', '5&3', 'Plasskamp']],
      },
      { title: 'Kvartfinaler · hull 1–9', note: null, rows: [['*Anna–Bo', '5&4', null], ['*Cato–Dina', '1 opp', null]] },
    ]);
    expect(sections(ball(16, 2, 1)).map((s) => s.title)).toEqual(['Finaler · hull 10–18', 'Semifinaler · hull 1–9']);
    expect(sections(ball(16, 2, 4)).map((s) => s.title)).toEqual(['Hull 10–18', 'Plasskamper · hull 1–9']);
    expect(sections(ball(8, 2, 2)).map((s) => [s.title, s.rows.map((r) => r[2])])).toEqual([
      ['Hull 1–18', ['Om 5. plass', 'Om 7. plass']],
    ]);
  });

  it('says what is not decided', () => {
    expect(sections(ball(8, 2, 1, { bLeavesAfter: 3 }))[0].rows[0]).toEqual([
      'Anna–Bo',
      null,
      'Finale · Anna 3 opp · Ikke avgjort',
    ]);
    expect(sections(ball(8, 1, 1, { bLeavesAfter: 3 }))[0]).toEqual({
      title: 'Hull 10–18',
      note: 'Matchene ble ikke satt opp. En kvartfinale ble ikke avgjort.',
      rows: [],
    });
    expect(sections(ball(16, 1, 1, { through: 2 }))[0].note).toBe(
      'Matchene ble ikke satt opp. Åttedelsfinalene ble ikke avgjort.',
    );
    expect(sections(ball(16, 2, 1, { bLeavesAfter: 3 }))[0].note).toBe(
      'Finalene ble ikke satt opp. En semifinale ble ikke avgjort.',
    );
  });

  it('has the places in the whole knockout in round 2, and the order in the ball in round 1', () => {
    const places = (result: Ball) => {
      const { place, player, rows: lines } = miniCupPlaces(result, t);
      return [place, player, lines.map((r) => r.place).join(' '), lines.filter((r) => r.isChampion).length];
    };
    expect(places(ball(8, 1, 2))).toEqual(['Nr.', 'Spiller i ball B', '1 2 3 4', 0]);
    expect(places(ball(16, 1, 4))).toEqual(['Nr.', 'Spiller i ball D', '1 2 3 4', 0]);
    expect(places(ball(8, 2, 1))).toEqual(['Plass', 'Spiller', '1 2 3 4', 1]);
    expect(places(ball(8, 2, 2))).toEqual(['Plass', 'Spiller', '5 6 7 8', 0]);
    expect(places(ball(16, 2, 4))).toEqual(['Plass', 'Spiller', '13 14 15 16', 0]);
    expect(miniCupPlaces(ball(8, 2, 2, { bLeavesAfter: 3 }), t).rows.map((r) => r.place)).toEqual([null, null, 7, 8]);
  });

  it('only the last match of the whole knockout wins it', () => {
    const hero = (result: Ball) => miniCupHero(result, text);
    expect(hero(ball(8, 1, 1))).toEqual({
      userId: 'a',
      lines: ['Anna er', 'i finalen'],
      wonAll: false,
      sub: 'Cato er nr. 2 i ball A',
    });
    expect(hero(ball(16, 1, 3))).toMatchObject({ lines: ['Anna er', 'i semifinalen'], sub: 'Cato er nr. 2 i ball C' });
    expect(hero(ball(8, 2, 1))).toEqual({
      userId: 'a',
      lines: ['Anna vant', 'sluttspillet'],
      wonAll: true,
      sub: 'Finalen: 10&8 mot Bo',
    });
    expect(hero(ball(16, 2, 2))).toEqual({
      userId: 'a',
      lines: ['Anna fikk', '5. plass'],
      wonAll: false,
      sub: 'Om 5. plass: 5&4 mot Cato',
    });
    const given = ball(8, 2, 2, { bLeavesAfter: 3, awarded: [{ match: 'final', seat: 2 }] });
    expect(hero(given)).toMatchObject({ lines: ['Bo fikk', '5. plass'], sub: 'Om 5. plass mot Anna: avgjort av arrangøren' });
    expect(hero(ball(8, 1, 1, { bLeavesAfter: 3 }))).toBeNull();
  });
});
