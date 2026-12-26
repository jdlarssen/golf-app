// native/app/src/lib/leagueCopy.test.ts
// #2638 Del 2: tekstene på ligaskjermene (Type A).
//
// To jobber, som `rosterCopy.test.ts`:
//
//  1. **Paritetsport mot nettsiden.** Avslagene ved start, «hvem har spilt»,
//     rundechipene, innstillingskortet og tabellens kolonner er nettsidens
//     strenger fra `messages/no.json`. Rettes en av dem på nettet uten at
//     appen følger etter, blir denne rød: ellers ville spilleren fått to ulike
//     forklaringer på samme avslag, avhengig av flate.
//  2. **Ingen kode uten setning.** Hver kode `startLeagueRound` kan gi, skal
//     bli en ferdig norsk linje.
import source from '../../../../messages/no.json';
import type { AppLeagueRound } from '../../../../lib/league/appLeagueView';
import type { LeagueStartFailure } from '../data/league';
import { isFinishedSentence } from '../test/copy';
import {
  LEAGUE_CARD_TEXT,
  LEAGUE_JOIN_TEXT,
  LEAGUE_TEXT,
  ROUND_START_TEXT,
  CHECKLIST_TEXT,
  SIM_SETTINGS_TEXT,
  START_REFUSAL_TEXT,
  WINDOW_CHIP,
  describeLeagueJoinFailure,
  describeLeagueLoadFailure,
  describeLeagueStartRefusal,
  formatLine,
  homeRoundLine,
  joinFormatLine,
  joinLateLine,
  joinPlayersLine,
  joinRoundsLine,
  leagueCardHeading,
  leagueCardResultLine,
  leagueCardSubtitle,
  nextRoundOf,
  myRoundCardLabel,
  myRoundResult,
  openCardLabel,
  nextRoundOpens,
  openRoundOf,
  participantLabel,
  playedByNames,
  roundClosesTitle,
  roundCourseLine,
  roundDates,
  roundWindow,
  roundWindowSub,
  seasonLine,
  showAllLine,
  tableCaption,
  valueHeader,
} from './leagueCopy';

const player = source.liga.player;
const runde = player.runde;

describe('#2815: kortet bak et resultat i tabellen', () => {
  it('ordene er nettsidens (liga.card, liga.standings.openCardAriaLabel)', () => {
    const card = source.liga.card;
    const fill = (text: string, values: Record<string, string>) =>
      Object.entries(values).reduce((out, [key, value]) => out.replace(`{${key}}`, value), text);
    expect({
      kicker: LEAGUE_CARD_TEXT.screenTitle,
      unknownPlayer: LEAGUE_CARD_TEXT.unknownPlayer,
      heading: leagueCardHeading('Anders'),
      subtitle: leagueCardSubtitle('Runde 1', 'Vinterliga'),
      strokes: leagueCardResultLine({ format: 'stroke', value: 1, playingHandicap: 12 }),
      points: leagueCardResultLine({ format: 'stableford', value: 34, playingHandicap: 12 }),
      aria: openCardLabel('Martin', 'Runde 3'),
      myUnit: LEAGUE_TEXT.myResultUnit,
      myAria: myRoundCardLabel('Runde 1, Lukket, 3. nov – 13. nov', '34 poeng'),
    }).toEqual({
      kicker: card.kicker,
      unknownPlayer: card.unknownPlayer,
      heading: fill(card.heading, { name: 'Anders' }),
      subtitle: fill(card.subtitle, { roundLabel: 'Runde 1', leagueName: 'Vinterliga' }),
      strokes: `${fill(card.result, { value: '+1' })} · ${fill(card.playingHandicap, { hcp: '12' })}`,
      points: `${fill(card.resultPoints, { value: '34' })} · ${fill(card.playingHandicap, { hcp: '12' })}`,
      aria: fill(source.liga.standings.openCardAriaLabel, { name: 'Martin', round: 'Runde 3' }),
      // #2980: rundelista
      myUnit: player.myResultUnit,
      myAria: fill(player.myResultCardAria, { round: 'Runde 1, Lukket, 3. nov – 13. nov', result: '34 poeng' }),
    });
  });

  it('resultatet skrives som tabellen skriver en runde; uten handicap på brutto-kortet', () => {
    expect([
      leagueCardResultLine({ format: 'stroke', value: 0, playingHandicap: null }),
      leagueCardResultLine({ format: 'stroke', value: -2, playingHandicap: 5 }),
      leagueCardResultLine({ format: 'modified_stableford', value: -3, playingHandicap: null }),
      leagueCardHeading(null),
    ]).toEqual(['Resultat: E', 'Resultat: −2 · Spillehandicap 5', 'Resultat: -3 poeng', 'Kortet til Ukjent spiller']);
  });
});

describe('#2980: tallet ditt i rundelista', () => {
  it('skrives som cella i tabellen: poeng med ordet etter, slag mot par alene', () => {
    expect([
      myRoundResult(34, { format: 'stableford', standingsModel: 'best_n' }),
      myRoundResult(36.5, { format: 'stableford', standingsModel: 'total' }),
      myRoundResult(3, { format: 'stroke', standingsModel: 'total' }),
      myRoundResult(0, { format: 'stroke', standingsModel: 'best_n' }),
      myRoundResult(10, { format: 'stroke', standingsModel: 'points' }),
    ]).toEqual([
      { value: '34', unit: 'poeng' },
      { value: '36,5', unit: 'poeng' },
      { value: '+3', unit: null },
      { value: 'E', unit: null },
      { value: '10', unit: 'poeng' },
    ]);
  });
});

describe('paritet med nettsiden (messages/no.json)', () => {
  it('hver avslagstekst er nettsidens errorMap ordrett, med {max} satt inn', () => {
    const web = Object.fromEntries(
      Object.entries(runde.errorMap).map(([key, text]) => [key, text.replace('{max}', '4')]),
    );
    expect(START_REFUSAL_TEXT).toEqual(web);
  });

  it('«hvem har spilt», rundechipene og ligaens overskrifter', () => {
    expect({
      delivered: LEAGUE_TEXT.delivered,
      notCounting: LEAGUE_TEXT.notCounting,
      inProgress: LEAGUE_TEXT.inProgress,
      missing: LEAGUE_TEXT.missing,
      you: LEAGUE_TEXT.you.toLowerCase(),
      unknownPlayer: LEAGUE_TEXT.unknownPlayer,
      chips: WINDOW_CHIP,
      kicker: LEAGUE_TEXT.kicker,
      seasonTable: LEAGUE_TEXT.seasonTable,
      rounds: LEAGUE_TEXT.rounds,
      noRounds: LEAGUE_TEXT.noRounds,
      empty: LEAGUE_TEXT.standingsEmpty,
      groupNotRanked: LEAGUE_TEXT.groupNotRanked,
      groupNotRankedYet: LEAGUE_TEXT.groupNotRankedYet,
      colRank: LEAGUE_TEXT.colRank,
      colPlayer: LEAGUE_TEXT.colPlayer,
      missingSetup: LEAGUE_TEXT.missingSetup,
    }).toEqual({
      delivered: player.playedBy.delivered,
      notCounting: player.playedBy.notCounting,
      inProgress: player.playedBy.inProgress,
      missing: player.playedBy.missing,
      you: player.playedBy.you,
      unknownPlayer: player.playedBy.unknownPlayer,
      chips: player.windowChip,
      kicker: player.kicker,
      seasonTable: player.seasonTableHeading,
      rounds: player.roundsHeading,
      noRounds: player.noRoundsYet,
      empty: source.liga.standings.emptyState,
      groupNotRanked: source.liga.standings.groupNotRanked,
      groupNotRankedYet: source.liga.standings.groupNotRankedYet,
      colRank: source.liga.standings.colRank,
      colPlayer: source.liga.standings.colPlayer,
      missingSetup: runde.missingSetup,
    });
  });

  it('startskjermen', () => {
    expect({ ...ROUND_START_TEXT, startKicker: LEAGUE_TEXT.startKicker }).toEqual({
      coPlayersLegend: runde.coPlayersLegend,
      simulatorRule: runde.simulatorRule,
      markerRule: runde.markerRule,
      noCoPlayers: runde.noCoPlayers,
      searchLabel: runde.searchLabel,
      searchPlaceholder: runde.searchPlaceholder,
      noMatch: runde.noMatch,
      showFewer: runde.showFewer,
      confirmSetup: runde.confirmSetup,
      startButton: runde.startButton,
      startPending: runde.startPending,
      lockDelivered: runde.lockDelivered,
      lockInProgress: runde.lockInProgress,
      startKicker: runde.kicker,
    });
  });

  it('innstillingskortet', () => {
    expect(SIM_SETTINGS_TEXT).toEqual({
      summary: source.liga.simSettings.summary,
      tee: source.liga.simSettings.tee,
    });
  });

  it('sjekklista før start (#2675)', () => {
    expect(CHECKLIST_TEXT).toEqual(source.liga.simSettings.checklist);
  });

  it('«Vis alle {count}» er nettsidens, fylt inn', () => {
    expect(showAllLine(9)).toBe(runde.showAll.replace('{count}', '9'));
    // Markørvelgeren bruker samme linje.
    expect(showAllLine(9)).toBe(source.game.submit.marker.showAll.replace('{count}', '9'));
  });

  it('«Endret denne runden» finnes ikke i appen: spilleren har ingen «standard» (#2675)', () => {
    expect(Object.keys(SIM_SETTINGS_TEXT)).not.toContain('overridden');
  });

  it('tabellens kolonne for sesongverdien', () => {
    const s = source.liga.standings;
    expect([
      valueHeader('best_n', 5),
      valueHeader('best_n', null),
      valueHeader('total', null),
      valueHeader('average', null),
      valueHeader('points', null),
    ]).toEqual([s.colBestN.replace('{n}', '5'), s.colBestNFallback, s.colTotal, s.colAverage, s.colPoints]);
  });
});

// Kartet, ikke lista, er porten: en ny kode i unionen uten rad her gir rød `tsc`.
const START_FAILURES = {
  offline: true,
  network: true,
  'no-web-base-url': true,
  unauthorized: true,
  not_found: true,
  start_failed: true,
  round_not_found: true,
  round_read_failed: true,
  league_not_found: true,
  league_read_failed: true,
  league_not_active: true,
  outside_window: true,
  round_not_ready: true,
  need_marker: true,
  flight_too_large: true,
  members_failed: true,
  not_member: true,
  already_played: true,
  flight_in_progress: true,
  co_player_locked: true,
  round_check_failed: true,
  settings_freeze_failed: true,
  insert_failed: true,
  start_not_found: true,
  start_not_scheduled: true,
  start_tee_missing: true,
  start_tee_missing_rating: true,
  start_no_players: true,
  start_pending_players: true,
  start_incomplete_sides: true,
  start_player_outside_matches: true,
  start_decided_by_withdrawal: true,
  start_cup_finished: true,
  start_waits_for_round: true,
  start_unassigned_teams: true,
  start_uneven_teams: true,
  start_unassigned_flights: true,
  start_rotation_player_count: true,
  start_db_players: true,
  start_db_game: true,
} as const satisfies Record<LeagueStartFailure, true>;

describe('describeLeagueStartRefusal', () => {
  it.each(Object.keys(START_FAILURES) as LeagueStartFailure[])('%s gir en ferdig setning', (reason) => {
    expect(isFinishedSentence(describeLeagueStartRefusal(reason))).toBe(true);
  });

  it('tegning 5b: de fire avslagene med nettsidens ord', () => {
    expect([
      describeLeagueStartRefusal('outside_window'),
      describeLeagueStartRefusal('already_played'),
      describeLeagueStartRefusal('flight_in_progress'),
      describeLeagueStartRefusal('round_not_ready'),
    ]).toEqual([
      'Runden er ikke åpen for spill nå.',
      'Du har allerede spilt denne runden.',
      'Du er allerede med i en flight i denne runden. Spill den ferdig eller trekk deg fra den først.',
      'Runden mangler bane eller tee — si fra til arrangøren.',
    ]);
  });

  it('en kode nettsiden ikke har egen tekst for, får nettsidens fallback', () => {
    expect(describeLeagueStartRefusal('start_tee_missing_rating')).toBe(runde.errorMap.fallback);
  });
});

describe('describeLeagueLoadFailure (tegning 6)', () => {
  it.each(['offline', 'network', 'load_failed'] as const)('%s: sjekk nettet og prøv igjen', (reason) => {
    expect(describeLeagueLoadFailure(reason)).toBe('Fikk ikke tak i ligaen. Sjekk nettet og prøv igjen.');
  });

  it('not_found: ligaen finnes ikke for deg', () => {
    expect(describeLeagueLoadFailure('not_found')).toBe(
      'Fant ikke ligaen. Den kan ha blitt slettet, eller du er ikke med i den.',
    );
  });
});

describe('formatlinja og tabellens forklaring (tegning 2 og 3)', () => {
  // #2660: handicapandelen står etter «netto», også ved 100 %, og taket etter den.
  const league = {
    format: 'stableford',
    scoring: 'net',
    standingsModel: 'best_n',
    bestN: 5,
    hcpAllowancePct: 100,
    hcpMaxStrokes: null,
  } as const;
  const rounds = Array.from({ length: 7 }, () => ({}) as AppLeagueRound);

  it.each([
    ['Stableford netto 100\u00A0% · beste 5 av 7', league, 'Poeng med handicapslag'],
    ['Stableford netto 75\u00A0% · maks 32 slag · beste 5 av 7', { ...league, hcpAllowancePct: 75, hcpMaxStrokes: 32 }, 'Poeng med handicapslag'],
    ['Stableford netto 95\u00A0% · beste 5 av 7', { ...league, hcpAllowancePct: 95 }, 'Poeng med handicapslag'],
    ['Stableford brutto · beste 5 av 7', { ...league, scoring: 'gross' }, 'Poeng uten handicapslag'],
    ['Slagspill netto 100\u00A0% · beste 5 av 7', { ...league, format: 'stroke' }, 'Slag mot par'],
    ['Slagspill brutto · sum av alle runder', { ...league, format: 'stroke', scoring: 'gross', standingsModel: 'total' }, 'Slag mot par uten handicapslag'],
    ['Stableford netto 100\u00A0% · snitt per runde', { ...league, standingsModel: 'average' }, 'Poeng med handicapslag'],
    ['Stableford netto 100\u00A0% · poeng per plassering', { ...league, standingsModel: 'points' }, 'Poeng for plassering i hver runde'],
    // En server fra før #2660 sender ikke andelen: da står linja som før.
    ['Stableford netto · beste 5 av 7', { ...league, hcpAllowancePct: undefined, hcpMaxStrokes: undefined }, 'Poeng med handicapslag'],
  ] as const)('%s', (line, l, caption) => {
    expect(formatLine({ league: l as never, rounds })).toBe(line);
    expect(tableCaption(l)).toBe(caption);
  });

  it('#2660: ordene er nettsidens formatlinje (liga.player.formatLine)', () => {
    const web = player.formatLine;
    const fill = (text: string, values: Record<string, number>) =>
      Object.entries(values).reduce((out, [key, value]) => out.replace(`{${key}}`, String(value)), text);
    const line = (l: object) => formatLine({ league: { ...league, ...l } as never, rounds });
    const bestN = fill(web.model.best_n, { n: 5, count: 7 });
    const full = `Stableford ${web.scoring.net} ${fill(web.allowance, { pct: 100 })}`;
    expect({
      capped: line({ hcpAllowancePct: 75, hcpMaxStrokes: 32 }),
      gross: line({ scoring: 'gross' }),
      total: line({ standingsModel: 'total' }),
      average: line({ standingsModel: 'average' }),
      points: line({ standingsModel: 'points' }),
      fallback: line({ bestN: null }),
    }).toEqual({
      capped: `Stableford ${web.scoring.net} ${fill(web.allowance, { pct: 75 })} · ${fill(web.maxStrokes, { max: 32 })} · ${bestN}`,
      gross: `Stableford ${web.scoring.gross} · ${bestN}`,
      total: `${full} · ${web.model.total}`,
      average: `${full} · ${web.model.average}`,
      points: `${full} · ${web.model.points}`,
      fallback: `${full} · ${web.model.best_nFallback}`,
    });
  });
});

describe('banen på rundekortet og i rundelista (#2688)', () => {
  it.each([
    ['bane og tee', { courseName: 'Losby', teeName: 'Gul' }, 'Losby · Gul tee'],
    ['bane uten tee', { courseName: 'Losby', teeName: null }, 'Losby'],
    ['ingen bane ennå', { courseName: null, teeName: 'Gul' }, null],
  ])('%s', (_label, round, expected) => {
    expect(roundCourseLine(round)).toBe(expected);
  });
});

describe('datoene (enhetens lokaltid)', () => {
  // Tegningene: runde 3 åpner man. 30. nov og stenger tor. 10. des 23.59.
  const opensAt = new Date(2026, 10, 30, 0, 0).toISOString();
  const closesAt = new Date(2026, 11, 10, 23, 59).toISOString();

  it('raden på Hjem og rundekortet', () => {
    expect([
      homeRoundLine('Runde 3', closesAt),
      roundClosesTitle(closesAt),
      roundWindowSub(opensAt, closesAt),
      roundDates(opensAt, closesAt),
    ]).toEqual([
      'Runde 3 · stenger tor. 23.59',
      'Stenger tor. 23.59',
      '10. desember · åpnet 30. november',
      '30. nov – 10. des',
    ]);
  });

  it('sesongen og neste runde', () => {
    expect([seasonLine('2026-11-02', '2027-02-04'), nextRoundOpens(new Date(2026, 11, 14).toISOString())]).toEqual([
      'Sesong 2. nov – 4. feb',
      'Neste runde åpner man. 14. des.',
    ]);
  });

  it('rundas vindu, den åpne runden og den neste', () => {
    const round = (sequence: number, open: Date, close: Date) =>
      ({ id: `r${sequence}`, sequence, opensAt: open.toISOString(), closesAt: close.toISOString() }) as AppLeagueRound;
    const r1 = round(1, new Date(2026, 10, 2), new Date(2026, 10, 12, 23, 59));
    const r3 = round(3, new Date(2026, 10, 30), new Date(2026, 11, 10, 23, 59));
    const r4 = round(4, new Date(2026, 11, 14), new Date(2026, 11, 24, 23, 59));
    const now = new Date(2026, 11, 8, 20, 0);
    expect({
      windows: [roundWindow(r1, now), roundWindow(r3, now), roundWindow(r4, now)],
      open: openRoundOf([r4, r3, r1], now)?.id,
      next: nextRoundOf([r4, r3, r1], now)?.id,
      noneOpen: openRoundOf([r1, r4], now),
    }).toEqual({ windows: ['closed', 'open', 'upcoming'], open: 'r3', next: 'r4', noneOpen: null });
  });
});

describe('navnene (tegningene: fornavn)', () => {
  const people = [
    { userId: 'me', name: 'Jørgen Larssen', fullName: null, hcpIndex: null },
    { userId: 'm', name: 'Martin', fullName: null, hcpIndex: null },
    { userId: 'k1', name: 'Kristian Hansen', fullName: null, hcpIndex: null },
    { userId: 'k2', name: 'Kristian Berg', fullName: null, hcpIndex: null },
    { userId: 'x', name: null, fullName: null, hcpIndex: null },
  ];

  it('fornavnet, hele navnet når to har samme fornavn, og «Ukjent spiller» uten navn', () => {
    expect(people.map((p) => participantLabel(p, people))).toEqual([
      'Jørgen',
      'Martin',
      'Kristian Hansen',
      'Kristian Berg',
      'Ukjent spiller',
    ]);
  });

  it('«hvem har spilt»: «Deg» først, så de andre i rekkefølge', () => {
    expect([playedByNames(['m', 'me', 'x'], 'me', people), playedByNames(['m'], 'me', people)]).toEqual([
      'Deg, Martin, Ukjent spiller',
      'Martin',
    ]);
  });
});

// #2748: «Bli med i liga», skjermen ligalenka åpner.
describe('LEAGUE_JOIN_TEXT', () => {
  const join = source.liga.join;

  it('har nettsidens ord', () => {
    expect({
      kicker: LEAGUE_JOIN_TEXT.kicker,
      placeSimulator: LEAGUE_JOIN_TEXT.placeSimulator,
      placeAnyCourse: LEAGUE_JOIN_TEXT.placeAnyCourse,
      noRounds: LEAGUE_JOIN_TEXT.noRounds,
      invite: LEAGUE_JOIN_TEXT.invite,
      joinButton: LEAGUE_JOIN_TEXT.joinButton,
      allPlayed: LEAGUE_JOIN_TEXT.allPlayed,
      closed: LEAGUE_JOIN_TEXT.closed,
      seeTable: LEAGUE_JOIN_TEXT.seeTable,
      profileIncomplete: LEAGUE_JOIN_TEXT.profileIncomplete,
      completeProfileButton: LEAGUE_JOIN_TEXT.completeProfile,
      joinedBanner: LEAGUE_TEXT.joinedBanner,
      notFound: LEAGUE_JOIN_TEXT.notFound,
      readFailed: LEAGUE_JOIN_TEXT.readFailed,
      saveFailed: LEAGUE_JOIN_TEXT.saveFailed,
      joinPending: LEAGUE_JOIN_TEXT.joinPending,
      shareHeading: LEAGUE_TEXT.shareHeading,
    }).toEqual({
      kicker: join.kicker,
      placeSimulator: join.placeSimulator,
      placeAnyCourse: join.placeAnyCourse,
      noRounds: join.noRounds,
      invite: join.invite,
      joinButton: join.joinButton,
      allPlayed: join.allPlayed,
      closed: join.closed,
      seeTable: join.seeTable,
      profileIncomplete: join.profileIncomplete,
      completeProfileButton: join.completeProfileButton,
      joinedBanner: join.joinedBanner,
      notFound: join.errors.not_found,
      readFailed: join.errors.read_failed,
      saveFailed: join.errors.save_failed,
      joinPending: player.joinPending,
      shareHeading: source.liga.shareLink.heading,
    });
  });

  it('feilene under knappen er ferdige setninger', () => {
    for (const reason of ['offline', 'network', 'no-web-base-url', 'unauthorized', 'read_failed', 'save_failed'] as const) {
      expect(isFinishedSentence(describeLeagueJoinFailure(reason))).toBe(true);
    }
  });
});

describe('joinFormatLine', () => {
  const league = { id: 'l', name: 'L', format: 'stableford', isSimulator: false, courseName: null } as const;

  it.each([
    ['simulator', { ...league, isSimulator: true, courseName: 'Larvik GK' }, 'Stableford · Simulator'],
    ['fast bane', { ...league, courseName: 'Larvik GK' }, 'Stableford · Larvik GK'],
    ['valgfri bane', league, 'Stableford · Valgfri bane per runde'],
    ['slagspill', { ...league, format: 'stroke' as const }, 'Slagspill · Valgfri bane per runde'],
  ])('%s', (_label, row, line) => {
    expect(joinFormatLine(row)).toBe(line);
  });
});

describe('joinRoundsLine', () => {
  const round = (sequence: number, opensAt: string, closesAt: string) => ({ sequence, opensAt, closesAt });

  it('ingen runder ennå', () => {
    expect(joinRoundsLine([])).toBe(LEAGUE_JOIN_TEXT.noRounds);
  });

  it('én runde er entall', () => {
    expect(joinRoundsLine([round(1, '2026-11-02T12:00:00Z', '2026-11-15T12:00:00Z')])).toBe(
      '1 runde · 2. nov 2026 – 15. nov 2026',
    );
  });

  it('flere runder går fra første åpning til siste stenging', () => {
    expect(
      joinRoundsLine([
        round(1, '2026-11-02T12:00:00Z', '2026-11-15T12:00:00Z'),
        round(2, '2026-12-02T12:00:00Z', '2027-02-07T12:00:00Z'),
      ]),
    ).toBe('2 runder · 2. nov 2026 – 7. feb 2027');
  });
});

describe('joinPlayersLine', () => {
  it.each([
    [0, 'Ingen påmeldt ennå'],
    [1, '1 påmeldt'],
    [150, '150 påmeldt'],
  ])('%i', (count, line) => {
    expect(joinPlayersLine(count)).toBe(line);
  });
});

describe('joinLateLine', () => {
  it('ingenting når ingen runde har stengt', () => {
    expect(joinLateLine({ kind: 'none' })).toBeNull();
  });

  it.each([
    [[1], 'Runde 1 er spilt. Du er med fra neste runde.'],
    [[1, 2], 'Runde 1 og 2 er spilt. Du er med fra neste runde.'],
    [[1, 2, 3], 'Runde 1, 2 og 3 er spilt. Du er med fra neste runde.'],
  ])('rundene som er spilt: %j', (played, line) => {
    expect(joinLateLine({ kind: 'from_next_round', played })).toBe(line);
  });

  it('alle rundene er spilt', () => {
    expect(joinLateLine({ kind: 'all_played', played: [1, 2] })).toBe(LEAGUE_JOIN_TEXT.allPlayed);
  });
});
