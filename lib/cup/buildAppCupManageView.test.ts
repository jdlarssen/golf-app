import { describe, it, expect } from 'vitest';
import { buildAppCupManageView, buildAppCupSwapCandidates } from './buildAppCupManageView';
import type { CupSnapshot } from './getCupSnapshot';
import type { CupSideReportsResult } from './cupSideReports';

/** Type A (#2752): det «Styr cupen» og byttet får vite, ren funksjon av snapshotet. */

const match = (gameId: string, overrides: Record<string, unknown> = {}) => ({
  gameId,
  matchLabel: gameId,
  team1PlayerName: 'Ola',
  team2PlayerName: 'Kari',
  gameMode: 'singles_matchplay',
  status: 'scheduled',
  team1UserIds: ['ola'],
  team2UserIds: ['kari'],
  ...overrides,
});

const snapshot = (
  status: string,
  matches: unknown[],
  withdrawn: string[] = [],
  sideAwards: unknown[] = [],
  roundCards: unknown[] = [],
  rounds: unknown[] = [],
) =>
  ({
    tournament: {
      id: 'cup',
      name: 'Klubbmesterskapet',
      status,
      team_1_name: 'Team Nord',
      team_2_name: 'Team Sør',
    },
    leaderboard: { matches },
    roundCards,
    rounds,
    roster: {
      team1: [
        { userId: 'ola', name: 'Ola Kompis', nickname: null, withdrawn: withdrawn.includes('ola') },
        { userId: 'tapp', name: 'Testspiller Tapp', nickname: null, withdrawn: false },
      ],
      team2: [{ userId: 'kari', name: 'Kari Arrangør', nickname: 'Kari', withdrawn: false }],
    },
    sideAwards,
  }) as unknown as CupSnapshot;

const view = (
  snap: CupSnapshot,
  sideReports: CupSideReportsResult = null,
  viewer: { id: string; isAdmin: boolean } = { id: 'sjef', isAdmin: false },
) => buildAppCupManageView(snap, { unknownLabel: 'Ukjent spiller', sideReports, viewer });

describe('avslutningen', () => {
  const ctp = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    kind: 'ctp',
    holeNumber: 7,
    points: 1,
    slot: 1,
    slotCount: 1,
    winnerUserId: null,
    winnerTeam: null,
    noWinner: false,
    ...over,
  });
  const gir = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    kind: 'gir',
    holeNumber: 3,
    points: 2,
    maxPerTeam: 8,
    team1Count: null,
    team2Count: null,
    ...over,
  });

  it('sidepoengene står med det som er registrert, og det som mangler er navngitt', () => {
    const body = view(
      snapshot('active', [], [], [
        ctp('apen'),
        ctp('vunnet', { holeNumber: 9, winnerUserId: 'ola', winnerTeam: 1 }),
        ctp('ingen', { holeNumber: 12, noWinner: true }),
        gir('halv', { team1Count: 4 }),
        gir('null', { holeNumber: 5, team1Count: 0, team2Count: 0 }),
      ]),
    );
    expect(body.sideAwards.map((a) => a.id)).toEqual(['apen', 'vunnet', 'ingen', 'halv', 'null']);
    expect(body.sideAwards[1]).toEqual({
      id: 'vunnet',
      kind: 'ctp',
      holeNumber: 9,
      points: 1,
      slot: 1,
      slotCount: 1,
      winnerUserId: 'ola',
      noWinner: false,
    });
    expect(body.finish.missingAwards).toEqual([
      { kind: 'ctp', holeNumber: 7 },
      { kind: 'gir', holeNumber: 3 },
    ]);
  });

  it('bare verter som går kan avsluttes, og en mangel krever «Avslutt likevel»', () => {
    const body = view(
      snapshot('active', [
        match('levert', { status: 'active', allScorecardsSubmitted: true }),
        match('mangler', { status: 'active', allScorecardsSubmitted: false }),
        match('avledet', { status: 'active', sourceGameId: 'levert' }),
        match('ferdig', { status: 'finished' }),
        // #3174: left open when its round was finished, so nobody else ends it.
        match('gjenglemt', { status: 'active', sourceGameId: 'ferdig', allScorecardsSubmitted: true }),
        match('planlagt', { status: 'scheduled' }),
      ]),
    );
    expect(body.finish.activeMatches).toEqual([
      { gameId: 'levert', label: 'levert', side1: 'Ola', side2: 'Kari', blocksFinish: false, matchesOnIt: { playing: 1, neverStarted: [] } },
      { gameId: 'mangler', label: 'mangler', side1: 'Ola', side2: 'Kari', blocksFinish: true },
      { gameId: 'gjenglemt', label: 'gjenglemt', side1: 'Ola', side2: 'Kari', blocksFinish: false },
    ]);
  });

  it('en bygget runde avsluttes per gruppe: rundekortet står i lista, matchene ikke (#3174)', () => {
    const body = view(
      snapshot(
        'active',
        [match('singel', { status: 'active', sourceGameId: 'Gruppe 1' })],
        [],
        [],
        [match('Gruppe 1', { status: 'active', allScorecardsSubmitted: false })],
      ),
    );
    expect(body.finish.activeMatches).toEqual([
      { gameId: 'Gruppe 1', label: 'Gruppe 1', side1: 'Ola', side2: 'Kari', blocksFinish: true, matchesOnIt: { playing: 1, neverStarted: [] } },
    ]);
  });
});

// #3174: a match that never started gives no points, and nobody had said so.
describe('matchene som følger med, og de som aldri startet', () => {
  const withdrawal = { outcome: 'walkover', winnerSide: 2, withdrawnSide: 1, withdrawnUserIds: ['ola'], late: true };
  const matches = [
    match('Singel 1', { status: 'active', sourceGameId: 'Gruppe 1' }),
    match('Singel 2', { status: 'active', sourceGameId: 'Gruppe 1' }),
    match('Singel 3', { status: 'scheduled', sourceGameId: 'Gruppe 1' }),
    match('Singel 4', { status: 'scheduled', sourceGameId: 'Gruppe 1', withdrawal }),
    match('Singel 5', { status: 'finished', sourceGameId: 'Gruppe 1' }),
    match('Singel 6', { status: 'scheduled' }),
  ];
  const { finish } = view(snapshot('active', matches, [], [], [match('Gruppe 1', { status: 'active' })]));

  it('runden sier hvor mange som avsluttes med den, og hvem som aldri startet', () => {
    expect(finish.activeMatches).toHaveLength(1);
    expect(finish.activeMatches[0]!.matchesOnIt).toEqual({ playing: 2, neverStarted: ['Singel 3'] });
  });

  it('cupen sier hvilke som ikke gir poeng: ikke dem et trekk har avgjort', () => {
    expect(finish.unstarted).toEqual(['Singel 3', 'Singel 6']);
  });

  it('to med samme navn: spillerne sier hvem', () => {
    const singel = (gameId: string, sides: [string, string]) =>
      match(gameId, { matchLabel: 'Singel', status: 'scheduled', sourceGameId: 'Gruppe 1', sides });
    const both = [singel('a', ['Kari', 'Per']), singel('b', ['Selma', 'Nina'])];
    const body = view(snapshot('active', both, [], [], [match('Gruppe 1', { status: 'active' })]));
    expect(body.finish.unstarted).toEqual(['Kari mot Per · Singel', 'Selma mot Nina · Singel']);
    expect(body.finish.activeMatches[0]!.matchesOnIt!.neverStarted).toEqual(body.finish.unstarted);
  });
});

describe('det kampene har meldt inn (#2283)', () => {
  const reports: CupSideReportsResult = {
    slots: [
      {
        kind: 'ctp',
        holeNumber: 3,
        lines: [{ gameId: 'a', matchLabel: 'Four-ball 1', name: 'Marte', distanceM: 2.4 }],
        missing: [{ gameId: 'b', matchLabel: null }],
      },
    ],
    gir: [
      {
        holeNumber: 5,
        maxPerTeam: 2,
        team1: { count: 3, names: ['Jonas', 'Marte', 'Sigrid'], overMax: true },
        team2: { count: 1, names: ['Tore'], overMax: false },
        reportedMatches: 2,
        missing: [],
      },
    ],
  };

  it('følger med som de er, og telleren og vinneren er uberørt', () => {
    const awards = [
      { id: 'g1', kind: 'gir', holeNumber: 5, points: 1.5, maxPerTeam: 2, team1Count: null, team2Count: null },
    ];
    const body = view(snapshot('active', [match('a', { status: 'active' })], [], awards), reports);
    expect(body.sideReports).toEqual(reports);
    expect(body.sideAwards).toEqual([
      { id: 'g1', kind: 'gir', holeNumber: 5, points: 1.5, maxPerTeam: 2, team1Count: null, team2Count: null },
    ]);
    // Plain JSON: the route sends it and the app reads it back unchanged.
    expect(JSON.parse(JSON.stringify(body)).sideReports).toEqual(reports);
  });

  it.each([null, 'failed' as const])('%s følger også med', (marker) => {
    expect(view(snapshot('active', [match('a')]), marker).sideReports).toBe(marker);
  });
});

describe('spillerne', () => {
  it('står per lag, med trekk-merket, og lenken bare med en kamp igjen i en cup som går', () => {
    const body = view(
      snapshot('active', [match('a', { status: 'active', team1UserIds: ['tapp'] }), match('b')], ['ola']),
    );
    expect(body.players).toEqual([
      { userId: 'ola', name: 'Ola Kompis', team: 1, withdrawn: true, canAct: true },
      { userId: 'tapp', name: 'Testspiller Tapp', team: 1, withdrawn: false, canAct: false },
      { userId: 'kari', name: 'Kari Arrangør', team: 2, withdrawn: false, canAct: true },
    ]);
  });

  // A match the withdrawal decided stays `scheduled` after the group is done (#3174).
  it('gruppas scorekort er ferdig: trekket kan ikke angres', () => {
    const body = view(snapshot('active', [match('a', { sourceGameId: 'kort', neverPlayed: true })], ['ola']));
    expect(body.players.some((p) => p.canAct)).toBe(false);
  });

  it.each(['draft', 'finished'])('en cup i %s: ingen lenker', (status) => {
    expect(view(snapshot(status, [match('a')])).players.every((p) => !p.canAct)).toBe(true);
  });
});

describe('kampene', () => {
  it('bare de som ikke har startet', () => {
    const body = view(
      snapshot('active', [
        match('startet', { status: 'active' }),
        match('ferdig', { status: 'finished' }),
        match('planlagt'),
        match('utkast', { status: 'draft' }),
      ]),
    );
    expect(body.matches.map((m) => m.gameId)).toEqual(['planlagt', 'utkast']);
  });

  it('bare en planlagt kamp uten trekk kan få byttet spiller (E6)', () => {
    const body = view(
      snapshot('active', [
        match('fri'),
        match('utkast', { status: 'draft' }),
        match('trukket', { withdrawal: { outcome: 'halved', withdrawnSide: 1, withdrawnUserIds: ['ola'] } }),
        match('alene', { soloPlayOn: { partnerName: 'Tapp' } }),
      ]),
    );
    expect(body.matches.map((m) => [m.gameId, m.canSwap])).toEqual([
      ['fri', true],
      ['utkast', false],
      ['trukket', false],
      ['alene', false],
    ]);
  });
});

describe('matchene runden startet uten (#3174)', () => {
  const left = (over: Record<string, unknown> = {}) => match('igjen', { sourceGameId: 'kort', createdBy: 'sjef', ...over });
  const roundCard = (status: string) => match('kort', { status, isRoundCard: true });
  const row = (snap: CupSnapshot, viewer?: { id: string; isAdmin: boolean }) => view(snap, null, viewer).matches[0];

  it('runden er i gang: matchen kan åpnes, og ikke få byttet spiller', () => {
    const body = row(snapshot('active', [left()], [], [], [roundCard('active')]));
    expect([body?.canOpen, body?.canSwap]).toEqual([true, false]);
  });

  it('den første matchen på en splittet dag er også en runde', () => {
    const body = view(snapshot('active', [match('kort', { status: 'active' }), left()]));
    expect(body.matches.map((m) => [m.gameId, m.canOpen])).toEqual([['igjen', true]]);
  });

  it.each(['scheduled', 'finished'])('runden er %s: raden er som før', (status) => {
    expect(row(snapshot('active', [left()], [], [], [roundCard(status)]))).not.toHaveProperty('canOpen');
  });

  it.each([
    ['avgjort ved trekk', { withdrawal: { outcome: 'halved', withdrawnSide: 1, withdrawnUserIds: ['ola'] } }],
    ['spilles aldri', { neverPlayed: true }],
    ['et utkast', { status: 'draft' }],
  ])('%s: ingen vei dit', (_, over) => {
    expect(row(snapshot('active', [left(over)], [], [], [roundCard('active')]))).not.toHaveProperty('canOpen');
  });

  it('bare for den som får åpne siden: den som lagde matchen, en spiller i den, og en admin', () => {
    const snap = snapshot('active', [left()], [], [], [roundCard('active')]);
    expect(row(snap, { id: 'ola', isAdmin: false })?.canOpen).toBe(true);
    expect(row(snap, { id: 'annen', isAdmin: true })?.canOpen).toBe(true);
    expect(row(snap, { id: 'annen', isAdmin: false })).not.toHaveProperty('canOpen');
  });
});

describe('makkervalget', () => {
  const fourball = (overrides: Record<string, unknown>) =>
    match('fb', {
      gameMode: 'fourball_matchplay',
      team1UserIds: ['ola', 'tapp'],
      withdrawal: { outcome: 'halved', withdrawnSide: 1, withdrawnUserIds: ['ola'] },
      ...overrides,
    });

  it('venter på arrangøren: makkeren står igjen, og statusen sier det', () => {
    const [row] = view(snapshot('active', [fourball({ playOnChoicePending: true })])).matches;
    expect(row.choice).toEqual({ partnerName: 'Testspiller Tapp', pending: true, playOn: false });
    expect(row.status).toBe('playOnPending');
  });

  it('valget er tatt: alene', () => {
    const [row] = view(
      snapshot('active', [fourball({ withdrawal: null, soloPlayOn: { partnerName: 'Tapp' } })]),
    ).matches;
    expect(row.choice).toEqual({ partnerName: 'Tapp', pending: false, playOn: true });
  });

  it.each([
    ['ikke fourball', { gameMode: 'foursomes_matchplay' }],
    ['ikke planlagt', { status: 'draft' }],
    ['gruppas scorekort er ferdig (#3174)', { neverPlayed: true }],
    ['ingen makker igjen', { team1UserIds: ['ola'] }],
    ['begge sider trukket', { withdrawal: { outcome: 'halved', withdrawnSide: 'both', withdrawnUserIds: ['ola', 'kari'] } }],
  ])('%s: ingen valg', (_case, overrides) => {
    expect(view(snapshot('active', [fourball(overrides)])).matches[0].choice).toBeNull();
  });

  it('en cup som ikke går: ingen valg', () => {
    expect(view(snapshot('finished', [fourball({})])).matches[0].choice).toBeNull();
  });
});

describe('kandidatene til et bytte', () => {
  const card = (gameId: string, label: string, userIds: string[], over: Record<string, unknown> = {}) => ({
    gameId,
    label,
    players: userIds.map((userId) => ({ userId, withdrawnAt: null })),
    matches: [{ status: 'scheduled', withdrawal: null, ...over }],
  });
  const candidates = [
    { id: 'berit', displayName: 'Berit' },
    { id: 'ola', displayName: 'Ola Kompis' },
    { id: 'vent', displayName: 'Venn uten profil', pending: true },
    { id: 'anne', displayName: 'Anne' },
  ];
  const swap = (snap: CupSnapshot, gameId: string) =>
    buildAppCupSwapCandidates(snap, { gameId, candidates, unknownLabel: 'Ukjent spiller' });

  it('ut er spillerne i kampen, med lag. Inn er resten, uten ventende, sortert', () => {
    expect(swap(snapshot('active', [match('a')]), 'a')).toMatchObject({
      blocked: null,
      bundled: false,
      out: [
        { userId: 'ola', name: 'Ola Kompis', teamName: 'Team Nord' },
        { userId: 'kari', name: 'Kari Arrangør', teamName: 'Team Sør' },
      ],
      in: [
        { userId: 'anne', name: 'Anne' },
        { userId: 'berit', name: 'Berit' },
      ],
    });
  });

  it('en delt dag: hele bunten, også fra det avledede kortet, og reserven står ikke i noen av dem', () => {
    const snap = snapshot('active', [
      match('vert', { team1UserIds: ['tapp'], team2UserIds: ['kari'] }),
      match('avledet', { sourceGameId: 'vert', team1UserIds: ['ola'], team2UserIds: ['kari'] }),
      match('annen', { team1UserIds: ['anne'], team2UserIds: ['kari'] }),
    ]);
    const body = swap(snap, 'avledet');
    expect(body?.bundled).toBe(true);
    expect(body?.out.map((o) => o.userId)).toEqual(['tapp', 'kari', 'ola']);
    expect(body?.in.map((o) => o.userId)).toEqual(['anne', 'berit']);
  });

  it('en startet kamp i bunten stopper byttet, med vaktas egen kode', () => {
    const snap = snapshot('active', [
      match('vert', { status: 'active' }),
      match('avledet', { sourceGameId: 'vert' }),
    ]);
    expect(swap(snap, 'avledet')?.blocked).toBe('already_started');
    expect(view(snap).matches.map((m) => [m.gameId, m.canSwap])).toEqual([['avledet', false]]);
  });

  it('et trekk et annet sted i bunten stopper byttet, og kortet og skjermen er enige', () => {
    const snap = snapshot('active', [
      match('vert', { withdrawal: { outcome: 'halved', withdrawnSide: 1, withdrawnUserIds: ['ola'] } }),
      match('avledet', { sourceGameId: 'vert' }),
    ]);
    expect(swap(snap, 'avledet')?.blocked).toBe('match_has_withdrawal');
    expect(view(snap).matches.map((m) => [m.gameId, m.canSwap])).toEqual([
      ['vert', false],
      ['avledet', false],
    ]);
  });

  it('trekket er angret, og best ballen er avgjort: singelen kan byttes, best ballen ikke (#3174)', () => {
    const snap = snapshot('active', [
      match('best', { neverPlayed: true, team1UserIds: ['ola', 'tapp'], withdrawal: { outcome: 'halved', withdrawnSide: 1, withdrawnUserIds: ['ola'] } }),
      match('singel', { sourceGameId: 'best' }),
    ]);
    expect(swap(snap, 'singel')).toMatchObject({ blocked: null, out: [{ userId: 'ola' }, { userId: 'kari' }] });
    expect(view(snap).matches.map((m) => [m.gameId, m.canSwap])).toEqual([
      ['best', false],
      ['singel', true],
    ]);
  });

  it('den som står på et annet rundekort, har gruppa med seg og kommer etter de ledige (#3174)', () => {
    const rounds = [card('kort-1', 'Gruppe 1', ['ola', 'kari']), card('kort-2', 'Gruppe 2', ['anne'])];
    const onCard = snapshot('active', [match('a', { sourceGameId: 'kort-1' })], [], [], [], rounds);
    expect(swap(onCard, 'a')?.in).toEqual([
      { userId: 'berit', name: 'Berit' },
      { userId: 'anne', name: 'Anne', otherGroup: 2 },
    ]);
    // A match beside the round is no group, so nobody has to leave one to play it.
    const beside = snapshot('active', [match('a')], [], [], [], rounds);
    expect(swap(beside, 'a')?.in.map((person) => person.otherGroup)).toEqual([undefined, undefined]);
  });

  it.each([
    ['har startet', { status: 'active' }, 'already_started'],
    ['har et trekk', { withdrawal: { outcome: 'halved' } }, 'match_has_withdrawal'],
  ])('den andre gruppa %s: svaret sier at et bytte der ikke går (#3174)', (_hva, over, code) => {
    const rounds = [card('kort-1', 'Gruppe 1', ['ola', 'kari']), card('kort-2', 'Gruppe 2', ['anne'], over)];
    const snap = snapshot('active', [match('a', { sourceGameId: 'kort-1' })], [], [], [], rounds);
    expect(swap(snap, 'a')?.in[1]).toEqual({ userId: 'anne', name: 'Anne', otherGroup: 2, otherGroupBlocked: code });
  });

  it.each([
    ['før start', 'scheduled', 'match_has_withdrawal'],
    ['etter start', 'active', 'already_started'],
  ])('makkeren spiller alene %s: matchen har ikke noe trekk, men rundekortet har (#3174)', (_hva, status, code) => {
    const other = card('kort-2', 'Gruppe 2', ['anne'], { status });
    other.players.push({ userId: 'berit', withdrawnAt: '2026-05-08T10:00:00Z' } as never);
    const rounds = [card('kort-1', 'Gruppe 1', ['ola', 'kari']), other];
    expect(swap(snapshot('active', [match('a', { sourceGameId: 'kort-1' })], [], [], [], rounds), 'a')?.in).toEqual([
      { userId: 'anne', name: 'Anne', otherGroup: 2, otherGroupBlocked: code },
      { userId: 'berit', name: 'Berit', withdrawn: true },
    ]);
  });

  it('trekket er angret, men står på det ferdige rundekortet: gruppa vises, og ikke «Trukket» (#3174)', () => {
    const played = card('kort-1', 'Gruppe 1', []);
    const gone = { withdrawnAt: '2026-05-08T10:00:00Z' };
    played.players.push({ userId: 'ola', ...gone, withdrawalUndone: true } as never, { userId: 'anne', ...gone } as never);
    const rounds = [played, card('kort-2', 'Gruppe 2', ['ola']), card('kort-3', 'Gruppe 3', ['kari'])];
    const snap = snapshot('active', [match('a', { sourceGameId: 'kort-3', team1UserIds: ['tapp'] })], [], [], [], rounds);
    expect(swap(snap, 'a')?.in).toEqual([
      { userId: 'berit', name: 'Berit' },
      { userId: 'ola', name: 'Ola Kompis', otherGroup: 2 },
      { userId: 'anne', name: 'Anne', withdrawn: true },
    ]);
  });

  it('en som har trukket seg, er merket og står etter de ledige (#3174)', () => {
    const snap = snapshot('active', [match('a', { team1UserIds: ['tapp'] })], ['ola']);
    const people = [{ id: 'ola', displayName: 'Alf' }, { id: 'selma', displayName: 'Selma' }];
    expect(buildAppCupSwapCandidates(snap, { gameId: 'a', candidates: people, unknownLabel: '' })?.in).toEqual([
      { userId: 'selma', name: 'Selma' },
      { userId: 'ola', name: 'Alf', withdrawn: true },
    ]);
  });

  it('laget følger med, på dem som er i kampen og dem som har et lag på lista (#3174)', () => {
    const people = [{ id: 'even', displayName: 'Even', team: 2 as const }, { id: 'selma', displayName: 'Selma' }];
    const body = buildAppCupSwapCandidates(snapshot('active', [match('a')]), { gameId: 'a', candidates: people, unknownLabel: '' });
    expect(body?.out.map((person) => person.team)).toEqual([1, 2]);
    expect(body?.in).toEqual([{ userId: 'even', name: 'Even', team: 2 }, { userId: 'selma', name: 'Selma' }]);
  });

  it('en kamp i en annen cup: null', () => {
    expect(swap(snapshot('active', [match('a')]), 'fremmed')).toBeNull();
  });
});
