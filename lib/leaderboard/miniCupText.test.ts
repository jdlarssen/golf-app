import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import no from '@/messages/no.json';
import { buildMiniCupConfig, type MiniCupTieRule } from '@/lib/games/miniCup';
import { knockoutBall } from '@/lib/games/__fixtures__/miniCupRound';
import { stampNewGameModeConfig } from '@/lib/games/modeConfigEdit';
import { computeMiniCup, type MiniCupResult } from '@/lib/scoring/modes/miniCup';
import {
  miniCupBoard,
  miniCupFinalLine,
  miniCupHoleLine,
  miniCupHomeLine,
  miniCupResultSections,
  miniCupSeatLine,
  spokenText,
  type MiniCupT,
} from './miniCupText';

// The round in the drawings: Selma–Aksel and Tuva–Even in the semifinals.
const NAMES: Record<string, string> = { s: 'Selma', a: 'Aksel', t: 'Tuva', e: 'Even' };
const IDS = ['s', 'a', 't', 'e'] as const;
type Id = (typeof IDS)[number];

const t = createTranslator({ locale: 'no', messages: no, namespace: 'miniCup' }) as unknown as MiniCupT;
const text = { t, nameOf: (id: string) => NAMES[id] };

/**
 * The gross score per hole: 4, and one more for each time the hole is listed.
 * `through` cuts the round short; `skip` leaves out one score.
 */
function round(opts: {
  lost?: Partial<Record<Id, number[]>>;
  through?: number;
  skip?: [Id, number][];
  handicaps?: Partial<Record<Id, number>>;
  tie?: MiniCupTieRule;
}): MiniCupResult {
  const { lost = {}, through = 18, skip = [], handicaps = {}, tie } = opts;
  return computeMiniCup(stampNewGameModeConfig(buildMiniCupConfig({ tie })), {
    players: IDS.map((userId, i) => ({
      userId,
      teamNumber: i + 1,
      flightNumber: 1,
      courseHandicap: handicaps[userId] ?? 10,
    })),
    holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 })),
    scores: IDS.flatMap((userId) =>
      Array.from({ length: through }, (_, i) => i + 1)
        .filter((hole) => !skip.some(([id, h]) => id === userId && h === hole))
        .map((hole) => ({
          userId,
          holeNumber: hole,
          gross: 4 + (lost[userId] ?? []).filter((h) => h === hole).length,
        })),
    ),
  });
}

// Selma beats Aksel 2&1 on hole 8. Tuva and Even end level; Tuva wins hole 8 last.
const SEMIFINALS = { a: [3, 6], t: [2], e: [8] };
const hole = (result: MiniCupResult, userId: Id, holeNumber: number) =>
  miniCupHoleLine(result, { ...text, userId, holeNumber });
const seats = (result: MiniCupResult, viewerId: Id, holeNumber: number) =>
  Object.fromEntries(
    IDS.map((userId) => [
      NAMES[userId],
      miniCupSeatLine(result, { ...text, userId, viewerId, holeNumber }),
    ]),
  );

describe('miniCupHoleLine — the semifinal', () => {
  it('says who you meet, the standing and what comes on hole 10', () => {
    expect(hole(round({ lost: { a: [3] }, through: 4 }), 's', 5)).toEqual({
      title: 'Semifinale mot Aksel',
      sub: 'Du leder med 1 hull etter hull 4',
      side: ['Hull 10:', 'finaler'],
    });
  });

  it('says it from the other side too', () => {
    const result = round({ lost: { a: [1, 3] }, through: 4 });
    expect(hole(result, 'a', 5)?.sub).toBe('Selma leder med 2 hull etter hull 4');
    expect(hole(result, 't', 5)?.sub).toBe('Likt etter hull 4');
  });

  it('says the match starts before the first hole is played', () => {
    expect(hole(round({ through: 0 }), 's', 1)?.sub).toBe('Matchen starter nå');
  });

  it('says you are in the final, with the hole it was won on', () => {
    expect(hole(round({ lost: SEMIFINALS, through: 8 }), 's', 9)).toEqual({
      title: 'Du er i finalen',
      sub: 'Du vant semifinalen 2&1 på hull 8',
      side: ['Hull 10:', 'finale'],
    });
    expect(hole(round({ lost: SEMIFINALS, through: 8 }), 'a', 9)).toEqual({
      title: 'Du spiller bronsefinale',
      sub: 'Du tapte semifinalen 2&1 på hull 8',
      side: ['Hull 10:', 'bronsefinale'],
    });
  });

  it('leaves the hole out when the match went to hole 9', () => {
    expect(hole(round({ lost: { a: [9] }, through: 9 }), 's', 9)?.sub).toBe('Du vant semifinalen 1 opp');
  });

  it('says how a level semifinal was decided, from both sides', () => {
    const result = round({ lost: SEMIFINALS, through: 9 });
    expect(hole(result, 't', 9)).toMatchObject({
      title: 'Du er i finalen',
      sub: 'Du og Even endte likt. Du vant et hull sist.',
    });
    expect(hole(result, 'e', 9)).toMatchObject({
      title: 'Du spiller bronsefinale',
      sub: 'Du og Tuva endte likt. Tuva vant et hull sist.',
    });
  });

  it('stops promising the final once it is decided', () => {
    // Tuva loses the final 3&2 on hole 16; Aksel loses the bronze final the same way.
    const over = round({ lost: { ...SEMIFINALS, t: [2, 10, 11, 12], a: [3, 6, 10, 11, 12] }, through: 16 });
    expect(hole(over, 's', 8)).toEqual({ title: 'Du vant semifinalen', sub: '2&1 mot Aksel på hull 8', side: null });
    expect(hole(over, 'a', 8)).toEqual({ title: 'Du tapte semifinalen', sub: 'Selma vant 2&1 på hull 8', side: null });
    expect(hole(over, 't', 8)).toEqual({
      title: 'Du vant semifinalen',
      sub: 'Du og Even endte likt. Du vant et hull sist.',
      side: null,
    });
    // The final is decided, the bronze final is not: Aksel still plays it.
    const bronzeOpen = round({ lost: { ...SEMIFINALS, t: [2, 10, 11, 12] }, through: 16 });
    expect(hole(bronzeOpen, 's', 8)?.title).toBe('Du vant semifinalen');
    expect(hole(bronzeOpen, 'a', 8)?.title).toBe('Du spiller bronsefinale');
  });

  it('has a sentence for every way to break a level match', () => {
    const level = (opts: Parameters<typeof round>[0]) => {
      const result = round({ through: 9, ...opts });
      return [hole(result, 't', 9)?.sub, miniCupBoard(result, { ...text, anyStrokes: true }).sections[0].rows[1].why];
    };
    // Tuva gives a hole away by one stroke, Even by two.
    expect(level({ lost: { t: [2], e: [5, 5] }, tie: 'fewest_strokes' })).toEqual([
      'Du og Even endte likt. Du hadde færrest slag netto.',
      'Tuva gikk videre med færrest slag netto, 37 mot 38.',
    ]);
    // Every hole halved: the same net and no hole won.
    expect(level({ handicaps: { t: 10, e: 11 }, lost: { e: [1] } })).toEqual([
      'Du og Even endte likt. Du har lavest handicap.',
      'Tuva gikk videre med lavest handicap.',
    ]);
    expect(level({})).toEqual([
      'Du og Even endte likt. Du står først i oppsettet.',
      'Tuva gikk videre. Alt var likt, og Tuva står først i oppsettet.',
    ]);
  });

  it('is empty for someone outside the cup, and for a setup that could not be read', () => {
    expect(miniCupHoleLine(round({}), { ...text, userId: 'x', holeNumber: 5 })).toBeNull();
    const broken = computeMiniCup({ kind: 'mini_cup' }, { players: [], holes: [], scores: [] });
    expect(miniCupHoleLine(broken, { ...text, userId: 's', holeNumber: 5 })).toBeNull();
  });
});

describe('miniCupHoleLine — the finals', () => {
  it('says how the opponent got there before hole 10', () => {
    const result = round({ lost: SEMIFINALS, through: 9 });
    expect(hole(result, 's', 10)).toEqual({
      title: 'Finale mot Tuva',
      sub: 'Tuva og Even endte likt. Tuva vant et hull sist.',
      side: ['Bronse:', 'Aksel mot Even'],
    });
    expect(hole(result, 't', 10)?.sub).toBe('Selma vant semifinalen 2&1');
    expect(hole(result, 'e', 10)).toEqual({
      title: 'Bronsefinale mot Aksel',
      sub: 'Aksel tapte semifinalen 2&1',
      side: ['Finale:', 'Selma mot Tuva'],
    });
  });

  it('says the standing once the final is under way', () => {
    const result = round({ lost: { ...SEMIFINALS, t: [2, 11] }, through: 13 });
    expect(hole(result, 's', 14)?.sub).toBe('Du leder med 1 hull etter hull 13');
    expect(hole(result, 't', 14)?.sub).toBe('Selma leder med 1 hull etter hull 13');
  });

  it('says who won, with the real hole number', () => {
    // Tuva loses 10–14: five down with four to play.
    const result = round({ lost: { ...SEMIFINALS, t: [2, 10, 11, 12, 13, 14] } });
    expect(hole(result, 's', 18)).toMatchObject({ title: 'Du vant finalen', sub: '5&4 mot Tuva på hull 14' });
    expect(hole(result, 't', 18)).toMatchObject({ title: 'Du tapte finalen', sub: 'Selma vant 5&4 på hull 14' });
    expect(hole(result, 'a', 18)?.title).toBe('Du vant bronsefinalen');
  });

  it('names the semifinal that is not decided, and the hole that lacks a score', () => {
    const result = round({ lost: SEMIFINALS, through: 9, skip: [['e', 7]] });
    expect(hole(result, 's', 10)).toEqual({
      title: 'Finalen venter',
      sub: 'Semifinalen mellom Tuva og Even mangler slag på hull 7.',
      side: null,
    });
    expect(hole(result, 'a', 10)?.title).toBe('Bronsefinalen venter');
    expect(hole(result, 't', 10)).toEqual({
      title: 'Finalene venter',
      sub: 'Semifinalen din mangler slag på hull 7.',
      side: null,
    });
  });
});

describe('miniCupSeatLine', () => {
  it('says who each player meets, and the strokes they get', () => {
    const handicaps = { s: 5, a: 11, t: 5, e: 11 };
    expect(seats(round({ through: 4, handicaps }), 's', 5)).toEqual({
      Selma: 'Møter Aksel',
      Aksel: 'Møter deg · får 1 slag',
      Tuva: 'Møter Even',
      Even: 'Møter Tuva · får 1 slag',
    });
  });

  it('follows the other semifinal once your own is over', () => {
    const result = round({ lost: { a: [3, 6], t: [2], e: [5] }, through: 8 });
    expect(seats(result, 's', 9)).toEqual({
      Selma: 'Vant mot Aksel',
      Aksel: 'Tapte mot deg',
      Tuva: 'Likt mot Even etter hull 8',
      Even: 'Likt mot Tuva etter hull 8',
    });
    const led = round({ lost: { a: [3, 6], t: [2] }, through: 8 });
    expect(seats(led, 's', 9)).toMatchObject({
      Tuva: '1 ned mot Even etter hull 8',
      Even: '1 opp mot Tuva etter hull 8',
    });
    // Tuva's own semifinal is open, so she sees who has won.
    expect(seats(led, 't', 9)).toMatchObject({ Selma: 'Vant mot Aksel', Even: 'Møter deg' });
  });

  it('names the match on holes 10–18', () => {
    const result = round({ lost: SEMIFINALS, through: 9 });
    expect(seats(result, 's', 10)).toEqual({
      Selma: 'Møter Tuva',
      Aksel: 'Bronsefinale mot Even',
      Tuva: 'Møter deg',
      Even: 'Bronsefinale mot Aksel',
    });
    expect(seats(result, 'a', 10)).toMatchObject({ Selma: 'Finale mot Tuva', Even: 'Møter deg' });
  });

  it('is empty while the finals wait', () => {
    expect(seats(round({ through: 8 }), 's', 10)).toEqual({ Selma: null, Aksel: null, Tuva: null, Even: null });
  });
});

describe('miniCupHomeLine', () => {
  it('is the match and a short standing', () => {
    const result = round({ lost: { ...SEMIFINALS, t: [2, 11] }, through: 13 });
    const home = (userId: Id) => miniCupHomeLine(result, { ...text, userId, holeNumber: 14 });
    expect(home('s')).toEqual({ title: 'Finale mot Tuva', sub: '1 opp etter hull 13' });
    expect(home('t')).toEqual({ title: 'Finale mot Selma', sub: '1 ned etter hull 13' });
    expect(home('a')).toEqual({ title: 'Bronsefinale mot Even', sub: 'Likt etter hull 13' });
  });

  it('uses the hole page words when no standing is running', () => {
    expect(
      miniCupHomeLine(round({ lost: SEMIFINALS, through: 8 }), { ...text, userId: 's', holeNumber: 9 }),
    ).toEqual({ title: 'Du er i finalen', sub: 'Du vant semifinalen 2&1 på hull 8' });
  });
});

const rows = (sections: ReturnType<typeof miniCupResultSections>) =>
  sections.map((s) => ({
    title: s.title,
    note: s.note,
    rows: s.rows.map((r) => [
      r.sides.map((side) => (side.won ? `*${side.name}` : side.name)).join('–'),
      r.result,
      r.why,
    ]),
  }));

describe('miniCupBoard', () => {
  it('has the finals on top when they are under way', () => {
    const board = miniCupBoard(round({ lost: { ...SEMIFINALS, a: [3, 6, 11, 12] }, through: 13 }), { ...text, anyStrokes: true });
    expect(board.after).toBe('Etter hull 13');
    expect(rows(board.sections)).toEqual([
      { title: 'Finale · hull 10–18', note: null, rows: [['Selma–Tuva', 'Likt', 'Etter hull 13']] },
      { title: 'Bronsefinale · hull 10–18', note: null, rows: [['Aksel–Even', '2 opp', 'Even leder etter hull 13']] },
      {
        title: 'Semifinaler · hull 1–9',
        note: null,
        rows: [
          ['*Selma–Aksel', '2&1', null],
          ['*Tuva–Even', 'Likt', 'Tuva gikk videre på sist vunnet hull, hull 8.'],
        ],
      },
    ]);
  });

  it('has the semifinals on top before the finals, and says when the finals are set up', () => {
    const board = miniCupBoard(round({ lost: { a: [3] }, through: 4 }), { ...text, anyStrokes: true });
    expect(board.after).toBe('Etter hull 4');
    expect(rows(board.sections)).toEqual([
      {
        title: 'Semifinaler · hull 1–9',
        note: null,
        rows: [
          ['Selma–Aksel', '1 opp', 'Selma leder etter hull 4'],
          ['Tuva–Even', 'Likt', 'Etter hull 4'],
        ],
      },
      { title: 'Finaler · hull 10–18', note: 'Finalene settes opp når begge semifinalene er avgjort.', rows: [] },
    ]);
  });

  it('keeps the semifinals on top until a final has started', () => {
    const board = miniCupBoard(round({ lost: SEMIFINALS, through: 9 }), { ...text, anyStrokes: true });
    expect(board.sections.map((s) => s.id)).toEqual(['semifinals', 'final', 'bronze']);
    expect(rows(board.sections)[1].rows).toEqual([['Selma–Tuva', null, 'Starter på hull 10']]);
  });

  it('says when no hole is played', () => {
    const board = miniCupBoard(round({ through: 0 }), { ...text, anyStrokes: false });
    expect(board.after).toBe('Ingen hull er spilt ennå');
    expect(rows(board.sections)[0].rows[0]).toEqual(['Selma–Aksel', null, 'Starter på hull 1']);
  });

  it('does not say so when the group started on the back nine', () => {
    expect(miniCupBoard(round({ through: 0 }), { ...text, anyStrokes: true }).after).toBeNull();
  });

  it('counts only holes all four have played', () => {
    expect(miniCupBoard(round({ through: 13, skip: [['e', 13]] }), { ...text, anyStrokes: true }).after).toBe('Etter hull 12');
  });

  it('reads the row out with the winner', () => {
    const board = miniCupBoard(round({ lost: SEMIFINALS }), { ...text, anyStrokes: true });
    expect(board.sections.at(-1)?.rows.map((r) => r.label)).toEqual([
      'Selma mot Aksel. 2&1. Selma vant',
      'Tuva mot Even. Likt. Tuva gikk videre på sist vunnet hull, hull 8',
    ]);
  });
});

describe('miniCupFinalLine', () => {
  it('says the margin and who lost, and nothing while the final is open', () => {
    const won = round({ lost: { ...SEMIFINALS, t: [2, 18] } });
    expect(miniCupFinalLine(won, text)).toBe('Finalen: 1 opp mot Tuva');
    const level = round({ lost: { ...SEMIFINALS, s: [11], t: [2, 15] } });
    expect(miniCupFinalLine(level, text)).toBe('Finalen: likt mot Tuva');
    expect(miniCupFinalLine(round({ lost: SEMIFINALS, through: 15 }), text)).toBeNull();
  });
});

describe('miniCupResultSections', () => {
  it('names the finals and says only what the margin does not', () => {
    const result = round({ lost: { ...SEMIFINALS, t: [2, 18], a: [3, 6, 10, 11, 12] } });
    expect(rows(miniCupResultSections(result, text))).toEqual([
      {
        title: 'Finaler · hull 10–18',
        note: null,
        rows: [
          ['*Selma–Tuva', '1 opp', 'Finale'],
          ['Aksel–*Even', '3&2', 'Bronsefinale'],
        ],
      },
      {
        title: 'Semifinaler · hull 1–9',
        note: null,
        rows: [
          ['*Selma–Aksel', '2&1', null],
          ['*Tuva–Even', 'Likt', 'Tuva gikk videre på sist vunnet hull, hull 8.'],
        ],
      },
    ]);
  });

  it('says how a level final was won, and what never was decided', () => {
    const level = round({ lost: { ...SEMIFINALS, s: [11], t: [2, 15] } });
    expect(rows(miniCupResultSections(level, text))[0].rows[0]).toEqual([
      '*Selma–Tuva',
      'Likt',
      'Finale. Selma vant på sist vunnet hull, hull 15.',
    ]);
    const open = round({ lost: SEMIFINALS, through: 15 });
    expect(rows(miniCupResultSections(open, text))[0].rows[0]).toEqual(['Selma–Tuva', 'Likt', 'Finale. Ikke avgjort']);
  });

  it('says who led in a match the round stopped before the end of', () => {
    const final = miniCupResultSections(round({ lost: { ...SEMIFINALS, t: [2, 11] }, through: 15 }), text)[0].rows[0];
    expect([final.result, final.why]).toEqual([null, 'Finale. Selma 1 opp · Ikke avgjort']);
    expect(final.label).toBe('Selma mot Tuva. Finale. Selma 1 opp, Ikke avgjort');
    // Aksel, the second name, leads his semifinal.
    const semifinal = miniCupResultSections(round({ lost: { s: [2] }, through: 5 }), text)[1].rows[0];
    expect([semifinal.result, semifinal.why]).toEqual([null, 'Aksel 1 opp · Ikke avgjort']);
  });

  it('says why there are no finals when a semifinal was never decided', () => {
    const finals = (result: MiniCupResult) => rows(miniCupResultSections(result, text))[0];
    expect(finals(round({ lost: SEMIFINALS, through: 8 }))).toEqual({
      title: 'Finaler · hull 10–18',
      note: 'Finalene ble ikke satt opp. En semifinale ble ikke avgjort.',
      rows: [],
    });
    expect(finals(round({ through: 3 }))).toMatchObject({
      note: 'Finalene ble ikke satt opp. Semifinalene ble ikke avgjort.',
      rows: [],
    });
  });
});

describe('a match the organiser decided', () => {
  // Bo went home after hole 3, and the organiser let Anna through. Cato beats Dina.
  const PLAYERS: Record<string, string> = { a: 'Anna', b: 'Bo', c: 'Cato', d: 'Dina' };
  const words = { t, nameOf: (id: string) => PLAYERS[id] };
  const lastRound = knockoutBall({
    bracket: { size: 8, round: 2, ball: 1 },
    awarded: [{ match: 'final', seat: 1 }],
  });
  const round1 = knockoutBall({
    bracket: { size: 16, round: 2, ball: 1 },
    awarded: [{ match: 'sf1', seat: 1 }, { match: 'bronze', seat: 4 }],
  });

  it('says so on the board and on the result, without a margin', () => {
    const live = miniCupBoard(round1, { ...words, anyStrokes: true });
    const semifinal = live.sections.find((s) => s.id === 'semifinals')!.rows[0];
    expect([semifinal.result, semifinal.why]).toEqual([null, 'Avgjort av arrangøren']);
    expect(semifinal.sides.map((s) => s.won)).toEqual([true, false]);

    const final = miniCupResultSections(lastRound, words)[0].rows[0];
    expect([final.result, final.why]).toEqual([null, 'Finale · Avgjort av arrangøren']);
    expect(miniCupFinalLine(lastRound, words)).toBe('Finalen mot Bo: avgjort av arrangøren');
  });

  it('a screen reader hears who won it, and who decided', () => {
    expect(miniCupResultSections(lastRound, words)[0].rows[0].label).toBe(
      'Anna mot Bo. Anna vant. Finale, Avgjort av arrangøren',
    );
  });

  it('says so to both players on the hole page', () => {
    const line = (userId: string, holeNumber: number, finished = false) =>
      miniCupHoleLine(round1, { ...words, userId, holeNumber, finished });
    expect(line('a', 9)).toMatchObject({ title: 'Du vant semifinalen', sub: 'Avgjort av arrangøren' });
    expect(line('b', 9, true)).toMatchObject({ title: 'Du tapte semifinalen', sub: 'Avgjort av arrangøren' });
    expect(line('d', 12)).toMatchObject({ title: 'Du vant bronsefinalen', sub: 'Avgjort av arrangøren' });
  });

  it('before the next match it says so to the one who goes through, and the opponent sees that the match starts', () => {
    const before = knockoutBall({
      bracket: { size: 16, round: 1, ball: 1 },
      awarded: [{ match: 'sf1', seat: 2 }],
    });
    expect(miniCupHoleLine(before, { ...words, userId: 'b', holeNumber: 9 })).toMatchObject({
      title: 'Du er i kvartfinalen',
      sub: 'Avgjort av arrangøren',
    });
    expect(miniCupHoleLine(before, { ...words, userId: 'c', holeNumber: 10 })?.sub).toBe('Matchen starter nå');
  });

  it('no sentence says that the match was level, or names a tie rule', () => {
    const said = [round1, lastRound].flatMap((ball) => [
      miniCupBoard(ball, { ...words, anyStrokes: true }).sections,
      miniCupResultSections(ball, words),
      miniCupFinalLine(ball, words),
      ['a', 'b', 'c', 'd'].flatMap((userId) =>
        Array.from({ length: 18 }, (_, i) => i + 1).flatMap((holeNumber) => [
          miniCupHoleLine(ball, { ...words, userId, holeNumber }),
          miniCupHoleLine(ball, { ...words, userId, holeNumber, finished: true }),
          miniCupHomeLine(ball, { ...words, userId, holeNumber }),
          miniCupSeatLine(ball, { ...words, userId, viewerId: 'a', holeNumber }),
        ]),
      ),
    ]);
    // The matches that were played ended with a margin, so nothing here is level.
    expect(JSON.stringify(said)).not.toMatch(/likt|sist|færrest slag|lavest handicap|oppsettet/i);
  });
});

describe('spokenText', () => {
  it('has a comma where the screen has a middle dot', () => {
    expect(spokenText('Møter deg · får 1 slag')).toBe('Møter deg, får 1 slag');
    expect(spokenText('Finaler · hull 10–18')).toBe('Finaler, hull 10–18');
  });
});
