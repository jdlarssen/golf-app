// #2254: heltekortet på Hjem — hvilken runde som blir helt, og hva kortet sier.
//
// Reglene er lånt, ikke skrevet på nytt: neste hull og tilstanden kommer fra
// samme hjelpere som spillets side (`GameHome.tsx`), og plassen fra tavla
// (`computeLiveBoard` + `viewerStanding`). Testene låser at heltekortet faktisk
// spør dem, med tall som kan regnes for hånd: par 4 på alle hull og
// banehandicap 0, så 4 slag gir 2 poeng, 3 slag gir 3 og 5 slag gir 1.
import { ballSetup, cupBundle, cupScores, SEMIFINALS, UNKNOWN_SETUP } from '../test/miniCupFixtures';
import { mixedBundle, UNKNOWN_MIXED_SETUP } from '../test/mixedRoundFixtures';
import {
  holeScores,
  homeBundle,
  homeCard,
  homePlayer,
} from '../test/homeFixtures';
import { buildHeroModel, liveBoardFor, pickHeroCard } from './homeHero';

const ME = 'me';

describe('pickHeroCard', () => {
  it('gjør runden med nyest tee-off, eller opprettet-tid, til helt og lar resten stå i rekkefølge', () => {
    const early = homeCard({ gameId: 'early', createdAt: '2026-09-01T08:00:00.000Z' });
    const teed = homeCard({
      gameId: 'teed',
      createdAt: '2026-08-01T08:00:00.000Z',
      scheduledTeeOffAt: '2026-09-29T08:00:00.000Z',
    });
    const created = homeCard({ gameId: 'created', createdAt: '2026-09-20T08:00:00.000Z' });

    const { hero, rest } = pickHeroCard([early, teed, created]);

    expect(hero?.gameId).toBe('teed');
    expect(rest.map((c) => c.gameId)).toEqual(['early', 'created']);
  });

  it('sammenligner tidspunkt, ikke tekst (ulik brøk og tidssone)', () => {
    // 09:00:00+02:00 = 07:00Z, altså eldre enn 07:30Z selv om teksten sorterer høyere.
    const older = homeCard({ gameId: 'older', scheduledTeeOffAt: '2026-09-29T09:00:00+02:00' });
    const newer = homeCard({ gameId: 'newer', scheduledTeeOffAt: '2026-09-29T07:30:00.000000+00:00' });
    expect(pickHeroCard([older, newer]).hero?.gameId).toBe('newer');
  });

  it('lar den første i lista vinne ved likt tidspunkt', () => {
    const a = homeCard({ gameId: 'a', scheduledTeeOffAt: '2026-09-29T08:00:00.000Z' });
    const b = homeCard({ gameId: 'b', scheduledTeeOffAt: '2026-09-29T08:00:00.000Z' });
    expect(pickHeroCard([a, b]).hero?.gameId).toBe('a');
    expect(pickHeroCard([b, a]).hero?.gameId).toBe('b');
  });

  it('gir ingen helt uten aktive runder', () => {
    expect(pickHeroCard([])).toEqual({ hero: null, rest: [] });
  });
});

describe('liveBoardFor: siste fem hull (#3174)', () => {
  const UP_TO_TWO = [10, 11, 12, 13, 14, 15, 16, 17, 18, 1, 2];
  it.each([
    ['fra hull 10', 'first_tee', UP_TO_TWO, [16, 17, 18, 1, 2]],
    ['fra hull 1', 'first_tee', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [8, 9, 10, 11, 12]],
    ['i en shotgun: hullrekkefølgen, som før', 'shotgun', UP_TO_TWO, [14, 15, 16, 17, 18]],
  ] as const)('%s', (_what, startType, order, last) => {
    const scores = order.flatMap((hole, i) =>
      holeScores('g-live', ME, hole, 4, hole).map((row) => ({
        ...row,
        clientUpdatedAt: new Date(Date.UTC(2026, 8, 29, 9, i)).toISOString(),
      })),
    );
    const bundle = homeBundle({ players: [homePlayer({ userId: ME })], game: { startType } });
    expect(liveBoardFor(bundle, scores)?.rows[0].recentHoles.map((h) => h.holeNumber)).toEqual(last);
  });
});

describe('buildHeroModel', () => {
  const trio = [
    homePlayer({ userId: ME }),
    homePlayer({ userId: 'leader' }),
    homePlayer({ userId: 'third' }),
  ];
  const liveScores = [
    ...holeScores('g-live', ME, 7, 4),
    ...holeScores('g-live', 'leader', 7, 3),
    ...holeScores('g-live', 'third', 7, 5),
  ];

  it('scorekortet til en gruppe i en slettet cup har ingen plass på tavla (#3174)', () => {
    const card = (modeConfig: Record<string, unknown>) =>
      buildHeroModel({
        bundle: homeBundle({ game: { gameMode: 'solo_strokeplay', modeConfig: { kind: 'solo_strokeplay', team_size: 1, ...modeConfig } }, players: trio }),
        scores: liveScores,
        userId: ME,
      });
    expect(card({ team_ball: [{ from: 1, to: 9, format: 'foursomes_matchplay' }] })).toMatchObject({ standing: null });
    expect(card({})?.standing).not.toBeNull();
  });

  it('midt i en live stableford-runde: neste hull, spilte hull og plassen fra tavla', () => {
    const model = buildHeroModel({
      bundle: homeBundle({ players: trio }),
      scores: liveScores,
      userId: ME,
    });

    expect(model).toMatchObject({
      gate: null,
      state: 'continue',
      holeCount: 18,
      played: 7,
      nextHole: 8,
      action: { kind: 'hole', holeNumber: 8 },
      unit: 'points',
      approvals: 0,
    });
    expect(model.standing).toMatchObject({
      rank: 2,
      tied: false,
      fieldSize: 3,
      total: 14,
      holesPlayed: 7,
      gap: 7,
    });
  });

  it.each(['shotgun', 'first_tee'] as const)('start på hull 10 (%s): neste hull er 15, ikke hull 1', (startType) => {
    const model = buildHeroModel({
      bundle: homeBundle({ players: trio, game: { startType } }),
      scores: holeScores('g-live', ME, 14, 4, 10),
      userId: ME,
    });
    expect(model).toMatchObject({ played: 5, nextHole: 15, action: { kind: 'hole', holeNumber: 15 } });
  });

  it('gir lederen plass 1 uten avstand', () => {
    const model = buildHeroModel({
      bundle: homeBundle({ players: trio }),
      scores: liveScores,
      userId: 'leader',
    });
    expect(model.standing).toMatchObject({ rank: 1, gap: null, total: 21 });
  });

  it('viser ingen plass før spilleren har spilt et hull', () => {
    const model = buildHeroModel({
      bundle: homeBundle({ players: trio }),
      scores: holeScores('g-live', 'leader', 3, 4),
      userId: ME,
    });
    expect(model).toMatchObject({ played: 0, nextHole: 1, standing: null, unit: null });
    expect(model.action).toEqual({ kind: 'hole', holeNumber: 1 });
  });

  it('peker på «Lever scorekort» når alle hull er tastet', () => {
    const model = buildHeroModel({
      bundle: homeBundle({ players: trio }),
      scores: holeScores('g-live', ME, 18, 4),
      userId: ME,
    });
    expect(model).toMatchObject({ played: 18, state: 'continue', action: { kind: 'submit' } });
  });

  it('levert, til godkjenning og trukket gir tilstanden og ingen knapp', () => {
    const submitted = buildHeroModel({
      bundle: homeBundle({
        players: [homePlayer({ userId: ME, submittedAt: '2026-09-29T12:00:00.000Z' })],
      }),
      scores: holeScores('g-live', ME, 18, 4),
      userId: ME,
    });
    expect(submitted).toMatchObject({ state: 'submitted', action: null });

    const pending = buildHeroModel({
      bundle: homeBundle({
        game: { requirePeerApproval: true },
        players: [homePlayer({ userId: ME, submittedAt: '2026-09-29T12:00:00.000Z' })],
      }),
      scores: holeScores('g-live', ME, 18, 4),
      userId: ME,
    });
    expect(pending).toMatchObject({ state: 'pending_approval', action: null });

    const withdrawn = buildHeroModel({
      bundle: homeBundle({
        players: [
          homePlayer({ userId: ME, withdrawnAt: '2026-09-29T10:00:00.000Z' }),
          homePlayer({ userId: 'leader' }),
        ],
      }),
      scores: [...holeScores('g-live', ME, 7, 4), ...holeScores('g-live', 'leader', 7, 3)],
      userId: ME,
    });
    expect(withdrawn).toMatchObject({ state: 'withdrawn', action: null, standing: null });
  });

  // #2751: laget deler hull 7–18, men hver spiller leverer sitt eget kort.
  it('Patsome: makkerens levering stempler ikke mitt kort, og jeg kan levere fra kortet', () => {
    const players = [
      homePlayer({ userId: 'a-captain', teamNumber: 1, submittedAt: '2026-09-29T12:00:00.000Z' }),
      homePlayer({ userId: ME, teamNumber: 1 }),
    ];
    const scores = [...holeScores('g-live', ME, 6, 4), ...holeScores('g-live', 'a-captain', 18, 4).slice(6)];

    const model = buildHeroModel({
      bundle: homeBundle({ game: { gameMode: 'patsome' }, players }),
      scores,
      userId: ME,
    });

    expect(model).toMatchObject({ gate: null, played: 18, state: 'continue', action: { kind: 'submit' } });
  });

  it('Patsome: fortsett-knappen peker på første tomme hull over segmentgrensa', () => {
    const players = [homePlayer({ userId: 'a-captain', teamNumber: 1 }), homePlayer({ userId: ME, teamNumber: 1 })];
    const model = buildHeroModel({
      bundle: homeBundle({ game: { gameMode: 'patsome' }, players }),
      scores: [...holeScores('g-live', ME, 6, 4), ...holeScores('g-live', 'a-captain', 7, 4).slice(6)],
      userId: ME,
    });
    expect(model).toMatchObject({ played: 7, nextHole: 8, action: { kind: 'hole', holeNumber: 8 } });
  });

  // #3174: makkeren har levert, så hull 7–18 er låst for slag. Et rundekort med
  // lagball på hull 1–9 følger den samme regelen.
  const DELIVERED = { submittedAt: '2026-12-25T12:00:00.000Z' };
  const CARD = { gameMode: 'solo_strokeplay', isRoundCard: true, modeConfig: { kind: 'solo_strokeplay', team_size: 1, team_ball: [{ from: 1, to: 9, format: 'greensome_matchplay' }] } };
  it.each<[string, object, object, number[], object]>([
    ['Patsome, hull 5 er åpent', { gameMode: 'patsome' }, DELIVERED, [5, 14], { kind: 'hole', holeNumber: 5 }],
    ['Patsome, bare et låst hull igjen', { gameMode: 'patsome' }, DELIVERED, [14], { kind: 'submit' }],
    ['Patsome, den som leverte, er trukket', { gameMode: 'patsome' }, { ...DELIVERED, withdrawnAt: '2026-12-25T13:00:00.000Z' }, [14], { kind: 'hole', holeNumber: 14 }],
    ['et rundekort, hull 12 er åpent', CARD, DELIVERED, [3, 12], { kind: 'hole', holeNumber: 12 }],
    ['et rundekort, bare et låst hull igjen', CARD, DELIVERED, [3], { kind: 'submit' }],
    ['best ball med egne baller', { gameMode: 'best_ball' }, DELIVERED, [14], { kind: 'hole', holeNumber: 14 }],
  ])('%s: knappen', (_what, game, mate, empty, action) => {
    const players = [homePlayer({ userId: 'a-captain', teamNumber: 1, ...mate }), homePlayer({ userId: ME, teamNumber: 1 })];
    const scores = ['a-captain', ME].flatMap((id) => holeScores('g-live', id, 18, 4)).filter((row) => !empty.includes(row.holeNumber));
    const model = buildHeroModel({ bundle: homeBundle({ game, players }), scores, userId: ME });
    expect(model).toMatchObject({ played: 18 - empty.length, state: 'continue', action });
  });

  it('en avledet kamp føres ikke: «åpne runden» uten stengt format', () => {
    const model = buildHeroModel({
      bundle: homeBundle({ game: { gameMode: 'singles_matchplay', sourceGameId: 'host-game' }, players: trio }),
      scores: [],
      userId: ME,
    });
    expect(model.gate).toBeNull();
    expect(model.action).toEqual({ kind: 'open' });
  });

  it('et reveal-spill viser ikke plass eller poeng', () => {
    const model = buildHeroModel({
      bundle: homeBundle({ game: { scoreVisibility: 'reveal' }, players: trio }),
      scores: liveScores,
      userId: ME,
    });
    expect(model).toMatchObject({ played: 7, nextHole: 8, standing: null, unit: null });
  });

  it('i et lagformat teller kapteinens rader, og plassen står ikke', () => {
    // «a-captain» er leksikografisk minst på lag 1 og eier lagets rader.
    const players = [
      homePlayer({ userId: ME, teamNumber: 1 }),
      homePlayer({ userId: 'a-captain', teamNumber: 1 }),
      homePlayer({ userId: 'b-other', teamNumber: 2 }),
      homePlayer({ userId: 'c-other', teamNumber: 2 }),
    ];
    const model = buildHeroModel({
      bundle: homeBundle({ game: { gameMode: 'texas_scramble' }, players }),
      scores: [...holeScores('g-live', 'a-captain', 5, 4), ...holeScores('g-live', 'b-other', 9, 4)],
      userId: ME,
    });
    expect(model).toMatchObject({
      gate: null,
      played: 5,
      nextHole: 6,
      action: { kind: 'hole', holeNumber: 6 },
      standing: null,
    });
  });

  it('i et lagformat regner levert på lagets stempel, som spillets side', () => {
    const players = [
      homePlayer({ userId: ME, teamNumber: 1 }),
      homePlayer({ userId: 'a-captain', teamNumber: 1, submittedAt: '2026-09-29T12:00:00.000Z' }),
    ];
    const model = buildHeroModel({
      bundle: homeBundle({ game: { gameMode: 'texas_scramble' }, players }),
      scores: holeScores('g-live', 'a-captain', 18, 4),
      userId: ME,
    });
    expect(model).toMatchObject({ state: 'submitted', action: null });
  });

  it('teller kortene som venter på godkjenningen min', () => {
    const model = buildHeroModel({
      bundle: homeBundle({
        game: { requirePeerApproval: true },
        players: [
          homePlayer({ userId: ME }),
          homePlayer({ userId: 'mate', submittedAt: '2026-09-29T12:00:00.000Z' }),
        ],
      }),
      scores: holeScores('g-live', ME, 7, 4),
      userId: ME,
    });
    expect(model.approvals).toBe(1);
  });

  it('åpner runden når jeg ikke står i rosteret, eller bundelen sier at runden ikke pågår', () => {
    const notMine = buildHeroModel({
      bundle: homeBundle({ players: [homePlayer({ userId: 'someone' })] }),
      scores: [],
      userId: ME,
    });
    expect(notMine).toMatchObject({ action: { kind: 'open' }, standing: null, approvals: 0 });

    const finished = buildHeroModel({
      bundle: homeBundle({ game: { status: 'finished' }, players: trio }),
      scores: liveScores,
      userId: ME,
    });
    expect(finished).toMatchObject({ action: { kind: 'open' }, standing: null });
  });
});

// #2712, #2850 (eieren 12.11): en ligaflight har ingen plass på Hjem, alene
// eller med andre. Etiketten «Venter på markøren» er en egen sjekk: den gjelder
// bare flighten med én spiller.
describe('buildHeroModel — minicup (#3199)', () => {
  const FINAL = { ...SEMIFINALS, tuva: [2, 11] };
  const model = (scores: ReturnType<typeof cupScores>, game = {}) =>
    buildHeroModel({ bundle: cupBundle({ game }), scores, userId: 'selma' });

  it('matchen på hullet jeg skal til, og hvordan den står', () => {
    expect(model(cupScores({ through: 13, lost: FINAL }))).toMatchObject({
      nextHole: 14,
      standing: null,
      match: { title: 'Finale mot Tuva', sub: '1 opp etter hull 13' },
    });
  });

  it('når alle hull er ført, står utfallet av finalen', () => {
    const done = model(cupScores({ through: 18, lost: FINAL }));
    expect(done.action).toEqual({ kind: 'submit' });
    expect(done.match?.title).toBe('Du vant finalen');
  });

  it('en ball i et sluttspill for åtte og seksten: matchen har sitt eget navn', () => {
    const match = (scores: ReturnType<typeof cupScores>, ...setup: Parameters<typeof ballSetup>) =>
      model(scores, { modeConfig: ballSetup(...setup) }).match;
    expect(match(cupScores({ through: 4 }), 8, 1, 1)?.title).toBe('Kvartfinale mot Aksel');
    expect(match(cupScores({ through: 13, lost: FINAL }), 16, 1, 1)?.title).toBe('Kvartfinale mot Tuva');
    expect(match(cupScores({ through: 4, lost: { aksel: [1] } }), 8, 2, 2)).toEqual({
      title: 'Kamp om 5. plass mot Aksel',
      sub: '1 opp etter hull 4',
    });
  });

  it('et oppsett appen ikke kjenner, sies rett ut, og knappen fører videre til hullet', () => {
    expect(model(cupScores({ through: 4 }), { modeConfig: UNKNOWN_SETUP })).toMatchObject({
      match: { title: 'Appen kjenner ikke dette oppsettet ennå', sub: 'Oppdater appen. Du kan fortsatt føre slag.' },
      action: { kind: 'hole', holeNumber: 5 },
    });
  });

  it('et ukjent oppsett sier ikke at slag kan føres når kortet er levert', () => {
    const bundle = cupBundle({ game: { modeConfig: UNKNOWN_SETUP } });
    const players = bundle.players.map((p) => ({ ...p, submittedAt: '2026-12-26T12:00:00.000Z' }));
    expect(
      buildHeroModel({ bundle: { ...bundle, players }, scores: cupScores({ through: 18 }), userId: 'selma' }).match,
    ).toEqual({ title: 'Appen kjenner ikke dette oppsettet ennå', sub: 'Oppdater appen.', side: null });
  });

  it('andre formater har ingen match', () => {
    const bundle = homeBundle({ players: [homePlayer({ userId: ME })] });
    expect(buildHeroModel({ bundle, scores: [], userId: ME }).match).toBeNull();
  });
});

describe('buildHeroModel — Byttelag (#3209)', () => {
  // Selma og Aksel vinner hull 1, og Selma vinner hull 4 alene.
  const lost = { aksel: [4], tuva: [1, 4], even: [1, 4] };
  const model = (scores: ReturnType<typeof cupScores>, game = {}) =>
    buildHeroModel({ bundle: mixedBundle({ game }), scores, userId: 'selma' });

  it('plassen og poengene', () => {
    expect(model(cupScores({ through: 5, lost }))).toMatchObject({
      nextHole: 6,
      standing: null,
      match: { title: '1. plass', sub: 'av 4 spillere\n2 poeng etter 5 hull', place: true },
    });
  });

  it('ingen plass før noen har poeng, og ikke når stillingen er skjult', () => {
    expect(model([]).match).toBeNull();
    expect(model(cupScores({ through: 2, lost: {} })).match).toBeNull();
    expect(model(cupScores({ through: 5, lost }), { scoreVisibility: 'reveal' }).match).toBeNull();
  });

  it('et oppsett appen ikke kjenner: teksten, og ingen knapp som fører til et hull', () => {
    expect(model(cupScores({ through: 4 }), { modeConfig: UNKNOWN_MIXED_SETUP })).toMatchObject({
      match: { title: 'Appen kjenner ikke dette oppsettet ennå', sub: 'Oppdater appen.' },
      action: { kind: 'open' },
    });
  });
});

describe('buildHeroModel — ligaflight (#2712, #2850)', () => {
  const solo = [homePlayer({ userId: ME })];
  const scores = holeScores('g-live', ME, 7, 4);
  it('ligaflight med én spiller → leagueFlight', () => {
    const model = buildHeroModel({
      bundle: homeBundle({ players: solo, game: { leagueRoundId: 'runde-1', requirePeerApproval: true } }),
      scores,
      userId: ME,
    });
    expect(model.leagueFlight).toBe(true);
  });
  it('ligaflight med flere spillere → leagueFlight, men ingen markøretikett', () => {
    const model = buildHeroModel({
      bundle: homeBundle({
        players: [homePlayer({ userId: ME }), homePlayer({ userId: 'mate' })],
        game: { leagueRoundId: 'runde-1', requirePeerApproval: true },
      }),
      scores,
      userId: ME,
    });
    expect(model.leagueFlight).toBe(true);
    expect(model.leagueMarkerLabel).toBe(false);
  });
  it('vanlig spill, alene eller med andre → som før', () => {
    expect(buildHeroModel({ bundle: homeBundle({ players: solo }), scores, userId: ME }).leagueFlight).toBe(false);
    expect(
      buildHeroModel({
        bundle: homeBundle({ players: [homePlayer({ userId: ME }), homePlayer({ userId: 'mate' })] }),
        scores,
        userId: ME,
      }).leagueFlight,
    ).toBe(false);
  });
  it('vanlig liga alene (etter et frafall): ingen plass, men ingen markør å vente på', () => {
    const model = buildHeroModel({
      bundle: homeBundle({ players: solo, game: { leagueRoundId: 'runde-1', requirePeerApproval: false } }),
      scores,
      userId: ME,
    });
    expect(model.leagueFlight).toBe(true);
    expect(model.leagueMarkerLabel).toBe(false);
  });
  it('simulatorliga alene: markøren godkjenner', () => {
    expect(
      buildHeroModel({
        bundle: homeBundle({ players: solo, game: { leagueRoundId: 'runde-1', requirePeerApproval: true } }),
        scores,
        userId: ME,
      }).leagueMarkerLabel,
    ).toBe(true);
  });
});

// #2752: hele runden på en delt cup-dag. Testene bruker best ball på begge
// halvdeler fordi tallene er de samme; delt kort dekkes av `teamPlay.test.ts`.
describe('delt cup-dag', () => {
  const SIBLING = {
    gameId: 'back9',
    gameMode: 'best_ball' as const,
    holeSegment: 'back9' as const,
    mySubmittedAt: null,
    myTeamNumber: 1,
  };
  const me = homePlayer({ userId: ME, teamNumber: 1 });
  const front9 = (segmentSibling: typeof SIBLING | null = SIBLING) => ({
    ...homeBundle({ game: { id: 'front9', gameMode: 'best_ball', holeRange: { from: 1, to: 9 } }, players: [me] }),
    segmentSibling,
  });
  const back9 = (submittedAt: string | null = null) =>
    homeBundle({
      game: { id: 'back9', gameMode: 'best_ball', holeRange: { from: 10, to: 18 } },
      players: [homePlayer({ userId: ME, teamNumber: 1, submittedAt })],
    });
  const holes = (gameId: string, from: number, to: number) =>
    holeScores(gameId, ME, to - from + 1, 4).map((score, index) => ({
      ...score,
      holeNumber: from + index,
    }));

  describe('én halvdel for seg', () => {
    it('andre halvdel starter på hull 10 og teller ni hull', () => {
      const model = buildHeroModel({ bundle: back9(), scores: [], userId: ME });
      expect(model).toMatchObject({
        holeCount: 9,
        played: 0,
        nextHole: 10,
        action: { kind: 'hole', holeNumber: 10 },
      });
    });

    it('andre halvdel med alle hull ført: lever', () => {
      const model = buildHeroModel({ bundle: back9(), scores: holes('back9', 10, 18), userId: ME });
      expect(model).toMatchObject({ played: 9, action: { kind: 'submit' } });
    });

    it('første halvdel med alle hull ført: broen til hull 10, ikke «lever»', () => {
      const model = buildHeroModel({ bundle: front9(), scores: holes('front9', 1, 9), userId: ME });
      expect(model.action).toEqual({ kind: 'hole', holeNumber: 10, gameId: 'back9' });
    });

    it('første halvdel uten søsken: lever, som på nettet', () => {
      const model = buildHeroModel({ bundle: front9(null), scores: holes('front9', 1, 9), userId: ME });
      expect(model.action).toEqual({ kind: 'submit' });
    });
  });

  describe('hele runden på Hjem', () => {
    const fold = (front: number, backTo: number) =>
      buildHeroModel({
        bundle: front9(),
        scores: front > 0 ? holes('front9', 1, front) : [],
        userId: ME,
        sibling: { bundle: back9(), scores: backTo >= 10 ? holes('back9', 10, backTo) : [] },
      });
    const DELIVERED = '2026-11-01T12:00:00Z';
    const deliveredSibling = { ...SIBLING, mySubmittedAt: DELIVERED };
    const frontWith = (submittedAt: string | null) => ({
      ...homeBundle({
        game: { id: 'front9', gameMode: 'best_ball', holeRange: { from: 1, to: 9 } },
        players: [homePlayer({ userId: ME, teamNumber: 1, submittedAt })],
      }),
      segmentSibling: deliveredSibling,
    });

    it('midt i første halvdel: neste hull der, av 18', () => {
      expect(fold(3, 0)).toMatchObject({
        holeCount: 18,
        played: 3,
        nextHole: 4,
        action: { kind: 'hole', holeNumber: 4 },
      });
    });

    it('første halvdel ført: hull 10 i andre halvdel', () => {
      expect(fold(9, 0).action).toEqual({ kind: 'hole', holeNumber: 10, gameId: 'back9' });
    });

    it('midt i andre halvdel: neste hull der, ikke hull 10 på nytt', () => {
      expect(fold(9, 12)).toMatchObject({
        played: 12,
        nextHole: 13,
        action: { kind: 'hole', holeNumber: 13, gameId: 'back9' },
      });
    });

    it('#3174: bare andre halvdel er begynt: bli der, og gå til hull 1 når den er ført', () => {
      expect(fold(0, 12)).toMatchObject({
        played: 3,
        nextHole: 13,
        action: { kind: 'hole', holeNumber: 13, gameId: 'back9' },
      });
      expect(fold(0, 18)).toMatchObject({ nextHole: 1, action: { kind: 'hole', holeNumber: 1 } });
      expect(fold(0, 0)).toMatchObject({ nextHole: 1, action: { kind: 'hole', holeNumber: 1 } });
    });

    it('alle 18 ført: leveringen i andre halvdel', () => {
      expect(fold(9, 18).action).toEqual({ kind: 'submit', gameId: 'back9' });
    });

    it('levert: én levering merket begge, så kortet har ingen knapp', () => {
      const model = buildHeroModel({
        bundle: frontWith(DELIVERED),
        scores: holes('front9', 1, 9),
        userId: ME,
        sibling: { bundle: back9(DELIVERED), scores: holes('back9', 10, 18) },
      });
      expect(model).toMatchObject({ state: 'submitted', action: null, played: 18 });
    });

    it('første halvdel sendt tilbake etter leveringen: den leverer selv igjen', () => {
      const model = buildHeroModel({
        bundle: frontWith(null),
        scores: holes('front9', 1, 9),
        userId: ME,
        sibling: { bundle: back9(DELIVERED), scores: holes('back9', 10, 18) },
      });
      expect(model).toMatchObject({ state: 'continue', action: { kind: 'submit' } });
    });
  });
});
