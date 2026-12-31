import type { RoundCardMatch } from '../../../../lib/cup/matchStanding';
import type { LocalScore } from '../data/db';
import type { GameBundle } from '../data/gameBundle';
import { roundMatch } from '../test/roundCardFixtures';
import { holeMatches, matchOverview, ownSideFirst, seatStrokes } from './roundMatches';
import {
  decidedLine,
  finishedLine,
  marginText,
  seatStrokesText,
  sheetSubtitle,
  standingsLine,
  standingText,
  strokeReceiversLine,
} from './roundMatchesCopy';

// Type A (#3174): hva hullsiden og «Matchene dine» sier. Reglene bak stillingen
// har sin egen test (`lib/cup/matchStanding.test.ts`).

const HOLES = Array.from({ length: 18 }, (_, i) => ({
  holeNumber: i + 1, parMens: 4, parLadies: 4, parJuniors: 4, strokeIndex: i + 1,
}));
const NAMES = ['Selma', 'Aksel', 'Tuva', 'Even'];
const HCP: Record<string, number> = { selma: 0, aksel: 5, tuva: 0, even: 5 };

const match = (mode: string, from: number, to: number, side1: string[], side2: string[]) =>
  roundMatch(mode, from, to, side1, side2, HCP);

/** Runden startet uten matchen, så den har ingen handicap ennå. */
const left = (base: RoundCardMatch): RoundCardMatch => ({
  ...base,
  status: 'scheduled',
  players: base.players.map((p) => ({ ...p, courseHandicap: null, rawCourseHandicap: null })),
});

const bundle = (matches: RoundCardMatch[], status = 'active') =>
  ({
    game: { status, isRoundCard: true },
    holes: HOLES,
    players: NAMES.map((name) => ({ userId: name.toLowerCase(), name, nickname: null, withdrawnAt: null })),
    roundMatches: { cupName: 'Vårcupen', matches },
  }) as unknown as GameBundle;

/** Alle fire fører de samme hullene; hvert tall er spillerens slag hull for hull. */
const card = (rows: Record<string, number[]>, first = 1) =>
  Object.entries(rows).flatMap(([userId, strokes]) =>
    strokes.map((n, i) => ({ userId, holeNumber: first + i, strokes: n })),
  ) as unknown as LocalScore[];

// Tegningens fem matcher på hull 5 (`3174-runde8`).
const FIVE = [
  match('fourball_matchplay', 1, 18, ['selma', 'aksel'], ['tuva', 'even']),
  match('fourball_matchplay', 4, 6, ['selma', 'aksel'], ['tuva', 'even']),
  match('singles_matchplay', 1, 9, ['selma'], ['even']),
  match('singles_matchplay', 1, 6, ['selma'], ['tuva']),
  match('singles_matchplay', 5, 5, ['selma'], ['even']),
];
const FOUR_HOLES = card({ selma: [4, 4, 4, 4], aksel: [5, 5, 5, 5], tuva: [4, 4, 5, 4], even: [5, 4, 5, 5] });

describe('matchene på hullet', () => {
  it('fem matcher står på én linje, med stillingen etter hullet før', () => {
    const here = holeMatches(bundle(FIVE), FOUR_HOLES, 'selma', 5)!;
    expect(here.compact).toBe(true);
    expect(sheetSubtitle(here.through)).toBe('Stillingen etter hull 4');
    expect(here.rows.map((r) => [r.type, r.holes, r.against, r.strokes])).toEqual([
      ['Best ball', 'hele runden', 'Med Aksel mot Tuva / Even', 'Aksel og Even får 1 slag'],
      ['Best ball', 'hull 4–6', 'Med Aksel mot Tuva / Even', 'Aksel og Even får 1 slag'],
      ['Singel', 'hull 1–9', 'Mot Even', 'Even får 1 slag'],
      ['Singel', 'hull 1–6', 'Mot Tuva', 'Ingen får slag'],
      ['Singel', 'hull 5', 'Mot Even', 'Even får 1 slag'],
    ]);
    expect(standingText(here.rows[4]!.standing, 1)).toBe('Starter nå');
  });

  describe('siste fulle hull ligger langt bak hullet som vises', () => {
    const played = (ids: string[], strokes: number, first: number, last: number) =>
      card(Object.fromEntries(ids.map((id) => [id, Array(last - first + 1).fill(strokes)])), first);
    const single = (from: number, to: number) => match('singles_matchplay', from, to, ['selma'], ['tuva']);
    const texts = (scores: LocalScore[], viewed: number, matches: RoundCardMatch[]) => {
      const here = holeMatches(bundle(matches), scores, 'selma', viewed)!;
      return [sheetSubtitle(here.through), ...here.rows.map((row) => `${row.holes}: ${standingText(row.standing, 1)}`)];
    };

    // Likt på 1–4. Even sluttet der, uten å levere. Selma vinner hvert hull etter det.
    it.each([
      [7, 7, ['hele runden: 3 opp', 'hull 5–9: Vant 3&2']],
      [10, 9, ['hele runden: 5 opp', 'hull 10–18: Starter nå']],
      [10, 10, ['hele runden: 6 opp', 'hull 10–18: 1 opp']],
      [18, 18, ['hele runden: Vant 8&6', 'hull 10–18: Vant 5&4']],
    ])('én sluttet å føre etter hull 4: på hull %i, ført til og med %i, står stillingen nå', (viewed, to, rows) => {
      const scores = [
        ...played(['selma', 'aksel', 'tuva', 'even'], 4, 1, 4),
        ...played(['selma'], 3, 5, to),
        ...played(['aksel', 'tuva'], 4, 5, to),
      ];
      expect(texts(scores, viewed, [single(1, 18), single(5, 9), single(10, 18)])).toEqual(['Stillingen nå', ...rows]);
    });

    it.each([9, 10])('start på hull 10 og alle 18 ført: på hull %i teller også seirene på 10 og 11', (viewed) => {
      const all = ['selma', 'aksel', 'tuva', 'even'];
      const scores = [
        ...played(['selma'], 5, 5, 5),
        ...played(['selma'], 3, 10, 11),
        ...played(['selma'], 4, 1, 4),
        ...played(['selma'], 4, 6, 9),
        ...played(['selma'], 4, 12, 18),
        ...played(all.slice(1), 4, 1, 18),
      ];
      expect(texts(scores, viewed, [single(1, 18)])).toEqual(['Stillingen nå', 'hele runden: Vant 1 opp']);
    });

    it('to er ett hull foran i en vanlig runde: stillingen er etter hullet alle har', () => {
      const scores = [...FOUR_HOLES, ...played(['selma'], 3, 5, 5), ...played(['tuva'], 4, 5, 5)];
      expect(texts(scores, 5, [single(1, 18)])).toEqual(['Stillingen etter hull 4', 'hele runden: 1 opp']);
    });
  });

  it.each([
    ['matchens første hull midt i runden', 5, match('singles_matchplay', 5, 9, ['selma'], ['tuva']), '1 opp'],
    ['en match på ett hull som alt er vunnet', 5, match('singles_matchplay', 5, 5, ['selma'], ['tuva']), 'Vant 1 opp'],
    ['hull 1 for en match over hele runden', 1, match('singles_matchplay', 1, 18, ['selma'], ['tuva']), '1 opp'],
  ])('to av fire har ført hullet: matchen starter ikke nå, %s', (_navn, viewed, own, text) => {
    const before = viewed === 5 ? FOUR_HOLES : [];
    const here = holeMatches(bundle([own]), [...before, ...card({ selma: [3], tuva: [5] }, viewed)], 'selma', viewed)!;
    expect(sheetSubtitle(here.through)).toBe('Stillingen nå');
    expect(standingText(here.rows[0]!.standing, 1)).toBe(text);
  });

  it('når alle har score på hullet, gjelder stillingen etter det', () => {
    const scores = [...FOUR_HOLES, ...card({ selma: [3], aksel: [5], tuva: [4], even: [5] }, 5)];
    expect(holeMatches(bundle(FIVE), scores, 'selma', 5)!.through).toBe(5);
  });

  it('en gruppe som startet på hull 10, får stillingen nå', () => {
    const scores = card({ selma: [4], aksel: [4], tuva: [5], even: [5] }, 10);
    const here = holeMatches(bundle([FIVE[0]!]), scores, 'selma', 1)!;
    expect(sheetSubtitle(here.through)).toBe('Stillingen nå');
    expect(standingText(here.rows[0]!.standing, 1)).toBe('1 opp');
  });

  it('to matcher har hver sin rute, og like navn skilles med hullene', () => {
    const two = [FIVE[0]!, FIVE[1]!];
    const here = holeMatches(bundle(two), [], 'selma', 5)!;
    expect(here.compact).toBe(false);
    expect(here.rows.map((r) => r.label)).toEqual(['Best ball · hele runden', 'Best ball · hull 4–6']);
    expect(holeMatches(bundle([FIVE[0]!, FIVE[2]!]), [], 'selma', 5)!.rows.map((r) => r.label)).toEqual([
      'Best ball', 'Mot Even',
    ]);
  });

  it('raden sier hvor mange av matchene spilleren får slag i', () => {
    // Even mot Aksel: likt handicap, så ingen slag der. Mot Selma får Even ett.
    const mixed = [
      match('singles_matchplay', 1, 9, ['selma'], ['even']),
      match('singles_matchplay', 1, 9, ['aksel'], ['even']),
    ];
    expect(seatStrokesText(seatStrokes(bundle(mixed), 'even', 5))?.text).toBe('Får 1 slag i 1 av 2 matcher');
    expect(seatStrokesText(seatStrokes(bundle(FIVE), 'even', 5))?.text).toBe('Får 1 slag');
    expect(seatStrokesText(seatStrokes(bundle(FIVE), 'selma', 5))).toBeNull();
  });

  describe('en match som ikke er startet', () => {
    const against = (view: ReturnType<typeof holeMatches>) => view?.rows.map((r) => r.against);
    const running = match('singles_matchplay', 1, 9, ['selma'], ['even']);
    const unstarted = left(match('singles_matchplay', 1, 18, ['aksel'], ['even']));
    const both = [running, unstarted];

    it.each(['active', 'finished'])('står ikke på hullet når runden er %s', (status) => {
      expect(against(holeMatches(bundle(both, status), FOUR_HOLES, 'even', 5))).toEqual(['Mot Selma']);
      expect(holeMatches(bundle(both, status), FOUR_HOLES, 'aksel', 5)).toBeNull();
      expect(holeMatches(bundle(both, status), FOUR_HOLES, 'even', 12)).toBeNull();
    });

    it.each(['active', 'finished'])('holder ikke slagene i den andre igjen når runden er %s', (status) => {
      expect(seatStrokesText(seatStrokes(bundle(both, status), 'even', 5))?.text).toBe('Får 1 slag');
      expect(seatStrokes(bundle(both, status), 'aksel', 5)).toBeNull();
    });

    it('er med på hullet før runden starter', () => {
      expect(against(holeMatches(bundle(both.map(left), 'scheduled'), [], 'even', 5))).toEqual(['Mot Selma', 'Mot Aksel']);
    });

    it('kommer inn med stillingen etter slagene som alt er ført, når den startes', () => {
      const late = match('singles_matchplay', 1, 18, ['selma'], ['tuva']);
      const scores = [...card({ selma: [4, 4], tuva: [5, 5], aksel: [4, 4], even: [4, 4] })];
      expect(holeMatches(bundle([left(late)]), scores, 'selma', 3)).toBeNull();
      const [row] = holeMatches(bundle([late]), scores, 'selma', 3)!.rows;
      expect(standingText(row!.standing, 1)).toBe('2 opp');
    });
  });
});

describe('matchene dine på spillets side', () => {
  it('deler i de som går, de ferdige og de som ikke har startet', () => {
    const matches = [
      ...FIVE,
      match('singles_matchplay', 10, 18, ['selma'], ['tuva']),
      match('singles_matchplay', 7, 9, ['selma'], ['even']),
      match('singles_matchplay', 1, 4, ['aksel'], ['even']),
    ];
    const view = matchOverview(bundle(matches), FOUR_HOLES, 'selma');
    expect(view.through).toBe(4);
    // Matchen på hull 5 er den neste som spilles, så den står blant dem som går.
    expect(view.now.map((r) => r.holes)).toEqual(['hele runden', 'hull 4–6', 'hull 1–9', 'hull 1–6', 'hull 5']);
    expect(view.notStarted.map((r) => r.holes)).toEqual(['hull 10–18', 'hull 7–9']);
    expect(view.nextStart).toBe(7);
    expect(view.many).toBe(true);
  });

  it('har de to i en singel ført et hull de andre ikke har, venter stillingen, så den stemmer med hullet i linja', () => {
    const even = card({ selma: [4, 4], aksel: [4, 4], tuva: [4, 4], even: [4, 4] });
    const single = match('singles_matchplay', 1, 9, ['selma'], ['tuva']);
    const ahead = matchOverview(bundle([single]), [...even, ...card({ selma: [3], tuva: [5] }, 3)], 'selma');
    expect(ahead.through).toBe(2);
    expect(standingText(ahead.now[0]!.standing, 1)).toBe('Likt');
    const all = matchOverview(bundle([single]), [...even, ...card({ selma: [3], tuva: [5], aksel: [4], even: [4] }, 3)], 'selma');
    expect(all.through).toBe(3);
    expect(standingText(all.now[0]!.standing, 1)).toBe('1 opp');
  });

  describe('en i gruppa har sluttet å føre', () => {
    const late = match('singles_matchplay', 3, 6, ['selma'], ['tuva']);
    const scores = [
      ...card({ selma: [4, 4, 3], tuva: [4, 4, 5], aksel: [4, 4, 4], even: [4, 4] }),
    ];

    it('matchen de to andre spiller, viser stillingen nå', () => {
      const view = matchOverview(bundle([late]), scores, 'selma');
      expect(view.through).toBe(2);
      expect(view.now[0]).toMatchObject({ standingNow: true });
      expect(standingText(view.now[0]!.standing, 1)).toBe('1 opp');
    });

    it('har hen levert kortet, venter ingen på hen', () => {
      const base = bundle([late]);
      const delivered = {
        ...base,
        players: base.players.map((p) => (p.userId === 'even' ? { ...p, submittedAt: '2026-12-31T12:00:00Z' } : p)),
      } as GameBundle;
      const view = matchOverview(delivered, scores, 'selma');
      expect(view.through).toBe(3);
      expect(view.now[0]!.standingNow).toBe(false);
    });
  });

  it('starten er ukjent mot slutten: ingen hull i linja, og matchen på hullene som står igjen, er den neste', () => {
    const played = (to: number, first: number) =>
      card(Object.fromEntries(['selma', 'aksel', 'tuva', 'even'].map((id) => [id, Array(to).fill(4)])), first);
    const last = match('singles_matchplay', 9, 9, ['selma'], ['tuva']);
    const view = matchOverview(bundle([last]), [...played(9, 10), ...played(8, 1)], 'selma');
    expect(view.through).toBeNull();
    expect(view.now.map((r) => r.holes)).toEqual(['hull 9']);
  });

  it('har gruppa hoppet over hull, er den neste matchen den på hullet etter det høyeste', () => {
    const played = (to: number, first: number) =>
      card(Object.fromEntries(['selma', 'aksel', 'tuva', 'even'].map((id) => [id, Array(to).fill(4)])), first);
    const early = match('singles_matchplay', 6, 9, ['selma'], ['tuva']);
    const last = match('singles_matchplay', 16, 18, ['selma'], ['tuva']);
    const view = matchOverview(bundle([early, last]), [...played(5, 1), ...played(6, 10)], 'selma');
    expect(view.through).toBeNull();
    expect(view.now.map((r) => r.holes)).toEqual(['hull 16–18']);
    // Bare én har ført hull 15: gruppa er på 15, ikke 16.
    const on15 = match('singles_matchplay', 15, 15, ['aksel'], ['even']);
    const partly = [...played(5, 1), ...played(5, 10), ...card({ selma: [4] }, 15)];
    const byAksel = matchOverview(bundle([on15, match('singles_matchplay', 16, 18, ['aksel'], ['even'])]), partly, 'aksel');
    expect(byAksel.now.map((r) => r.holes)).toEqual(['hull 15']);
  });

  it('en match som ikke er startet, står ikke blant dem som går, og er ikke den neste', () => {
    const view = (matches: RoundCardMatch[], status = 'active') => {
      const scores = status === 'active' ? FOUR_HOLES : [];
      const { now, notStarted, nextStart } = matchOverview(bundle(matches, status), scores, 'selma');
      return { now: now.map((r) => r.holes), notStarted: notStarted.map((r) => r.holes), nextStart };
    };
    const later = match('singles_matchplay', 10, 18, ['selma'], ['tuva']);
    expect(view([FIVE[2]!, left(FIVE[4]!), later])).toEqual({
      now: ['hull 1–9'], notStarted: ['hull 5', 'hull 10–18'], nextStart: 10,
    });
    expect(view([FIVE[2]!, left({ ...FIVE[4]!, scoreVisibility: 'reveal' })]).nextStart).toBeNull();
    // Før runden starter, er alle planlagt, og den første er den neste.
    expect(view([left(later), left(FIVE[2]!)], 'scheduled').nextStart).toBe(1);
  });

  it('uten handicap er stillingen ukjent, men bare matchene på hullet går nå', () => {
    const noHandicap = (base: RoundCardMatch) => ({ ...left(base), status: 'active' });
    const later = match('singles_matchplay', 13, 18, ['selma'], ['tuva']);
    const view = matchOverview(bundle([FIVE[2]!, later].map(noHandicap)), FOUR_HOLES, 'selma');
    expect(view.now.map((r) => r.holes)).toEqual(['hull 1–9']);
    expect(view.notStarted.map((r) => r.holes)).toEqual(['hull 13–18']);
    expect(view.nextStart).toBe(13);
  });

  it.each([
    ['ni hull ført, neste er 10', 9, { now: ['hull 1–9', 'hull 10–18'], notStarted: ['hull 13–18'] }],
    ['alle 18 ført', 18, { now: ['hull 1–9', 'hull 10–18', 'hull 13–18'], notStarted: [] }],
  ])('en match med ukjent stilling som alt er spilt, er begynt: %s', (_name, played, expected) => {
    const fours = Array<number>(played).fill(4);
    const unknown = [[1, 9], [10, 18], [13, 18]].map(([from, to]) => ({
      ...left(match('greensome_matchplay', from!, to!, ['selma', 'aksel'], ['tuva', 'even'])), status: 'active',
    }));
    const { now, notStarted } = matchOverview(
      bundle(unknown), card({ selma: fours, aksel: fours, tuva: fours, even: fours }), 'selma',
    );
    expect({ now: now.map((r) => r.holes), notStarted: notStarted.map((r) => r.holes) }).toEqual(expected);
  });

  it('en ferdig runde har ingen matcher som går', () => {
    const view = matchOverview(bundle(FIVE, 'finished'), FOUR_HOLES, 'selma');
    expect([view.now.length, view.notStarted.length, view.finished.length]).toEqual([0, 0, 5]);
  });
});

describe('en spiller trakk seg før start', () => {
  /** Matchen startet aldri: ingen handicap, og utfallet kommer fra serveren. */
  const cancelled = (
    base: RoundCardMatch,
    winnerSide: 1 | 2 | 'tied',
    withdrawnUserIds = ['tuva'],
    playOnPending = false,
  ): RoundCardMatch => ({
    ...base,
    status: 'scheduled',
    withdrawal: { winnerSide, withdrawnUserIds, playOnPending },
    players: base.players.map((p) => ({ ...p, courseHandicap: null, rawCourseHandicap: null })),
  });
  const MATCHES = [cancelled(FIVE[0]!, 'tied'), FIVE[2]!, cancelled(FIVE[3]!, 1)];

  it('hullsiden viser bare matchen som spilles, og slagene i den', () => {
    const here = holeMatches(bundle(MATCHES), FOUR_HOLES, 'selma', 1)!;
    expect(here.rows.map((r) => [r.label, r.strokes])).toEqual([['Mot Even', 'Even får 1 slag']]);
    expect(seatStrokesText(seatStrokes(bundle(MATCHES), 'even', 1))?.text).toBe('Får 1 slag');
    expect(holeMatches(bundle([MATCHES[0]!]), FOUR_HOLES, 'selma', 1)).toBeNull();
  });

  it('matchene dine har dem blant de ferdige, med poengene', () => {
    const view = matchOverview(bundle(MATCHES), FOUR_HOLES, 'selma');
    expect(view.now.map((r) => r.against)).toEqual(['Mot Even']);
    expect(view.finished.map(finishedLine)).toEqual([
      'Delt · Tuva trakk seg',
      'Du vant på walkover · Tuva trakk seg',
    ]);
    expect(view.tally).toEqual({ won: 1, tied: 1, lost: 0, points: 1.5 });
  });

  it('kan arrangøren fortsatt la makkeren spille alene, venter valget', () => {
    const waiting = [cancelled(FIVE[0]!, 1, ['tuva'], true)];
    const line = (status: string) =>
      matchOverview(bundle(waiting, status), FOUR_HOLES, 'selma').finished.map(finishedLine);
    expect(line('active')).toEqual(['Valg venter · Tuva trakk seg']);
    expect(line('finished')).toEqual(['Dere vant på walkover · Tuva trakk seg']);
  });

  it('den som trakk seg, leser det om seg selv', () => {
    const view = matchOverview(bundle([MATCHES[2]!]), FOUR_HOLES, 'tuva');
    expect(view.finished.map(finishedLine)).toEqual(['Du tapte på walkover · du trakk deg']);
    expect(standingText(view.finished[0]!.standing, 2)).toBe('Tapte');
  });

  it('er makkeren igjen alene, får den som trakk seg ingen slag i linja', () => {
    const alone: RoundCardMatch = {
      ...FIVE[0]!,
      players: FIVE[0]!.players.map((p) => (p.userId === 'even' ? { ...p, withdrawnAt: '2026-09-09T20:00:00Z' } : p)),
    };
    expect(holeMatches(bundle([alone]), FOUR_HOLES, 'selma', 1)!.rows[0]!.strokes).toBe('Aksel får 1 slag');
  });
});

describe('tekstene', () => {
  const decided = (winnerSide: 1 | 2 | 'tied', formatted: string) =>
    ({ state: 'decided', unit: 'holes', winnerSide, margin: 1, formatted }) as const;

  it('stillingen sett fra hver side', () => {
    const lead = { state: 'ongoing', unit: 'holes', lead: 2 } as const;
    expect([standingText(lead, 1), standingText(lead, 2)]).toEqual(['2 opp', '2 ned']);
    const strokes = { state: 'ongoing', unit: 'strokes', lead: -2 } as const;
    expect([standingText(strokes, 1), standingText(strokes, 2)]).toEqual(['2 slag bak', '2 slag foran']);
    expect(standingText({ ...lead, lead: 0 }, 2)).toBe('Likt');
  });

  it('en avgjort match', () => {
    expect(marginText('1up')).toBe('1 opp');
    expect(decidedLine(decided(1, '4&2'), 1, true)).toBe('Du vant 4&2');
    expect(decidedLine(decided(1, '2up'), 2, false)).toBe('Dere tapte 2 opp');
    expect(decidedLine(decided('tied', 'AS'), 1, true)).toBe('Delt');
    expect(
      decidedLine({ state: 'decided', unit: 'strokes', winnerSide: 1, margin: 3, formatted: '31–34' }, 1, false),
    ).toBe('Dere vant med 3 slag');
  });

  it('linja teller bare det som finnes', () => {
    const row = (standing: Parameters<typeof standingText>[0]) => ({ standing, side: 1 as const });
    const at = (lead: number) => row({ state: 'ongoing', unit: 'holes', lead });
    expect(standingsLine([at(2), at(1), at(0), at(-1), row({ state: 'not_started' })])).toBe('Leder 2 · likt 1 · under 1');
    expect(standingsLine([row(decided(1, '2&1')), at(-1)])).toBe('Under 1 · avgjort 1');
    expect(standingsLine([row({ state: 'not_started' })])).toBe('Starter nå');
    expect(standingsLine([row({ state: 'unknown' }), row({ state: 'unknown' })])).toBe('—');
    expect(standingsLine([row({ state: 'unknown' }), at(1)])).toBe('Leder 1');
  });

  it('ulikt antall slag og plusshandicap', () => {
    expect(strokeReceiversLine([{ name: 'Aksel', strokes: 1 }, { name: 'Even', strokes: 2 }])).toBe(
      'Aksel får 1 slag, Even får 2 slag',
    );
    expect(strokeReceiversLine([{ name: 'Selma', strokes: -1 }, { name: 'Even', strokes: 0 }])).toBe('Selma mister 1 slag');
    // Uten handicap er «Ingen får slag» en påstand vi ikke kan stå for.
    expect(strokeReceiversLine([{ name: 'Selma', strokes: null }])).toBe('Slagene er ikke klare ennå');
    expect(seatStrokesText({ kind: 'some', min: 1, max: 2, matches: 3, of: 3 })?.text).toBe('Får 1 til 2 slag i 3 av 3 matcher');
  });
});

it('spilleren og makkeren står før motstanderne på hullsiden', () => {
  const seat = (user_id: string, teamNumber: number) => ({ user_id, player: { teamNumber } });
  const order = ownSideFirst([seat('even', 2), seat('tuva', 2), seat('aksel', 1), seat('selma', 1)], 'selma');
  expect(order.map((entry) => entry.user_id)).toEqual(['selma', 'aksel', 'even', 'tuva']);
});
