// Native N3 (#1825): rosteret i appen.
//
// Reglene selv er delte (`lib/games/flightScope.ts` — TS-tvillingen til
// `can_score_for`), så det som testes her er oversettelsen: at bundelens
// camelCase kommer riktig inn i dem. Flight-utvalget på hull-siden
// (`resolveFlight`) er en ren videresending og testes der regelen bor (#2228).
import type { GameMode } from '../../../../lib/scoring/modes/types';
import type { LocalScore } from '../data/db';
import type { BundlePlayer } from '../data/gameBundle';
import {
  emptyHoleLines,
  deliverForButton,
  flightDeliveryButton,
  flightDeliveryFor,
  flightCtaLabel,
  flightDeliveryLines,
  ownCardApproval,
  partialDeliveryNotice,
  pendingApprovals,
  rosterMarks,
  rosterStatus,
  shouldConfirmParticipation,
  toRoster,
} from './roster';

function player(overrides: Partial<BundlePlayer> & { userId: string }): BundlePlayer {
  return {
    name: overrides.userId,
    nickname: null,
    teamNumber: null,
    flightNumber: null,
    courseHandicap: 12,
    teeGender: 'mens',
    acceptedAt: null,
    submittedAt: null,
    submittedByUserId: null,
    approvedAt: null,
    rejectionReason: null,
    withdrawnAt: null,
    withdrawnByUserId: null,
    isGuest: false,
    ...overrides,
  };
}

const SOLO: GameMode = 'solo_strokeplay';

function idsOf(entries: { user_id: string }[]): string[] {
  return entries.map((e) => e.user_id);
}

describe('pendingApprovals', () => {
  // #2220: lista finnes bare der webben viser godkjenn-beskjeden sin
  // (`PendingApprovalsBanner.tsx:29`): runden krever godkjenning OG pågår.
  // Uten gaten ba appen makkerne godkjenne i vanlige runder, og i avsluttede.
  // Første rad er den gamle testen: leverte, ikke godkjente kort fra
  // flight-makkere — aldri mitt eget.
  it.each([
    [true, 'active', ['mate']],
    [false, 'active', []],
    [true, 'finished', []],
    [true, 'scheduled', []],
  ])(
    'requirePeerApproval=%p og status=%p gir %p',
    (requirePeerApproval: boolean, status: string, expected: string[]) => {
      const roster = toRoster([
        player({ userId: 'me', submittedAt: '2026-08-30T10:00:00.000Z' }),
        player({ userId: 'mate', submittedAt: '2026-08-30T10:05:00.000Z' }),
        player({ userId: 'nothanded' }),
        player({
          userId: 'done',
          submittedAt: '2026-08-30T10:01:00.000Z',
          approvedAt: '2026-08-30T10:02:00.000Z',
        }),
      ]);
      const game = { gameMode: SOLO, status, requirePeerApproval };

      expect(idsOf(pendingApprovals(roster, game, 'me'))).toEqual(expected);
    },
  );
});

describe('den som leverte kortet, godkjenner det ikke (#2200)', () => {
  // Oversettelsen er det som testes: `submittedByUserId` må komme fram til den
  // delte regelen, ellers ber appen meg godkjenne et kort jeg leverte selv.
  const roster = toRoster([
    player({ userId: 'me', submittedAt: '2026-09-27T10:00:00.000Z' }),
    player({
      userId: 'mate',
      submittedAt: '2026-09-27T10:00:00.000Z',
      submittedByUserId: 'me',
    }),
    player({
      userId: 'other',
      submittedAt: '2026-09-27T10:05:00.000Z',
      submittedByUserId: 'other',
    }),
  ]);
  const game = { gameMode: SOLO, status: 'active', requirePeerApproval: true };

  it('holder kortet jeg leverte for makkeren utenfor lista mi', () => {
    expect(idsOf(pendingApprovals(roster, game, 'me'))).toEqual(['other']);
  });
});

describe('arrangørens eget kort i ventelista (#2213, #2200)', () => {
  // Den delte `organizerApprovalRow` er regelen; her testes at leverandøren
  // kommer fram til den. Leverte eneste makker kortet mitt, kan ingen godkjenne
  // det, og da er veien ut en annen enn «be en medspiller».
  const at = '2026-09-27T10:00:00.000Z';

  it('ingen kan godkjenne når eneste makker leverte kortet mitt', () => {
    const roster = toRoster([
      player({ userId: 'me', submittedAt: at, submittedByUserId: 'mate' }),
      player({ userId: 'mate', submittedAt: at, submittedByUserId: 'mate' }),
    ]);
    expect(ownCardApproval(roster, SOLO, 'me')).toBe('own_card_no_peer');
  });

  it('en medspiller kan godkjenne når jeg leverte selv', () => {
    const roster = toRoster([
      player({ userId: 'me', submittedAt: at, submittedByUserId: 'me' }),
      player({ userId: 'mate', submittedAt: at, submittedByUserId: 'mate' }),
    ]);
    expect(ownCardApproval(roster, SOLO, 'me')).toBe('own_card_needs_peer');
  });
});

describe('flightDeliveryFor (#2200)', () => {
  // Regelen er den delte `flightDeliveryCandidates` og testes der. Her testes
  // at bundelen og de lokale slagene kommer riktig inn, og at svaret er
  // bundel-spillere i roster-rekkefølge.
  const GAME = { gameMode: SOLO, modeConfig: null, holeRange: { from: 1, to: 18 }, tournamentId: null, sourceGameId: null };

  /** Et fullt kort for `userId`, tastet av `enteredBy`. */
  function card(userId: string, enteredBy: string): LocalScore[] {
    return Array.from({ length: 18 }, (_, i) => ({
      id: `g:${userId}:${i + 1}`,
      gameId: 'g',
      userId,
      holeNumber: i + 1,
      strokes: 4,
      putts: null,
      enteredBy,
      clientUpdatedAt: '2026-09-27T10:00:00.000Z',
      serverUpdatedAt: '2026-09-27T10:00:01.000Z',
    }));
  }

  it('gir makkeren jeg førte for og gjesten med fullt kort, ikke den som førte selv', () => {
    const players = [
      player({ userId: 'guest', isGuest: true }),
      player({ userId: 'me' }),
      player({ userId: 'mate' }),
      player({ userId: 'self' }),
    ];
    const scores = [
      ...card('me', 'me'),
      ...card('mate', 'me'),
      ...card('self', 'self'),
      // En gjest kan ikke levere selv, så det holder at kortet er fullt.
      ...card('guest', 'self'),
    ];

    const mates = flightDeliveryFor({ game: GAME, players }, scores, 'me');
    expect(mates.map((p) => p.userId)).toEqual(['guest', 'mate']);
    expect(mates[0]).toBe(players[0]);
  });

  it('gir ingen når ingen kort er fulle', () => {
    const players = [player({ userId: 'me' }), player({ userId: 'mate' })];
    const scores = card('mate', 'me').slice(0, 17);

    expect(flightDeliveryFor({ game: GAME, players }, scores, 'me')).toEqual([]);
  });
});

describe('setningene for levering for flighten (#2200)', () => {
  const ola = player({ userId: 'ola', name: 'Ola' });
  const kari = player({ userId: 'kari', name: 'Kari' });
  const gjest = player({ userId: 'gjest', name: 'Per', isGuest: true });
  const gjest2 = player({ userId: 'gjest2', name: 'Liv', isGuest: true });

  it.each([
    ['én vanlig spiller', [ola], ['Lever også kortet til Ola.', 'Du har ført alle hullene.']],
    [
      'flere vanlige spillere',
      [ola, kari],
      ['Lever også kortene til Ola og Kari.', 'Du har ført alle hullene.'],
    ],
    [
      'én gjest alene',
      [gjest],
      ['Lever også kortet til Per.', 'Per er gjest og kan ikke levere selv.'],
    ],
    [
      'vanlige spillere og én gjest',
      [ola, kari, gjest],
      [
        'Lever også kortene til Ola, Kari og Per.',
        'Du har ført alle hullene til Ola og Kari.',
        'Per er gjest og kan ikke levere selv.',
      ],
    ],
    [
      'flere gjester',
      [gjest, gjest2],
      ['Lever også kortene til Per og Liv.', 'Per og Liv er gjester og kan ikke levere selv.'],
    ],
  ] as [string, BundlePlayer[], string[]][])('%s', (_label, candidates, expected) => {
    expect(flightDeliveryLines(candidates)).toEqual(expected);
  });

  it('teller mitt eget kort med på knappen', () => {
    expect(flightDeliveryButton([ola, gjest])).toBe('Lever 3 kort');
  });

  it('navngir makkerne når mitt eget kort alt er levert', () => {
    expect(deliverForButton([ola, kari])).toBe('Lever for Ola og Kari');
  });

  // Spillhjemmet etter egen levering (#2200), som nettsidens
  // `game.home.ctaDeliverFlight`. `null` = ingen knapp.
  it.each([
    [0, null],
    [1, 'Lever kortet du har ført'],
    [3, 'Lever kortene du har ført (3)'],
  ] as [number, string | null][])('knappen på spillhjemmet for %i kort', (count, expected) => {
    expect(flightCtaLabel(count)).toBe(expected);
  });

  // Serveren spør regelen selv og kan levere færre enn knappen lovet (slagene
  // på serveren er nyere enn telefonens). Da skal ikke skjermen late som alt
  // gikk: `null` betyr at alle ble levert.
  it.each([
    ['alle levert', 2, 2, null],
    ['ingen makkere spurt', 0, 0, null],
    ['den ene makkeren ble ikke levert', 0, 1, 'Makkerkortet ble ikke levert. Noen kan ha levert det eller endret et hull på det i mellomtiden.'],
    ['ingen av flere', 0, 2, 'Ingen av de 2 makkerkortene ble levert. Noen kan ha levert dem eller endret hull på dem i mellomtiden.'],
    ['noen av flere', 1, 3, '1 av 3 makkerkort ble levert. Noen kan ha levert de andre eller endret hull på dem i mellomtiden.'],
  ] as [string, number, number, string | null][])(
    'beskjeden når serveren leverte færre: %s',
    (_label, delivered, asked, expected) => {
      expect(partialDeliveryNotice(delivered, asked)).toBe(expected);
    },
  );

  // #1954 D2 (kontrollrunden på #2622): på den ferske veien har skjermen lest
  // spillet på nytt og vet at kortet ikke er levert. «Noen kan ha levert det»
  // stemmer ikke der.
  it.each([
    ['alle levert', 2, 2, null],
    ['den ene makkeren', 0, 1, 'Makkerkortet ble ikke levert. Noen kan ha endret et hull på det i mellomtiden.'],
    ['ingen av flere', 0, 2, 'Ingen av de 2 makkerkortene ble levert. Noen kan ha endret hull på dem i mellomtiden.'],
    ['noen av flere', 1, 3, '1 av 3 makkerkort ble levert. Noen kan ha endret hull på de andre i mellomtiden.'],
    ['alle unntatt ett', 2, 3, '2 av 3 makkerkort ble levert. Noen kan ha endret et hull på det siste kortet i mellomtiden.'],
  ] as [string, number, number, string | null][])(
    'beskjeden etter fersk lesing: %s',
    (_label, delivered, asked, expected) => {
      expect(partialDeliveryNotice(delivered, asked, { fresh: true })).toBe(expected);
    },
  );
});

describe('rosterStatus', () => {
  const deliverer = player({ userId: 'ola', name: 'Ola Nordmann', nickname: 'Olabola' });
  const at = '2026-09-27T10:00:00.000Z';

  it.each([
    // #2813: the name, not the nickname ('Olabola').
    ['en annen leverte', { submittedAt: at, submittedByUserId: 'ola' }, 'Levert av Ola Nordmann'],
    ['spilleren leverte selv', { submittedAt: at, submittedByUserId: 'me' }, 'Levert'],
    ['leverandøren er ukjent', { submittedAt: at, submittedByUserId: null }, 'Levert'],
    ['leverandøren står ikke i rosteret', { submittedAt: at, submittedByUserId: 'x' }, 'Levert'],
    [
      'kortet er godkjent',
      { submittedAt: at, submittedByUserId: 'ola', approvedAt: at },
      'Godkjent',
    ],
    ['spilleren er trukket', { submittedAt: at, submittedByUserId: 'ola', withdrawnAt: at }, 'Trukket'],
    ['ingenting er levert', {}, null],
  ] as [string, Partial<BundlePlayer>, string | null][])('%s', (_label, overrides, expected) => {
    const me = player({ userId: 'me', ...overrides });
    expect(rosterStatus(me, [me, deliverer])).toBe(expected);
  });
});

describe('shouldConfirmParticipation', () => {
  // #463: «besøk = bekreftelse». Fire grener, og bare den første skal skrive.
  it.each([
    ['ubekreftet i et planlagt spill', { acceptedAt: null }, 'scheduled', true],
    ['ubekreftet i et spill som går', { acceptedAt: null }, 'active', true],
    [
      'alt bekreftet',
      { acceptedAt: '2026-08-30T08:00:00.000Z' },
      'scheduled',
      false,
    ],
    ['arrangørens kladd — ingen er invitert ennå', { acceptedAt: null }, 'draft', false],
  ] as [string, { acceptedAt: string | null }, string, boolean][])(
    '%s → %s',
    (_label, me, status, expected) => {
      expect(shouldConfirmParticipation(me, status)).toBe(expected);
    },
  );

  it('skriver ikke for noen som ikke står på rosteret', () => {
    expect(shouldConfirmParticipation(undefined, 'active')).toBe(false);
  });
});

describe('rosterMarks', () => {
  // #1874: i wolf og round robin ER `team_number` = `flight_number` plassen i
  // rotasjonen, ikke et lag og ikke en ball. «Flight 3 · Lag 3» fikk eieren til
  // å tro at spillerne gikk hver for seg. Merkelappene under er derfor ikke
  // kosmetikk — de er forskjellen på sann og usann informasjon.

  /** n spillere med slot 1..n, slik `assignRotationSlots` setter dem ved start. */
  function rotation(n: number, overrides: Partial<BundlePlayer>[] = []): BundlePlayer[] {
    return Array.from({ length: n }, (_, i) =>
      player({
        userId: `p${i + 1}`,
        teamNumber: i + 1,
        flightNumber: i + 1,
        ...(overrides[i] ?? {}),
      }),
    );
  }

  it('sier hvilke hull rotasjons-plassen gir Wolf-rollen, i stedet for lag og flight', () => {
    const players = rotation(4);
    expect(rosterMarks(players[2], 'wolf', players)).toEqual([
      'Wolf på hull 3, 7, 11 og 15',
    ]);
  });

  it('lister hele runden når tre spiller — den lengste merkelappen som finnes', () => {
    const players = rotation(3);
    expect(rosterMarks(players[2], 'wolf', players)).toEqual([
      'Wolf på hull 3, 6, 9, 12, 15 og 18',
    ]);
  });

  // Den ene grenen som kan gi appen en ANNEN wolf enn nettsiden: n telles av
  // `wolfRotationPlayers` (alle med slot, trukne også), akkurat som webbens
  // `computeWolfContext`. Filtrerte vi bort den trukne her, ville rosteret sagt
  // hull 3, 6, 9 … mens `WolfChoiceCard` sa hull 3, 7, 11 … på samme runde.
  it('teller trukne spillere med i rotasjonen — samme n som nettsiden', () => {
    const players = rotation(4, [{}, {}, {}, { withdrawnAt: '2026-09-01T10:00:00.000Z' }]);
    expect(rosterMarks(players[2], 'wolf', players)).toEqual([
      'Wolf på hull 3, 7, 11 og 15',
    ]);
    expect(rosterMarks(players[3], 'wolf', players)).toEqual([
      'Wolf på hull 4, 8, 12 og 16',
      'Trukket',
    ]);
  });

  it.each([
    ['rotasjonen ikke er trukket ennå', null, 4],
    ['plassen ikke finnes lenger i rotasjonen', 9, 4],
    ['spillertallet er utenfor wolf', 1, 6],
  ] as [string, number | null, number][])(
    'lar wolf-raden stå uten merkelapp når %s',
    (_label, teamNumber, n) => {
      const players = rotation(n);
      const me = player({ userId: 'me', teamNumber, flightNumber: teamNumber });
      expect(rosterMarks(me, 'wolf', [...players, me])).toEqual([]);
    },
  );

  // #2314: et nytt spill med tre spillere har catch-up fra hull 16, så den
  // faste delen av rundgangen slutter på 15.
  it('stopper den faste delen før catch-up-hullene i et nytt spill', () => {
    const players = rotation(3);
    expect(rosterMarks(players[2], 'wolf', players, 'catch_up')).toEqual([
      'Wolf på hull 3, 6, 9, 12 og 15',
    ]);
  });

  it('merker ikke rotasjonen i round robin — rekkefølgen der er rent kosmetisk', () => {
    const players = rotation(4);
    expect(rosterMarks(players[1], 'round_robin', players)).toEqual([]);
  });

  // #3199, #3209: `team_number` is the seat that says who meets or plays with whom.
  // Everyone plays alone, and the ball is always one group of four.
  it.each(['mini_cup', 'mixed_round'] as const)('viser verken lag eller flight når plassen er et sete: %s', (mode) => {
    const players = [1, 2, 3, 4].map((seat) =>
      player({ userId: `p${seat}`, teamNumber: seat, flightNumber: 1 }),
    );
    for (const p of players) expect(rosterMarks(p, mode, players)).toEqual([]);
  });

  // K8-9: at the largest text size «Flight 1 · Lag 1» wrapped and left «1»
  // alone on the next line. The word and its number must not separate.
  it('holder ordet og tallet sammen med hardt mellomrom (K8-9)', () => {
    const me = player({ userId: 'a', teamNumber: 1, flightNumber: 2 });
    const marks = [
      ...rosterMarks(me, 'best_ball', [me]),
      ...rosterMarks(me, 'singles_matchplay', [me]),
    ];
    expect(marks.length).toBeGreaterThan(0);
    for (const mark of marks) expect(mark).not.toMatch(/[A-Za-z] \d/);
  });

  it('lar lag-formatene stå som før', () => {
    const me = player({ userId: 'a', teamNumber: 1, flightNumber: 2 });
    expect(rosterMarks(me, 'best_ball', [me])).toEqual(['Flight\u00A02', 'Lag\u00A01']);
  });

  it('#2479: et lag med navn står med navnet i stedet for «Lag N»', () => {
    const me = player({ userId: 'a', teamNumber: 1, flightNumber: 2 });
    const mate = player({ userId: 'b', teamNumber: 2, flightNumber: 2 });
    const names = { 1: 'Slicerne' };
    expect(rosterMarks(me, 'best_ball', [me, mate], 'trailing', names)).toEqual(['Flight\u00A02', 'Slicerne']);
    expect(rosterMarks(mate, 'best_ball', [me, mate], 'trailing', names)).toEqual(['Flight\u00A02', 'Lag\u00A02']);
  });

  // #1880: i matchplay er `team_number` en side i duellen, ikke et lag, og
  // flighten er alltid 1 — en merkelapp som aldri endrer seg er bare støy.
  it('kaller matchplay-plassen en side, uten flight — og gjetter ikke på stale sider', () => {
    const me = player({ userId: 'a', teamNumber: 2, flightNumber: 1 });
    expect(rosterMarks(me, 'singles_matchplay', [me])).toEqual(['Side\u00A02']);

    const stale = player({ userId: 'b', teamNumber: 3, flightNumber: 1 });
    expect(rosterMarks(stale, 'fourball_matchplay', [stale])).toEqual([]);
    // #2479: a named side in fourball stands with its name.
    const side = player({ userId: 'c', teamNumber: 1, flightNumber: 1 });
    expect(rosterMarks(side, 'fourball_matchplay', [side], 'trailing', { 1: 'Slicerne' })).toEqual(['Slicerne']);
  });

  it('holder status-merkene uendret', () => {
    const approved = player({
      userId: 'a',
      flightNumber: 1,
      submittedAt: '2026-09-01T09:00:00.000Z',
      approvedAt: '2026-09-01T10:00:00.000Z',
    });
    expect(rosterMarks(approved, SOLO, [approved])).toEqual(['Flight\u00A01', 'Godkjent']);

    const submitted = player({
      userId: 'b',
      flightNumber: 1,
      submittedAt: '2026-09-01T09:00:00.000Z',
    });
    expect(rosterMarks(submitted, SOLO, [submitted])).toEqual(['Flight\u00A01', 'Levert']);
  });
});

describe('emptyHoleLines (#3174)', () => {
  const card = (name: string, missingHoles: number) => ({ player: { name, nickname: null } as BundlePlayer, missingHoles });

  it('én setning per kort, og én felles for to med samme navn og like mange tomme hull', () => {
    expect(
      emptyHoleLines([card('Anna', 2), card('Bo', 2), card('Anna', 2), card('Anna', 1), card('Kari', 0)]),
    ).toEqual(['Anna og Anna mangler slag på 2 hull hver.', 'Bo mangler slag på 2 hull.', 'Anna mangler slag på 1 hull.']);
  });
});
