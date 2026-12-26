// #2255: reglene bak startbilletten (Type A).
//
// Billetten og stubben tegner bare det disse funksjonene svarer. Her låses
// felt 2 (lag, side, flight, spillere), DINE SLAG før og etter
// start, navnelista, kartlenken og hvilken stubb som tegnes i hvilken gren.
import { THREE_BY_SIX, UNKNOWN_MIXED_SETUP } from '../test/mixedRoundFixtures';
import type { BundleTeeRatings, GameBundle } from '../data/gameBundle';
import { homeBundle, homePlayer } from '../test/homeFixtures';
import {
  calendarEvent,
  mapSearchUrl,
  ownTeeOff,
  rosterNames,
  slotField,
  startField,
  ticketHeaderLine,
  ticketSlot,
  ticketStrokes,
  ticketStub,
} from './gameTicket';

const at = '2026-09-17T08:00:00.000Z';

const RATINGS: BundleTeeRatings = {
  lengthMeters: 6124,
  slopeMens: 125,
  courseRatingMens: 71.5,
  parTotalMens: 72,
  slopeLadies: 128,
  courseRatingLadies: 73,
  parTotalLadies: 72,
  slopeJuniors: null,
  courseRatingJuniors: null,
  parTotalJuniors: null,
};

function bundleWith(
  game: Parameters<typeof homeBundle>[0]['game'],
  players: GameBundle['players'],
  extra: Partial<GameBundle> = {},
): GameBundle {
  return { ...homeBundle({ game, players }), teeBoxName: 'Gul', teeRatings: RATINGS, ...extra };
}

describe('ticketSlot — felt 2', () => {
  const flights = [
    homePlayer({ userId: 'me', flightNumber: 2 }),
    homePlayer({ userId: 'a', flightNumber: 1 }),
    homePlayer({ userId: 'b', flightNumber: 2 }),
    homePlayer({ userId: 'c', flightNumber: 3 }),
    // Trukket i en fjerde flight: flighten finnes ikke lenger på banen.
    homePlayer({ userId: 'd', flightNumber: 4, withdrawnAt: at }),
  ];

  it.each([
    [
      'tre flighter, jeg i flight 2 → FLIGHT 2 av 3 (den trukne flighten telles ikke)',
      bundleWith({ gameMode: 'stableford' }, flights),
      { label: 'Flight', value: '2 av 3' },
    ],
    [
      'Texas scramble → LAG n',
      bundleWith({ gameMode: 'texas_scramble', modeConfig: { kind: 'texas_scramble', team_size: 2 } }, [
        homePlayer({ userId: 'me', teamNumber: 3, flightNumber: 2 }),
        homePlayer({ userId: 'a', teamNumber: 3, flightNumber: 1 }),
      ]),
      { label: 'Lag', value: '3' },
    ],
    [
      'singles matchplay → SIDE 2 (#1880: en side, ikke et lag)',
      bundleWith({ gameMode: 'singles_matchplay' }, [
        homePlayer({ userId: 'me', teamNumber: 2 }),
        homePlayer({ userId: 'a', teamNumber: 1 }),
      ]),
      { label: 'Side', value: '2' },
    ],
    [
      'fourball → SIDE 1',
      bundleWith({ gameMode: 'fourball_matchplay' }, [
        homePlayer({ userId: 'me', teamNumber: 1 }),
        homePlayer({ userId: 'a', teamNumber: 2 }),
      ]),
      { label: 'Side', value: '1' },
    ],
    [
      'match i en cup → LAG med cupens lagnavn, som i spillerlista (#3199)',
      bundleWith(
        {
          gameMode: 'fourball_matchplay',
          tournamentId: 'cup',
          cupTeamNames: { 1: 'Rød', 2: 'Blå' },
          teamNames: { 1: 'Ørn', 2: 'Hauk' },
        },
        [homePlayer({ userId: 'me', teamNumber: 2 }), homePlayer({ userId: 'a', teamNumber: 1 })],
      ),
      { label: 'Lag', value: 'Blå', isName: true },
    ],
    [
      'lagformat i en cup → LAG med cupens lagnavn',
      bundleWith(
        {
          gameMode: 'best_ball',
          modeConfig: { kind: 'best_ball', team_size: 2 },
          tournamentId: 'cup',
          cupTeamNames: { 1: 'Rød', 2: 'Blå' },
        },
        [homePlayer({ userId: 'me', teamNumber: 1 }), homePlayer({ userId: 'a', teamNumber: 2 })],
      ),
      { label: 'Lag', value: 'Rød', isName: true },
    ],
    [
      'match utenfor en cup med navn på sidene → LAG med navnet',
      bundleWith({ gameMode: 'singles_matchplay', teamNames: { 1: 'Ørn' } }, [
        homePlayer({ userId: 'me', teamNumber: 1 }),
        homePlayer({ userId: 'a', teamNumber: 2 }),
      ]),
      { label: 'Lag', value: 'Ørn', isName: true },
    ],
    [
      'bare den andre siden har navn → SIDE 2',
      bundleWith({ gameMode: 'singles_matchplay', teamNames: { 1: 'Ørn' } }, [
        homePlayer({ userId: 'me', teamNumber: 2 }),
        homePlayer({ userId: 'a', teamNumber: 1 }),
      ]),
      { label: 'Side', value: '2' },
    ],
    [
      '4-spillers stableford uten flighter → SPILLERE 4, trukket spiller telles ikke',
      bundleWith({ gameMode: 'stableford' }, [
        homePlayer({ userId: 'me', flightNumber: null }),
        homePlayer({ userId: 'a', flightNumber: null }),
        homePlayer({ userId: 'b', flightNumber: null }),
        homePlayer({ userId: 'c', flightNumber: null }),
        homePlayer({ userId: 'x', flightNumber: null, withdrawnAt: at }),
      ]),
      { label: 'Spillere', value: '4' },
    ],
    [
      'alle i samme flight → SPILLERE, ikke «FLIGHT 1 av 1»',
      bundleWith({ gameMode: 'stableford' }, [
        homePlayer({ userId: 'me', flightNumber: 1 }),
        homePlayer({ userId: 'a', flightNumber: 1 }),
      ]),
      { label: 'Spillere', value: '2' },
    ],
    [
      'lagformat uten lag satt ennå → faller videre til spillere',
      bundleWith({ gameMode: 'best_ball', modeConfig: { kind: 'best_ball', team_size: 2 } }, [
        homePlayer({ userId: 'me', teamNumber: null, flightNumber: null }),
        homePlayer({ userId: 'a', teamNumber: null, flightNumber: null }),
      ]),
      { label: 'Spillere', value: '2' },
    ],
    [
      'matchplay med side utenfor 1–2 → ingen SIDE',
      bundleWith({ gameMode: 'singles_matchplay' }, [
        homePlayer({ userId: 'me', teamNumber: 3, flightNumber: null }),
      ]),
      { label: 'Spillere', value: '1' },
    ],
    [
      'wolf bruker team_number som rotasjonsplass → ikke LAG',
      bundleWith({ gameMode: 'wolf' }, [
        homePlayer({ userId: 'me', teamNumber: 1, flightNumber: null }),
        homePlayer({ userId: 'a', teamNumber: 2, flightNumber: null }),
        homePlayer({ userId: 'b', teamNumber: 3, flightNumber: null }),
      ]),
      { label: 'Spillere', value: '3' },
    ],
  ])('%s', (_case, bundle, expected) => {
    expect(slotField(ticketSlot(bundle, 'me'))).toEqual(expected);
  });
});

describe('ticketHeaderLine', () => {
  it.each([
    ['stableford bruker den generelle andelen', 'stableford', 85, 'Gul tee · Stableford · 85\u00A0% handicap'],
    ['fourball har sin egen andel i mode_config', 'fourball_matchplay', 85, 'Gul tee · Fourball'],
    ['texas scramble likeså', 'texas_scramble', 100, 'Gul tee · Texas scramble'],
    ['uten lagret andel står ingen prosent', 'stableford', undefined, 'Gul tee · Stableford'],
  ])('%s', (_case, gameMode, pct, expected) => {
    const bundle = bundleWith({ gameMode, hcpAllowancePct: pct }, [homePlayer({ userId: 'me' })]);
    expect(ticketHeaderLine(bundle)).toBe(expected);
  });

  it.each([
    ['ligaflight med tak (#2660)', 'stableford', 32, 'Gul tee · Stableford · 75\u00A0% handicap · maks 32 slag'],
    ['uten tak står bare prosenten', 'stableford', null, 'Gul tee · Stableford · 75\u00A0% handicap'],
    ['et format med egen andel viser heller ikke taket', 'fourball_matchplay', 32, 'Gul tee · Fourball'],
  ])('%s', (_case, gameMode, cap, expected) => {
    const bundle = bundleWith({ gameMode, hcpAllowancePct: 75, hcpMaxStrokes: cap }, [homePlayer({ userId: 'me' })]);
    expect(ticketHeaderLine(bundle)).toBe(expected);
  });

  it.each([
    ['første ni', { from: 1, to: 9 }, false, 'Gul tee · Matchplay · Første ni'],
    ['siste ni', { from: 10, to: 18 }, false, 'Gul tee · Matchplay · Siste ni'],
    ['de ni på en ni-hulls bane', { from: 1, to: 9 }, true, 'Gul tee · Matchplay · 9 hull'],
    ['hele runden sier ingenting', { from: 1, to: 18 }, true, 'Gul tee · Matchplay'],
  ])('#3198: hullene matchen går over, %s', (_case, holeRange, courseNineHoles, expected) => {
    const bundle = bundleWith(
      { gameMode: 'singles_matchplay', status: 'scheduled', holeRange },
      [homePlayer({ userId: 'me' })],
      { courseNineHoles },
    );
    expect(ticketHeaderLine(bundle)).toBe(expected);
  });

  // Orkestratorens valg 26.12: billetten i en cupmatch over ni hull sier det samme.
  it.each([
    ['en egen match', null],
    ['en cupmatch', 'cup-1'],
  ])('#3198: %s over siste ni sier hullene og teller slagene på dem før start', (_case, tournamentId) => {
    const bundle = bundleWith(
      {
        gameMode: 'singles_matchplay',
        modeConfig: { kind: 'singles_matchplay', team_size: 1, teams_count: 2 },
        status: 'scheduled',
        holeRange: { from: 10, to: 18 },
        tournamentId,
      },
      [homePlayer({ userId: 'me', courseHandicap: null, teamNumber: 1 })],
    );
    expect(ticketHeaderLine(bundle)).toBe('Gul tee · Matchplay · Siste ni');
    expect(
      ticketStrokes({ bundle, me: bundle.players[0], profileHcpIndex: 12.4, teamMode: false, teamHandicap: null }),
    ).toBe('4');
  });

  it('#3198: en cupmatch over 13–18 før start sier ikke hvilke hull, men teller slagene på dem', () => {
    const bundle = bundleWith(
      {
        gameMode: 'singles_matchplay',
        modeConfig: { kind: 'singles_matchplay', team_size: 1, teams_count: 2 },
        status: 'scheduled',
        holeRange: { from: 13, to: 18 },
        tournamentId: 'cup-1',
      },
      [homePlayer({ userId: 'me', courseHandicap: null, teamNumber: 1 })],
    );
    expect(ticketHeaderLine(bundle)).toBe('Gul tee · Matchplay');
    // 13 slag, ett på indeks 1–13, og indeksen er hullnummeret: bare hull 13.
    expect(
      ticketStrokes({ bundle, me: bundle.players[0], profileHcpIndex: 12.4, teamMode: false, teamHandicap: null }),
    ).toBe('1');
  });

  it('uten tee og ukjent format står det som finnes', () => {
    const bundle = { ...bundleWith({ gameMode: 'ukjent' }, []), teeBoxName: null };
    expect(ticketHeaderLine(bundle)).toBe('');
  });
});

describe('ticketStrokes — DINE SLAG', () => {
  const stableford = { gameMode: 'stableford', modeConfig: { kind: 'stableford', team_size: 1 } };

  it('etter start: det frosne tallet, samme som scorekorthodet', () => {
    const bundle = bundleWith(stableford, [homePlayer({ userId: 'me', courseHandicap: 15 })]);
    expect(
      ticketStrokes({ bundle, me: bundle.players[0], profileHcpIndex: null, teamMode: false, teamHandicap: null }),
    ).toBe('15');
  });

  it('fourball med 85 %: spillehandicapen slagene fordeles fra, ikke banehandicapen', () => {
    const bundle = bundleWith(
      { gameMode: 'fourball_matchplay', modeConfig: { kind: 'fourball_matchplay', team_size: 2, allowance_pct: 85 } },
      [homePlayer({ userId: 'me', courseHandicap: 20, teamNumber: 1 })],
    );
    expect(
      ticketStrokes({ bundle, me: bundle.players[0], profileHcpIndex: null, teamMode: false, teamHandicap: null }),
    ).toBe('17');
  });

  it('pluss-handicap vises med pluss, som i Golfbox', () => {
    const bundle = bundleWith(stableford, [homePlayer({ userId: 'me', courseHandicap: -2 })]);
    expect(
      ticketStrokes({ bundle, me: bundle.players[0], profileHcpIndex: null, teamMode: false, teamHandicap: null }),
    ).toBe('+2');
  });

  it('før start: regnet fra hcp-indeksen med spillets andel, samme vei som frysingen', () => {
    // 12,4 × 125/113 + (71,5 − 72) = 13,22; 85 % = 11,24 → 11.
    const bundle = bundleWith({ ...stableford, status: 'scheduled', hcpAllowancePct: 85 }, [
      homePlayer({ userId: 'me', courseHandicap: null }),
    ]);
    expect(
      ticketStrokes({ bundle, me: bundle.players[0], profileHcpIndex: 12.4, teamMode: false, teamHandicap: null }),
    ).toBe('11');
  });

  it('før start: andelen tas av urundet banehandicap, én avrunding (#2924)', () => {
    // 10,7 × 125/113 + (71,5 − 72) = 11,34; 85 % = 9,64 → 10.
    // Avrundet først (11 × 85 % = 9,35) ville det blitt 9.
    const bundle = bundleWith({ ...stableford, status: 'scheduled', hcpAllowancePct: 85 }, [
      homePlayer({ userId: 'me', courseHandicap: null }),
    ]);
    expect(
      ticketStrokes({ bundle, me: bundle.players[0], profileHcpIndex: 10.7, teamMode: false, teamHandicap: null }),
    ).toBe('10');
  });

  it('før start i en ligaflight med tak: taket kommer etter prosenten, som ved frysingen (#2660)', () => {
    // 54 × 125/113 + (71,5 − 72) = 59,23; 75 % = 44,42 → 44; taket gir 32.
    const bundle = bundleWith({ ...stableford, status: 'scheduled', hcpAllowancePct: 75, hcpMaxStrokes: 32 }, [
      homePlayer({ userId: 'me', courseHandicap: null }),
    ]);
    expect(
      ticketStrokes({ bundle, me: bundle.players[0], profileHcpIndex: 54, teamMode: false, teamHandicap: null }),
    ).toBe('32');
  });

  // #3198: 12,4 × 125/113 + (71,5 − 72) = 13,22 → 13 slag, ett på indeks 1–13.
  // Indeksen er hullnummeret, så første ni har ni av dem og siste ni fire.
  it.each([
    ['første ni', { from: 1, to: 9 }, '9'],
    ['siste ni', { from: 10, to: 18 }, '4'],
    ['alle 18', { from: 1, to: 18 }, '13'],
  ])('før start: slagene på hullene i matchen, %s', (_case, holeRange, expected) => {
    const bundle = bundleWith(
      {
        gameMode: 'singles_matchplay',
        modeConfig: { kind: 'singles_matchplay', team_size: 1, teams_count: 2 },
        status: 'scheduled',
        holeRange,
      },
      [homePlayer({ userId: 'me', courseHandicap: null, teamNumber: 1 })],
    );
    expect(
      ticketStrokes({ bundle, me: bundle.players[0], profileHcpIndex: 12.4, teamMode: false, teamHandicap: null }),
    ).toBe(expected);
  });

  it('lagkort i scramble før start: «—», ikke 0 — lagshandicapen finnes først når handicapene er frosset', () => {
    // Motoren regner et manglende banehandicap som 0, og lagshandicapen blir da 0.
    const bundle = bundleWith(
      { gameMode: 'texas_scramble', modeConfig: { kind: 'texas_scramble', team_size: 2 }, status: 'scheduled' },
      [homePlayer({ userId: 'me', courseHandicap: null, teamNumber: 1 })],
    );
    expect(
      ticketStrokes({ bundle, me: bundle.players[0], profileHcpIndex: 12.4, teamMode: true, teamHandicap: 0 }),
    ).toBe('—');
  });

  it('lagkort i scramble: lagets handicap fra motoren', () => {
    const bundle = bundleWith({ gameMode: 'texas_scramble', modeConfig: { kind: 'texas_scramble', team_size: 2 } }, [
      homePlayer({ userId: 'me', courseHandicap: 18, teamNumber: 1 }),
    ]);
    expect(
      ticketStrokes({ bundle, me: bundle.players[0], profileHcpIndex: null, teamMode: true, teamHandicap: 6 }),
    ).toBe('6');
  });

  it.each([
    ['reveal-runde som pågår', { ...stableford, scoreVisibility: 'reveal' }, 15, 12.4],
    ['reveal-runde før start', { ...stableford, scoreVisibility: 'reveal', status: 'scheduled' }, null, 12.4],
    ['før start uten hcp-indeks', { ...stableford, status: 'scheduled' }, null, null],
  ])('%s → «—»', (_case, game, courseHandicap, hcp) => {
    const bundle = bundleWith(game, [homePlayer({ userId: 'me', courseHandicap })]);
    expect(
      ticketStrokes({ bundle, me: bundle.players[0], profileHcpIndex: hcp, teamMode: false, teamHandicap: null }),
    ).toBe('—');
  });

  it('uten meg i rosteret → «—»', () => {
    const bundle = bundleWith(stableford, []);
    expect(ticketStrokes({ bundle, me: undefined, profileHcpIndex: 10, teamMode: false, teamHandicap: null })).toBe(
      '—',
    );
  });
});

// #3105: en spiller kan ha en annen tee enn runden. Billetten viser og regner fra
// seerens egen tee, ikke rundens.
describe('spillerens egen tee (#3105)', () => {
  // Rundens tee er Gul: 125 / 70,1 / par 72.
  const YELLOW: BundleTeeRatings = { ...RATINGS, slopeMens: 125, courseRatingMens: 70.1, parTotalMens: 72 };
  const RED: BundleTeeRatings = {
    ...RATINGS,
    slopeMens: 112,
    courseRatingMens: 64.6,
    parTotalMens: 72,
    slopeLadies: null,
    courseRatingLadies: null,
    parTotalLadies: null,
  };
  const stableford = {
    gameMode: 'stableford',
    modeConfig: { kind: 'stableford', team_size: 1 },
    status: 'scheduled',
    hcpAllowancePct: 100,
  };
  const ownRed = { teeBoxId: 'tee-red', teeBoxName: 'Rød', teeRatings: RED };

  function withTee(own: Partial<GameBundle['players'][number]>): GameBundle {
    return bundleWith(stableford, [homePlayer({ userId: 'me', courseHandicap: null, ...own })], {
      teeBoxName: 'Gul',
      teeRatings: YELLOW,
    });
  }

  it('hodelinja sier «Rød tee» for en spiller fra rød, selv om runden går fra gul', () => {
    const bundle = withTee(ownRed);
    expect(ticketHeaderLine(bundle, bundle.players[0])).toBe('Rød tee · Stableford · 100\u00A0% handicap');
  });

  it('uten egen tee: rundens «Gul tee»', () => {
    const bundle = withTee({});
    expect(ticketHeaderLine(bundle, bundle.players[0])).toBe('Gul tee · Stableford · 100\u00A0% handicap');
    // Og uten seer, som før.
    expect(ticketHeaderLine(bundle)).toBe('Gul tee · Stableford · 100\u00A0% handicap');
  });

  it('DINE SLAG før start regnes fra rød: 23,6 × 112/113 + (64,6 − 72) = 15,99 → 16', () => {
    const bundle = withTee(ownRed);
    expect(
      ticketStrokes({ bundle, me: bundle.players[0], profileHcpIndex: 23.6, teamMode: false, teamHandicap: null }),
    ).toBe('16');
  });

  it('DINE SLAG uten egen tee regnes fra rundens gule: 23,6 × 125/113 + (70,1 − 72) = 24,2 → 24', () => {
    const bundle = withTee({});
    expect(
      ticketStrokes({ bundle, me: bundle.players[0], profileHcpIndex: 23.6, teamMode: false, teamHandicap: null }),
    ).toBe('24');
  });

  // #3174: i en cup og en liga kommer kategorien fra profilen, og starten klemmer den
  // mot teen. Billetten viser det samme tallet før start.
  describe('en kvinne på en tee med bare herretall, før start', () => {
    const MENS_ONLY = { ...YELLOW, slopeLadies: null, courseRatingLadies: null, parTotalLadies: null };
    const strokes = (game: object, teeRatings: typeof YELLOW, own: object = {}) => {
      const bundle = bundleWith({ ...stableford, status: 'scheduled', ...game }, [
        homePlayer({ userId: 'me', courseHandicap: null, teeGender: 'ladies', ...own }),
      ], { teeBoxName: 'Gul', teeRatings });
      return ticketStrokes({ bundle, me: bundle.players[0], profileHcpIndex: 23.6, teamMode: false, teamHandicap: null });
    };

    it.each([
      ['en cup', { tournamentId: 'cup-1' }],
      ['en liga', { leagueRoundId: 'runde-1' }],
    ])('%s: herretallene gjelder', (_case, game) => {
      expect(strokes(game, MENS_ONLY)).toBe('24');
    });

    it('har teen dametall, gjelder de', () => {
      const both = { ...MENS_ONLY, slopeLadies: 113, courseRatingLadies: 74, parTotalLadies: 72 };
      // 23,6 + (74 − 72) = 25,6 → 26, mot 24 fra herretallene.
      expect(strokes({ tournamentId: 'cup-1' }, both)).toBe('26');
    });

    it('en vanlig runde: «—» som før', () => {
      expect(strokes({}, MENS_ONLY)).toBe('—');
    });
  });

  it('en annen spillers egen tee flytter ikke min: seeren er den som regnes', () => {
    const bundle = bundleWith(stableford, [
      homePlayer({ userId: 'me', courseHandicap: null }),
      homePlayer({ userId: 'kari', courseHandicap: null, ...ownRed }),
    ], { teeBoxName: 'Gul', teeRatings: YELLOW });
    const me = bundle.players[0];
    expect(ticketHeaderLine(bundle, me)).toContain('Gul tee');
    expect(
      ticketStrokes({ bundle, me, profileHcpIndex: 23.6, teamMode: false, teamHandicap: null }),
    ).toBe('24');
  });

  it('kalendernotatet følger seerens tee', () => {
    const bundle = withTee(ownRed);
    const own = calendarEvent({ ...bundle, game: { ...bundle.game, scheduledTeeOffAt: '2026-10-03T07:30:00.000Z' } }, bundle.players[0]);
    expect(own?.notes).toBe('Rød tee · Stableford · 100\u00A0% handicap');
  });
});

describe('rosterNames', () => {
  it.each([
    [[], 'Du'],
    [['Marte'], 'Du og Marte'],
    [['Marte', 'Jonas', 'Kristian'], 'Du, Marte, Jonas og Kristian'],
    [['A', 'B', 'C', 'D'], 'Du, A, B, C og D'],
    // Som avatarene: fire med navn, resten som et tall.
    [['A', 'B', 'C', 'D', 'E', 'F'], 'Du, A, B, C, D og 2 til'],
  ])('%j → %s', (names, expected) => {
    expect(rosterNames(names)).toBe(expected);
  });
});

describe('startField', () => {
  const now = new Date(2026, 8, 29, 12, 0); // tirsdag 29. september

  it('klokkeslettet er verdien, datoen står under når runden ikke er i dag', () => {
    const later = new Date(2026, 9, 3, 9, 30).toISOString(); // lørdag 3. oktober
    expect(startField(later, now)).toEqual({
      value: '09:30',
      sub: 'Lør 3. okt',
      a11y: 'Start: lørdag 3. oktober kl. 09:30',
    });
  });

  it('i dag: bare klokkeslettet, som i designet', () => {
    const today = new Date(2026, 8, 29, 9, 20).toISOString();
    expect(startField(today, now)).toEqual({
      value: '09:20',
      sub: null,
      a11y: 'Start: tirsdag 29. september kl. 09:20',
    });
  });

  it('en Dubai-runde (#3099): rundens klokke, og «lokal tid» under og i setningen', () => {
    const dubai = '2026-12-20T06:00:00.000Z';
    expect(startField(dubai, now, 'Asia/Dubai')).toEqual({
      value: '10:00',
      sub: 'Søn 20. des · lokal tid',
      a11y: 'Start: søndag 20. desember kl. 10:00 lokal tid',
    });
    // Oslo-sone eller ingen sone: ingen «lokal tid».
    expect(startField(dubai, now, 'Europe/Oslo').a11y).toBe('Start: søndag 20. desember kl. 07:00');
    expect(startField(dubai, now).a11y).toBe('Start: søndag 20. desember kl. 06:00');
  });

  it('uten tid: strek som verdi, «Tid ikke satt» under', () => {
    for (const iso of [null, 'ikke en dato']) {
      expect(startField(iso, now)).toEqual({ value: '—', sub: 'Tid ikke satt', a11y: 'Start: Tid ikke satt' });
    }
  });
});

describe('mapSearchUrl', () => {
  it('Kart på iPhone, geo-søk på Android, banenavnet kodet', () => {
    expect(mapSearchUrl('Losby Golf', 'ios')).toBe('https://maps.apple.com/?q=Losby%20Golf');
    expect(mapSearchUrl('Byneset & Co', 'android')).toBe('geo:0,0?q=Byneset%20%26%20Co');
  });
});

describe('ticketStub — samme grener og rekkefølge som før', () => {
  const me = homePlayer({ userId: 'me' });
  const base = {
    status: 'active',
    gate: null,
    me,
    filled: [] as number[],
    holes: Array.from({ length: 18 }, (_, i) => i + 1),
    submittedAt: null,
    approvedAt: null,
    requirePeerApproval: false,
  };
  it('shotgun: «Fortsett på hull» følger flightens egen start', () => {
    expect(
      ticketStub({ ...base, filled: [10, 11, 12, 13, 14], startType: 'shotgun' }),
    ).toMatchObject({ kind: 'active', nextHole: 15 });
    // #3174: også når runden ikke er merket som shotgun.
    expect(ticketStub({ ...base, filled: [10, 11, 12, 13, 14, 15] })).toMatchObject({ nextHole: 16 });
    expect(ticketStub({ ...base, filled: [5, 6] })).toMatchObject({ nextHole: 1 });
  });

  it('#3174: billetten hopper over låste hull, og er bare de igjen, går den til leveringen', () => {
    const locked = new Set([14, 15]);
    const filled = base.holes.filter((hole) => ![5, 14, 15].includes(hole));
    expect(ticketStub({ ...base, filled, locked })).toMatchObject({ state: 'in_progress', nextHole: 5, played: 15 });
    expect(ticketStub({ ...base, filled: [...filled, 5], locked })).toMatchObject({ state: 'ready_to_submit', played: 16 });
  });

  // #2752: delt cup-dag og avledet kamp.
  describe('halve dager', () => {
    const backNine = [10, 11, 12, 13, 14, 15, 16, 17, 18];
    const bridge = { gameId: 'back9', holeNumber: 10 };

    it('andre halvdel teller sine ni hull og starter på hull 10', () => {
      expect(ticketStub({ ...base, holes: backNine, filled: [10, 11] })).toMatchObject({
        kind: 'active',
        state: 'in_progress',
        played: 2,
        total: 9,
        nextHole: 12,
      });
    });

    it('andre halvdel ferdig ført: klar til levering', () => {
      expect(ticketStub({ ...base, holes: backNine, filled: backNine })).toMatchObject({
        state: 'ready_to_submit',
      });
    });

    it('broen følger med stubben', () => {
      expect(ticketStub({ ...base, bridge })).toMatchObject({ kind: 'active', bridge });
    });

    it('en avledet kamp i gang peker på kampen slagene føres i, også for en trukket spiller', () => {
      const host = { gameId: 'host', name: 'Best ball' };
      const derived = { kind: 'derived', hostGameId: 'host', hostName: 'Best ball' };
      expect(ticketStub({ ...base, host })).toEqual(derived);
      expect(ticketStub({ ...base, host, me: { ...me, withdrawnAt: at } })).toEqual(derived);
    });

    it('en avledet kamp som er ferdig, viser resultatet som andre', () => {
      expect(
        ticketStub({ ...base, status: 'finished', host: { gameId: 'host', name: null } }),
      ).toMatchObject({ kind: 'finished' });
    });

    it('en utenforstående får ikke kampens side', () => {
      expect(ticketStub({ ...base, me: undefined, host: { gameId: 'host', name: null } })).toEqual({
        kind: 'notPlayer',
      });
    });
  });

  const seven = [1, 2, 3, 4, 5, 6, 7];
  const all = Array.from({ length: 18 }, (_, i) => i + 1);

  it.each([
    ['stengt format slår alt', { gate: 'mode' as const, me: undefined }, { kind: 'gated', reason: 'mode' }],
    ['ikke spiller', { me: undefined }, { kind: 'notPlayer' }],
    [
      'trukket av seg selv',
      { me: { ...me, withdrawnAt: at, withdrawnByUserId: 'me' }, status: 'active', gameMode: 'best_ball' },
      { kind: 'withdrawn', bySelf: true, canUndo: true },
    ],
    [
      'trukket av arrangøren',
      { me: { ...me, withdrawnAt: at, withdrawnByUserId: 'org' }, status: 'active', gameMode: 'best_ball' },
      { kind: 'withdrawn', bySelf: false, canUndo: false },
    ],
    [
      'trukket selv fra en planlagt cup-kamp: ingen angring, det er arrangørens (#2752)',
      { me: { ...me, withdrawnAt: at, withdrawnByUserId: 'me' }, status: 'scheduled', cupGame: true },
      { kind: 'cupWithdrawn', bySelf: true },
    ],
    [
      'trukket av arrangøren fra en planlagt cup-kamp',
      { me: { ...me, withdrawnAt: at, withdrawnByUserId: 'org' }, status: 'scheduled', cupGame: true },
      { kind: 'cupWithdrawn', bySelf: false },
    ],
    [
      'trukket fra en cup-kamp som pågår, i et format med frafall: spillets egen angring gjelder',
      { me: { ...me, withdrawnAt: at, withdrawnByUserId: 'me' }, status: 'active', cupGame: true, gameMode: 'best_ball' },
      { kind: 'withdrawn', bySelf: true, canUndo: true },
    ],
    [
      'trukket fra en match-play-kamp som pågår (makkeren spiller alene): ingen angring, serveren sier nei',
      { me: { ...me, withdrawnAt: at, withdrawnByUserId: 'me' }, status: 'active', cupGame: true, gameMode: 'fourball_matchplay' },
      { kind: 'withdrawn', bySelf: true, canUndo: false },
    ],
    [
      'trukket fra et ferdig spill: ingen angring',
      { me: { ...me, withdrawnAt: at, withdrawnByUserId: 'me' }, status: 'finished', gameMode: 'best_ball' },
      { kind: 'withdrawn', bySelf: true, canUndo: false },
    ],
    ...([3, null] as const).map((teamNumber): [string, object, object] => [
      `trukket selv i Byttelag, plass ${teamNumber}: bare den som har en plass, kan angre (#3209)`,
      {
        me: { ...me, teamNumber, withdrawnAt: at, withdrawnByUserId: 'me' },
        status: 'active',
        gameMode: 'mixed_round',
        modeConfig: THREE_BY_SIX,
      },
      { kind: 'withdrawn', bySelf: true, canUndo: teamNumber !== null },
    ]),
    [
      'Byttelag med et oppsett appen ikke kjenner: ingen knapp til et hull (#3209)',
      { gameMode: 'mixed_round', modeConfig: UNKNOWN_MIXED_SETUP },
      { kind: 'unknownSetup' },
    ],
    [
      'Byttelag med et ukjent oppsett og alle hull ført: kortet kan leveres',
      { gameMode: 'mixed_round', modeConfig: UNKNOWN_MIXED_SETUP, filled: all },
      expect.objectContaining({ kind: 'active', state: 'ready_to_submit' }),
    ],
    ['utkast', { status: 'draft' }, { kind: 'draft' }],
    ['planlagt', { status: 'scheduled' }, { kind: 'scheduled', ownTeeOff: null }],
    [
      'avsluttet med plass',
      { status: 'finished', me: { ...me, resultSummary: { kind: 'placement' as const, rank: 3, fieldSize: 12, isTeam: false } } },
      { kind: 'finished', result: { text: '3. plass av 12', isWin: false } },
    ],
    [
      'avsluttet med seier: gull',
      { status: 'finished', me: { ...me, resultSummary: { kind: 'placement' as const, rank: 1, fieldSize: 12, isTeam: false } } },
      { kind: 'finished', result: { text: 'Du vant', isWin: true } },
    ],
    ['avsluttet uten plass', { status: 'finished' }, { kind: 'finished', result: null }],
    ['ukjent status', { status: 'rar' }, { kind: 'none' }],
    ['aktiv, 0 hull', {}, { kind: 'active', state: 'not_started', played: 0, total: 18, nextHole: 1 }],
    ['aktiv, 7 hull', { filled: seven }, { kind: 'active', state: 'in_progress', played: 7, total: 18, nextHole: 8 }],
    [
      'aktiv, hull 1–3 og 5 ført: neste er det første tomme',
      { filled: [1, 2, 3, 5] },
      { kind: 'active', state: 'in_progress', played: 4, total: 18, nextHole: 4 },
    ],
    ['aktiv, alle 18', { filled: all }, { kind: 'active', state: 'ready_to_submit', played: 18, total: 18, nextHole: 1 }],
    [
      'levert, venter på makker',
      { filled: all, submittedAt: at, requirePeerApproval: true },
      { kind: 'active', state: 'submitted_pending_approval', played: 18, total: 18, nextHole: 1 },
    ],
    [
      'levert og godkjent',
      { filled: all, submittedAt: at, approvedAt: at, requirePeerApproval: true },
      { kind: 'active', state: 'submitted_approved', played: 18, total: 18, nextHole: 1 },
    ],
  ])('%s', (_case, overrides, expected) => {
    expect(ticketStub({ ...base, ...overrides })).toEqual(expected);
  });
});

describe('calendarEvent — «Legg til i kalender» (#2255 PR 2)', () => {
  const teeOff = '2026-10-03T07:30:00.000Z';

  it('18 hull: spillnavn, bane, tee-off og 4 t 30 min, med hodelinja som notat', () => {
    const bundle = bundleWith({ name: 'Klubbmesterskap', scheduledTeeOffAt: teeOff, hcpAllowancePct: 85 }, []);
    expect(calendarEvent(bundle)).toEqual({
      title: 'Klubbmesterskap',
      location: 'Losby',
      startDate: teeOff,
      endDate: '2026-10-03T12:00:00.000Z',
      notes: 'Gul tee · Stableford · 85\u00A0% handicap',
    });
  });

  it('9 hull: 2 t 15 min', () => {
    const bundle = bundleWith({ scheduledTeeOffAt: teeOff, holeRange: { from: 10, to: 18 } }, []);
    expect(calendarEvent(bundle)?.endDate).toBe('2026-10-03T09:45:00.000Z');
  });

  it('uten bane står ingen stedsangivelse', () => {
    const bundle = { ...bundleWith({ scheduledTeeOffAt: teeOff }, []), courseName: null };
    expect(calendarEvent(bundle)?.location).toBeNull();
  });

  it.each([
    ['uten tee-off', null],
    ['med en ulesbar tee-off', 'ikke en dato'],
  ])('%s: ingen hendelse, og knappen vises ikke', (_case, iso) => {
    expect(calendarEvent(bundleWith({ scheduledTeeOffAt: iso }, []))).toBeNull();
  });
});

// #2451: spillerens egen starttid etter den delte regelen. Suitene kjører med
// TZ=UTC, så 08:00Z står som 08:00.
describe('ownTeeOff (#2451)', () => {
  const nine = (gameMode: string, teamSize?: number) =>
    bundleWith(
      {
        gameMode,
        status: 'scheduled',
        modeConfig: teamSize ? { team_size: teamSize } : {},
        scheduledTeeOffAt: '2026-11-21T08:00:00.000Z',
        teeIntervalMinutes: 12,
      },
      Array.from({ length: 9 }, (_, i) =>
        homePlayer({ userId: i === 8 ? 'me' : `p${i}`, flightNumber: Math.floor(i / 3) + 1 }),
      ),
    );

  it('slagspill, 12 min: flight 3 går ut 08:24 og får «i flight 3»', () => {
    expect(ownTeeOff(nine('solo_strokeplay'), 'me')).toEqual({ clock: '08:24', flight: 3, team: null });
  });

  it('lagformat med par: gruppen er to par, og linja sier laget', () => {
    const pairs = bundleWith(
      { gameMode: 'patsome', status: 'scheduled', modeConfig: { team_size: 2 }, scheduledTeeOffAt: '2026-11-21T08:00:00.000Z', teeIntervalMinutes: 10 },
      Array.from({ length: 8 }, (_, i) =>
        homePlayer({ userId: i === 5 ? 'me' : `p${i}`, teamNumber: Math.floor(i / 2) + 1, flightNumber: Math.floor(i / 2) + 1 }),
      ),
    );
    expect(ownTeeOff(pairs, 'me')).toEqual({ clock: '08:10', flight: null, team: 3 });
  });

  it('en Dubai-runde (#3099): klokka på rundens klokke, med «lokal tid»', () => {
    const b = nine('solo_strokeplay');
    const dubai = { ...b, game: { ...b.game, timezone: 'Asia/Dubai' } };
    // 08:00 UTC + 24 min = 08:24 UTC = 12:24 i Dubai.
    expect(ownTeeOff(dubai, 'me')).toEqual({ clock: '12:24 lokal tid', flight: 3, team: null });
  });

  it('ingen linje uten tid mellom flightene, også i en bundel fra før feltet fantes', () => {
    const b = nine('solo_strokeplay');
    expect(ownTeeOff({ ...b, game: { ...b.game, teeIntervalMinutes: null } }, 'me')).toBeNull();
    const { teeIntervalMinutes: _gone, ...stale } = b.game;
    expect(ownTeeOff({ ...b, game: stale }, 'me')).toBeNull();
  });

  it('ingen linje med fire eller færre, uten tee-off, eller for en som ikke spiller', () => {
    const four = bundleWith(
      { gameMode: 'solo_strokeplay', status: 'scheduled', scheduledTeeOffAt: '2026-11-21T08:00:00.000Z', teeIntervalMinutes: 10 },
      [1, 1, 2, 2].map((f, i) => homePlayer({ userId: i === 3 ? 'me' : `p${i}`, flightNumber: f })),
    );
    expect(ownTeeOff(four, 'me')).toBeNull();
    const b = nine('solo_strokeplay');
    expect(ownTeeOff({ ...b, game: { ...b.game, scheduledTeeOffAt: null } }, 'me')).toBeNull();
    expect(ownTeeOff(b, 'tilskuer')).toBeNull();
  });

  it('ticketStub tar den med i en planlagt runde', () => {
    const own = { clock: '08:24', flight: 3, team: null };
    const opts = {
      status: 'scheduled',
      gate: null,
      me: homePlayer({ userId: 'me' }),
      filled: [],
      holes: [],
      submittedAt: null,
      approvedAt: null,
      requirePeerApproval: false,
      ownTeeOff: own,
    };
    expect(ticketStub(opts)).toEqual({
      kind: 'scheduled',
      ownTeeOff: own,
    });
  });
});
