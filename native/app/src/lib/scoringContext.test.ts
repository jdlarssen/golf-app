// Native N4 (#1828): adapteren fra appens data til den delte motoren.
//
// Det som må holde er kartleggingen, ikke matematikken — den er dekket av
// 1176 tester i `lib/scoring`. Her låses de fire tingene appen kan gjøre feil:
// hvilke spillere som er med, hvilket par som følger hvilket kjønn, at slag
// blir til gross, og at et spill vi ikke kan regne på svarer «nei» i stedet
// for å kaste.
import { MIXED_ROUND_SETUP } from '../../../../lib/games/__fixtures__/mixedRound';
import { buildMiniCupConfig } from '../../../../lib/games/miniCup';
import { determineWolfForHole } from '../../../../lib/wolf/wolfRotation';
import type { LocalScore } from '../data/db';
import type { BundlePlayer, GameBundle } from '../data/gameBundle';
import {
  buildScoringContext,
  computeGameLeaderboard,
  matchCourseHandicaps,
  playerExtraForHole,
  playerStrokeHandicapFor,
} from './scoringContext';
import { wolfRotationPlayers } from './wolfHole';

const GAME = 'game-1';

function player(overrides: Partial<BundlePlayer> = {}): BundlePlayer {
  return {
    userId: 'user-a',
    name: 'Spiller A',
    nickname: null,
    teamNumber: null,
    flightNumber: null,
    courseHandicap: 12,
    teeGender: 'mens',
    acceptedAt: null,
    submittedAt: null,
    approvedAt: null,
    rejectionReason: null,
    withdrawnAt: null,
    withdrawnByUserId: null,
    submittedByUserId: null,
    isGuest: false,
    ...overrides,
  };
}

function bundle(overrides: Partial<GameBundle> = {}): GameBundle {
  return {
    game: {
      id: GAME,
      name: 'Testrunden',
      status: 'active',
      gameMode: 'stableford',
      modeConfig: { kind: 'stableford', team_size: 1, points_table: 'standard' },
      courseId: 'course-1',
      teeBoxId: 'tee-1',
      requirePeerApproval: false,
      scheduledTeeOffAt: null,
      holeRange: { from: 1, to: 18 },
      sourceGameId: null,
      createdBy: 'user-a',
      scoreVisibility: 'live',
      tournamentId: null,
      leagueRoundId: null,
      foursomesSide1TeeStarterUserId: null,
      foursomesSide2TeeStarterUserId: null,
      sideTournamentEnabled: false,
      sideLdCount: 0,
      sideCtpCount: 0,
      sideDisabledCategories: [],
      ...overrides.game,
    },
    players: overrides.players ?? [player()],
    courseName: 'Testbanen',
    teeBoxName: 'Gul',
    holes:
      overrides.holes ??
      Array.from({ length: 18 }, (_, i) => ({
        holeNumber: i + 1,
        parMens: 4,
        parLadies: 5,
        parJuniors: 3,
        strokeIndex: i + 1,
      })),
    fetchedAt: '2026-08-30T10:00:00.000Z',
  };
}

function score(overrides: Partial<LocalScore> = {}): LocalScore {
  return {
    id: `${GAME}:user-a:1`,
    gameId: GAME,
    userId: 'user-a',
    holeNumber: 1,
    strokes: 5,
    putts: 2,
    enteredBy: 'user-a',
    clientUpdatedAt: '2026-08-30T10:00:00.000Z',
    serverUpdatedAt: null,
    ...overrides,
  };
}

/** Wolf krever 3-5 spillere, og `team_number` er rotasjons-sloten. */
const WOLF_GAME = {
  gameMode: 'wolf',
  modeConfig: { kind: 'wolf', team_size: 1, teams_count: 4, wolf_scoring: 'net' },
};

const BBB_GAME = {
  gameMode: 'bingo_bango_bongo',
  modeConfig: { kind: 'bingo_bango_bongo', team_size: 1 },
};

/** Skins er hull-for-hull: byggeren filtrerer IKKE trukne spillere. */
const SKINS_GAME = {
  gameMode: 'skins',
  modeConfig: { kind: 'skins', team_size: 1, skins_scoring: 'net' },
};

/** Fire spillere med hver sin rotasjons-slot. */
const WOLF_PLAYERS = [
  player({ userId: 'a', teamNumber: 1, courseHandicap: 0 }),
  player({ userId: 'b', teamNumber: 2, courseHandicap: 0 }),
  player({ userId: 'c', teamNumber: 3, courseHandicap: 0 }),
  player({ userId: 'd', teamNumber: 4, courseHandicap: 0 }),
];

function unwrap(outcome: ReturnType<typeof buildScoringContext>) {
  if (!outcome.ok) throw new Error(`forventet kontekst, fikk ${outcome.problem}`);
  return outcome.ctx;
}

describe('buildScoringContext', () => {
  it('tar med spillerens frosne banehandicap, lag og tee-kjønn', () => {
    const ctx = unwrap(
      buildScoringContext(
        bundle({
          game: { ...bundle().game, gameMode: 'best_ball', modeConfig: { kind: 'best_ball', team_size: 2, teams_count: 2 } },
          players: [
            player({ userId: 'a', teamNumber: 1, flightNumber: 2, courseHandicap: 7 }),
            player({ userId: 'b', teamNumber: 2, courseHandicap: null, teeGender: 'ladies' }),
          ],
        }),
        [],
      ),
    );

    expect(ctx.players).toEqual([
      // #2997: no unrounded value in the bundle = null, the integer path.
      { userId: 'a', teamNumber: 1, flightNumber: null, courseHandicap: 7, rawCourseHandicap: null, teeGender: 'mens' },
      // Banehandicap null = spilleren har ikke fått et frosset tall ennå.
      // Motoren regner med 0, den gjetter aldri.
      { userId: 'b', teamNumber: 2, flightNumber: null, courseHandicap: 0, rawCourseHandicap: null, teeGender: 'ladies' },
    ]);
  });

  it('sender par per kjønn videre — én rad per hull, tre par-verdier', () => {
    const ctx = unwrap(
      buildScoringContext(
        bundle({
          holes: [{ holeNumber: 3, parMens: 4, parLadies: 5, parJuniors: 3, strokeIndex: 11 }],
        }),
        [],
      ),
    );

    expect(ctx.holes).toEqual([
      {
        number: 3,
        // `par` er herre-par som fallback, akkurat som på web; motoren velger
        // riktig variant per spiller via `parByGender`.
        par: 4,
        parByGender: { mens: 4, ladies: 5, juniors: 3 },
        strokeIndex: 11,
      },
    ]);
  });

  it('gjør slag om til gross og tar med ALLE spillets rader, ikke bare mine', () => {
    const ctx = unwrap(
      buildScoringContext(
        bundle({ players: [player({ userId: 'a' }), player({ userId: 'b' })] }),
        [
          score({ userId: 'a', holeNumber: 1, strokes: 5 }),
          score({ userId: 'b', holeNumber: 1, strokes: 4, putts: 1 }),
          // Et påbegynt hull uten slag: motoren skal se null, ikke 0.
          score({ userId: 'a', holeNumber: 2, strokes: null }),
        ],
      ),
    );

    expect(ctx.scores).toEqual([
      { userId: 'a', holeNumber: 1, gross: 5 },
      { userId: 'b', holeNumber: 1, gross: 4 },
      { userId: 'a', holeNumber: 2, gross: null },
    ]);
  });

  it('stableford: byggeren luker ut den trukne spilleren — og slagene med', () => {
    const ctx = unwrap(
      buildScoringContext(
        bundle({
          players: [
            player({ userId: 'a' }),
            player({ userId: 'wd', withdrawnAt: '2026-08-30T09:00:00.000Z' }),
          ],
        }),
        [
          score({ userId: 'a', holeNumber: 1, strokes: 5 }),
          score({ userId: 'wd', holeNumber: 1, strokes: 3 }),
        ],
      ),
    );

    // Filteret er byggerens, ikke adapterens — og det virker BARE fordi
    // adapteren sender den ekte `withdrawn_at`-verdien videre.
    expect(ctx.players.map((p) => p.userId)).toEqual(['a']);
    expect(ctx.scores.map((s) => s.userId)).toEqual(['a']);
  });

  it('skins: den trukne spilleren blir stående — og slagene med (web-paritet)', () => {
    const ctx = unwrap(
      buildScoringContext(
        bundle({
          game: { ...bundle().game, ...SKINS_GAME },
          players: [
            player({ userId: 'a' }),
            player({ userId: 'wd', withdrawnAt: '2026-08-30T09:00:00.000Z' }),
          ],
        }),
        [
          score({ userId: 'a', holeNumber: 1, strokes: 5 }),
          score({ userId: 'wd', holeNumber: 1, strokes: 3 }),
        ],
      ),
    );

    // Webbens skins-rute mater byggeren med ufiltrerte `game_players`, og
    // byggeren har ingen WD-regel. Appen skal vise samme tabell.
    expect(ctx.players.map((p) => p.userId)).toEqual(['a', 'wd']);
    expect(ctx.scores.map((s) => s.userId)).toEqual(['a', 'wd']);
  });

  it('gir en tom score-liste for et spill ingen har begynt på', () => {
    const ctx = unwrap(buildScoringContext(bundle(), []));
    expect(ctx.scores).toEqual([]);
    expect(ctx.players).toHaveLength(1);
  });

  it('lar de delte hjelperne eie lag-regelen per format', () => {
    const solo = unwrap(
      buildScoringContext(bundle({ players: [player({ teamNumber: 3 })] }), []),
    );
    // Solo-stableford: laget skal IKKE følge med, ellers narrower motoren feil.
    expect(solo.players[0]!.teamNumber).toBeNull();

    const rotation = unwrap(
      buildScoringContext(
        bundle({
          game: {
            ...bundle().game,
            gameMode: 'round_robin',
            modeConfig: {
              kind: 'round_robin',
              team_size: 1,
              teams_count: 4,
              allowance_pct: 85,
            },
          },
          players: [player({ teamNumber: 3 })],
        }),
        [],
      ),
    );
    // Round robin bruker samme kolonne som rotasjons-slot — den MÅ følge med.
    expect(rotation.players[0]!.teamNumber).toBe(3);
  });

  it.each<[string, Partial<GameBundle>, string]>([
    [
      'et format denne app-versjonen ikke kjenner',
      { game: { ...bundle().game, gameMode: 'kølleskrekk' } },
      'unknown-mode',
    ],
    ...(['active', 'finished'] as const).map((status): [string, Partial<GameBundle>, string] => [
      `Byttelag (${status}): appen har ingen tavle for det ennå (#3209)`,
      { game: { ...bundle().game, status, gameMode: 'mixed_round', modeConfig: MIXED_ROUND_SETUP } },
      'unknown-mode',
    ]),
    [
      'minicup med et oppsett denne app-versjonen ikke kjenner (#3199)',
      { game: { ...bundle().game, gameMode: 'mini_cup', modeConfig: { ...buildMiniCupConfig(), rounds: 2 } } },
      'unknown-setup',
    ],
    [
      'minicup uten oppsett (#3199)',
      { game: { ...bundle().game, gameMode: 'mini_cup', modeConfig: {} } },
      'unknown-setup',
    ],
    [
      'mode_config peker på et annet format enn game_mode',
      { game: { ...bundle().game, modeConfig: { kind: 'skins', team_size: 1, skins_scoring: 'net' } } },
      'missing-config',
    ],
    [
      'wolf — valgene er ikke tredd inn',
      { game: { ...bundle().game, ...WOLF_GAME } },
      'missing-choices',
    ],
    [
      'bingo bango bongo — hullradene er ikke tredd inn',
      { game: { ...bundle().game, ...BBB_GAME } },
      'missing-choices',
    ],
    ['banen er ikke satt ennå', { holes: [] }, 'no-course'],
    ['tomt roster', { players: [] }, 'no-players'],
    [
      'tomt roster i wolf — no-players, ikke missing-choices',
      { game: { ...bundle().game, ...WOLF_GAME }, players: [] },
      'no-players',
    ],
    [
      'stableford — alle spillerne er trukket, og byggeren luker dem bort',
      { players: [player({ withdrawnAt: '2026-08-30T09:00:00.000Z' })] },
      'no-players',
    ],
  ])('svarer nei uten å kaste: %s', (_label, overrides, problem) => {
    const outcome = buildScoringContext(bundle(overrides), []);
    expect(outcome).toEqual({ ok: false, problem });
  });

  // #1976: `games.mode_config` er `not null default '{}'::jsonb`, så en tom
  // config er kolonnens egen default — ikke et ødelagt spill. Webben ruter på
  // `games.game_mode` og leser feltene bak defensive vakter; appen krevde
  // `kind`, og ga blindvei der nettsiden viste en helt vanlig tavle. To rader
  // i prod traff dette, demo-runden App Review åpner var den ene.
  describe('mode_config som mangler utledes fra game_mode', () => {
    it.each<[string, unknown]>([
      ['null', null],
      ['tomt objekt — kolonnens default', {}],
      ['kind er null', { kind: null }],
      ['kind mangler, men andre felt finnes', { team_size: 2 }],
      ['ikke et objekt i det hele tatt', 'stableford'],
    ])('%s → kind hentes fra game_mode', (_label, modeConfig) => {
      const outcome = buildScoringContext(
        bundle({ game: { ...bundle().game, modeConfig } }),
        [],
      );
      expect(outcome.ok).toBe(true);
      // Nabofeltene tas bevisst IKKE med: ingen leser har sett dem, så å
      // plukke dem opp ville gitt appen andre tall enn nettsiden.
      expect(outcome.ok && outcome.ctx.game.mode_config).toEqual({ kind: 'stableford' });
    });

    // Uten denne raden ville et bart `{ kind: 'wolf' }` slått motorens
    // kind-vakt PÅ og lest `wolf_scoring: undefined` — wolf ville flippet fra
    // netto til brutto, stille. Wolf er ett av de åtte formatene appen lager.
    it('wolf får med seg webbens netto-default, ikke bare kind', () => {
      const outcome = buildScoringContext(
        bundle({ game: { ...bundle().game, ...WOLF_GAME, modeConfig: {} } }),
        [],
        { wolfChoices: [] },
      );
      expect(outcome.ok).toBe(true);
      expect(outcome.ok && outcome.ctx.game.mode_config).toEqual({
        kind: 'wolf',
        wolf_scoring: 'net',
      });
    });
  });
});

describe('computeGameLeaderboard', () => {
  it('kjører den delte motoren og gir resultatet med riktig kind', () => {
    const outcome = computeGameLeaderboard(
      bundle({
        players: [
          player({ userId: 'a', courseHandicap: 0 }),
          player({ userId: 'b', courseHandicap: 0 }),
        ],
      }),
      [
        // Par-4 med CH 0: 4 slag = 2 stablefordpoeng, 6 slag = 0.
        score({ userId: 'a', holeNumber: 1, strokes: 4 }),
        score({ userId: 'b', holeNumber: 1, strokes: 6 }),
      ],
    );

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.result.kind).toBe('stableford');
    if (outcome.result.kind !== 'stableford' || outcome.result.variant !== 'solo') return;
    expect(outcome.result.players.map((p) => [p.userId, p.totalPoints, p.rank])).toEqual([
      ['a', 2, 1],
      ['b', 0, 2],
    ]);
  });

  it('sender problemet videre uten å røre motoren', () => {
    const outcome = computeGameLeaderboard(bundle({ holes: [] }), []);
    expect(outcome).toEqual({ ok: false, problem: 'no-course' });
  });
});

/**
 * Wolf og BBB henter halve regnestykket sitt fra egne per-hull-tabeller. Det
 * som låses her er at valgene faktisk NÅR de delte byggerne — og at forskjellen
 * mellom «hentet, tomt» og «ikke hentet» overlever hele veien. Kollapser de to,
 * får spilleren en tabell full av uavgjorte hull som ser ekte ut.
 */
describe('wolf og bingo bango bongo', () => {
  const wolfBundle = () =>
    bundle({ game: { ...bundle().game, ...WOLF_GAME }, players: WOLF_PLAYERS });
  const bbbBundle = () =>
    bundle({ game: { ...bundle().game, ...BBB_GAME }, players: WOLF_PLAYERS });

  const choice = {
    holeNumber: 1,
    wolfUserId: 'a',
    choice: 'partner' as const,
    partnerUserId: 'b',
  };
  const bbbRow = {
    holeNumber: 1,
    bingoUserId: 'a',
    bangoUserId: null,
    bongoUserId: 'c',
  };

  it('treder wolf-valgene inn i konteksten og holder rotasjons-sloten', () => {
    const ctx = unwrap(
      buildScoringContext(wolfBundle(), [], { wolfChoices: [choice] }),
    );

    expect(ctx.game.game_mode).toBe('wolf');
    expect(ctx.wolfChoices).toEqual([choice]);
    // Wolf leser `team_number` som rotasjons-slot — den MÅ følge med.
    expect(ctx.players.map((p) => p.teamNumber)).toEqual([1, 2, 3, 4]);
  });

  it('bygger på en TOM valgliste — ingen har valgt ennå er et gyldig svar', () => {
    const ctx = unwrap(buildScoringContext(wolfBundle(), [], { wolfChoices: [] }));
    expect(ctx.wolfChoices).toEqual([]);
  });

  it('beholder trukne spillere i wolf-konteksten — og i rotasjonen', () => {
    const withdrawn = player({
      userId: 'e',
      teamNumber: 5,
      withdrawnAt: '2026-08-30T09:00:00.000Z',
    });
    const players = [...WOLF_PLAYERS, withdrawn];
    const ctx = unwrap(
      buildScoringContext(
        bundle({ game: { ...bundle().game, ...WOLF_GAME }, players }),
        [],
        { wolfChoices: [] },
      ),
    );
    expect(ctx.players.map((p) => p.userId)).toEqual(['a', 'b', 'c', 'd', 'e']);

    // Konsekvensen, og hele grunnen til at filteret måtte bort: n styrer
    // rotasjonen. Med n=5 er R = floor(18/5)*5 = 15, og hull 5 lander på slot
    // 5 — den trukne spilleren. Hadde adapteren filtrert (n=4) ville hull 5
    // falt på slot 1, altså «a». Badgen leser samme sett som tabellen.
    const rotation = ctx.players.flatMap((p) =>
      p.teamNumber == null ? [] : [{ userId: p.userId, teamNumber: p.teamNumber }],
    );
    expect(rotation).toEqual(wolfRotationPlayers(players));
    expect(determineWolfForHole(5, rotation, new Map())).toBe('e');
  });

  it('bygger selv når HELE wolf-feltet er trukket — ikke no-players', () => {
    const ctx = unwrap(
      buildScoringContext(
        bundle({
          game: { ...bundle().game, ...WOLF_GAME },
          players: WOLF_PLAYERS.map((p) => ({
            ...p,
            withdrawnAt: '2026-08-30T09:00:00.000Z',
          })),
        }),
        [],
        { wolfChoices: [] },
      ),
    );
    expect(ctx.players.map((p) => p.userId)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('treder BBB-hullradene inn og lar spillerne stå uten lag', () => {
    const ctx = unwrap(
      buildScoringContext(bbbBundle(), [], { bingoBangoBongoHoles: [bbbRow] }),
    );

    expect(ctx.game.game_mode).toBe('bingo_bango_bongo');
    expect(ctx.bingoBangoBongoHoles).toEqual([bbbRow]);
    // BBB er et solo-format: den delte byggeren nuller lagnummeret, og
    // rotasjons-sloten fra wolf skal ikke lekke inn her.
    expect(ctx.players.every((p) => p.teamNumber === null)).toBe(true);
  });

  it('valgene når helt fram til motoren — wolf', () => {
    const outcome = computeGameLeaderboard(wolfBundle(), [], {
      wolfChoices: [choice],
    });

    expect(outcome.ok).toBe(true);
    if (!outcome.ok || outcome.result.kind !== 'wolf') return;
    const first = outcome.result.holes[0]!;
    expect(first.wolfUserId).toBe('a');
    expect(first.choice).toBe('partner');
    expect(first.partnerUserId).toBe('b');
  });

  it('valgene når helt fram til motoren — bingo bango bongo', () => {
    const outcome = computeGameLeaderboard(bbbBundle(), [], {
      bingoBangoBongoHoles: [bbbRow],
    });

    expect(outcome.ok).toBe(true);
    if (!outcome.ok || outcome.result.kind !== 'bingo_bango_bongo') return;
    const anna = outcome.result.players.find((p) => p.userId === 'a')!;
    expect(anna.bingos).toBe(1);
  });
});

// #2218: hullkortet og scorekortet viser de slagene motoren regner med. Regelen
// bor i den delte `lib/scoring/allocatedStrokes.ts`; her låses bare at appen
// sender inn samme config som motoren får, og at ukjent er `null`, aldri 0.
describe('playerExtraForHole', () => {
  const fourball = (modeConfig: unknown) => ({ gameMode: 'fourball_matchplay', modeConfig });
  const ch = (courseHandicap: number | null, rawCourseHandicap: number | null = null) => ({
    courseHandicap,
    rawCourseHandicap,
  });

  it('fourball 85 %: banehandicap 20 blir 17 — ingen slag på SI 18', () => {
    const game = fourball({ kind: 'fourball_matchplay', team_size: 2, teams_count: 2, allowance_pct: 85 });
    expect(playerExtraForHole(game, ch(20), 18, [])).toBe(0);
    expect(playerExtraForHole(game, ch(20), 1, [])).toBe(1);
  });

  it('skins brutto gir 0 slag', () => {
    const game = { gameMode: 'skins', modeConfig: { kind: 'skins', team_size: 1, skins_scoring: 'gross' } };
    expect(playerExtraForHole(game, ch(18), 1, [])).toBe(0);
  });

  it('en config for et annet format er ukjent — null, ikke 0', () => {
    const game = fourball({ kind: 'skins', team_size: 1, skins_scoring: 'gross' });
    expect(playerExtraForHole(game, ch(20), 1, [])).toBeNull();
  });

  it('modeConfig null (DB-default) følger motorens fallback: fourball 100 %', () => {
    expect(playerExtraForHole(fourball(null), ch(20), 18, [])).toBe(1);
  });

  it('manglende banehandicap regnes som 0, som webben', () => {
    expect(playerExtraForHole(fourball(null), ch(null), 1, [])).toBe(0);
  });

  // #3199: slagene hører til matchen hullet er i, så ett tall finnes ikke.
  it('minicup: ukjent, aldri fullt handicap', () => {
    const game = { gameMode: 'mini_cup', modeConfig: { kind: 'mini_cup' } };
    expect(playerExtraForHole(game, ch(20), 1, [])).toBeNull();
    expect(playerStrokeHandicapFor(game, 20)).toBeNull();
  });

  // #3209: det samme i Byttelag, der slagene følger delen.
  it('Byttelag: ukjent, aldri fullt handicap', () => {
    const game = { gameMode: 'mixed_round', modeConfig: MIXED_ROUND_SETUP };
    expect(playerExtraForHole(game, ch(20), 1, [])).toBeNull();
    expect(playerStrokeHandicapFor(game, 20)).toBeNull();
  });

  // Revisjonen 20.11: en ny singel-match gir forskjellen til motstanderen.
  it('singel med forskjellen: 20 mot 5 gir 20-spilleren slag på SI 15, ikke SI 16', () => {
    const game = {
      gameMode: 'singles_matchplay',
      modeConfig: { kind: 'singles_matchplay', team_size: 1, teams_count: 2, match_strokes: 'difference' },
    };
    // A row on no side (CH 0) must not move the lowest handicap: the engine
    // reads sides 1 and 2 only.
    const roster = matchCourseHandicaps({
      game: { ...game, holeRange: { from: 1, to: 18 } },
      players: [
        { teamNumber: 1, courseHandicap: 20, withdrawnAt: null },
        { teamNumber: 2, courseHandicap: 5, withdrawnAt: null },
        { teamNumber: null, courseHandicap: 0, withdrawnAt: null },
      ],
      holes: [],
    } as unknown as Parameters<typeof matchCourseHandicaps>[0]);
    expect(roster.players.map((p) => p.basis)).toEqual([20, 5]);
    expect(playerExtraForHole(game, ch(20), 15, roster)).toBe(1);
    expect(playerExtraForHole(game, ch(20), 16, roster)).toBe(0);
    expect(playerExtraForHole(game, ch(5), 1, roster)).toBe(0);
  });

  // #2997 (F15/F16): en ny four-ball-match gir den laveste 0 og de andre
  // andelen av differansen, av det urundede banehandicapet når starten frøs det.
  it('four-ball 90 % med forskjellen og urundet tall: 20,4 mot 9,5 gir 10 slag', () => {
    const game = fourball({
      kind: 'fourball_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 90,
      match_strokes: 'difference',
    });
    const players = [
      { teamNumber: 1, courseHandicap: 10, rawCourseHandicap: 9.5, withdrawnAt: null },
      { teamNumber: 1, courseHandicap: 20, rawCourseHandicap: 20.4, withdrawnAt: null },
      { teamNumber: 2, courseHandicap: 10, rawCourseHandicap: 9.5, withdrawnAt: null },
      { teamNumber: 2, courseHandicap: 10, rawCourseHandicap: 9.5, withdrawnAt: null },
    ];
    const bases = matchCourseHandicaps({ game: { ...game, holeRange: { from: 1, to: 18 } }, players, holes: [] } as unknown as Parameters<
      typeof matchCourseHandicaps
    >[0]);
    // 90 % of 20,4 − 9,5 = 9,81 → 10: one stroke on SI 1–10, none on SI 11.
    expect(playerExtraForHole(game, ch(20, 20.4), 10, bases)).toBe(1);
    expect(playerExtraForHole(game, ch(20, 20.4), 11, bases)).toBe(0);
    // The lowest plays off 0.
    expect(playerExtraForHole(game, ch(10, 9.5), 1, bases)).toBe(0);
  });
});

// #2941 (F17): en ny match gir spilleren med høyest par tilleggsslag, over
// hullene i spillets segment, som motoren og webben.
describe('playerExtraForHole — ulik par', () => {
  // Damene har par 5 på SI 1 og 2 (herrene 72, damene 74).
  const holes = Array.from({ length: 18 }, (_, i) => ({
    holeNumber: i + 1,
    parMens: 4,
    parLadies: i < 2 ? 5 : 4,
    parJuniors: 4,
    strokeIndex: i + 1,
  }));
  const singles = (extra: object) => ({
    id: 'g',
    gameMode: 'singles_matchplay',
    holeRange: { from: 1, to: 18 },
    modeConfig: { kind: 'singles_matchplay', team_size: 1, teams_count: 2, match_strokes: 'difference', ...extra },
  });
  const players = [
    { teamNumber: 1, courseHandicap: 0, rawCourseHandicap: null, withdrawnAt: null, teeGender: 'mens' },
    { teamNumber: 2, courseHandicap: 0, rawCourseHandicap: null, withdrawnAt: null, teeGender: 'ladies' },
  ];
  const field = (game: object, holeRange = { from: 1, to: 18 }) =>
    matchCourseHandicaps({ game: { ...game, holeRange }, players, holes } as unknown as Parameters<
      typeof matchCourseHandicaps
    >[0]);

  it('ny singel: damen får ett slag på SI 1 og 2, herren ingen', () => {
    const game = singles({ par_strokes: 'difference' });
    expect(playerExtraForHole(game, players[1], 1, field(game))).toBe(1);
    expect(playerExtraForHole(game, players[1], 3, field(game))).toBe(0);
    expect(playerExtraForHole(game, players[0], 1, field(game))).toBe(0);
  });

  it('en singel opprettet før gir ingen par-slag', () => {
    const game = singles({});
    expect(playerExtraForHole(game, players[1], 1, field(game))).toBe(0);
  });

  it('på siste ni teller bare hull 10–18, der parene er like', () => {
    const game = singles({ par_strokes: 'difference' });
    expect(playerExtraForHole(game, players[1], 1, field(game, { from: 10, to: 18 }))).toBe(0);
  });
});
