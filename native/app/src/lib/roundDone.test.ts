// #2299: oppsummeringen øverst på scorekortet. Reglene under (beste og verste
// hull, flighten, tallet som står først) er låst i
// `lib/scorecard/roundSummary.test.ts`, og plassen i `homeHero.test.ts`. Her
// låses bare når appen viser kortet, hva vaktene skjuler, og hullteksten.
import type { ScorecardGridTotals } from '../../../../lib/scorecard/scorecardGrid';
import type { RoundHighlight } from '../../../../lib/scorecard/roundSummary';
import type { LocalScore } from '../data/db';
import type { BundleGame, BundlePlayer } from '../data/gameBundle';
import { holeScores, homeBundle, homePlayer } from '../test/homeFixtures';
import {
  birdieUnit,
  buildRoundDoneModel,
  groupHoleLeft,
  highlightSpoken,
  highlightText,
  missingSpoken,
  placeSpoken,
  placeUnit,
  roundDoneBarVisible,
  reviewScrollTop,
  submitInView,
} from './roundDone';
import type { ScorecardRow } from './scorecardRows';

const ME = 'me';
const GAME = 'g-live';

/** 18 hull på par 4, 4 slag på hvert, så ingen hull skiller seg ut. */
function rows(strokes: (number | null)[] = Array(18).fill(4)): ScorecardRow[] {
  return strokes.map((s, i) => ({
    holeNumber: i + 1,
    par: 4,
    strokeIndex: i + 1,
    strokes: s,
    extra: 0,
    netto: s,
    enteredBy: s == null ? null : ME,
  }));
}

const TOTALS: ScorecardGridTotals = { played: 18, holeCount: 18, brutto: 72, netto: 72, points: 36 };

function model(opts: {
  game?: Partial<BundleGame>;
  players?: BundlePlayer[];
  totals?: Partial<ScorecardGridTotals>;
  canSubmit?: boolean;
  missing?: number;
  revealActive?: boolean;
  teamMode?: boolean;
  /** Slagene på enheten; uten dem har alle ført alle 18 hull. */
  scores?: LocalScore[];
  frontNine?: ReadonlyMap<number, number>;
}) {
  const players = opts.players ?? [homePlayer({ userId: ME }), homePlayer({ userId: 'mate' })];
  const scores = opts.scores ?? players.flatMap((p) => holeScores(GAME, p.userId, 18, 4));
  return buildRoundDoneModel({
    bundle: homeBundle({ game: opts.game, players }),
    scores,
    localScores: scores,
    userId: ME,
    rows: rows(),
    totals: { ...TOTALS, ...opts.totals },
    revealActive: opts.revealActive ?? false,
    canSubmit: opts.canSubmit ?? true,
    missing: opts.missing ?? 0,
    teamMode: opts.teamMode ?? false,
    frontNine: opts.frontNine,
  });
}

/** Seks spillere i to flighter er et stort felt (`isSingleFlightGame` sier nei). */
const bigField = (flight: number | null) => [
  homePlayer({ userId: ME, flightNumber: flight }),
  ...['a', 'b', 'c', 'd', 'e'].map((id) => homePlayer({ userId: id, flightNumber: 1 })),
];

describe('buildRoundDoneModel', () => {
  it.each([
    {
      name: 'ett hull uten slag gir ingen oppsummering',
      run: () => model({ missing: 1 }),
      check: (m: ReturnType<typeof model>) => expect(m).toBeNull(),
    },
    {
      name: 'et levert kort (kan ikke leveres herfra) gir ingen oppsummering',
      run: () => model({ canSubmit: false }),
      check: (m: ReturnType<typeof model>) => expect(m).toBeNull(),
    },
    {
      name: 'blind runde: slag først, og ingen plass',
      run: () =>
        model({
          game: { scoreVisibility: 'reveal' },
          revealActive: true,
          totals: { points: null, netto: null },
        }),
      check: (m: ReturnType<typeof model>) =>
        expect(m).toMatchObject({ headline: { kind: 'gross' }, standing: null }),
    },
    {
      name: 'lagkort: ingen plass',
      run: () =>
        model({
          game: { gameMode: 'texas_scramble' },
          players: [homePlayer({ userId: ME, teamNumber: 1 }), homePlayer({ userId: 'mate', teamNumber: 1 })],
          teamMode: true,
        }),
      check: (m: ReturnType<typeof model>) =>
        expect(m).toMatchObject({ headline: { kind: 'gross' }, standing: null }),
    },
    {
      name: 'uten flight i et stort felt: ingen flight-liste',
      run: () => model({ players: bigField(null) }),
      check: (m: ReturnType<typeof model>) => expect(m?.flight).toBeNull(),
    },
    {
      name: 'med flight i et stort felt: lista har flighten',
      run: () => model({ players: bigField(1) }),
      check: (m: ReturnType<typeof model>) =>
        expect(m?.flight).toEqual([{ kind: 'complete', names: expect.stringMatching(/\S/) }]),
    },
    {
      name: 'flighten: ført alt, så levert, så den som mangler hull 17',
      run: () => {
        const players = [
          homePlayer({ userId: ME }),
          homePlayer({ userId: 'jonas', name: 'Jonas Berg' }),
          homePlayer({ userId: 'kari', name: 'Kari Nord', submittedAt: '2026-10-14T12:00:00.000Z' }),
          homePlayer({ userId: 'marte', name: 'Marte Lie' }),
        ];
        return model({
          players,
          scores: [
            ...holeScores(GAME, ME, 18, 4),
            ...holeScores(GAME, 'jonas', 16, 4),
            ...holeScores(GAME, 'jonas', 18, 4, 18),
            ...holeScores(GAME, 'kari', 18, 4),
            ...holeScores(GAME, 'marte', 18, 4),
          ],
        });
      },
      check: (m: ReturnType<typeof model>) =>
        expect(m?.flight).toEqual([
          { kind: 'complete', names: 'Marte' },
          { kind: 'submitted', names: 'Kari' },
          { kind: 'missing', userId: 'jonas', name: 'Jonas', holes: [17], firstHole: 17 },
        ]),
    },
    {
      name: 'to i flighten med samme kortnavn får hele navnet',
      run: () =>
        model({
          players: [
            homePlayer({ userId: ME }),
            homePlayer({ userId: 'jb', name: 'Jonas Berg' }),
            homePlayer({ userId: 'jr', name: 'Jonas Rud' }),
            homePlayer({ userId: 'marte', name: 'Marte Lie' }),
          ],
        }),
      check: (m: ReturnType<typeof model>) =>
        expect(m?.flight).toEqual([{ kind: 'complete', names: 'Jonas Berg, Jonas Rud og Marte' }]),
    },
    {
      // #2813: the short name is the first name, so a shared nickname no longer
      // collides; two who share a first name still get the full name (the case above).
      name: 'samme kallenavn tar ikke plassen til fornavnet',
      run: () =>
        model({
          players: [
            homePlayer({ userId: ME }),
            homePlayer({ userId: 'pp', name: 'Per Putter', nickname: 'Jonas' }),
            homePlayer({ userId: 'kn', name: 'Kari Nord', nickname: 'Jonas' }),
            homePlayer({ userId: 'marte', name: 'Marte Lie' }),
          ],
        }),
      check: (m: ReturnType<typeof model>) =>
        expect(m?.flight).toEqual([{ kind: 'complete', names: 'Per, Kari og Marte' }]),
    },
    {
      name: 'fullt kort uten netto faller til slag',
      run: () => model({ game: { gameMode: 'solo_strokeplay' }, totals: { netto: null } }),
      check: (m: ReturnType<typeof model>) => expect(m?.headline.kind).toBe('gross'),
    },
    {
      name: 'live stableford: poeng først og plassen fra tavla',
      run: () => model({}),
      check: (m: ReturnType<typeof model>) => {
        expect(m?.headline.kind).toBe('points');
        expect(m?.standing).not.toBeNull();
      },
    },
  ])('$name', ({ run, check }) => {
    check(run());
  });
});

// #2712, #2850 (eieren 12.11): en ligaflight har ingen plass, heller ikke i
// «1. plass nå» på scorekortet.
describe('buildRoundDoneModel — ligaflight (#2712, #2850)', () => {
  const alone = [homePlayer({ userId: ME })];
  it('ingen plass når du er alene i en ligaflight', () => {
    expect(model({ game: { leagueRoundId: 'round-1' }, players: alone })?.standing).toBeNull();
  });
  it('ingen plass når flighten er flere', () => {
    const flight = [homePlayer({ userId: ME }), homePlayer({ userId: 'mate' })];
    expect(model({ game: { leagueRoundId: 'round-1' }, players: flight })?.standing).toBeNull();
  });
  // #3209: eierens regel for stripa på tavla og Hjem (`stripShowsPlace`) gjelder båndet også.
  it('ingen plass når du spiller alene, heller ikke når de andre er trukket', () => {
    expect(model({ players: alone })?.standing).toBeNull();
    const left = [...alone, homePlayer({ userId: 'mate', withdrawnAt: '2026-09-01T10:00:00.000Z' })];
    expect(model({ players: left })?.standing).toBeNull();
  });
});

// #2752: flighten på andre halvdel av en delt cup-dag eier hull 10–18.
describe('buildRoundDoneModel — delt cup-dag', () => {
  it('siste hull er spillets, og flighten mangler bare hull i halvdelen', () => {
    const players = [homePlayer({ userId: ME }), homePlayer({ userId: 'mate' })];
    const onBackNine = (userId: string, count: number) =>
      holeScores(GAME, userId, count, 4).map((score, i) => ({ ...score, holeNumber: 10 + i }));

    const front = model({ game: { holeRange: { from: 1, to: 9 } }, players });
    expect(front?.lastHole).toBe(9);

    const back = model({
      game: { holeRange: { from: 10, to: 18 } },
      players,
      scores: [...onBackNine(ME, 9), ...onBackNine('mate', 8)],
    });
    expect(back?.lastHole).toBe(18);
    expect(back?.flight).toEqual([expect.objectContaining({ kind: 'missing', holes: [18], firstHole: 18 })]);
  });

  // #3174: kortet sier hvor gruppa sluttet. Tidene på slagene sier hvor den startet.
  describe('siste hull gruppa spilte', () => {
    const at = (hour: number) => `2026-09-01T${String(hour).padStart(2, '0')}:00:00.000Z`;
    const nine = (from: number, hour: number) =>
      holeScores(GAME, ME, 9, 4).map((score, i) => ({ ...score, holeNumber: from + i, clientUpdatedAt: at(hour) }));
    const front = (hour: number) => new Map(Array.from({ length: 9 }, (_, i) => [i + 1, Date.parse(at(hour))]));
    const back = { game: { holeRange: { from: 10, to: 18 } }, players: [homePlayer({ userId: ME })], scores: nine(10, 10) };

    it.each([
      ['hull 1–9 sist', 12, 9],
      ['hull 1–9 først', 8, 18],
    ])('delt cup-dag, %s', (_what, hour, last) => {
      expect(model({ ...back, frontNine: front(hour) })?.lastHole).toBe(last);
    });

    it('18 hull i ett spill, startet på hull 10', () => {
      const players = [homePlayer({ userId: ME })];
      expect(model({ players, scores: [...nine(10, 10), ...nine(1, 12)] })?.lastHole).toBe(9);
      expect(model({ players, scores: [...nine(1, 10), ...nine(10, 12)] })?.lastHole).toBe(18);
    });
  });
});

describe('highlightText', () => {
  const hole = (h: Partial<RoundHighlight>): RoundHighlight => ({
    holeNumber: 7,
    strokes: 3,
    par: 3,
    term: 'par',
    holeInOne: false,
    ...h,
  });

  it.each([
    { name: 'par', h: hole({ holeNumber: 4 }), which: 'best', text: 'Hull 4 · par' },
    {
      name: 'birdie',
      h: hole({ strokes: 2, term: 'birdie' }),
      which: 'best',
      text: 'Hull 7 · birdie på par 3',
    },
    {
      name: 'hole-in-one',
      h: hole({ strokes: 1, term: 'eagle', holeInOne: true }),
      which: 'best',
      text: 'Hull 7 · hole-in-one',
    },
    {
      name: 'dobbel',
      h: hole({ holeNumber: 13, strokes: 6, par: 4, term: 'doubleBogey' }),
      which: 'worst',
      text: 'Hull 13 · dobbel',
    },
    {
      name: 'trippel',
      h: hole({ holeNumber: 13, strokes: 7, par: 4, term: 'tripleBogey' }),
      which: 'worst',
      text: 'Hull 13 · trippel',
    },
    {
      name: 'over: bare diffen',
      h: hole({ holeNumber: 13, strokes: 8, par: 4, term: 'over' }),
      which: 'worst',
      text: 'Hull 13 · +4',
    },
  ] as const)('$name', ({ h, which, text }) => {
    expect(highlightText(h, which)).toBe(text);
  });
});

describe('tekstene', () => {
  const birdie: RoundHighlight = { holeNumber: 7, strokes: 2, par: 3, term: 'birdie', holeInOne: false };

  it.each([
    { name: 'én birdie i entall', text: birdieUnit(1), expected: 'birdie' },
    { name: 'flere birdier', text: birdieUnit(2), expected: 'birdier' },
    { name: 'delt plass under tallet', text: placeUnit({ tied: true }), expected: 'delt plass nå' },
    { name: 'delt plass for skjermleseren', text: placeSpoken({ rank: 3, tied: true }), expected: 'delt 3. plass nå' },
    { name: 'plass uten likhet', text: placeSpoken({ rank: 3, tied: false }), expected: '3. plass nå' },
    {
      name: 'høydepunktet med liten forbokstav etter kolon',
      text: highlightSpoken(birdie, 'best'),
      expected: 'Dagens beste hull: hull 7, birdie på par 3',
    },
    {
      name: 'raden som mangler hull',
      text: missingSpoken({ name: 'Jonas', holes: [3, 17], firstHole: 3 }),
      expected: 'Jonas mangler hull 3 og 17. Åpne hull 3.',
    },
  ])('$name', ({ text, expected }) => {
    expect(text).toBe(expected);
  });
});

// #3174: jeg har levert mitt kort på rundekortet og fører for resten av gruppa.
describe('groupHoleLeft', () => {
  const AT = '2026-12-01T12:00:00.000Z';
  const left = (opts: {
    roundCard?: boolean;
    mine?: string | null;
    makker?: string | null;
    rival?: string | null;
    holes?: { from: number; to: number };
    teamBall?: { from: number; to: number };
    scores: LocalScore[];
  }) =>
    groupHoleLeft(
      homeBundle({
        game: {
          gameMode: 'solo_strokeplay',
          isRoundCard: opts.roundCard ?? true,
          holeRange: opts.holes ?? { from: 1, to: 18 },
          modeConfig: { kind: 'solo_strokeplay', team_size: 1, team_ball: [{ ...(opts.teamBall ?? { from: 1, to: 9 }), format: 'greensome_matchplay' }] },
        },
        players: [
          homePlayer({ userId: ME, teamNumber: 1, submittedAt: opts.mine === undefined ? AT : opts.mine }),
          homePlayer({ userId: 'makker', teamNumber: 1, submittedAt: opts.makker ?? null }),
          homePlayer({ userId: 'rival', teamNumber: 2, submittedAt: opts.rival ?? null }),
        ],
      }),
      opts.scores,
      ME,
    );
  const played = (userId: string, to: number, from = 1) => holeScores(GAME, userId, to, 4, from);

  it('går til det første tomme hullet som kan føres, ikke til et laget har låst', () => {
    // Laget mangler hull 5, som min levering låste. Makkeren mangler hull 14.
    const scores = [...played(ME, 4), ...played(ME, 18, 6), ...played('makker', 13, 10), ...played('makker', 18, 15)];
    expect(left({ rival: AT, scores })).toBe(14);
    expect(left({ scores: [...scores, ...played('rival', 2)] })).toBe(3);
  });

  it('startet gruppa på hull 10, går den til hullet etter det siste', () => {
    const scores = [ME, 'makker', 'rival'].flatMap((id) => played(id, 14, 10));
    expect(left({ scores })).toBe(15);
  });

  it('mangler én hullet gruppa står på, åpner den det hullet, ikke det neste', () => {
    const scores = [...played(ME, 10), ...played('rival', 10), ...played('makker', 9)];
    expect(left({ scores })).toBe(10);
    // Startet på hull 10, og makkeren mangler hull 14.
    const second = [ME, 'rival'].flatMap((id) => played(id, 14, 10));
    expect(left({ scores: [...second, ...played('makker', 13, 10)] })).toBe(14);
  });

  // Startet på hull 1, og ingen har slag på hull 6–9.
  const skipped = (id: string, to: number) => [...played(id, 5), ...played(id, to, 10)];

  it('har gruppa hoppet over hull, går den til hullet etter det høyeste, ikke tilbake', () => {
    expect(left({ scores: [ME, 'makker', 'rival'].flatMap((id) => skipped(id, 15)) })).toBe(16);
    expect(left({ scores: [ME, 'makker', 'rival'].flatMap((id) => skipped(id, 17)) })).toBe(18);
    // Hull 1 er også hoppet over.
    expect(left({ teamBall: { from: 10, to: 17 }, scores: [ME, 'makker', 'rival'].flatMap((id) => played(id, 17, 2)) })).toBe(18);
  });

  it('er resten av runden låst, tar den det laveste hoppede hullet', () => {
    // Laget til ME og makkeren deler ball på 16–18, og ME har levert.
    const scores = [ME, 'makker', 'rival'].flatMap((id) => skipped(id, 15));
    expect(left({ rival: AT, teamBall: { from: 16, to: 18 }, scores })).toBe(6);
  });

  it('ligger én to hull foran, åpner den det første av de to hullene', () => {
    expect(left({ scores: [...played(ME, 10), ...played('makker', 10), ...played('rival', 12)] })).toBe(11);
    // Har én sluttet å føre, holder ikke det gruppa igjen.
    expect(left({ scores: [...played(ME, 12), ...played('makker', 4), ...played('rival', 12)] })).toBe(12);
    // Også rett etter start.
    expect(left({ teamBall: { from: 10, to: 18 }, scores: played('rival', 2) })).toBe(1);
    // Hull 9 er hoppet over, og én har ført hull 10: tilbake til 9 er feil.
    expect(left({ scores: [ME, 'makker', 'rival'].flatMap((id) => played(id, 8)).concat(played('rival', 10, 10)) })).toBe(10);
    // Mer enn to hull foran: da fører bare én.
    expect(left({ scores: [...played(ME, 4), ...played('makker', 4), ...played('rival', 12)] })).toBe(12);
  });

  it('har ingen slag ennå, går den til hull 1', () => {
    expect(left({ scores: [] })).toBe(1);
  });

  it('har én et tomt hull tidlig i runden, går den likevel til hullet gruppa er på', () => {
    const others = [ME, 'rival'].flatMap((id) => [...played(id, 18, 10), ...played(id, 3)]);
    const makker = [...played('makker', 11, 10), ...played('makker', 18, 13), ...played('makker', 3)];
    expect(left({ scores: [...others, ...makker] })).toBe(4);
  });

  it('er starten ukjent, tar den det laveste', () => {
    const scores = [ME, 'makker', 'rival'].flatMap((id) => played(id, 18, 3));
    expect(left({ rival: null, makker: AT, scores })).toBe(1);
  });

  it('er alt ført, går den til det første hullet som ikke er låst', () => {
    expect(left({ rival: AT, scores: [...played(ME, 18), ...played('makker', 18, 10)] })).toBe(10);
  });

  it('har ingen vei når ingen rad kan føres', () => {
    expect(left({ makker: AT, rival: AT, scores: [] })).toBeNull();
    expect(left({ rival: AT, holes: { from: 1, to: 9 }, scores: [] })).toBeNull();
    expect(left({ mine: null, scores: [] })).toBeNull();
    expect(left({ roundCard: false, scores: [] })).toBeNull();
  });
});

describe('bunnlinja', () => {
  // Rulla er 600 pt høy; scorekortets «Lever scorekort» står 1100 pt ned i
  // innholdet. 44 pt av knappen skal være inne før linja viker (#3044).
  it.each([
    { name: 'øverst: knappen er under rulla', g: { scrollY: 0, viewportHeight: 600, submitTop: 1100 }, inView: false },
    { name: 'akkurat 44 pt av knappen er inne', g: { scrollY: 544, viewportHeight: 600, submitTop: 1100 }, inView: false },
    { name: 'ett punkt til: knappen er i syne', g: { scrollY: 545, viewportHeight: 600, submitTop: 1100 }, inView: true },
    { name: 'knappens plass er ikke målt ennå', g: { scrollY: 900, viewportHeight: 600, submitTop: null }, inView: false },
    { name: 'rulla er ikke målt ennå', g: { scrollY: 0, viewportHeight: 0, submitTop: 1100 }, inView: false },
  ])('$name', ({ g, inView }) => {
    expect(submitInView(g)).toBe(inView);
  });

  // Rulla er 600 pt og innholdet 1500 med linjas luft (164). Går linja, er det 1382
  // igjen, og lengste rull er 782. Et mål forbi det etterlater et tomrom.
  it.each([
    { name: 'scorekortet får plass øverst', scorecardTop: 400, contentHeight: 1500, target: 400 },
    { name: 'målet stopper der siden slutter uten linja', scorecardTop: 850, contentHeight: 1500, target: 782 },
    { name: 'kort side: helt til toppen', scorecardTop: 300, contentHeight: 650, target: 0 },
    { name: 'innholdet er ikke målt ennå', scorecardTop: 400, contentHeight: 0, target: 400 },
  ])('«Se over og lever scorekortet»: $name', ({ scorecardTop, contentHeight, target }) => {
    expect(reviewScrollTop({ scorecardTop, contentHeight, viewportHeight: 600, barAir: 164, restAir: 46 })).toBe(target);
  });

  it.each([
    { name: 'oppsummeringen vises, knappen er ikke i syne', hasSummary: true, inView: false, shown: true },
    { name: 'knappen er i syne: linja viker', hasSummary: true, inView: true, shown: false },
    { name: 'ingen oppsummering (17 hull eller levert)', hasSummary: false, inView: false, shown: false },
  ])('$name', ({ hasSummary, inView, shown }) => {
    expect(roundDoneBarVisible({ hasSummary, submitInView: inView })).toBe(shown);
  });
});
