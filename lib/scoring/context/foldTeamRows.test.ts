import { describe, it, expect } from 'vitest';
import { cardModeOf, rowModeOf } from '../modes/types';
import {
  foldRowsOntoOwner,
  foldTeamRows,
  foldTeamScoreRows,
  type FoldRosterRow,
  type FoldScoreRow,
} from './foldTeamRows';

// #2067 — Type A-lås på regelen «lagets rader følger laget». I én-ball-
// formatene eier lag-kapteinen lagets rader. Trekkes kapteinen (kontosletting
// midt i runden, 0174), går eierskapet til neste medlem, men hullene som alt
// er ført, ligger igjen på den trukne. Foldingen legger dem på den nåværende
// eieren, slik at alle flatene leser ett sett rader.

const WD = '2026-09-17T10:00:00Z';

function roster(
  user_id: string,
  team_number: number | null,
  withdrawn_at: string | null = null,
): FoldRosterRow {
  return { user_id, team_number, withdrawn_at };
}

type Row = FoldScoreRow & { putts: number | null; enteredBy: string };

function row(
  userId: string,
  holeNumber: number,
  strokes: number | null,
  extra: Partial<Row> = {},
): Row {
  return { userId, holeNumber, strokes, putts: null, enteredBy: userId, ...extra };
}

/** Lag 1: kaptein `a` (trukket) + makker `b`. Lag 2: `c` + `d`, urørt. */
const ROSTER_CAPTAIN_WD: FoldRosterRow[] = [
  roster('a', 1, WD),
  roster('b', 1),
  roster('c', 2),
  roster('d', 2),
];

function holes(userId: string, from: number, to: number, strokes = 4): Row[] {
  const out: Row[] = [];
  for (let h = from; h <= to; h++) out.push(row(userId, h, strokes));
  return out;
}

function holeNumbersFor(rows: readonly FoldScoreRow[], userId: string): number[] {
  return rows
    .filter((r) => r.userId === userId)
    .map((r) => r.holeNumber)
    .sort((x, y) => x - y);
}

describe('foldTeamRows — ingen endring', () => {
  it('lar radene stå når formatet ikke deler lag-rad (best ball)', () => {
    const rows = [...holes('a', 1, 9), ...holes('b', 1, 9)];

    expect(
      foldTeamRows({ roster: ROSTER_CAPTAIN_WD, rows, mode: 'best_ball' }),
    ).toStrictEqual(rows);
  });

  it('lar radene stå når ingen på laget har trukket seg', () => {
    const rows = [...holes('a', 1, 9), ...holes('c', 1, 9)];

    expect(
      foldTeamRows({
        roster: [roster('a', 1), roster('b', 1), roster('c', 2), roster('d', 2)],
        rows,
        mode: 'texas_scramble',
      }),
    ).toStrictEqual(rows);
  });

  it('lar radene stå når hele laget har trukket seg (ingen eier å legge dem på)', () => {
    const rows = holes('a', 1, 9);

    expect(
      foldTeamRows({
        roster: [roster('a', 1, WD), roster('b', 1, WD)],
        rows,
        mode: 'texas_scramble',
      }),
    ).toStrictEqual(rows);
  });

  it('gir tom liste for tomme rader', () => {
    expect(
      foldTeamRows({ roster: ROSTER_CAPTAIN_WD, rows: [], mode: 'texas_scramble' }),
    ).toStrictEqual([]);
  });

  it('ignorerer spillere uten lag', () => {
    const rows = holes('x', 1, 3);

    expect(
      foldTeamRows({
        roster: [roster('x', null, WD), roster('y', null)],
        rows,
        mode: 'texas_scramble',
      }),
    ).toStrictEqual(rows);
  });
});

describe('foldTeamRows — trukket kaptein', () => {
  it('legger kapteinens førte hull på den nye eieren', () => {
    const folded = foldTeamRows({
      roster: ROSTER_CAPTAIN_WD,
      rows: holes('a', 1, 9),
      mode: 'texas_scramble',
    });

    expect(holeNumbersFor(folded, 'b')).toStrictEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(holeNumbersFor(folded, 'a')).toStrictEqual([]);
  });

  it('slår sammen de gamle hullene med dem den nye eieren fører videre', () => {
    const folded = foldTeamRows({
      roster: ROSTER_CAPTAIN_WD,
      rows: [...holes('a', 1, 9), ...holes('b', 10, 12, 5)],
      mode: 'texas_scramble',
    });

    expect(holeNumbersFor(folded, 'b')).toStrictEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    ]);
    expect(folded.find((r) => r.holeNumber === 11)?.strokes).toBe(5);
  });

  it('lar en retting den nye eieren gjør, slå den gamle verdien', () => {
    const folded = foldTeamRows({
      roster: ROSTER_CAPTAIN_WD,
      rows: [...holes('a', 1, 9), row('b', 5, 7)],
      mode: 'texas_scramble',
    });

    const hole5 = folded.filter((r) => r.holeNumber === 5);
    expect(hole5).toStrictEqual([row('b', 5, 7)]);
  });

  it('viser den gamle verdien når den nye eierens rad er tømt («Angre»)', () => {
    const folded = foldTeamRows({
      roster: ROSTER_CAPTAIN_WD,
      rows: [row('a', 5, 4), row('b', 5, null)],
      mode: 'texas_scramble',
    });

    expect(folded).toStrictEqual([row('b', 5, 4, { enteredBy: 'a' })]);
  });

  it('bruker den gamle radens slag og den nye radens putter når den nye bare har putter', () => {
    const folded = foldTeamRows({
      roster: ROSTER_CAPTAIN_WD,
      rows: [row('a', 5, 4, { putts: 1 }), row('b', 5, null, { putts: 2 })],
      mode: 'texas_scramble',
    });

    expect(folded).toStrictEqual([row('b', 5, 4, { putts: 2, enteredBy: 'a' })]);
  });

  it('lar putter følge den gamle raden når den nye raden verken har slag eller putter', () => {
    const folded = foldTeamRows({
      roster: ROSTER_CAPTAIN_WD,
      rows: [row('a', 5, 4, { putts: 1 }), row('b', 5, null)],
      mode: 'texas_scramble',
    });

    expect(folded).toStrictEqual([row('b', 5, 4, { putts: 1, enteredBy: 'a' })]);
  });

  it('beholder radens øvrige felt', () => {
    const folded = foldTeamRows({
      roster: ROSTER_CAPTAIN_WD,
      rows: [row('a', 3, 6, { putts: 2, enteredBy: 'b' })],
      mode: 'texas_scramble',
    });

    expect(folded).toStrictEqual([row('b', 3, 6, { putts: 2, enteredBy: 'b' })]);
  });

  it('rører ikke de andre lagene', () => {
    const other = holes('c', 1, 9, 3);
    const folded = foldTeamRows({
      roster: ROSTER_CAPTAIN_WD,
      rows: [...holes('a', 1, 2), ...other],
      mode: 'texas_scramble',
    });

    expect(folded.filter((r) => r.userId === 'c')).toStrictEqual(other);
  });

  it('holder én rad per hull også når den gamle raden står etter den nye', () => {
    const folded = foldTeamRows({
      roster: ROSTER_CAPTAIN_WD,
      rows: [row('b', 5, 7), row('a', 5, 4)],
      mode: 'texas_scramble',
    });

    expect(folded).toStrictEqual([row('b', 5, 7)]);
  });

  it.each([
    'ambrose',
    'florida_scramble',
    'foursomes_matchplay',
    'greensome_matchplay',
    'chapman_matchplay',
    'gruesome_matchplay',
  ] as const)('gjelder også %s', (mode) => {
    const folded = foldTeamRows({
      roster: ROSTER_CAPTAIN_WD,
      rows: holes('a', 1, 3),
      mode,
    });

    expect(holeNumbersFor(folded, 'b')).toStrictEqual([1, 2, 3]);
  });
});

describe('foldTeamRows — patsome bytter form på hull 7', () => {
  it('lar kapteinens egen ball på hull 1–6 ligge, og folder hull 7 og utover', () => {
    const folded = foldTeamRows({
      roster: ROSTER_CAPTAIN_WD,
      rows: [...holes('a', 1, 9), ...holes('b', 1, 6, 5)],
      mode: 'patsome',
    });

    expect(holeNumbersFor(folded, 'a')).toStrictEqual([1, 2, 3, 4, 5, 6]);
    expect(holeNumbersFor(folded, 'b')).toStrictEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(folded.filter((r) => r.userId === 'b' && r.holeNumber <= 6)).toStrictEqual(
      holes('b', 1, 6, 5),
    );
  });
});

describe('foldTeamRows — flere trukne på samme lag', () => {
  it('lar den siste eieren (lex-største trukne) vinne over den første', () => {
    // a eide raden til a ble trukket, så b til b ble trukket, nå c.
    const folded = foldTeamRows({
      roster: [roster('a', 1, WD), roster('b', 1, WD), roster('c', 1)],
      rows: [row('a', 5, 4), row('b', 5, 6), row('a', 2, 3), row('b', 11, 5)],
      mode: 'texas_scramble',
    });

    expect(folded).toStrictEqual([
      row('c', 5, 6, { enteredBy: 'b' }),
      row('c', 2, 3, { enteredBy: 'a' }),
      row('c', 11, 5, { enteredBy: 'b' }),
    ]);
  });

  it('lar et trukket ikke-kapteins-medlem uten lag-rader stå urørt', () => {
    const rows = holes('a', 1, 9);

    expect(
      foldTeamRows({
        roster: [roster('a', 1), roster('b', 1, WD)],
        rows,
        mode: 'texas_scramble',
      }),
    ).toStrictEqual(rows);
  });
});

// #3174: `a` (lavest id) trekker seg før start, hull 1–4 føres på `b`, og arrangøren
// angrer trekket. `a` eier raden igjen, og ingen er trukket.
describe('foldTeamRows — angret trekk på et påbegynt rundekort', () => {
  const mode = cardModeOf('solo_strokeplay', {
    kind: 'solo_strokeplay',
    team_size: 1,
    team_ball: [{ from: 1, to: 9, format: 'greensome_matchplay' }],
  });
  const back = [roster('a', 1), roster('b', 1), roster('c', 2), roster('d', 2)];

  it('legger hullene makkeren førte, på eieren som er tilbake', () => {
    const folded = foldTeamRows({ roster: back, rows: holes('b', 1, 4), mode });

    expect(holeNumbersFor(folded, 'a')).toStrictEqual([1, 2, 3, 4]);
    expect(holeNumbersFor(folded, 'b')).toStrictEqual([]);
  });

  it('lar en retting på eierens rad vinne, og nye hull stå ved siden av', () => {
    const folded = foldTeamRows({ roster: back, rows: [...holes('b', 1, 4), row('a', 2, 7), row('a', 5, 3)], mode });

    expect(folded.map((r) => [r.userId, r.holeNumber, r.strokes])).toStrictEqual([
      ['a', 1, 4],
      ['a', 2, 7],
      ['a', 3, 4],
      ['a', 4, 4],
      ['a', 5, 3],
    ]);
  });

  it('rører ikke hullene der alle slår sin egen ball', () => {
    const rows = [row('a', 10, 5), row('b', 10, 4)];

    expect(foldTeamRows({ roster: back, rows, mode })).toStrictEqual(rows);
  });

  it('gjelder også matchen som leser kortet, med lagets kaptein som mål', () => {
    const folded = foldTeamRows({
      roster: back,
      rows: holes('b', 1, 4),
      mode: rowModeOf('greensome_matchplay', true),
      onto: 'teamCaptain',
    });

    expect(holeNumbersFor(folded, 'a')).toStrictEqual([1, 2, 3, 4]);
  });

  // I et vanlig spill kan ikke et trekk angres etter start. En aktiv spiller med
  // egne slag på et delt hull er da flyttet hit fra et annet lag, og slagene er
  // det gamle lagets.
  it.each(['texas_scramble', 'patsome', 'greensome_matchplay'] as const)(
    'gjelder ikke et vanlig spill (%s): slagene til en spiller som byttet lag, er ikke lagets',
    (gameMode) => {
      const rows = [row('a', 8, 4), row('b', 9, 3)];
      const mode = rowModeOf(gameMode, false);

      expect(mode).toBe(gameMode);
      expect(foldTeamRows({ roster: back, rows, mode })).toStrictEqual(rows);
    },
  );
});

describe('foldTeamRows — onto: teamCaptain', () => {
  it('legger lagets rader på lagets kaptein blant ALLE medlemmer, også den trukne', () => {
    const folded = foldTeamRows({
      roster: ROSTER_CAPTAIN_WD,
      rows: [...holes('a', 1, 9), ...holes('b', 10, 12, 5), row('b', 5, 7)],
      mode: 'texas_scramble',
      onto: 'teamCaptain',
    });

    expect(holeNumbersFor(folded, 'a')).toStrictEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    ]);
    expect(holeNumbersFor(folded, 'b')).toStrictEqual([]);
    expect(folded.find((r) => r.holeNumber === 5)?.strokes).toBe(7);
  });

  it('beholder eierens putter også når kapteinens gamle rad vinner og ligger på kapteinen', () => {
    const folded = foldTeamRows({
      roster: ROSTER_CAPTAIN_WD,
      rows: [row('a', 5, 4, { putts: 1 }), row('b', 5, null, { putts: 2 })],
      mode: 'texas_scramble',
      onto: 'teamCaptain',
    });

    expect(folded).toStrictEqual([row('a', 5, 4, { putts: 2 })]);
  });
});

describe('foldTeamScoreRows — snake_case-rader fra PostgREST', () => {
  it('folder og gir radene tilbake med user_id byttet og feltene i behold', () => {
    const folded = foldTeamScoreRows({
      roster: ROSTER_CAPTAIN_WD,
      rows: [
        { user_id: 'a', hole_number: 1, strokes: 4, entered_by: 'b' },
        { user_id: 'b', hole_number: 2, strokes: 5, entered_by: 'b' },
      ],
      mode: 'texas_scramble',
    });

    expect(folded).toStrictEqual([
      { user_id: 'b', hole_number: 1, strokes: 4, entered_by: 'b' },
      { user_id: 'b', hole_number: 2, strokes: 5, entered_by: 'b' },
    ]);
  });

  it('regner rader uten strokes-felt som førte (kalleren har filtrert på slag)', () => {
    const folded = foldTeamScoreRows({
      roster: ROSTER_CAPTAIN_WD,
      rows: [
        { user_id: 'a', hole_number: 1 },
        { user_id: 'b', hole_number: 1 },
      ],
      mode: 'texas_scramble',
    });

    expect(folded).toStrictEqual([{ user_id: 'b', hole_number: 1 }]);
  });

  it('skriver eierens putter tilbake på raden', () => {
    const folded = foldTeamScoreRows({
      roster: ROSTER_CAPTAIN_WD,
      rows: [
        { user_id: 'a', hole_number: 1, strokes: 4, putts: 1 },
        { user_id: 'b', hole_number: 1, strokes: null, putts: 2 },
      ],
      mode: 'texas_scramble',
    });

    expect(folded).toStrictEqual([
      { user_id: 'b', hole_number: 1, strokes: 4, putts: 2 },
    ]);
  });

  it('gir de samme radobjektene tilbake når ingenting foldes', () => {
    const rows = [{ user_id: 'c', hole_number: 1, strokes: 4 }];
    const folded = foldTeamScoreRows({
      roster: ROSTER_CAPTAIN_WD,
      rows,
      mode: 'texas_scramble',
    });

    expect(folded[0]).toBe(rows[0]);
  });
});

describe('foldRowsOntoOwner — én eier sett fra seeren', () => {
  it('folder den tidligere eierens hull inn på eieren', () => {
    const folded = foldRowsOntoOwner(
      [...holes('a', 1, 2), row('b', 2, 6)],
      'texas_scramble',
      'b',
      ['a'],
    );

    expect(folded).toStrictEqual([row('b', 1, 4, { enteredBy: 'a' }), row('b', 2, 6)]);
  });

  it('lar radene stå uten tidligere eiere', () => {
    const rows = holes('a', 1, 2);
    expect(foldRowsOntoOwner(rows, 'texas_scramble', 'b', [])).toStrictEqual(rows);
  });

  it('lar radene stå uten eier, også med tidligere eiere', () => {
    const rows = holes('a', 1, 2);
    expect(foldRowsOntoOwner(rows, 'texas_scramble', null, ['a'])).toStrictEqual(rows);
  });

  it('sorterer de tidligere eierne selv, siste eier først', () => {
    const folded = foldRowsOntoOwner(
      [row('a', 5, 4), row('b', 5, 6)],
      'texas_scramble',
      'c',
      ['a', 'b'],
    );

    expect(folded).toStrictEqual([row('c', 5, 6, { enteredBy: 'b' })]);
  });
});
