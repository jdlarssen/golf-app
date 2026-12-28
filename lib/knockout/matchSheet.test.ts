// @vitest-environment node
// Type A: what the sheet for one match says. The matches are the ones in the drawings.
import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import type { MiniCupMatchId } from '@/lib/games/miniCup';
import type { MiniCupT } from '@/lib/leaderboard/miniCupText';
import en from '@/messages/en.json';
import no from '@/messages/no.json';
import { knockoutList } from './listText';
import { boardSheets, matchSheet, type MatchSheet } from './matchSheet';
import { BALL_B, drawnBall, drawnKnockout, type DrawnBall } from './testing/drawnKnockout';
import type { KnockoutView } from './view';

const translator = (locale: 'no' | 'en') =>
  createTranslator({ locale, messages: { no, en }[locale], namespace: 'miniCup' }) as unknown as MiniCupT;
const options = (canManage = false, locale: 'no' | 'en' = 'no') => ({ t: translator(locale), nameOf: (id: string) => id, canManage });

const sheetOf = (view: KnockoutView, gameId: string, matchId: MiniCupMatchId, canManage = false) =>
  matchSheet(view, { gameId, matchId }, options(canManage))!;
const head = ({ title, about, result, why, corrected }: MatchSheet) => ({ title, about, result, why, corrected });
/** «Hanne 1 opp», hole by hole. */
const standings = ({ table }: MatchSheet) => table!.rows.map((row) => row.standing && [row.standing.name, row.standing.text].filter(Boolean).join(' '));
const spoken = ({ table }: MatchSheet, hole: number) => table!.rows.find((row) => row.hole === hole)!.label;

describe('the sheets in the drawings', () => {
  it('won before the last hole', () => {
    const sheet = sheetOf(drawnKnockout(), 'r1-2', 'sf1');
    expect(head(sheet)).toEqual({ title: 'Eva mot Hanne', about: 'Kvartfinale · hull 1–9', result: 'Eva vant 2&1 på hull 8', why: null, corrected: null });
    expect(standings(sheet)).toEqual(['Likt', 'Hanne 1 opp', 'Likt', 'Hanne 1 opp', 'Likt', 'Eva 1 opp', 'Eva 1 opp', 'Eva 2 opp', null]);
    expect(sheet.table!.after).toEqual({ from: 9, text: 'Avgjort på hull 8. Hull 9 teller ikke i matchen.' });
    expect(sheet.table!.gets).toEqual([{ n: 1, text: 'Får 1 slag på hullet' }]);
    expect(sheet.decide).toBeNull();
    expect(spoken(sheet, 2)).toBe('Hull 2, par 5. Eva 5 slag. Hanne 5 slag, får 1 slag på hullet. Hanne vant hullet. Hanne 1 opp.');
    expect(spoken(sheet, 1)).toBe('Hull 1, par 4. Eva 4 slag. Hanne 4 slag. Delt. Likt.');
    expect(spoken(sheet, 9)).toBe('Hull 9, par 4. Eva 5 slag. Hanne 3 slag. Teller ikke i matchen.');
  });

  it('level after 18, with the sentence from the board', () => {
    const sheet = sheetOf(drawnKnockout({ final: {} }), 'r2-1', 'final');
    expect(head(sheet)).toMatchObject({ title: 'Anna mot Eva', about: 'Finale · hull 1–18', result: 'Likt etter hull 18', why: 'Anna vant på sist vunnet hull, hull 17.' });
    expect(sheet.table).toMatchObject({ after: null });
    expect(sheet.table!.rows).toHaveLength(18);
  });

  it('under way: the leader, and no word about the holes to come', () => {
    const sheet = sheetOf(drawnKnockout({ a: { through: 6 }, b: { through: 5 } }), 'r1-2', 'sf2');
    expect(head(sheet)).toMatchObject({ title: 'Finn mot Geir', result: 'Finn leder med 1 hull etter hull 5', why: null });
    expect(sheet.table!.rows[6]).toMatchObject({ hole: 7, par: '5', strokes: [null, null], gets: [0, 1], won: null, standing: null, isAfter: false });
    expect(spoken(sheet, 6)).toBe('Hull 6, par 3. Ikke spilt.');
    expect(spoken(sheet, 7)).toBe('Hull 7, par 5. Ikke spilt. Geir får 1 slag på hullet.');
  });

  const OPEN = drawnKnockout({ b: { lacks: { Finn: [17, 18], Eva: [18], Hanne: [10, 11, 12, 13, 14, 15, 16, 17, 18], Geir: [10, 11, 12, 13, 14, 15, 16, 17, 18] } } });
  it('no winner: which holes lack strokes, and the organiser can decide it', () => {
    const sheet = sheetOf(OPEN, 'r1-2', 'final', true);
    expect(head(sheet)).toMatchObject({ title: 'Eva mot Finn', about: 'Semifinale · hull 10–18', result: 'Eva leder med 1 hull etter hull 16', why: 'Hull 17 og 18 mangler slag.' });
    expect(sheet.decide).toMatchObject({ text: 'Avgjør matchen', gameId: 'r1-2', matchId: 'final' });
    expect(spoken(sheet, 17)).toBe('Hull 17, par 5. Eva 5 slag. Finn mangler slag.');
    expect(sheetOf(OPEN, 'r1-2', 'final')).toEqual({ ...sheet, decide: null });
  });

  it('no strokes: nothing to show but the button, and only for the organiser', () => {
    const sheet = sheetOf(OPEN, 'r1-2', 'bronze', true);
    expect(head(sheet)).toMatchObject({ title: 'Hanne mot Geir', about: 'Plasskamp · hull 10–18', result: 'Ingen hull har slag fra begge ennå', why: null });
    expect(sheet.table).toBeNull();
    expect(sheetOf(OPEN, 'r1-2', 'bronze')).toBeNull();
  });
});

describe('what the drawings do not show', () => {
  const flat = (gross: number) => Array<number>(18).fill(gross);

  it('won before the last hole on holes 10–18, with several holes that do not count', () => {
    const cards = { Eva: flat(3), Hanne: flat(8), Finn: flat(5), Geir: flat(9) };
    const sheet = sheetOf(drawnKnockout({ b: { cards } }), 'r1-2', 'final');
    expect(sheet.result).toBe('Eva vant 5&4 på hull 14');
    expect(sheet.table!.after).toEqual({ from: 15, text: 'Avgjort på hull 14. Hull 15–18 teller ikke i matchen.' });
    expect(sheet.table!.rows.map((row) => row.isAfter)).toEqual([false, false, false, false, false, true, true, true, true]);
    expect(sheet.table!.rows.slice(5).every((row) => row.won === null && row.standing === null)).toBe(true);
  });

  it('won on the last hole', () => {
    // Bo and Cato: one up after nine.
    expect(sheetOf(drawnKnockout(), 'r1-1', 'sf2')).toMatchObject({ result: 'Bo vant 1 opp', why: null, table: { after: null } });
  });

  it('level after nine', () => {
    const cards = { Finn: [3, 6, 4, 5, 4, 4, 5, 5, 5, ...flat(4)] };
    const sheet = sheetOf(drawnKnockout({ b: { cards, handicaps: { Geir: 14 } } }), 'r1-2', 'sf2');
    expect(sheet.result).toMatch(/^Finn vant /);
    const level = sheetOf(drawnKnockout({ b: { cards: { Finn: flat(4), Geir: flat(4) }, handicaps: { Geir: 14 } } }), 'r1-2', 'sf2');
    expect(level).toMatchObject({ result: 'Likt etter hull 9', why: 'Finn gikk videre. Alt var likt, og Finn står først i oppsettet.' });
  });

  it('level while they play', () => {
    expect(sheetOf(drawnKnockout({ b: { through: 5 } }), 'r1-2', 'sf1')).toMatchObject({ result: 'Likt etter hull 5', why: null });
  });

  it('won with a hole without strokes in the middle: nobody has to enter it', () => {
    const sheet = sheetOf(drawnKnockout({ b: { cards: { Eva: flat(3), Hanne: flat(8) }, lacks: { Hanne: [2] } } }), 'r1-2', 'sf1');
    expect(sheet).toMatchObject({ result: 'Eva vant 5&4 på hull 6', why: null });
    expect(sheet.table!.rows[1]).toMatchObject({ strokes: [3, null], won: null, standing: null, isAfter: false });
  });

  it('no winner with a hole without strokes in the middle: only holes before the last one they played, until the ball is finished', () => {
    const lacks = { Eva: [4], Hanne: [7, 9] };
    const playing = sheetOf(drawnKnockout({ b: { lacks, through: 8 } }), 'r1-2', 'sf1');
    expect(playing.result).toMatch(/etter hull 8$/);
    expect(playing.why).toBe('Hull 4 og 7 mangler slag.');
    expect(sheetOf(drawnKnockout({ b: { lacks } }), 'r1-2', 'sf1').why).toBe('Hull 4, 7 og 9 mangler slag.');
    expect(sheetOf(drawnKnockout({ b: { lacks: { Eva: [4] }, through: 5 } }), 'r1-2', 'sf1').why).toBe('Hull 4 mangler slag.');
  });

  it('decided by the organiser: the strokes and the standing are what was entered, also when the other one led', () => {
    // Eva leads after 16, and the organiser let Finn through.
    const lacks = { Finn: [17, 18], Eva: [18] };
    const view = drawnKnockout({ b: { lacks, awarded: [{ match: 'final', seat: 3 }] } });
    const sheet = sheetOf(view, 'r1-2', 'final', true);
    expect(head(sheet)).toMatchObject({ result: 'Finn vant', why: 'Avgjort av arrangøren' });
    expect(standings(sheet).slice(6)).toEqual(['Eva 1 opp', null, null]);
    expect(sheet.table).toMatchObject({ after: null });
    expect(sheet.decide?.text).toBe('Endre valget');
  });

  it('decided by the organiser without a stroke: no table', () => {
    const lacks = { Eva: [1, 2, 3, 4, 5, 6, 7, 8, 9], Hanne: [1, 2, 3, 4, 5, 6, 7, 8, 9] };
    const view = drawnKnockout({ b: { lacks, awarded: [{ match: 'sf1', seat: 2 }] } });
    expect(sheetOf(view, 'r1-2', 'sf1', true)).toMatchObject({ result: 'Hanne vant', why: 'Avgjort av arrangøren', table: null });
    expect(sheetOf(view, 'r1-2', 'sf1')).toBeNull();
  });

  it('strokes on a hole each: the table is there, and there is no standing', () => {
    const lacks = { Eva: [2, 3, 4, 5, 6, 7, 8, 9], Hanne: [1, 3, 4, 5, 6, 7, 8, 9] };
    const sheet = sheetOf(drawnKnockout({ b: { lacks } }), 'r1-2', 'sf1', true);
    expect(sheet).toMatchObject({ result: 'Ingen hull har slag fra begge ennå', why: null });
    expect(sheet.table!.rows.slice(0, 2).map((row) => row.strokes)).toEqual([[4, null], [null, 5]]);
  });

  it('a par each, and two strokes on a hole', () => {
    const sheet = sheetOf(drawnKnockout({ b: { women: ['Hanne'], handicaps: { Hanne: 30 } } }), 'r1-2', 'sf1');
    expect(sheet.table!.rows[1].par).toBe('5/4');
    expect(sheet.table!.rows[3].gets).toEqual([0, 2]);
    expect(sheet.table!.gets).toEqual([{ n: 1, text: 'Får 1 slag på hullet' }, { n: 2, text: 'Får 2 slag på hullet' }]);
    expect(spoken(sheet, 2)).toMatch(/^Hull 2, par 5 og 4\. /);
    expect(spoken(sheet, 4)).toMatch(/Hanne 4 slag, får 2 slag på hullet\./);
  });

  it('nobody receives a stroke: the line under the table is only about the winner of a hole', () => {
    expect(sheetOf(drawnKnockout({ b: { handicaps: { Hanne: 10 } } }), 'r1-2', 'sf1').table!.gets).toEqual([]);
  });

  it('a stroke is corrected after round 2 was set up: the same words as the list', () => {
    const view = drawnKnockout({ a: { cards: { Cato: flat(2) } }, final: { through: 0 } });
    const said = knockoutList(view, { ...options(), viewerId: null, when: () => null });
    const note = said.rounds.find((r) => r.round === 1)!.balls[0].note;
    expect(note).toBe('Rettet etter at runde 2 ble satt opp');
    expect(sheetOf(view, 'r1-1', 'sf2').corrected).toBe(note);
  });

  it('a match that is not there', () => {
    expect(matchSheet(drawnKnockout(), { gameId: 'r9-9', matchId: 'sf1' }, options())).toBeNull();
  });

  it('in English', () => {
    const say = (view: KnockoutView, matchId: MiniCupMatchId) => matchSheet(view, { gameId: 'r1-2', matchId }, options(true, 'en'))!;
    const won = say(drawnKnockout(), 'sf1');
    expect(won.result).toBe('Eva won 2&1 on hole 8');
    expect(won.table!.after?.text).toBe('Decided on hole 8. Hole 9 does not count in the match.');
    expect(won.table!.rows[1].label).toBe('Hole 2, par 5. Eva 5 strokes. Hanne 5 strokes, gets 1 stroke on the hole. Hanne won the hole. Hanne 1 up.');
    expect(say(drawnKnockout({ b: { lacks: { Eva: [4], Hanne: [7, 9] } } }), 'sf1').why).toBe('Holes 4, 7 and 9 are missing strokes.');
  });
});

it('the list and the sheet say the same about every match in a knockout', () => {
  const views = [
    drawnKnockout(),
    drawnKnockout({ a: { through: 6 }, b: { through: 13 } }),
    drawnKnockout({ final: {}, places: {} }),
    drawnKnockout({ a: { lacks: { Anna: [3] }, awarded: [{ match: 'sf1', seat: 2 }] }, b: { lacks: { Finn: [17, 18] } } }),
  ];
  let seen = 0;
  for (const view of views) {
    const opts = options(true);
    const rows = knockoutList(view, { ...opts, viewerId: null, when: () => null }).rounds.flatMap((r) => r.balls.flatMap((b) => b.rows));
    for (const row of rows) {
      if (!row.open) continue;
      seen += 1;
      const sheet = matchSheet(view, row.open, opts)!;
      const winner = row.sides!.find((side) => side.won)?.name;
      expect(sheet.title).toBe(row.sides!.map((side) => side.name).join(' mot '));
      if (row.result === 'Likt') expect(sheet.result).toMatch(/^Likt etter hull (9|18)$/);
      else if (row.result) expect(sheet.result.startsWith(`${winner} vant ${row.result}`)).toBe(true);
      else if (winner) expect([sheet.result, sheet.why]).toEqual([`${winner} vant`, row.why]);
      else expect(sheet.result.replace(/ etter hull \d+$/, '').toLowerCase()).toBe(row.why.split(' · ')[1].toLowerCase());
      expect(sheet.decide).toEqual(row.decide);
    }
  }
  expect(seen).toBeGreaterThan(25);
});

describe('the same sheet from the board', () => {
  const words = { t: translator('no'), nameOf: (id: string) => id };
  type Drawn = NonNullable<Parameters<typeof drawnKnockout>[0]>;
  const overOf = ({ a, b, final, places }: Drawn): Record<string, DrawnBall | undefined> => ({ 'r1-1': a, 'r1-2': b, 'r2-1': final, 'r2-2': places });

  /** The phone's own answer for the ball, from the same strokes. */
  const resultOnPhone = (view: KnockoutView, gameId: string, drawn: Drawn) => {
    const { round, ball, players } = view.balls.find((b) => b.gameId === gameId)!;
    const seated = [...players].sort((x, y) => x.seat - y.seat).map((p) => p.userId) as unknown as typeof BALL_B;
    return drawnBall(round, ball, seated, overOf(drawn)[gameId]).result;
  };
  const LACKS = { Finn: [17, 18], Eva: [18] };

  it.each<[string, Drawn, string[]]>([
    ['round 1 is played out', {}, []],
    ['under way', { a: { through: 6 }, b: { through: 13 } }, ['Avgjør matchen']],
    ['no stroke yet', { a: { through: 0 }, b: { through: 0 } }, ['Avgjør matchen']],
    ['a match lacks strokes', { b: { lacks: LACKS } }, ['Avgjør matchen']],
    ['the organiser has decided one', { b: { lacks: LACKS, awarded: [{ match: 'final', seat: 3 }] } }, ['Endre valget']],
    ['round 2 is set up from the choice', { b: { lacks: LACKS, awarded: [{ match: 'final', seat: 3 }] }, final: { through: 0 }, places: { through: 0 } }, ['Avgjør matchen']],
    ['round 2 is played out', { final: {}, places: {} }, []],
    ['a stroke is corrected after round 2 was set up', { a: { cards: { Cato: Array<number>(18).fill(2) } }, final: { through: 0 } }, ['Avgjør matchen']],
  ])('%s', (_name, drawn, buttons) => {
    const view = drawnKnockout(drawn);
    const seen = new Set<string>();
    for (const canManage of [true, false]) {
      for (const { gameId, status, matches } of view.balls) {
        const sheets = boardSheets({ gameId, status, result: resultOnPhone(view, gameId, drawn), knockout: view, canManage }, words);
        for (const { id } of matches) {
          expect(sheets[id] ?? null).toEqual(matchSheet(view, { gameId, matchId: id }, options(canManage)));
          if (sheets[id]?.decide) seen.add(sheets[id].decide.text);
        }
      }
    }
    expect([...seen]).toEqual(buttons);
  });

  const ofBallB = (over: DrawnBall, known: { knockout: KnockoutView | null; canManage: boolean }) => {
    const { gameId, status, result } = drawnBall(1, 2, BALL_B, over);
    return boardSheets({ gameId, status, result, ...known }, words);
  };

  it('the phone does not know the knockout: every hole, and no button', () => {
    const sheets = ofBallB({ lacks: LACKS }, { knockout: null, canManage: true });
    expect(sheets.final).toEqual(sheetOf(drawnKnockout({ b: { lacks: LACKS } }), 'r1-2', 'final'));
    expect(ofBallB({ through: 0 }, { knockout: null, canManage: true })).toEqual({});
  });

  it('the strokes on the phone are newer than the knockout: the button goes when the match is won', () => {
    const knockout = drawnKnockout({ b: { lacks: LACKS } });
    expect(ofBallB({ lacks: LACKS }, { knockout, canManage: true }).final?.decide?.text).toBe('Avgjør matchen');
    expect(ofBallB({}, { knockout, canManage: true }).final).toMatchObject({ decide: null, why: null });
  });

  it('the correction is taken back on the phone: the sheet does not say it stands', () => {
    const corrected = { cards: { Geir: Array<number>(18).fill(2) } };
    const knockout = drawnKnockout({ b: corrected, final: { through: 0 } });
    expect(ofBallB(corrected, { knockout, canManage: false }).sf2?.corrected).toBe('Rettet etter at runde 2 ble satt opp');
    expect(ofBallB({}, { knockout, canManage: false }).sf2?.corrected).toBeNull();
  });

  it('four players: the names of the matches, and never a button', () => {
    const four = (over: DrawnBall) => {
      const { gameId, status, result } = drawnBall(1, 2, BALL_B, over);
      return boardSheets({ gameId, status, result: { ...result, bracket: undefined }, knockout: null, canManage: true }, words);
    };
    const done = four({});
    expect(Object.values(done).map((sheet) => sheet.about)).toEqual([
      'Semifinale · hull 1–9',
      'Semifinale · hull 1–9',
      'Finale · hull 10–18',
      'Bronsefinale · hull 10–18',
    ]);
    expect(head(done.sf1!)).toEqual({ title: 'Eva mot Hanne', about: 'Semifinale · hull 1–9', result: 'Eva vant 2&1 på hull 8', why: null, corrected: null });
    expect(done.sf1!.table!.after?.text).toBe('Avgjort på hull 8. Hull 9 teller ikke i matchen.');
    expect(Object.keys(four({ through: 5 }))).toEqual(['sf1', 'sf2']);
    expect(four({ through: 0 })).toEqual({});
    const open = four({ lacks: LACKS });
    expect(open.final).toMatchObject({ result: 'Eva leder med 1 hull etter hull 16', why: 'Hull 17 og 18 mangler slag.' });
    expect(Object.values(open).every((sheet) => sheet.decide === null)).toBe(true);
  });
});
