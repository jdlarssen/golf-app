// native/app/src/lib/endGamePlan.test.ts
// Native N6c (#1856): reglene avslutt-skjermen tegner etter.
//
// Type A — ren logikk, ingen render, ingen nett. Skjermen har én render-test
// (`screens/EndGame.test.tsx`) som beviser koblingen; tallene og grenene her
// gjentas ikke der.
import type { EndRoundFailure, FinishClaim } from '../data/endGame';
import type { BundleGame, BundlePlayer, GameBundle } from '../data/gameBundle';
import {
  activeChoices,
  buildFinishPlan,
  canFinish,
  confirmSummary,
  deliveryCounts,
  finishBlockers,
  readyToFinish,
  returnsToList,
  claimFlights,
  reportsForSlot,
  sideSlots,
  toSideWinners,
  winnerCandidates,
  withdrawUserIds,
  NO_WINNER,
} from './endGamePlan';
import * as sharedSideContest from '../../../../lib/games/sideContest';
import * as sharedReports from '../../../../lib/games/sideClaimReports';

// Wraps the real function so «ett hjem»-testen kan se at appen kaller den, uten at noe annet endres.
jest.mock('../../../../lib/games/sideClaimReports', () => {
  const actual = jest.requireActual('../../../../lib/games/sideClaimReports');
  return { ...actual, reportsForSlot: jest.fn(actual.reportsForSlot) };
});

const ME = 'user-me';
const MATE = 'user-mate';
const THIRD = 'user-third';

function player(
  overrides: Partial<BundlePlayer> & { userId: string },
): BundlePlayer {
  return {
    name: overrides.userId,
    nickname: null,
    teamNumber: null,
    flightNumber: null,
    courseHandicap: null,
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

function game(overrides: Partial<BundleGame> = {}): BundleGame {
  return {
    id: 'game-1',
    name: 'Torsdagsrunden',
    status: 'active',
    // Stableford støtter frafall — grunnlinja for de fleste testene under.
    gameMode: 'stableford',
    modeConfig: null,
    courseId: 'course-1',
    teeBoxId: 'tee-1',
    requirePeerApproval: false,
    scheduledTeeOffAt: null,
    holeRange: { from: 1, to: 18 },
    sourceGameId: null,
    createdBy: ME,
    scoreVisibility: 'live',
    tournamentId: null,
    leagueRoundId: null,
    foursomesSide1TeeStarterUserId: null,
    foursomesSide2TeeStarterUserId: null,
    sideTournamentEnabled: false,
    sideLdCount: 0,
    sideCtpCount: 0,
    sideDisabledCategories: [],
    ...overrides,
  };
}

function bundle(
  players: BundlePlayer[],
  gameOverrides: Partial<BundleGame> = {},
): GameBundle {
  return {
    game: game(gameOverrides),
    players,
    courseName: 'Testbanen',
    teeBoxName: 'Gul',
    holes: [],
    fetchedAt: '2026-09-01T10:00:00.000Z',
  };
}

const SUBMITTED = '2026-09-01T09:00:00.000Z';
const APPROVED = '2026-09-01T09:30:00.000Z';

// `needsPeerApproval` er testet i `lib/games/finishGate.test.ts` (#2222).

describe('sideSlots', () => {
  it('#2283: plassen får hullet arrangøren valgte, og en plass over antallet får ingen', () => {
    const slots = sideSlots(
      game({
        sideTournamentEnabled: true,
        sideLdCount: 1,
        sideCtpCount: 2,
        sideLdHoles: [9, 12],
        sideCtpHoles: [7, null],
      }),
    );
    expect(slots.map((s) => [s.key, s.hole])).toEqual([
      ['ld-1', 9],
      ['ctp-1', 7],
      ['ctp-2', null],
    ]);
    // En eldre bufret bundle uten feltene: ingen hull, som før.
    expect(sideSlots(game({ sideTournamentEnabled: true, sideCtpCount: 1 }))[0].hole).toBeNull();
  });

  it('gir ingen slots når sideturneringen er av — også med tellere satt', () => {
    expect(
      sideSlots(game({ sideTournamentEnabled: false, sideLdCount: 2 })),
    ).toEqual([]);
  });

  it('teller LD først, så CTP, med hull-nummeret som position', () => {
    expect(
      sideSlots(
        game({ sideTournamentEnabled: true, sideLdCount: 2, sideCtpCount: 1 }),
      ),
    ).toEqual([
      { key: 'ld-1', category: 'longest_drive', position: 1, hole: null },
      { key: 'ld-2', category: 'longest_drive', position: 2, hole: null },
      { key: 'ctp-1', category: 'closest_to_pin', position: 1, hole: null },
    ]);
  });

  it('leser IKKE sideDisabledCategories — webbens avslutt-skjema gjør det ikke', () => {
    // Legacy fra #1139. Skjulte appen en slot nettsiden ber om, ville raden
    // stått ukåret uten at noen av flatene kunne fylle den.
    expect(
      sideSlots(
        game({
          sideTournamentEnabled: true,
          sideLdCount: 1,
          sideDisabledCategories: ['longest_drive'],
        }),
      ),
    ).toHaveLength(1);
  });
});

describe('buildFinishPlan', () => {
  it('holder trukne spillere utenfor alle tre listene', () => {
    const plan = buildFinishPlan(
      bundle([
        player({ userId: ME, submittedAt: SUBMITTED }),
        player({ userId: MATE, withdrawnAt: '2026-09-01T08:00:00.000Z' }),
      ]),
      ME,
    );
    expect(plan.active.map((p) => p.userId)).toEqual([ME]);
    expect(plan.missing).toEqual([]);
    expect(plan.unapproved).toEqual([]);
  });

  // #3199: serveren lover ingen rekkefølge, og siden henter på nytt hvert 20. sekund. Da
  // kunne to rader bytte plass mens arrangøren trykket.
  it('listene står etter navn, så etter id, uansett rekkefølgen spillerne kommer i', () => {
    const rows = [
      player({ userId: 'u4', name: 'Åse', submittedAt: SUBMITTED }),
      player({ userId: 'u3', name: 'Ola' }),
      player({ userId: 'u2', name: 'Ola' }),
      player({ userId: 'u1', name: 'Øyvind', submittedAt: SUBMITTED }),
      player({ userId: 'u0', name: null, nickname: 'Bamse' }),
    ];
    for (const players of [rows, [...rows].reverse()]) {
      const plan = buildFinishPlan(bundle(players, { requirePeerApproval: true }), ME);
      expect(plan.active.map((p) => p.userId)).toEqual(['u0', 'u2', 'u3', 'u1', 'u4']);
      expect(plan.missing.map((entry) => entry.player.userId)).toEqual(['u0', 'u2', 'u3']);
      expect(plan.unapproved.map((p) => p.userId)).toEqual(['u1', 'u4']);
    }
  });

  it('i en cup trekker ikke avslutningen noen: det er «Styr cupen» som gjør det (#2752)', () => {
    const plan = buildFinishPlan(
      bundle(
        [player({ userId: ME, submittedAt: SUBMITTED }), player({ userId: MATE })],
        { gameMode: 'best_ball', tournamentId: 'cup-1' },
      ),
      ME,
    );
    expect(plan.withdrawalSupported).toBe(false);
    expect(plan.missing.map((entry) => entry.withdrawable)).toEqual([false]);
  });

  it('lister hvem som mangler levering, og hvem av dem appen kan trekke', () => {
    const plan = buildFinishPlan(
      bundle([
        player({ userId: ME }),
        player({ userId: MATE }),
        player({ userId: THIRD, submittedAt: SUBMITTED }),
      ]),
      ME,
    );
    // Arrangørens EGEN rad kan ikke trekkes: `guard_game_players_self_update`
    // (0147) svarer 42501 uansett hva appen prøver.
    expect(plan.missing).toEqual([
      { player: expect.objectContaining({ userId: MATE }), withdrawable: true },
      { player: expect.objectContaining({ userId: ME }), withdrawable: false },
    ]);
  });

  it('merker ingen som trekkbar i et format uten frafall', () => {
    const plan = buildFinishPlan(
      bundle([player({ userId: MATE })], { gameMode: 'texas_scramble' }),
      ME,
    );
    expect(plan.missing.map((entry) => entry.withdrawable)).toEqual([false]);
  });

  it('lister manglende godkjenning kun når spillet krever den', () => {
    const players = [
      player({ userId: ME, submittedAt: SUBMITTED, approvedAt: APPROVED }),
      player({ userId: MATE, submittedAt: SUBMITTED }),
    ];
    expect(buildFinishPlan(bundle(players), ME).unapproved).toEqual([]);
    expect(
      buildFinishPlan(
        bundle(players, { requirePeerApproval: true }),
        ME,
      ).unapproved.map((p) => p.userId),
    ).toEqual([MATE]);
  });
});

// #3174: billetten viser «Avslutt runden» når dette er ja.
describe('readyToFinish', () => {
  const all = [player({ userId: ME, submittedAt: SUBMITTED })];
  const ready = (overrides: Partial<BundleGame>) => readyToFinish(bundle(all, overrides), ME);

  it.each<[string, Partial<BundleGame>, boolean]>([
    ['runden er i gang, og alle har levert', {}, true],
    ['runden er ferdig', { status: 'finished' }, false],
    ['en annen arrangerer', { createdBy: MATE }, false],
    ['matchen leser en annen runde og avsluttes der', { sourceGameId: 'round-1' }, false],
  ])('%s', (_case, overrides, expected) => {
    expect(ready(overrides)).toBe(expected);
  });
});

describe('canFinish', () => {
  const none = new Set<string>();

  it('er klar når alle har levert og det ikke er noe å kåre', () => {
    const plan = buildFinishPlan(
      bundle([player({ userId: ME, submittedAt: SUBMITTED })]),
      ME,
    );
    expect(canFinish(plan, none, {})).toBe(true);
  });

  it('krever en kvittering per manglende levering', () => {
    const plan = buildFinishPlan(
      bundle([player({ userId: ME }), player({ userId: MATE })]),
      ME,
    );
    expect(canFinish(plan, new Set([ME]), {})).toBe(false);
    expect(canFinish(plan, new Set([ME, MATE]), {})).toBe(true);
  });

  it('lar ALDRI manglende godkjenning krysses bort', () => {
    // Kjernen i gaten: «avslutt likevel» hopper over en manglende LEVERING,
    // aldri over en manglende GODKJENNING. Appen har ingen overstyring.
    const plan = buildFinishPlan(
      bundle([player({ userId: MATE, submittedAt: SUBMITTED })], {
        requirePeerApproval: true,
      }),
      ME,
    );
    expect(canFinish(plan, new Set([ME, MATE, THIRD]), {})).toBe(false);
  });

  it('krever et eksplisitt valg i hver slot — ingen implisitt null', () => {
    const plan = buildFinishPlan(
      bundle([player({ userId: ME, submittedAt: SUBMITTED })], {
        sideTournamentEnabled: true,
        sideLdCount: 1,
        sideCtpCount: 1,
      }),
      ME,
    );
    expect(canFinish(plan, none, {})).toBe(false);
    expect(canFinish(plan, none, { 'ld-1': ME })).toBe(false);
    expect(canFinish(plan, none, { 'ld-1': ME, 'ctp-1': NO_WINNER })).toBe(true);
  });
});

describe('withdrawUserIds', () => {
  it('sender kun de avkryssede radene appen HAR lov til å trekke', () => {
    const plan = buildFinishPlan(
      bundle([player({ userId: ME }), player({ userId: MATE })]),
      ME,
    );
    // Begge er kvittert ut, men egen rad går videre som `allowMissing` — ikke
    // som et frafall Postgres uansett ville nektet.
    expect(withdrawUserIds(plan, new Set([ME, MATE]))).toEqual([MATE]);
    expect(withdrawUserIds(plan, new Set([ME]))).toEqual([]);
  });
});

describe('winnerCandidates (#2284)', () => {
  it('tar ikke med en spiller som er huket av for frafall', () => {
    // Frafallet skrives før kåringen, og databasen (0193) nekter da vinneren.
    // Da ville «Ingenting ble lagret» vært feil, for frafallet står.
    const plan = buildFinishPlan(
      bundle([
        player({ userId: ME, submittedAt: SUBMITTED }),
        player({ userId: MATE }),
        player({ userId: THIRD }),
      ]),
      ME,
    );
    const ids = (acknowledged: Set<string>) =>
      winnerCandidates(plan, acknowledged).map((p) => p.userId);
    expect(ids(new Set())).toEqual([MATE, ME, THIRD]);
    expect(ids(new Set([MATE]))).toEqual([ME, THIRD]);
  });

  it('beholder en kvittert spiller som ikke trekkes', () => {
    // Egen rad og formater uten frafall er kvittert, ikke trukket — de er
    // fortsatt i runden og kan kåres.
    const own = buildFinishPlan(bundle([player({ userId: ME })]), ME);
    expect(winnerCandidates(own, new Set([ME])).map((p) => p.userId)).toEqual([ME]);

    const noWd = buildFinishPlan(
      bundle([player({ userId: ME }), player({ userId: MATE })], {
        gameMode: 'texas_scramble',
      }),
      ME,
    );
    expect(
      winnerCandidates(noWd, new Set([MATE])).map((p) => p.userId),
    ).toEqual([MATE, ME]);
  });
});

describe('toSideWinners', () => {
  const slots = sideSlots(
    game({ sideTournamentEnabled: true, sideLdCount: 2, sideCtpCount: 1 }),
  );

  it('skriver «Ingen kvalifiserte» som en ekte null, og lar samme spiller ta to slots', () => {
    expect(
      toSideWinners(slots, {
        'ld-1': MATE,
        'ld-2': MATE,
        'ctp-1': NO_WINNER,
      }),
    ).toEqual([
      { category: 'longest_drive', position: 1, winner_user_id: MATE },
      { category: 'longest_drive', position: 2, winner_user_id: MATE },
      { category: 'closest_to_pin', position: 1, winner_user_id: null },
    ]);
  });

  it('gir ingen rad for en slot uten valg', () => {
    // Knappen er sperret før det kan skje (`canFinish`); her låses at et
    // manglende valg ikke stille blir til en null-vinner.
    expect(toSideWinners(slots, { 'ld-1': MATE })).toEqual([
      { category: 'longest_drive', position: 1, winner_user_id: MATE },
    ]);
  });
});

describe('activeChoices (#2284)', () => {
  const active = [player({ userId: ME }), player({ userId: MATE })];

  it('beholder valg som peker på en aktiv spiller, og «Ingen kvalifiserte»', () => {
    const choices = { 'ld-1': MATE, 'ctp-1': NO_WINNER };
    expect(activeChoices(choices, active)).toEqual(choices);
  });

  it('dropper et valg som peker på en spiller som ikke lenger er aktiv', () => {
    // Vinneren trakk seg: etter refresh er hen borte fra velgeren, og et valg
    // som ble stående ville vært usynlig og blitt sendt på nytt ved neste trykk.
    expect(
      activeChoices({ 'ld-1': THIRD, 'ld-2': MATE, 'ctp-1': NO_WINNER }, active),
    ).toEqual({ 'ld-2': MATE, 'ctp-1': NO_WINNER });
  });

  it('gir samme objekt tilbake når ingenting endres', () => {
    // Skjermen regner den ut på hver render; ingen grunn til et nytt objekt
    // når ingenting er droppet.
    const choices = { 'ld-1': ME };
    expect(activeChoices(choices, active)).toBe(choices);
  });
});

// -----------------------------------------------------------------------------
// #2578: fremdriftskortet, «Åpner når …», bekreft-siden og avslagene
// -----------------------------------------------------------------------------

const FOURTH = 'user-fourth';

describe('deliveryCounts', () => {
  it('teller levert, godkjent, venter og mangler — trukne teller ikke', () => {
    const plan = buildFinishPlan(
      bundle(
        [
          player({ userId: ME, submittedAt: SUBMITTED, approvedAt: APPROVED }),
          player({ userId: MATE, submittedAt: SUBMITTED }),
          player({ userId: THIRD }),
          player({ userId: FOURTH, withdrawnAt: SUBMITTED }),
        ],
        { requirePeerApproval: true },
      ),
      ME,
    );
    expect(deliveryCounts(plan)).toEqual({
      total: 3,
      delivered: 2,
      approved: 1,
      waiting: 1,
      missing: 1,
    });
  });

  it('har ingen som venter når runden ikke krever godkjenning', () => {
    const plan = buildFinishPlan(
      bundle([
        player({ userId: ME, submittedAt: SUBMITTED }),
        player({ userId: MATE, submittedAt: SUBMITTED }),
        player({ userId: THIRD }),
      ]),
      ME,
    );
    expect(deliveryCounts(plan)).toEqual({
      total: 3,
      delivered: 2,
      approved: 2,
      waiting: 0,
      missing: 1,
    });
  });
});

describe('finishBlockers', () => {
  const sideOn = { sideTournamentEnabled: true, sideLdCount: 1, sideCtpCount: 1 };
  const waiting = buildFinishPlan(
    bundle(
      [
        player({ userId: ME, submittedAt: SUBMITTED, approvedAt: APPROVED }),
        player({ userId: MATE, submittedAt: SUBMITTED }),
        player({ userId: THIRD }),
        player({ userId: FOURTH }),
      ],
      { requirePeerApproval: true, ...sideOn },
    ),
    ME,
  );
  const clear = buildFinishPlan(
    bundle([player({ userId: ME, submittedAt: SUBMITTED })]),
    ME,
  );

  it('navngir hvem som venter, hvem som ikke er huket av, og om vinnerne mangler', () => {
    const blockers = finishBlockers(waiting, new Set([FOURTH]), { 'ld-1': ME });
    expect(blockers.unapproved.map((p) => p.userId)).toEqual([MATE]);
    expect(blockers.unacknowledged.map((p) => p.userId)).toEqual([THIRD]);
    expect(blockers.winnersOpen).toBe(true);
  });

  it('er tom når alt er gjort', () => {
    expect(finishBlockers(clear, new Set(), {})).toEqual({
      unapproved: [],
      unacknowledged: [],
      winnersOpen: false,
    });
  });
});

describe('confirmSummary', () => {
  const sideOn = { sideTournamentEnabled: true, sideLdCount: 1, sideCtpCount: 1 };

  it('regner ut hvem som trekkes, hvem som går uten kort og vinner per slot', () => {
    // MATE kan trekkes; arrangørens egen rad kan ikke, så den går uten kort.
    const plan = buildFinishPlan(
      bundle(
        [
          player({ userId: ME }),
          player({ userId: MATE }),
          player({ userId: THIRD, submittedAt: SUBMITTED }),
          player({ userId: FOURTH, submittedAt: SUBMITTED }),
        ],
        sideOn,
      ),
      ME,
    );
    const summary = confirmSummary(plan, new Set([ME, MATE]), {
      'ld-1': THIRD,
      'ctp-1': NO_WINNER,
    });
    expect(summary.withdrawn.map((p) => p.userId)).toEqual([MATE]);
    expect(summary.noCard.map((p) => p.userId)).toEqual([ME]);
    // Beslutning 6: resultatet er de aktive minus dem som trekkes.
    expect(summary.resultCount).toBe(3);
    expect(summary.deliveredCount).toBe(2);
    expect(summary.winners.map((w) => [w.slot.key, w.winner?.userId ?? null])).toEqual([
      ['ld-1', THIRD],
      ['ctp-1', null],
    ]);
  });

  it('har ingen trukne og ingen uten kort når alle har levert', () => {
    const plan = buildFinishPlan(
      bundle([
        player({ userId: ME, submittedAt: SUBMITTED }),
        player({ userId: MATE, submittedAt: SUBMITTED }),
      ]),
      ME,
    );
    expect(confirmSummary(plan, new Set(), {})).toEqual({
      resultCount: 2,
      deliveredCount: 2,
      withdrawn: [],
      noCard: [],
      winners: [],
    });
  });
});

describe('returnsToList', () => {
  // Kartet, ikke en liste, er porten: en ny kode i `EndRoundFailure` uten rad
  // her gir rød `tsc`, så noen må ta stilling til om den sender tilbake.
  const EXPECTED = {
    'no-session': false,
    offline: false,
    'not-found': false,
    'cup-not-manager': false,
    'cup-game': false,
    'match-on-round': true,
    'not-active': false,
    'no-players': false,
    'not-all-submitted': true,
    'not-all-approved': true,
    'withdrawal-unsupported': false,
    'withdraw-after-submit': true,
    'withdraw-after-submit-partial': true,
    'db-withdraw': false,
    'db-winners': false,
    'winner-withdrawn': true,
    'rls-denied': false,
    'no-rows': false,
    db: false,
  } satisfies Record<EndRoundFailure, boolean>;

  it.each(Object.entries(EXPECTED) as [EndRoundFailure, boolean][])(
    '«%s» → %s',
    (reason, expected) => {
      expect(returnsToList(reason)).toBe(expected);
    },
  );
});

describe('#2283: det flightene har meldt inn', () => {
  const claim = (over: Partial<FinishClaim>): FinishClaim => ({
    category: 'closest_to_pin',
    holeNumber: 7,
    flightNumber: 1,
    winnerUserId: 'marte',
    winner: { name: 'Marte Lie', nickname: null },
    distanceM: null,
    ...over,
  });
  const roster = [
    { userId: 'marte', name: 'Marte Lie' },
    { userId: 'kristian', name: 'Kristian Holm' },
  ];
  const ctp = { key: 'ctp-1', category: 'closest_to_pin', position: 1, hole: 7 } as const;

  it('flightene er nøklene rpc-ene bruker: [0] med én flight, ellers de aktives flightnumre', () => {
    const four = [1, 2, 3, 4].map((n) => player({ userId: `p${n}`, flightNumber: n % 2 }));
    expect(claimFlights('stableford', four)).toEqual([0]);
    const eight = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => player({ userId: `p${n}`, flightNumber: n <= 4 ? 1 : 2 }));
    expect(claimFlights('stableford', eight)).toEqual([1, 2]);
    expect(claimFlights('wolf', eight)).toEqual([0]);
    // En trukket spiller teller ikke, og en uten flight kan ikke melde inn.
    const odd = [...eight, player({ userId: 'x', flightNumber: 3, withdrawnAt: '2026-11-15' }), player({ userId: 'y' })];
    expect(claimFlights('stableford', odd)).toEqual([1, 2]);
  });

  it('kortest avstand først, svar uten avstand sist, og flighter som mangler', () => {
    const claims = [
      claim({ flightNumber: 1, distanceM: 2.4 }),
      claim({ flightNumber: 2, winnerUserId: 'kristian', winner: { name: 'Kristian Holm', nickname: null }, distanceM: 1.8 }),
      claim({ flightNumber: 3, winnerUserId: null, winner: null }),
      claim({ category: 'longest_drive', flightNumber: 4 }),
      claim({ holeNumber: 8, flightNumber: 4 }),
    ];
    expect(reportsForSlot(ctp, claims, [1, 2, 3, 4], roster)).toEqual({
      hole: 7,
      lines: [
        { flightNumber: 2, name: 'Kristian', distanceM: 1.8 },
        { flightNumber: 1, name: 'Marte', distanceM: 2.4 },
        { flightNumber: 3, name: null, distanceM: null },
      ],
      missingFlights: [4],
    });
  });

  it('en plass uten hull har ingen innmeldinger, og ingen innmelding gir tom liste', () => {
    expect(reportsForSlot({ ...ctp, hole: null }, [claim({})], [1], roster)).toBeNull();
    expect(reportsForSlot(ctp, [], [1, 2], roster)).toEqual({ hole: 7, lines: [], missingFlights: [1, 2] });
  });

  it('to med samme fornavn i spillet får fullt navn, så arrangøren ser hvem som vant (#2286)', () => {
    const twoMartes = [...roster, { userId: 'marte-b', name: 'Marte Berg' }];
    const claims = [
      claim({ flightNumber: 1, distanceM: 2.4 }),
      claim({ flightNumber: 2, winnerUserId: 'marte-b', winner: { name: 'Marte Berg', nickname: null }, distanceM: 1.8 }),
    ];
    expect(reportsForSlot(ctp, claims, [1, 2], twoMartes)?.lines.map((l) => l.name)).toEqual(['Marte Berg', 'Marte Lie']);
    // Uten navn gjelder kallenavnet, som ellers i appen.
    const nick = [claim({ winnerUserId: 'n', winner: { name: null, nickname: 'Kalle' } })];
    expect(reportsForSlot(ctp, nick, [1], roster)?.lines[0].name).toBe('Kalle');
  });
});

describe('#2283: flight-regelen har ett hjem', () => {
  it('claimFlights gir nøklene sideClaimFlightKey gir hver spiller, i lib/games', () => {
    const eight = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => player({ userId: `p${n}`, flightNumber: n <= 4 ? 1 : 2 }));
    const rosters = [
      eight,
      eight.slice(0, 4),
      [...eight, player({ userId: 'x', flightNumber: 3, withdrawnAt: '2026-11-15' }), player({ userId: 'y' })],
    ];
    for (const mode of ['stableford', 'wolf'] as const) {
      for (const roster of rosters) {
        const flightPlayers = roster.map((p) => ({ user_id: p.userId, flight_number: p.flightNumber, withdrawn_at: p.withdrawnAt }));
        const each = flightPlayers
          .map((p) => sharedSideContest.sideClaimFlightKey(mode, flightPlayers, p.user_id))
          .filter((k): k is number => k !== null);
        expect(claimFlights(mode, roster)).toEqual([...new Set(each)].sort((a, b) => a - b));
        expect(claimFlights(mode, roster)).toEqual(sharedSideContest.claimFlightKeys(mode, flightPlayers));
      }
    }
  });
});

describe('#2283: rapport-regelen har ett hjem', () => {
  it('reportsForSlot svarer det samme som lib/games/sideClaimReports, som nettets avslutt-side leser', () => {
    const claim = (over: Partial<FinishClaim>): FinishClaim => ({
      category: 'closest_to_pin',
      holeNumber: 7,
      flightNumber: 1,
      winnerUserId: 'marte',
      winner: { name: 'Marte Lie', nickname: null },
      distanceM: null,
      ...over,
    });
    const roster = [
      { userId: 'marte', name: 'Marte Lie' },
      { userId: 'marte-b', name: 'Marte Berg' },
      { userId: 'kristian', name: 'Kristian Holm' },
    ];
    const claims = [
      claim({ flightNumber: 1, distanceM: 2.4 }),
      claim({ flightNumber: 2, winnerUserId: 'kristian', winner: { name: 'Kristian Holm', nickname: null }, distanceM: 1.8 }),
      claim({ flightNumber: 3, winnerUserId: null, winner: null }),
      claim({ flightNumber: 4, winnerUserId: 'n', winner: { name: null, nickname: 'Kalle' } }),
      claim({ category: 'longest_drive', flightNumber: 5 }),
      claim({ holeNumber: 8, flightNumber: 5 }),
    ];
    const slots = [
      { key: 'ctp-1', category: 'closest_to_pin', position: 1, hole: 7 },
      { key: 'ld-1', category: 'longest_drive', position: 1, hole: 7 },
      { key: 'ctp-2', category: 'closest_to_pin', position: 2, hole: null },
    ] as const;
    for (const slot of slots) {
      const shared = jest.mocked(sharedReports.reportsForSlot);
      shared.mockClear();
      const fromApp = reportsForSlot(slot, claims, [1, 2, 3, 4, 5], roster);
      // Appen kaller den delte regelen med det den fikk, og gir svaret uendret tilbake.
      expect(shared).toHaveBeenCalledTimes(1);
      expect(shared).toHaveBeenCalledWith(slot, claims, [1, 2, 3, 4, 5], roster);
      expect(fromApp).toEqual(shared.mock.results[0].value);
    }
    // Ikke bare to like tomme svar: raden som er sortert og navngitt kommer fra den delte regelen.
    expect(reportsForSlot(slots[0], claims, [1, 2, 3, 4, 5], roster)?.lines.map((l) => l.flightNumber)).toEqual([2, 1, 3, 4]);
  });
});
