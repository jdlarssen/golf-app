// native/app/src/components/game/OrganiserSection.test.tsx
// Native N6b (#1855): den ene render-testen (Type C) for arrangør-seksjonen.
//
// Alt som kan svares av en ren funksjon er dekket andre steder: skrivingene i
// `rosterActions.test.ts`, start-oversettelsen i `startGame.test.ts`, copyen i
// `rosterCopy.test.ts`, og lag-/flight-/frafalls-reglene i `lib/`. Ingen av
// dem gjentas her.
//
// Det som blir igjen er tre koblinger ingen ren funksjon kan bekrefte:
//
//  1. **Arrangørens EGEN rad tilbyr det basen faktisk tillater (#1868/#1917).**
//     Lag og flight åpnet 0168, og fram til #1917 sto det en note der
//     trekk-knappen skulle vært: `guard_game_players_self_update` vakt (c)
//     nekter appen å skrive `withdrawn_at` på egen rad. Nå står knappen, og
//     skrivingen går via `/api/games/[id]/withdraw-self` — vakta står urørt.
//     Det som må låses er at knappen står der basen sier ja, og ikke der den
//     sier nei: den ærlige feilen skal komme FØR trykket.
//  2. **`alreadyRunning` tegnes som SUKSESS (#502).** Tapte vi status-flippen
//     til cron-sweepen eller nettsiden, ER runden i gang. En feilmelding der
//     ville vært direkte usann.
//  3. **Bundelen hentes på nytt etterpå.** Uten det står lista og lyver om en
//     virkelighet som nettopp flyttet seg.
//  4. **Et levert kort kan åpnes igjen (#2220).** «Åpne for redigering» står
//     bare på leverte kort i en aktiv runde, går gjennom bekreftelsen og gir en
//     kvittering. Knappen forsvinner når bundelen er hentet på nytt, så uten
//     kvitteringen ville arrangøren ikke visst at noe skjedde.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { Alert, Keyboard, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { BundlePlayer, GameBundle, SourceRound } from '../../data/gameBundle';
import { addPlayerToGame, reopenScorecard, setPlayerTeam, setPlayerTee, setPlayerTeeGender, withdrawPlayer } from '../../data/rosterActions';
import { fetchCourseTees, fetchRosterCandidates, type TeeOption } from '../../data/createGame';
import { PALETTES } from '../../theme';
import { startRoundNow } from '../../data/startGame';
import { withdrawSelf } from '../../data/withdrawSelf';
import { inviteToGame } from '../../data/inviteToGame';
import { describeStartRefusal, REOPEN_SCORECARD } from '../../lib/rosterCopy';
import source from '../../../../../messages/no.json';
import { listQueue } from '../../data/db';
import { addGuestRows, createGuest, fetchEarlierGuests } from '../../data/guests';
import { GUEST_FORM } from '../../lib/guestCopy';
import { mockQueueState, queuedStroke, resetQueue } from '../../test/queueGateMock';
import { cupScores } from '../../test/miniCupFixtures';
import { mixedBundle } from '../../test/mixedRoundFixtures';
import { OrganiserSection } from './OrganiserSection';

jest.mock('../../supabase', () => require('../../test/supabaseMock'));
jest.mock('react-native-safe-area-context', () => require('../../test/safeAreaMock').safeAreaMock());
// Testen kan la siden miste fokus.
const mockFocus = new Set<() => void | (() => void)>();
// K11-2a: køsperren tømmer køen ved fokus; uten en hel NavigationContainer er
// fokus det samme som montering.
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useIsFocused: () => true,
  useFocusEffect: (callback: () => void | (() => void)) => {
    mockFocus.add(callback);
    require('react').useEffect(callback, [callback]);
  },
}));
jest.mock('../../data/db', () => require('../../test/queueGateMock').queueDbMock());
jest.mock('../../data/syncWorker', () => require('../../test/queueGateMock').drainMock());

jest.mock('../../data/createGame', () => ({
  fetchRosterCandidates: jest.fn(async () => []),
  // #3105: banens tee-er til tee-tegnet. Tom som standard: bare kategoritegnet.
  fetchCourseTees: jest.fn(async () => []),
}));

jest.mock('../../data/rosterActions', () => ({
  addPlayerToGame: jest.fn(async () => ({ ok: true, alreadyDone: false })),
  removePlayerFromGame: jest.fn(async () => ({ ok: true, alreadyDone: false })),
  reopenScorecard: jest.fn(async () => ({ ok: true, alreadyDone: false })),
  setPlayerFlight: jest.fn(async () => ({ ok: true, alreadyDone: false })),
  setPlayerTeam: jest.fn(async () => ({ ok: true, alreadyDone: false })),
  setPlayerTee: jest.fn(async () => ({ ok: true, alreadyDone: false })),
  setPlayerTeeGender: jest.fn(async () => ({ ok: true, alreadyDone: false })),
  undoWithdrawPlayer: jest.fn(async () => ({ ok: true, alreadyDone: false })),
  withdrawPlayer: jest.fn(async () => ({ ok: true, alreadyDone: false })),
}));

jest.mock('../../data/startGame', () => ({
  startRoundNow: jest.fn(),
}));

jest.mock('../../data/withdrawSelf', () => ({
  withdrawSelf: jest.fn(async () => ({ ok: true })),
}));

// #2749: Betaling-kortet spør ruta om tallene.
const mockFetchPayments = jest.fn(async () => ({
  ok: true,
  overview: { entryFeeKr: 200, gameName: 'X', paidCount: 2, totalCount: 4, remindable: 2, players: [] },
}));
jest.mock('../../data/payments', () => ({
  fetchPayments: (...args: unknown[]) => mockFetchPayments(...(args as [])),
}));
jest.mock('../../data/guests', () => ({ addGuestRows: jest.fn(), createGuest: jest.fn(), fetchEarlierGuests: jest.fn(async () => []) }));
jest.mock('../../data/inviteToGame', () => ({
  inviteToGame: jest.fn(async () => ({ ok: true, kind: 'sent' })),
}));

const ME = 'user-me';
const MATE = 'user-mate';

function player(overrides: Partial<BundlePlayer> & { userId: string }): BundlePlayer {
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

/** #3097: spillerlinjene er lukket som standard. Åpner linja, og lar en åpen stå. */
async function openLine(userId: string) {
  const line = screen.getByTestId(`organiser-line-${userId}`);
  if (!line.props.accessibilityState?.expanded) await fireEvent.press(line);
}

/** Best ball med to per lag, og ingen lag tildelt → lag-kontrollen skal vises. */
function bundle(
  status: string,
  gameOverrides: Partial<GameBundle['game']> = {},
): GameBundle {
  return {
    game: {
      id: 'game-1',
      name: 'Torsdagsrunden',
      status,
      gameMode: 'best_ball',
      modeConfig: { team_size: 2 },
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
      ...gameOverrides,
    },
    players: [
      player({ userId: ME, name: 'Meg Selv', acceptedAt: '2026-08-30T08:00:00.000Z' }),
      player({ userId: MATE, name: 'Makker Makkersen' }),
    ],
    courseName: 'Testbanen',
    teeBoxName: 'Gul',
    holes: [],
    fetchedAt: '2026-08-30T10:00:00.000Z',
  };
}

/** Samme runde, men alle har fått lag — utgangspunktet for Juster-modusen. */
function assigned(status: string): GameBundle {
  const base = bundle(status);
  return {
    ...base,
    players: base.players.map((p, i) => ({
      ...p,
      teamNumber: i + 1,
      flightNumber: i + 1,
    })),
  };
}

describe('OrganiserSection — Juster (#1875)', () => {
  // Kontrollene var gatet på «mangler noen lag/flight?». Fylte arrangøren siste
  // tomme plass, forsvant de i samme bevegelse, og rebalansering fra appen var
  // umulig. Eieren traff kanten to ganger på fem minutter i tapptest.
  //
  // Testen låser de tre tilstandene, i den rekkefølgen arrangøren møter dem.
  it('lar radene stå til arrangøren lukker dem selv — også når siste plass fylles', async () => {
    const onChanged = jest.fn();
    const onFinish = jest.fn();

    // 1. Noen mangler lag: radene er påkrevd arbeid og står framme av seg selv.
    //    Ingen «Juster»-knapp — den ville vært en knapp uten jobb.
    const { rerender } = await render(
      <OrganiserSection
        bundle={bundle('scheduled')}
        userId={ME}
        onChanged={onChanged}
        onFinish={onFinish}
        onOpenPayments={jest.fn()}
      />,
    );
    await openLine(MATE);
    expect(screen.getByTestId(`organiser-team-${MATE}-1`)).toBeTruthy();
    expect(screen.queryByTestId('organiser-adjust-toggle')).toBeNull();

    // 2. Arrangøren fyller den SISTE tomme plassen. Bundelen kommer tilbake
    //    ferdig fordelt — og det er nøyaktig her radene pleide å forsvinne
    //    under fingeren. Nå står de, og knappen sier «Ferdig».
    await fireEvent.press(screen.getByTestId(`organiser-team-${MATE}-1`));
    await waitFor(() => {
      expect(setPlayerTeam).toHaveBeenCalledWith('game-1', MATE, 1);
    });
    await rerender(
      <OrganiserSection
        bundle={assigned('scheduled')}
        userId={ME}
        onChanged={onChanged}
        onFinish={onFinish}
        onOpenPayments={jest.fn()}
      />,
    );
    expect(screen.getByTestId(`organiser-team-${MATE}-1`)).toBeTruthy();
    expect(screen.getByTestId('organiser-adjust-toggle')).toHaveTextContent('Ferdig');

    // 3. «Ferdig» lukker lista, og «Juster» åpner den igjen — omfordeling etter
    //    at alle har fått lag er nå mulig fra appen.
    await fireEvent.press(screen.getByTestId('organiser-adjust-toggle'));
    expect(screen.queryByTestId(`organiser-team-${MATE}-1`)).toBeNull();
    expect(screen.getByTestId('organiser-adjust-toggle')).toHaveTextContent('Juster');

    await fireEvent.press(screen.getByTestId('organiser-adjust-toggle'));
    expect(screen.getByTestId(`organiser-team-${MATE}-1`)).toBeTruthy();

    // 4. Rebalansering etter start er fortsatt web/sekretariat: en aktiv runde
    //    har hverken rader eller knapp.
    await rerender(
      <OrganiserSection
        bundle={assigned('active')}
        userId={ME}
        onChanged={onChanged}
        onFinish={onFinish}
        onOpenPayments={jest.fn()}
      />,
    );
    expect(screen.queryByTestId('organiser-adjust-toggle')).toBeNull();
    expect(screen.queryByTestId(`organiser-team-${MATE}-1`)).toBeNull();
  });

  it('gir wolf ingen Juster-knapp — rotasjons-plassen er trukket, ikke fordelt', async () => {
    await render(
      <OrganiserSection
        bundle={bundle('scheduled', {
          gameMode: 'wolf',
          modeConfig: { team_size: 1 },
        })}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={jest.fn()}
      />,
    );
    expect(screen.queryByTestId('organiser-adjust-toggle')).toBeNull();
    await openLine(MATE);
    expect(screen.queryByTestId(`organiser-team-${MATE}-1`)).toBeNull();
    expect(screen.queryByTestId(`organiser-flight-${MATE}-1`)).toBeNull();
  });
});

describe('OrganiserSection — laget i en bunt (#3174)', () => {
  const show = (game: Partial<GameBundle['game']>) =>
    render(<OrganiserSection bundle={bundle('scheduled', game)} userId={ME} onChanged={jest.fn()} onFinish={jest.fn()} onOpenPayments={jest.fn()} />);

  it.each<[string, Partial<GameBundle['game']>]>([
    ['en best ball-runde i en cup', { tournamentId: 'cup-1' }],
    ['en match som leser en runde', { tournamentId: 'cup-1', gameMode: 'texas_scramble', sourceGameId: 'r-1' }],
    ['et rundekort', { tournamentId: 'cup-1', gameMode: 'texas_scramble', isRoundCard: true }],
  ])('%s: ingen lagvalg, bare veien til cupsiden', async (_what, game) => {
    await show(game);
    await openLine(MATE);
    expect(screen.queryByTestId(`organiser-team-${MATE}-1`)).toBeNull();
    expect(screen.queryByTestId('organiser-adjust-toggle')).toBeNull();
    expect(screen.queryByText(/Uten lag/)).toBeNull();
    expect(screen.getByTestId('organiser-cup-roster')).toHaveTextContent('Runden hører til en cup. Spillere bytter du der du styrer cupen, før runden starter.');
  });

  // Der ingenting starter, er et bytte av spiller heller ikke veien videre.
  it('en best ball i en avsluttet cup sier bare at cupen er avsluttet', async () => {
    await show({ tournamentId: 'cup-1', cupStatus: 'finished' });
    expect(screen.getByTestId('organiser-no-start')).toBeTruthy();
    expect(screen.queryByTestId('organiser-cup-roster')).toBeNull();
  });

  // Cupen kan være slettet. Matchen følger fortsatt spillerne i runden sin.
  it.each([
    ['en match som leser en runde, uten cup', 'r-1', false],
    ['en vanlig planlagt runde', null, true],
  ])('%s: «Fjern» og «Legg til spiller»', async (_what, sourceGameId, open) => {
    await show({ sourceGameId });
    await openLine(MATE);
    expect(screen.queryByTestId(`organiser-remove-${MATE}`) !== null).toBe(open);
    expect(screen.queryByTestId('organiser-add-toggle') !== null).toBe(open);
  });

  it('en vanlig best ball-runde viser dem', async () => {
    await show({});
    await openLine(MATE);
    expect(screen.getByTestId(`organiser-team-${MATE}-1`)).toBeTruthy();
    expect(screen.queryByTestId('organiser-cup-roster')).toBeNull();
  });
});

describe('OrganiserSection — flight i lagformater (#2290)', () => {
  // I lagformatene er flighten laget. Flight-brikker per spiller lot arrangøren
  // flytte én lagspiller til en annen flight, og da kunne hen taste for feil lag.

  /** `n` spillere, fire og fire, med lag og flight = lag. */
  function roster(n: number, withTeams: boolean): BundlePlayer[] {
    return Array.from({ length: n }, (_, i) =>
      player({
        userId: i === 0 ? ME : `user-${i}`,
        teamNumber: withTeams ? Math.floor(i / 4) + 1 : null,
        flightNumber: withTeams ? Math.floor(i / 4) + 1 : null,
      }),
    );
  }

  it('Texas med tre lag à fire: lag-brikker under Juster, ingen flight-brikker', async () => {
    const base = bundle('scheduled', {
      gameMode: 'texas_scramble',
      modeConfig: { team_size: 4 },
    });
    await render(
      <OrganiserSection
        bundle={{ ...base, players: roster(12, true) }}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={jest.fn()}
      />,
    );

    await fireEvent.press(screen.getByTestId('organiser-adjust-toggle'));
    await openLine('user-5');
    expect(screen.getByTestId('organiser-team-user-5-1')).toBeTruthy();
    expect(screen.queryByTestId('organiser-flight-user-5-1')).toBeNull();
  });

  it('solo-stableford med åtte viser fortsatt flight-brikkene', async () => {
    const base = bundle('scheduled', {
      gameMode: 'stableford',
      modeConfig: { team_size: 1 },
    });
    await render(
      <OrganiserSection
        bundle={{ ...base, players: roster(8, false) }}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={jest.fn()}
      />,
    );

    await openLine('user-5');
    expect(screen.getByTestId('organiser-flight-user-5-1')).toBeTruthy();
    expect(screen.queryByTestId('organiser-team-user-5-1')).toBeNull();
  });

  // #3174: nettets Startlista sier det samme (`guestOnlyGroups`).
  it.each([
    ['bare gjester i flight 2', [5, 6, 7, 8], 'Flight 2 har bare gjester. Ingen kan føre slag for dem. Flytt noen med konto dit.'],
    ['én med konto i flight 2', [6, 7, 8], null],
  ] as const)('en flight med bare gjester: %s', async (_, guests, note) => {
    const base = bundle('scheduled', { gameMode: 'stableford', modeConfig: { team_size: 1 } });
    const inFlights = roster(8, false).map((p, i) => ({
      ...p,
      flightNumber: Math.floor(i / 4) + 1,
      isGuest: (guests as readonly number[]).includes(i + 1),
    }));
    await render(
      <OrganiserSection
        bundle={{ ...base, players: inFlights }}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={jest.fn()}
      />,
    );
    if (note) expect(screen.getByTestId('organiser-guest-flights')).toHaveTextContent(note);
    else expect(screen.queryByTestId('organiser-guest-flights')).toBeNull();
  });

  it('tilbyr de samme flightene som nettet: tre for åtte, og en flight satt på nettet over det står valgt', async () => {
    const base = bundle('scheduled', {
      gameMode: 'stableford',
      modeConfig: { team_size: 1 },
    });
    const players = roster(8, false).map((p, i) =>
      i === 5 ? { ...p, flightNumber: 5 } : p,
    );
    await render(
      <OrganiserSection
        bundle={{ ...base, players }}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={jest.fn()}
      />,
    );

    // ceil(8 / 4) + 1 = 3, plus flight 5 that is in use.
    await openLine('user-4');
    for (const n of [1, 2, 3, 5]) {
      expect(screen.getByTestId(`organiser-flight-user-4-${n}`)).toBeTruthy();
    }
    expect(screen.queryByTestId('organiser-flight-user-4-4')).toBeNull();
  });

  it('tilbyr ett tomt lag ekstra, som nettet', async () => {
    const base = bundle('scheduled', {
      gameMode: 'texas_scramble',
      modeConfig: { team_size: 4 },
    });
    await render(
      <OrganiserSection
        bundle={{ ...base, players: roster(12, true) }}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={jest.fn()}
      />,
    );

    await fireEvent.press(screen.getByTestId('organiser-adjust-toggle'));
    await openLine('user-5');
    expect(screen.getByTestId('organiser-team-user-5-4')).toBeTruthy();
    expect(screen.queryByTestId('organiser-team-user-5-5')).toBeNull();
  });
});

// #3174: startknappen står bare der serveren kan svare ja.
describe('OrganiserSection — når et planlagt spill kan startes', () => {
  const WITHDREW = '2026-12-20T10:00:00.000Z';
  const round = (status: string, ninaWithdrew: string | null = null): SourceRound => ({
    status,
    gameMode: 'best_ball',
    modeConfig: { team_size: 2 },
    isRoundCard: false,
    scheduledTeeOffAt: null,
    roster: [
      { userId: ME, teamNumber: 1, withdrawnAt: null },
      { userId: 'nina', teamNumber: 2, withdrawnAt: ninaWithdrew },
    ],
  });
  const match = { tournamentId: 'cup-1', gameMode: 'singles_matchplay', sourceGameId: 'round-1' };
  const WAITS = 'Matchen starter sammen med runden sin.';

  it.each<[string, Partial<GameBundle['game']>, SourceRound | null, boolean, string | null]>([
    ['en match med planlagt runde', match, round('scheduled'), false, WAITS],
    ['en match der et trekk har avgjort runden', match, round('scheduled', WITHDREW), true, null],
    ['en match som ble igjen da runden startet', match, round('active'), true, null],
    ['en match der runden ikke kan leses', match, null, true, null],
    ['runden selv', { tournamentId: 'cup-1' }, null, true, null],
    ['en vanlig cupmatch', { tournamentId: 'cup-1', gameMode: 'singles_matchplay', cupStatus: 'active' }, null, true, null],
    ['en match i en avsluttet cup', { ...match, cupStatus: 'finished' }, round('scheduled'), false, describeStartRefusal({ ok: false, reason: 'cup_finished' })],
  ])('%s', async (_what, game, sourceRound, starts, sentence) => {
    const onOpenRound = jest.fn();
    await render(
      <OrganiserSection
        bundle={{ ...bundle('scheduled', game), sourceRound }}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={jest.fn()}
        onOpenRound={onOpenRound}
      />,
    );
    expect(screen.queryByTestId('organiser-start') !== null).toBe(starts);
    if (sentence) expect(screen.getByTestId('organiser-no-start')).toHaveTextContent(sentence);
    else expect(screen.queryByTestId('organiser-no-start')).toBeNull();
    // Der matchen venter, startes runden, så knappen går dit.
    expect(screen.queryByTestId('organiser-open-round') !== null).toBe(sentence === WAITS);
    if (sentence !== WAITS) return;
    await fireEvent.press(screen.getByTestId('organiser-open-round'));
    expect(onOpenRound).toHaveBeenCalledWith('round-1');
  });

  // Samme regel som nettet (`startsWithoutRound`): matchen omtales som match, og
  // grunnen står over knappen. Alt annet er en runde.
  const LEFT_BEHIND = 'Runden startet uten denne matchen. Du kan starte den her.';
  it.each<[string, Partial<GameBundle['game']>, SourceRound | null, 'Matchen' | 'Runden', string | null]>([
    ['en match som ble igjen', match, round('active'), 'Matchen', LEFT_BEHIND],
    ['en match der et trekk har avgjort runden', match, round('scheduled', WITHDREW), 'Matchen', 'Runden denne matchen hører til, ble avgjort da noen trakk seg. Du kan starte matchen her.'],
    ['en match der runden ikke kan leses', match, null, 'Matchen', null],
    ['en vanlig runde', {}, null, 'Runden', null],
    ['en runde i en cup', { tournamentId: 'cup-1', isRoundCard: true, gameMode: 'solo_strokeplay' }, null, 'Runden', null],
    ['en ball i Sluttspill', { gameMode: 'mini_cup' }, null, 'Runden', null],
  ])('%s: navnet på det som startes', async (_what, game, sourceRound, what, why) => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    (startRoundNow as jest.Mock).mockResolvedValue({ ok: true, alreadyRunning: false });
    await render(
      <OrganiserSection
        bundle={{ ...bundle('scheduled', game), sourceRound }}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={jest.fn()}
      />,
    );
    const word = what.toLowerCase();
    expect(screen.getByTestId('organiser-start')).toHaveTextContent(`Start ${word} nå`);
    if (why) expect(screen.getByTestId('organiser-start-alone')).toHaveTextContent(why);
    else expect(screen.queryByTestId('organiser-start-alone')).toBeNull();

    await fireEvent.press(screen.getByTestId('organiser-start'));
    const [title, message, buttons] = alert.mock.calls[0]!;
    alert.mockRestore();
    expect(title).toBe(`Start ${word} nå`);
    expect(message).toContain(`Starter du ${word} nå?`);
    expect(buttons?.map((b) => b.text)).toContain(`Start ${word}`);
    await act(async () => {
      buttons!.find((b) => b.style === 'destructive')!.onPress!();
    });
    expect(screen.getByTestId('organiser-notice')).toHaveTextContent(`${what} er i gang.`);
    expect(screen.getByTestId('organiser-notice')).toHaveStyle({ marginTop: 8 });
  });

  it.each([
    [1, 'Runden er i gang. 1 match startet ikke. Åpne «Styr cupen» for å starte den.'],
    [2, 'Runden er i gang. 2 matcher startet ikke. Åpne «Styr cupen» for å starte dem.'],
  ])('%i av matchene startet ikke: arrangøren får vite det (#3174)', async (notStarted, text) => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    (startRoundNow as jest.Mock).mockResolvedValue({ ok: true, alreadyRunning: false, notStarted });
    await render(
      <OrganiserSection
        bundle={bundle('scheduled', { tournamentId: 'cup-1', isRoundCard: true, gameMode: 'solo_strokeplay' })}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={jest.fn()}
      />,
    );
    await fireEvent.press(screen.getByTestId('organiser-start'));
    const buttons = alert.mock.calls[0]![2];
    alert.mockRestore();
    await act(async () => {
      buttons!.find((b) => b.style === 'destructive')!.onPress!();
    });
    expect(screen.getByTestId('organiser-notice').props.children).toBe(text);

    // Matchen startes fra «Styr cupen»: linja er borte når arrangøren kommer tilbake.
    await act(async () => mockFocus.forEach((focus) => focus()?.()));
    expect(screen.queryByTestId('organiser-notice')).toBeNull();
  });

  // Knappene har luften selv. Setningene må ha den samme, ellers står de inntil kortet over.
  it.each<[string, string, Partial<GameBundle['game']>, SourceRound | null]>([
    ['organiser-start-alone', 'scheduled', match, round('active')],
    ['organiser-no-start', 'scheduled', match, round('scheduled')],
    ['organiser-finish-door', 'active', match, round('active')],
    ['organiser-cup-roster', 'scheduled', { tournamentId: 'cup-1', isRoundCard: true, gameMode: 'texas_scramble' }, null],
  ])('%s har luft mot spillerkortet', async (testID, status, game, sourceRound) => {
    await render(
      <OrganiserSection bundle={{ ...bundle(status, game), sourceRound }} userId={ME} onChanged={jest.fn()} onFinish={jest.fn()} onOpenPayments={jest.fn()} />,
    );
    // Setningen om spillerne står over kortet, de andre under.
    expect(screen.getByTestId(testID)).toHaveStyle(testID === 'organiser-cup-roster' ? { marginBottom: 8 } : { marginTop: 8 });
  });

  // Nina har trukket seg fra en fourball. Om Jon spiller alene, velges i cupen.
  it.each<[string, Record<string, unknown>, boolean, string | null]>([
    ['ingen har valgt', {}, false, 'Noen har trukket seg. Velg i cupen om makkeren skal spille alene.'],
    ['makkeren spiller alene', { withdrawal_play_on: true }, true, null],
    ['ingen makker er igjen', {}, false, describeStartRefusal({ ok: false, reason: 'decided_by_withdrawal' })],
  ])('en fourball med et trekk, %s', async (what, config, starts, sentence) => {
    const base = bundle('scheduled', { tournamentId: 'cup-1', cupStatus: 'active', gameMode: 'fourball_matchplay', modeConfig: { team_size: 2, ...config } });
    const jonOut = what === 'ingen makker er igjen' ? WITHDREW : null;
    await render(
      <OrganiserSection
        bundle={{
          ...base,
          players: [
            player({ userId: ME, name: 'Meg Selv', teamNumber: 1 }),
            player({ userId: MATE, name: 'Makker Makkersen', teamNumber: 1 }),
            player({ userId: 'nina', name: 'Nina Berg', teamNumber: 2, withdrawnAt: WITHDREW }),
            player({ userId: 'jon', name: 'Jon Lie', teamNumber: 2, withdrawnAt: jonOut }),
          ],
        }}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={jest.fn()}
      />,
    );
    expect(screen.queryByTestId('organiser-start') !== null).toBe(starts);
    if (sentence) expect(screen.getByTestId('organiser-no-start')).toHaveTextContent(sentence);
    else expect(screen.queryByTestId('organiser-no-start')).toBeNull();
  });

  it('en match et trekk har avgjort: grunnen står der startknappen sto', async () => {
    const base = bundle('scheduled', { tournamentId: 'cup-1', gameMode: 'singles_matchplay' });
    const [me, mate] = base.players;
    await render(
      <OrganiserSection
        bundle={{ ...base, players: [{ ...me!, teamNumber: 1 }, { ...mate!, teamNumber: 2, withdrawnAt: WITHDREW }] }}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={jest.fn()}
      />,
    );
    expect(screen.queryByTestId('organiser-start')).toBeNull();
    expect(screen.getByTestId('organiser-no-start')).toHaveTextContent(describeStartRefusal({ ok: false, reason: 'decided_by_withdrawal' }));
  });
});

// #3174: appen har ingen «Fjern» på en cuprunde, så avslaget viser veien ut.
describe('OrganiserSection — en spiller utenfor matchene', () => {
  it.each([
    ['player_outside_matches', true],
    ['pending_players', false],
  ])('avslaget %s: lenka til spillerlista står: %s', async (reason, link) => {
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      buttons?.find((b) => b.style === 'destructive')?.onPress?.();
    });
    (startRoundNow as jest.Mock).mockResolvedValue({ ok: false, reason });
    await render(
      <OrganiserSection
        bundle={bundle('scheduled', { tournamentId: 'cup-1', isRoundCard: true })}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={jest.fn()}
      />,
    );
    await fireEvent.press(screen.getByTestId('organiser-start'));
    await waitFor(() =>
      expect(screen.getByTestId('organiser-notice')).toHaveTextContent(
        describeStartRefusal({ ok: false, reason: reason as 'pending_players' }),
      ),
    );
    expect(screen.queryByTestId('organiser-outside-link') !== null).toBe(link);
  });
});

// #3174: en match som leser en runde, har ingen egen avslutning.
describe('OrganiserSection — avslutningen av en match', () => {
  const show = async (game: Partial<GameBundle['game']>, roundStatus?: string) => {
    const onFinish = jest.fn();
    const base = bundle('active', { gameMode: 'singles_matchplay', ...game });
    const sourceRound = roundStatus
      ? { status: roundStatus, gameMode: 'best_ball', modeConfig: null, isRoundCard: false, scheduledTeeOffAt: null, roster: [] }
      : null;
    await render(
      <OrganiserSection
        bundle={{ ...base, sourceRound }}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={onFinish}
        onOpenPayments={jest.fn()}
      />,
    );
    return onFinish;
  };

  it.each([
    ['active', { to: 'EndGame', gameId: 'round-1' }],
    ['finished', { to: 'CupFinish', cupId: 'cup-1' }],
  ])('runden er %s: knappen går til den riktige avslutningen', async (status, door) => {
    const onFinish = await show({ tournamentId: 'cup-1', sourceGameId: 'round-1' }, status);
    expect(screen.queryByTestId('organiser-finish')).toBeNull();
    await fireEvent.press(screen.getByTestId('finish-door-open'));
    expect(onFinish).toHaveBeenCalledWith(door);
  });

  it('en vanlig cupmatch har sin egen avslutning', async () => {
    const onFinish = await show({ tournamentId: 'cup-1' });
    expect(screen.queryByTestId('finish-door')).toBeNull();
    await fireEvent.press(screen.getByTestId('organiser-finish'));
    expect(onFinish).toHaveBeenCalledWith({ to: 'EndGame', gameId: 'game-1' });
  });
});

describe('OrganiserSection', () => {
  it('i en planlagt cup-kamp kan ingen legges til: laget i kampen er satt (#2752)', async () => {
    await render(
      <OrganiserSection
        bundle={bundle('scheduled', { tournamentId: 'cup-1' })}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={jest.fn()}
      />,
    );
    expect(screen.queryByTestId('organiser-add-toggle')).toBeNull();
  });

  it('aapner egen rad der basen tillater det, holder den utenfor der den ikke gjoer, og tegner en tapt start-flipp som suksess', async () => {
    // Bekreftelses-dialogen svarer ja med én gang: det som testes er skrivingen
    // bak knappen, ikke at iOS tegner en Alert.
    jest
      .spyOn(Alert, 'alert')
      .mockImplementation((_title, _message, buttons) => {
        buttons?.find((b) => b.style === 'destructive')?.onPress?.();
      });
    const onChanged = jest.fn();
    const onFinish = jest.fn();
    const { rerender } = await render(
      <OrganiserSection
        bundle={bundle('scheduled')}
        userId={ME}
        onChanged={onChanged}
        onFinish={onFinish}
        onOpenPayments={jest.fn()}
      />,
    );

    // 1. Bekreftet/ubekreftet står per spiller.
    expect(screen.getByTestId(`organiser-accepted-${ME}`)).toHaveTextContent(
      'Bekreftet',
    );
    expect(screen.getByTestId(`organiser-accepted-${MATE}`)).toHaveTextContent(
      'Ikke bekreftet',
    );

    // 2. #1855/#1868: lag-kontrollen finnes for BEGGE, ogsaa min egen rad.
    //    Migrasjon 0168 ga oppretteren samme unntak paa egen rad som de alt
    //    hadde paa andres. UI-sperren ble staaende igjen etter at basen aapnet,
    //    saa evnen fantes uten aa vaere naabar — eieren fant det i tapptest,
    //    ikke denne testen. Naa laaser den begge radene.
    await openLine(MATE);
    expect(screen.getByTestId(`organiser-team-${MATE}-1`)).toBeTruthy();
    await openLine(ME);
    expect(screen.getByTestId(`organiser-team-${ME}-1`)).toBeTruthy();

    // 2b. Foer runden er i gang finnes det ingenting aa trekke seg fra: lag og
    //     flight er aapne, og frafall gjelder foerst naar spillet gaar. Foer
    //     start fjerner man seg selv med «Fjern» i stedet.
    expect(screen.queryByTestId('organiser-withdraw-self')).toBeNull();

    // 3. Fjern-knappen har derimot INGEN selv-vakt — hverken webbens action
    //    eller RLS har en, og to flater med hver sin regel er verre.
    expect(screen.getByTestId(`organiser-remove-${ME}`)).toBeTruthy();

    // 3b. #1919: her sto blindveien. Er det ingen igjen å velge, sa kortet
    //     «Nye folk inviterer du fra nettsiden» — og det var alt. Nå står
    //     e-postfeltet i kortet, og kvitteringen er beviset på at handlingen
    //     faktisk skjedde: en invitasjon som gikk ut endrer ingenting i lista,
    //     så uten setningen ville arrangøren ikke visst om noe skjedde.
    await fireEvent.press(screen.getByTestId('organiser-add-toggle'));
    await waitFor(() => {
      expect(screen.getByTestId('organiser-invite-email')).toBeTruthy();
    });
    await fireEvent.changeText(
      screen.getByTestId('organiser-invite-email'),
      'ny@example.com',
    );
    await fireEvent.press(screen.getByTestId('organiser-invite-submit'));
    await waitFor(() => {
      // Kun runden og adressen: hvem som inviterer kommer fra tokenet.
      expect(inviteToGame).toHaveBeenCalledWith('game-1', 'ny@example.com');
    });
    await waitFor(() => {
      expect(screen.getByTestId('organiser-notice')).toHaveTextContent(
        'Invitasjon sendt til ny@example.com.',
      );
    });
    // Lenka til nettsiden blir stående: pending-oversyn og avlysning bor der.
    expect(screen.getByTestId('organiser-invite-link')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('organiser-add-toggle'));

    // 4. #502: en annen aktør vant status-flippen. Runden er i gang.
    (startRoundNow as jest.Mock).mockResolvedValue({
      ok: true,
      alreadyRunning: true,
    });
    await fireEvent.press(screen.getByTestId('organiser-start'));

    await waitFor(() => {
      expect(screen.getByTestId('organiser-notice')).toHaveTextContent(
        'Runden er i gang.',
      );
    });
    expect(onChanged).toHaveBeenCalled();

    // 4b. Avslutt-CTA-en hører til den AKTIVE runden (N6c, #1856) — på en
    //     planlagt runde finnes det ingenting å avslutte.
    expect(screen.queryByTestId('organiser-finish')).toBeNull();

    // 5. Aktiv runde: frafall for makkeren, ingenting for meg selv. Makkeren
    //    har levert kortet sitt (5b).
    const base = bundle('active');
    const mateSubmitted: GameBundle = {
      ...base,
      players: base.players.map((p) =>
        p.userId === MATE ? { ...p, submittedAt: '2026-08-30T12:00:00.000Z' } : p,
      ),
    };
    await rerender(
      <OrganiserSection
        bundle={mateSubmitted}
        userId={ME}
        onChanged={onChanged}
        onFinish={onFinish}
        onOpenPayments={jest.fn()}
      />,
    );
    await openLine(MATE);
    expect(screen.getByTestId(`organiser-withdraw-${MATE}`)).toBeTruthy();
    expect(screen.queryByTestId(`organiser-remove-${MATE}`)).toBeNull();
    await openLine(ME);
    expect(screen.queryByTestId(`organiser-withdraw-${ME}`)).toBeNull();
    await openLine(MATE);
    // Naa — og foerst naa — finnes «Trekk meg» (#1917). Vakt (c) staar, saa
    // skrivingen gaar via `/api/games/[id]/withdraw-self`; det er knappen som
    // flyttet inn i appen, ikke regelen.
    expect(screen.getByTestId('organiser-withdraw-self')).toBeTruthy();

    // 5b. #2220: «Åpne for redigering» står på det leverte kortet og ikke på
    //     mitt, som ikke er levert. Trykket går gjennom bekreftelsen, og
    //     kvitteringen står etterpå.
    expect(screen.queryByTestId(`organiser-reopen-${ME}`)).toBeNull();
    await fireEvent.press(screen.getByTestId(`organiser-reopen-${MATE}`));
    await waitFor(() => {
      expect(reopenScorecard).toHaveBeenCalledWith('game-1', MATE);
    });
    await waitFor(() => {
      expect(screen.getByTestId('organiser-notice')).toHaveTextContent(
        REOPEN_SCORECARD.done,
      );
    });

    // 6. Frafallet går gjennom bekreftelses-dialogen, ikke rett på skrivingen.
    //    Trykker man «Trekk» og raden forsvinner uten et spørsmål, er det en
    //    destruktiv handling uten brems.
    await fireEvent.press(screen.getByTestId(`organiser-withdraw-${MATE}`));
    expect(Alert.alert).toHaveBeenCalled();
    await waitFor(() => {
      expect(withdrawPlayer).toHaveBeenCalledWith('game-1', MATE);
    });

    // 6b. #1917: og egen rad gaar samme vei — gjennom bekreftelsen, og deretter
    //     til ruta med spill-id-en. Spilleren sendes aldri med: den kommer fra
    //     tokenet paa serversiden.
    await fireEvent.press(screen.getByTestId('organiser-withdraw-self'));
    await waitFor(() => {
      expect(withdrawSelf).toHaveBeenCalledWith('game-1');
    });

    // 7. #1856: avslutt-CTA-en åpner den egne flaten. Den skriver ingenting
    //    her — flippen er praktisk irreversibel, og husregelen er at slikt får
    //    en bekreftelses-side, ikke en knapp midt i rosteret.
    await fireEvent.press(screen.getByTestId('organiser-finish'));
    expect(onFinish).toHaveBeenCalledTimes(1);

    // 8. Cup-runde (#2752): samme knapp. Avslutt-skjermen går via cup-ruta, som tar
    //    med de avledede kampene og demper per-spill-varslene.
    await rerender(
      <OrganiserSection
        bundle={bundle('active', { tournamentId: 'cup-1' })}
        userId={ME}
        onChanged={onChanged}
        onFinish={onFinish}
        onOpenPayments={jest.fn()}
      />,
    );
    expect(screen.getByTestId('organiser-finish')).toBeTruthy();
    expect(screen.queryByTestId('organiser-cup-note')).toBeNull();
    expect(screen.queryByTestId('organiser-cup-link')).toBeNull();

    // 9. #1937: planlagt cupkamp har ingen Fjern-knapp. RLS (0178) nekter
    //    slettingen, og knappen skal ikke love noe basen sier nei til.
    await rerender(
      <OrganiserSection
        bundle={bundle('scheduled', { tournamentId: 'cup-1' })}
        userId={ME}
        onChanged={onChanged}
        onFinish={onFinish}
        onOpenPayments={jest.fn()}
      />,
    );
    expect(screen.queryByTestId(`organiser-remove-${MATE}`)).toBeNull();
    expect(screen.queryByTestId(`organiser-remove-${ME}`)).toBeNull();
  });

  // #1980: «Start runden nå» er en enveis-flipp. Webben spør med
  // `confirm(startRoundConfirm)`; appen skal spørre med de samme ordene, og
  // ingenting skal skje før svaret.
  it('spør med webbens tekst før runden startes, og starter ikke ved avbryt', async () => {
    let buttons: { text?: string; style?: string; onPress?: () => void }[] = [];
    const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, b) => {
      buttons = (b ?? []) as typeof buttons;
    });
    (startRoundNow as jest.Mock).mockClear();
    (startRoundNow as jest.Mock).mockResolvedValue({ ok: true, alreadyRunning: false });
    await render(
      <OrganiserSection
        bundle={bundle('scheduled')}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={jest.fn()}
      />,
    );

    await fireEvent.press(screen.getByTestId('organiser-start'));

    expect(alert).toHaveBeenCalledWith(
      'Start runden nå',
      source.admin.game.buttons.startRoundConfirm,
      expect.any(Array),
    );
    expect(startRoundNow).not.toHaveBeenCalled();

    // Avbryt: fortsatt ingenting.
    buttons.find((b) => b.style === 'cancel')?.onPress?.();
    expect(startRoundNow).not.toHaveBeenCalled();

    // I act: startkallet setter tilstand etter et await, og utenfor act ble det
    // en advarsel når testen gikk tregt (#2749).
    await act(async () => {
      buttons.find((b) => b.style === 'destructive')!.onPress!();
    });
    await waitFor(() => {
      expect(screen.getByTestId('organiser-notice')).toHaveTextContent('Runden er i gang.');
    });
    expect(startRoundNow).toHaveBeenCalledTimes(1);
    alert.mockRestore();
  });
});

// #2749 PR C: Betaling-kortet under «Arrangør» (`Venterom-forslag-kort`, nederst).
describe('OrganiserSection — kortet til en gjest åpnes igjen', () => {
  const LOCKED = /Har alle i gruppa levert, må du også åpne kortet/;
  it.each([
    ['en vanlig runde', { gameMode: 'stableford', modeConfig: null }, true],
    // Der kan en som har levert sitt eget kort, fortsatt føre for de andre.
    ['et rundekort i en cup', { gameMode: 'solo_strokeplay', modeConfig: null, isRoundCard: true, tournamentId: 'cup-1' }, false],
    // Lagkortet åpnes for hele laget.
    ['et lagkort', { gameMode: 'texas_scramble' }, false],
  ] as [string, Partial<GameBundle['game']>, boolean][])(
    'åpner du kortet til en gjest i %s, sier teksten hvem som kan rette det',
    async (_name, game, locked) => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation((_title, _body, buttons) => {
        buttons?.find((button) => button.style !== 'cancel')?.onPress?.();
      });
      const round = bundle('active', game);
      round.players.push(
        player({ userId: 'anna', name: 'Anna', isGuest: true, teamNumber: 1, submittedAt: '2026-08-30T12:00:00.000Z' }),
      );
      await render(
        <OrganiserSection bundle={round} userId={ME} onChanged={jest.fn()} onFinish={jest.fn()} onOpenPayments={jest.fn()} />,
      );
      await openLine('anna');
      await fireEvent.press(screen.getByTestId('organiser-reopen-anna'));

      const done = await screen.findByTestId('organiser-notice');
      expect(done).toHaveTextContent(/En i gruppa må rette det og levere på nytt/);
      expect(alert.mock.calls[0]![1]).toMatch(/En i gruppa må rette det og levere på nytt/);
      for (const text of [alert.mock.calls[0]![1], done.props.children]) {
        expect(LOCKED.test(String(text))).toBe(locked);
      }
      alert.mockRestore();
    },
  );
});

describe('OrganiserSection — Betaling', () => {
  it('står med kontingenten og «2 / 4» når spillet har en kontingent, og åpner «Hvem har betalt?»', async () => {
    const onOpenPayments = jest.fn();
    await render(
      <OrganiserSection
        bundle={bundle('scheduled', { entryFeeKr: 200 })}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={onOpenPayments}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('payment-overview-count')).toHaveTextContent('2 / 4'));
    expect(screen.getByTestId('payment-overview')).toHaveTextContent(
      'BetalingStartkontingent200 krBetalt2 / 4Se betalingsstatus',
    );
    expect(mockFetchPayments).toHaveBeenCalledWith('game-1');
    await fireEvent.press(screen.getByTestId('payment-overview-open'));
    expect(onOpenPayments).toHaveBeenCalledTimes(1);
  });

  it('uten kontingent står ikke kortet', async () => {
    await render(
      <OrganiserSection
        bundle={bundle('scheduled')}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={jest.fn()}
      />,
    );
    expect(screen.queryByTestId('payment-overview')).toBeNull();
  });
});

// K11-2a (#3042): et trekk låser kort. Et slag i telefonens kø for et slikt kort
// avvises etterpå og er tapt, så knappene venter til det er sendt.
describe('OrganiserSection — køsperren (K11-2a)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      buttons?.find((b) => b.style === 'destructive')?.onPress?.();
    });
  });

  afterEach(() => {
    resetQueue();
    jest.restoreAllMocks();
  });

  async function renderActive() {
    await render(
      <OrganiserSection
        bundle={bundle('active')}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={jest.fn()}
      />,
    );
    await openLine(MATE);
  }

  it('«Trekk» på en spiller venter bare på den spillerens slag', async () => {
    mockQueueState.strokes = [queuedStroke(`game-1:${MATE}:5`)];
    await renderActive();

    await waitFor(() => expect(screen.getByTestId(`organiser-withdraw-${MATE}-queue-guard`)).toBeTruthy());
    expect(screen.getByTestId(`organiser-withdraw-${MATE}`)).toBeDisabled();
    await fireEvent.press(screen.getByTestId(`organiser-withdraw-${MATE}`));
    expect(withdrawPlayer).not.toHaveBeenCalled();

    mockQueueState.strokes = [queuedStroke(`game-1:${ME}:5`)];
    await waitFor(() => expect(screen.getByTestId(`organiser-withdraw-${MATE}`)).toBeEnabled(), { timeout: 3000 });
    await fireEvent.press(screen.getByTestId(`organiser-withdraw-${MATE}`));
    await waitFor(() => expect(withdrawPlayer).toHaveBeenCalledTimes(1));
  });

  it('en avledet kamp venter på slagene under vertsspillet, der telefonen lagrer dem', async () => {
    mockQueueState.strokes = [queuedStroke(`host-1:${MATE}:5`)];
    await render(
      <OrganiserSection
        bundle={bundle('active', { sourceGameId: 'host-1' })}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={jest.fn()}
      />,
    );

    await openLine(MATE);
    await waitFor(() => expect(screen.getByTestId(`organiser-withdraw-${MATE}`)).toBeDisabled());
    await fireEvent.press(screen.getByTestId(`organiser-withdraw-${MATE}`));
    expect(withdrawPlayer).not.toHaveBeenCalled();
  });

  it('«Trekk meg»: et slag som kommer i køen etter siste lesing, holder trekket igjen', async () => {
    await renderActive();
    await waitFor(() => expect(screen.getByTestId('organiser-withdraw-self')).toBeEnabled());

    mockQueueState.strokes = [queuedStroke(`game-1:${MATE}:5`)];
    await fireEvent.press(screen.getByTestId('organiser-withdraw-self'));

    await waitFor(() => expect(screen.getByTestId('organiser-withdraw-self')).toBeDisabled());
    expect(withdrawSelf).not.toHaveBeenCalled();
  });

  it('«Trekk meg» venter også på slag tastet for makkeren', async () => {
    mockQueueState.strokes = [queuedStroke(`game-1:${MATE}:5`)];
    await renderActive();

    await waitFor(() => expect(screen.getByTestId('organiser-withdraw-self')).toBeDisabled());
    await fireEvent.press(screen.getByTestId('organiser-withdraw-self'));
    expect(withdrawSelf).not.toHaveBeenCalled();
  });

  it('et slag som kommer i køen etter siste lesing, holder trekket igjen', async () => {
    await renderActive();
    await waitFor(() => expect(screen.getByTestId(`organiser-withdraw-${MATE}`)).toBeEnabled());

    mockQueueState.strokes = [queuedStroke(`game-1:${MATE}:5`)];
    await fireEvent.press(screen.getByTestId(`organiser-withdraw-${MATE}`));

    await waitFor(() => expect(screen.getByTestId(`organiser-withdraw-${MATE}`)).toBeDisabled());
    expect(withdrawPlayer).not.toHaveBeenCalled();
  });
});


// #3097 tillegg 2 og kriterium 20: kategoritegnet på raden, bare før start.
describe('OrganiserSection — «Endre tee»', () => {
  const ratings = {
    lengthMeters: null,
    slopeMens: 125,
    courseRatingMens: 70.1,
    parTotalMens: 72,
    slopeLadies: 112,
    courseRatingLadies: 64.6,
    parTotalLadies: 72,
    slopeJuniors: null,
    courseRatingJuniors: null,
    parTotalJuniors: null,
  };

  it('planlagt: tegnet viser kategorien, og arket lagrer en ny', async () => {
    const onChanged = jest.fn();
    const b: GameBundle = { ...bundle('scheduled'), teeRatings: ratings };
    await render(
      <OrganiserSection bundle={b} userId={ME} onChanged={onChanged} onFinish={jest.fn()} onOpenPayments={jest.fn()} />,
    );
    await openLine(MATE);
    const sign = screen.getByTestId(`organiser-tee-${MATE}`);
    expect(sign).toHaveTextContent('Herre');
    await fireEvent.press(sign);
    expect(screen.getByTestId(`organiser-tee-${MATE}-option-J`).props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId(`organiser-tee-${MATE}-option-D`));
    await waitFor(() => {
      expect(setPlayerTeeGender).toHaveBeenCalledWith('game-1', MATE, 'D', { M: true, D: true, J: false });
    });
    expect(onChanged).toHaveBeenCalled();
  });

  it('en match på en cuprunde: teen settes på runden, ikke her (#3174)', async () => {
    const base = bundle('scheduled');
    const match: GameBundle = { ...base, teeRatings: ratings, game: { ...base.game, sourceGameId: 'card-1' } };
    await render(
      <OrganiserSection bundle={match} userId={ME} onChanged={jest.fn()} onFinish={jest.fn()} onOpenPayments={jest.fn()} />,
    );
    await openLine(MATE);
    expect(screen.queryByTestId(`organiser-tee-${MATE}`)).toBeNull();
    expect(screen.queryByTestId(`organiser-tee-chip-${MATE}`)).toBeNull();
  });

  it('startet: valget finnes ikke', async () => {
    await render(
      <OrganiserSection bundle={bundle('active')} userId={ME} onChanged={jest.fn()} onFinish={jest.fn()} onOpenPayments={jest.fn()} />,
    );
    await openLine(MATE);
    expect(screen.queryByTestId(`organiser-tee-${MATE}`)).toBeNull();
  });

  // #3105: en spiller fra en annen tee får «Rød» på raden, samme form som de andre linjene, og
  // kategori-arket leser tallene til den teen, ikke rundens.
  it('#3105: spilleren fra en annen tee får merkelappen, og kategorien sjekkes mot den teen', async () => {
    const red = { ...ratings, slopeMens: 112, courseRatingMens: 64.6, slopeLadies: null, courseRatingLadies: null, parTotalLadies: null };
    const base = bundle('scheduled');
    const b: GameBundle = {
      ...base,
      teeBoxName: 'Gul',
      teeRatings: ratings,
      players: base.players.map((p) =>
        p.userId === MATE ? { ...p, teeBoxId: 'tee-red', teeBoxName: 'Rød', teeRatings: red } : p,
      ),
    };
    await render(
      <OrganiserSection bundle={b} userId={ME} onChanged={jest.fn()} onFinish={jest.fn()} onOpenPayments={jest.fn()} />,
    );
    expect(screen.getByTestId(`organiser-own-tee-${MATE}`)).toHaveTextContent(/^Rød$/);
    expect(screen.queryByTestId(`organiser-own-tee-${ME}`)).toBeNull();
    await openLine(MATE);
    await fireEvent.press(screen.getByTestId(`organiser-tee-${MATE}`));
    // Rød har ikke tall for dame; rundens Gul har det.
    expect(screen.getByTestId(`organiser-tee-${MATE}-option-D`).props.accessibilityState).toMatchObject({ disabled: true });
  });
});

// #3097 tillegg 3: tee-tegnet ved siden av kategorien under «Styr spillere».
describe('OrganiserSection — tee-tegnet (#3105)', () => {
  const fetchCourseTeesMock = fetchCourseTees as jest.MockedFunction<typeof fetchCourseTees>;
  const yellow = {
    slope_mens: 125,
    course_rating_mens: 70.1,
    par_total_mens: 72,
    slope_ladies: 112,
    course_rating_ladies: 64.6,
    par_total_ladies: 72,
    slope_juniors: null,
    course_rating_juniors: null,
    par_total_juniors: null,
  };
  const GUL: TeeOption = { id: 'tee-1', name: 'Gul', color: 'yellow', hasMens: true, hasLadies: true, hasJuniors: false, ratings: yellow };
  const ROD: TeeOption = {
    id: 'tee-red',
    name: 'Rød',
    color: 'red',
    hasMens: true,
    hasLadies: false,
    hasJuniors: false,
    ratings: { ...yellow, slope_mens: 112, course_rating_mens: 64.6, slope_ladies: null, course_rating_ladies: null, par_total_ladies: null },
  };
  const borderOf = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style).borderColor;

  beforeEach(() => {
    fetchCourseTeesMock.mockReset();
    fetchCourseTeesMock.mockResolvedValue([GUL, ROD]);
    (setPlayerTee as jest.Mock).mockClear();
    (setPlayerTeeGender as jest.Mock).mockClear();
  });

  it('planlagt: tegnet viser rundens tee, og arket flytter spilleren til en annen', async () => {
    const onChanged = jest.fn();
    await render(
      <OrganiserSection bundle={bundle('scheduled')} userId={ME} onChanged={onChanged} onFinish={jest.fn()} onOpenPayments={jest.fn()} />,
    );
    await openLine(MATE);
    const chip = await screen.findByTestId(`organiser-tee-chip-${MATE}`);
    expect(fetchCourseTeesMock).toHaveBeenCalledWith('course-1');
    expect(chip).toHaveTextContent('Gul');
    expect(borderOf(`organiser-tee-chip-${MATE}`)).toBe(PALETTES.light.border);
    await fireEvent.press(chip);
    expect(screen.getByTestId(`organiser-tee-chip-${MATE}-option-tee-1`)).toHaveTextContent(/rundens tee/);
    await fireEvent.press(screen.getByTestId(`organiser-tee-chip-${MATE}-option-tee-red`));
    await waitFor(() => {
      expect(setPlayerTee).toHaveBeenCalledWith('game-1', MATE, 'tee-red');
    });
    // Herre rates av rød: kategorien står.
    expect(setPlayerTeeGender).not.toHaveBeenCalled();
    expect(onChanged).toHaveBeenCalled();
  });

  it('en kategori den nye teen ikke rater, klemmes etter flyttingen', async () => {
    const base = bundle('scheduled');
    const b: GameBundle = {
      ...base,
      players: base.players.map((p) => (p.userId === MATE ? { ...p, teeGender: 'ladies' } : p)),
    };
    await render(
      <OrganiserSection bundle={b} userId={ME} onChanged={jest.fn()} onFinish={jest.fn()} onOpenPayments={jest.fn()} />,
    );
    await openLine(MATE);
    await fireEvent.press(await screen.findByTestId(`organiser-tee-chip-${MATE}`));
    await fireEvent.press(screen.getByTestId(`organiser-tee-chip-${MATE}-option-tee-red`));
    await waitFor(() => {
      expect(setPlayerTeeGender).toHaveBeenCalledWith('game-1', MATE, 'D', { M: true, D: false, J: false });
    });
    expect((setPlayerTee as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan(
      (setPlayerTeeGender as jest.Mock).mock.invocationCallOrder[0]!,
    );
  });

  it('en spiller fra en annen tee har et grønt tegn, og kategorien sjekkes mot den teen', async () => {
    const base = bundle('scheduled');
    const b: GameBundle = {
      ...base,
      players: base.players.map((p) => (p.userId === MATE ? { ...p, teeBoxId: 'tee-red', teeBoxName: 'Rød' } : p)),
    };
    await render(
      <OrganiserSection bundle={b} userId={ME} onChanged={jest.fn()} onFinish={jest.fn()} onOpenPayments={jest.fn()} />,
    );
    await openLine(ME);
    expect(await screen.findByTestId(`organiser-tee-chip-${ME}`)).toHaveTextContent('Gul');
    await openLine(MATE);
    const chip = await screen.findByTestId(`organiser-tee-chip-${MATE}`);
    expect(chip).toHaveTextContent('Rød');
    expect(borderOf(`organiser-tee-chip-${MATE}`)).toBe(PALETTES.light.primary);
    await fireEvent.press(screen.getByTestId(`organiser-tee-${MATE}`));
    expect(screen.getByTestId(`organiser-tee-${MATE}-option-D`).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId(`organiser-tee-${MATE}-tee-note`)).toHaveTextContent('Tallene gjelder Rød.');
  });

  it('startet: ingen tee-tegn, og teene hentes ikke', async () => {
    await render(
      <OrganiserSection bundle={bundle('active')} userId={ME} onChanged={jest.fn()} onFinish={jest.fn()} onOpenPayments={jest.fn()} />,
    );
    await openLine(MATE);
    expect(screen.queryByTestId(`organiser-tee-chip-${MATE}`)).toBeNull();
    expect(fetchCourseTeesMock).not.toHaveBeenCalled();
  });

  it('feiler lesingen, står bare kategoritegnet', async () => {
    fetchCourseTeesMock.mockRejectedValue(new Error('offline'));
    await render(
      <OrganiserSection bundle={bundle('scheduled')} userId={ME} onChanged={jest.fn()} onFinish={jest.fn()} onOpenPayments={jest.fn()} />,
    );
    await waitFor(() => expect(fetchCourseTeesMock).toHaveBeenCalled());
    await openLine(MATE);
    expect(screen.getByTestId(`organiser-tee-${MATE}`)).toBeTruthy();
    expect(screen.queryByTestId(`organiser-tee-chip-${MATE}`)).toBeNull();
  });
});

// #3097 del 1: spillerlista er sammenfoldet. Én test per regel.
describe('OrganiserSection — sammenfoldet spillerliste (#3097)', () => {
  const ratings = {
    lengthMeters: null,
    slopeMens: 125,
    courseRatingMens: 70.1,
    parTotalMens: 72,
    slopeLadies: 112,
    courseRatingLadies: 64.6,
    parTotalLadies: 72,
    slopeJuniors: null,
    courseRatingJuniors: null,
    parTotalJuniors: null,
  };
  const AASE = 'user-aase';
  const lineOrder = () => screen.getAllByTestId(/^organiser-line-/).map((n) => n.props.testID as string);
  const props = { userId: ME, onFinish: jest.fn(), onOpenPayments: jest.fn() };

  /** Tre spillere. `ids` er rekkefølgen serveren svarer i. */
  function three(ids: string[], mateGender = 'mens'): GameBundle {
    const base = { ...bundle('scheduled'), teeRatings: ratings };
    const byId: Record<string, BundlePlayer> = {
      [ME]: player({ userId: ME, name: 'Meg Selv', acceptedAt: '2026-08-30T08:00:00.000Z' }),
      [MATE]: player({ userId: MATE, name: 'Makker Makkersen', teeGender: mateGender }),
      [AASE]: player({ userId: AASE, name: 'Aase Aasen' }),
    };
    return { ...base, players: ids.map((id) => byId[id]!) };
  }

  it('lukket linje viser undertittelen; et trykk åpner, nytt trykk lukker, og bare én er åpen', async () => {
    await render(<OrganiserSection bundle={three([ME, MATE, AASE])} onChanged={jest.fn()} {...props} />);

    // Lukket: tee-prikk, tee · kategori · bekreftelse, og ingen kontroller.
    const mateLine = screen.getByTestId(`organiser-line-${MATE}`);
    expect(mateLine).toHaveTextContent(/Gul · Herre · Uten lag · Ikke bekreftet/);
    expect(within(mateLine).getByTestId('tee-dot-yellow')).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByTestId(`organiser-accepted-${MATE}`).props.style).color).toBe(
      PALETTES.light.warningText,
    );
    expect(screen.getByTestId(`organiser-line-${ME}`)).toHaveTextContent(/Meg Selv \(deg\)/);
    expect(mateLine.props.accessibilityRole).toBe('button');
    expect(mateLine.props.accessibilityLabel).toBe('Makker Makkersen, Gul, Herre, Uten lag, Ikke bekreftet');
    expect(mateLine.props.accessibilityState).toMatchObject({ expanded: false });
    expect(screen.queryByTestId(`organiser-remove-${MATE}`)).toBeNull();
    expect(screen.getByTestId(`organiser-arrow-${MATE}`)).toBeTruthy();

    // Et trykk åpner: Fjern står der, og pila snur.
    await fireEvent.press(mateLine);
    expect(screen.getByTestId(`organiser-line-${MATE}`).props.accessibilityState).toMatchObject({ expanded: true });
    expect(screen.getByTestId(`organiser-remove-${MATE}`)).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByTestId(`organiser-arrow-${MATE}`).props.style).transform).toEqual([
      { rotate: '180deg' },
    ]);

    // Et trykk på en annen linje bytter: bare én er åpen om gangen.
    await fireEvent.press(screen.getByTestId(`organiser-line-${ME}`));
    expect(screen.queryByTestId(`organiser-remove-${MATE}`)).toBeNull();
    expect(screen.getByTestId(`organiser-remove-${ME}`)).toBeTruthy();
    expect(screen.getAllByTestId(/^organiser-remove-/)).toHaveLength(1);

    // Nytt trykk på den åpne linja lukker den.
    await fireEvent.press(screen.getByTestId(`organiser-line-${ME}`));
    expect(screen.queryByTestId(`organiser-remove-${ME}`)).toBeNull();
    expect(screen.getByTestId(`organiser-line-${ME}`).props.accessibilityState).toMatchObject({ expanded: false });
  });

  it('lukket linje viser «Uten lag» og «Uten flight» for den som mangler det, i advarselsfarge', async () => {
    // Best ball: ME har lag, MATE har ikke.
    const base = bundle('scheduled');
    const teams: GameBundle = {
      ...base,
      players: base.players.map((p) => (p.userId === ME ? { ...p, teamNumber: 1, flightNumber: 1 } : p)),
    };
    const { rerender } = await render(<OrganiserSection bundle={teams} onChanged={jest.fn()} {...props} />);
    expect(screen.getByTestId(`organiser-line-${MATE}`)).toHaveTextContent(/Uten lag/);
    expect(screen.getByTestId(`organiser-line-${MATE}`).props.accessibilityState).toMatchObject({ expanded: false });
    expect(screen.getByTestId(`organiser-line-${MATE}`).props.accessibilityLabel).toMatch(/Uten lag/);
    expect(screen.getByTestId(`organiser-line-${ME}`)).not.toHaveTextContent(/Uten lag/);
    const warn = within(screen.getByTestId(`organiser-line-${MATE}`)).getByText('Uten lag');
    expect(StyleSheet.flatten(warn.props.style).color).toBe(PALETTES.light.warningText);

    // Solo-stableford med åtte: flight mangler.
    const solo = bundle('scheduled', { gameMode: 'stableford', modeConfig: { team_size: 1 } });
    const eight = Array.from({ length: 8 }, (_, i) =>
      player({ userId: i === 0 ? ME : `user-${i}`, flightNumber: i === 0 ? 1 : null }),
    );
    await rerender(<OrganiserSection bundle={{ ...solo, players: eight }} onChanged={jest.fn()} {...props} />);
    expect(screen.getByTestId('organiser-line-user-3')).toHaveTextContent(/Uten flight/);
    expect(screen.getByTestId(`organiser-line-${ME}`)).not.toHaveTextContent(/Uten flight/);
  });

  it('etter start viser undertittelen lag, flight og trukket som tekst', async () => {
    const base = bundle('active');
    const b: GameBundle = {
      ...base,
      players: base.players.map((p) =>
        p.userId === MATE ? { ...p, teamNumber: 2, flightNumber: 1, withdrawnAt: '2026-08-30T11:00:00.000Z' } : p,
      ),
    };
    const { rerender } = await render(<OrganiserSection bundle={b} onChanged={jest.fn()} {...props} />);
    expect(screen.getByTestId(`organiser-line-${MATE}`)).toHaveTextContent(
      /Lag 2 · Flight 1 · Trukket · Ikke bekreftet/,
    );
    expect(within(screen.getByTestId(`organiser-line-${MATE}`)).queryByTestId('tee-dot-yellow')).toBeNull();

    // #3199: i en cup er flighten 1 for alle gruppene, så bare laget står der.
    const cup = { ...b, game: { ...b.game, tournamentId: 'cup-1' } };
    await rerender(<OrganiserSection bundle={cup} onChanged={jest.fn()} {...props} />);
    expect(screen.getByTestId(`organiser-line-${MATE}`)).toHaveTextContent(/Lag 2 · Trukket · Ikke bekreftet/);
  });

  it('#2479: etter start står lagets navn i undertittelen når laget har et', async () => {
    const base = bundle('active', { teamNames: { 2: 'Slicerne' } });
    const b: GameBundle = {
      ...base,
      players: base.players.map((p) => (p.userId === MATE ? { ...p, teamNumber: 2, flightNumber: 1 } : p)),
    };
    await render(<OrganiserSection bundle={b} onChanged={jest.fn()} {...props} />);
    expect(screen.getByTestId(`organiser-line-${MATE}`)).toHaveTextContent(/Slicerne · Flight 1/);
  });

  // Punkt 7: spillerlista hoppet etter «Endre tee». Spørringen i `fetchGameBundle`
  // har ingen ORDER BY, så en oppdatert rad kan komme sist i svaret.
  it('etter en kategoriendring og ny henting er linja fortsatt åpen og på samme plass', async () => {
    const onChanged = jest.fn();
    const { rerender } = await render(
      <OrganiserSection bundle={three([ME, MATE, AASE])} onChanged={onChanged} {...props} />,
    );
    const before = lineOrder();
    await openLine(MATE);
    await fireEvent.press(screen.getByTestId(`organiser-tee-${MATE}`));
    await fireEvent.press(screen.getByTestId(`organiser-tee-${MATE}-option-D`));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());

    // Henting nummer to: kategorien er endret, og serveren svarer med MATE sist.
    await rerender(<OrganiserSection bundle={three([ME, AASE, MATE], 'ladies')} onChanged={onChanged} {...props} />);

    const after = lineOrder();
    expect(after).toEqual(before);
    expect(after.indexOf(`organiser-line-${MATE}`)).toBe(before.indexOf(`organiser-line-${MATE}`));
    expect(screen.getByTestId(`organiser-line-${MATE}`).props.accessibilityState).toMatchObject({ expanded: true });
    expect(screen.getByTestId(`organiser-line-${MATE}`)).toHaveTextContent(/Dame/);
    expect(screen.getByTestId(`organiser-remove-${MATE}`)).toBeTruthy();
  });
});

describe('OrganiserSection — avslag fordi runden har skiftet status (#3199)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      buttons?.find((b) => b.style === 'destructive')?.onPress?.();
    });
  });
  afterEach(() => {
    resetQueue();
    jest.restoreAllMocks();
  });

  const section = (status: string) => (
    <OrganiserSection
      bundle={bundle(status)}
      userId={ME}
      onChanged={jest.fn()}
      onFinish={jest.fn()}
      onOpenPayments={jest.fn()}
    />
  );
  const notice = () => screen.queryByTestId('organiser-notice')?.props.children ?? null;
  const CANDIDATE = { id: 'user-new', name: 'Ny Spiller', nickname: null } as never;

  async function addRefused(reason: 'game-finished' | 'game-locked') {
    jest.mocked(fetchRosterCandidates).mockResolvedValueOnce([CANDIDATE]);
    jest.mocked(addPlayerToGame).mockResolvedValueOnce({ ok: false, reason });
    const view = await render(section('scheduled'));
    await fireEvent.press(screen.getByTestId('organiser-add-toggle'));
    await fireEvent.press(await screen.findByTestId('organiser-candidate-user-new'));
    await waitFor(() => expect(notice()).not.toBeNull());
    return view;
  }

  it('«ferdig» står etter at runden er hentet på nytt, og er borte når den er gjenåpnet', async () => {
    const view = await addRefused('game-finished');
    await view.rerender(section('finished'));
    expect(notice()).toBe('Spillet er ferdig. Du kan ikke endre spillerne.');
    await view.rerender(section('active'));
    expect(notice()).toBeNull();
    await view.rerender(section('finished'));
    expect(notice()).toBeNull();
  });

  it('«Legg til spiller» henter lista hver gang den åpnes, og viser den forrige om hentingen feiler', async () => {
    const roster = jest.mocked(fetchRosterCandidates);
    roster.mockResolvedValueOnce([]).mockResolvedValueOnce([CANDIDATE]).mockRejectedValueOnce(new Error('offline'));
    await render(section('scheduled'));
    const toggle = () => fireEvent.press(screen.getByTestId('organiser-add-toggle'));
    await toggle();
    expect(screen.queryByTestId('organiser-candidate-user-new')).toBeNull();
    for (let i = 0; i < 2; i += 1) {
      await toggle();
      await toggle();
      expect(await screen.findByTestId('organiser-candidate-user-new')).toBeTruthy();
    }
    expect(roster).toHaveBeenCalledTimes(3);
  });

  it('«i gang» er borte når runden er ferdig', async () => {
    const view = await addRefused('game-locked');
    await view.rerender(section('active'));
    expect(notice()).toBe('Spillet er i gang. Du kan ikke endre spillerne nå.');
    await view.rerender(section('finished'));
    expect(notice()).toBeNull();
  });

  it('«i gang» vises ikke i en ferdig runde når hentingen imellom feilet', async () => {
    const view = await addRefused('game-locked');
    await view.rerender(section('finished'));
    expect(notice()).toBeNull();
  });

  it('et trekk i en ferdig runde, og arrangørens eget, gir en setning som står', async () => {
    jest.mocked(withdrawPlayer).mockResolvedValueOnce({ ok: false, reason: 'not-active' });
    const view = await render(section('active'));
    await openLine(MATE);
    await waitFor(() => expect(screen.getByTestId(`organiser-withdraw-${MATE}`)).toBeEnabled());
    await fireEvent.press(screen.getByTestId(`organiser-withdraw-${MATE}`));
    await waitFor(() => expect(notice()).not.toBeNull());
    await view.rerender(section('finished'));
    expect(notice()).toBe('Spillet er ikke i gang. Da kan du ikke gjøre dette.');

    await view.rerender(section('active'));
    expect(notice()).toBeNull();
    jest.mocked(withdrawSelf).mockResolvedValueOnce({ ok: false, reason: 'game_locked' });
    await waitFor(() => expect(screen.getByTestId('organiser-withdraw-self')).toBeEnabled());
    await fireEvent.press(screen.getByTestId('organiser-withdraw-self'));
    await waitFor(() => expect(notice()).not.toBeNull());
    await view.rerender(section('finished'));
    expect(notice()).toBe('Denne runden kan du ikke trekke deg fra nå.');
  });

  it.each(['active', 'finished'])('en gjest eller invitasjon som er for sen, sier hvorfor når runden er %s', async (status) => {
    const LOCKED = 'Spillet er i gang eller ferdig. Du kan ikke endre spillerne nå.';
    jest.mocked(createGuest).mockResolvedValueOnce({ ok: true, guest: { id: 'g1', tee: 'M' } } as never);
    jest.mocked(addGuestRows).mockResolvedValueOnce({ ok: false, reason: 'game_locked' });
    const view = await render(section('scheduled'));
    await fireEvent.press(screen.getByTestId('organiser-add-toggle'));
    await fireEvent.press(screen.getByTestId('organiser-guest-toggle'));
    await fireEvent.changeText(screen.getByTestId('organiser-guest-form-name'), 'Hilde Moen');
    await fireEvent.changeText(screen.getByTestId('organiser-guest-form-hcp'), '24');
    await fireEvent.press(screen.getByTestId('organiser-guest-form-submit'));
    await waitFor(() => expect(notice()).not.toBeNull());
    await view.rerender(section(status));
    expect(screen.queryByTestId('organiser-guest-form')).toBeNull();
    expect(notice()).toBe(LOCKED);

    await view.rerender(section('scheduled'));
    expect(notice()).toBeNull();
    jest.mocked(inviteToGame).mockResolvedValueOnce({ ok: false, reason: 'game_locked' });
    await fireEvent.changeText(screen.getByTestId('organiser-invite-email'), 'ny@example.com');
    await fireEvent.press(screen.getByTestId('organiser-invite-submit'));
    await waitFor(() => expect(notice()).not.toBeNull());
    await view.rerender(section(status));
    expect(notice()).toBe(LOCKED);
  });

  it.each<[string, string, boolean]>([
    ['scheduled', 'best_ball', false],
    ['finished', 'best_ball', false],
    ['active', 'mini_cup', false], // formatet kjenner ikke frafall
    ['active', 'mixed_round', true],
    ['active', 'best_ball', true],
  ])('køen leses bare når arrangøren kan trekke noen: %s, %s → %s', async (status, gameMode, read) => {
    await render(
      <OrganiserSection
        bundle={bundle(status, { gameMode })}
        userId={ME}
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={jest.fn()}
      />,
    );
    await act(async () => undefined);
    expect(jest.mocked(listQueue).mock.calls.length > 0).toBe(read);
  });
});

// Meldingen står nederst, der tastaturet ville dekket den. Kortet over er åpent for
// neste trykk med en gang, så to raske trykk må stoppes før `busy` er tegnet.
describe('OrganiserSection — trykk med tastaturet oppe', () => {
  let dismiss: jest.SpyInstance;
  const CANDIDATE = { id: 'user-new', name: 'Ny Spiller', nickname: null } as never;

  beforeEach(() => {
    jest.clearAllMocks();
    dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      buttons?.find((b) => b.style === 'destructive')?.onPress?.();
    });
  });
  afterEach(() => {
    resetQueue();
    jest.restoreAllMocks();
  });

  async function renderIt(b: GameBundle = bundle('scheduled')) {
    await render(
      <OrganiserSection bundle={b} userId={ME} onChanged={jest.fn()} onFinish={jest.fn()} onOpenPayments={jest.fn()} />,
    );
  }
  async function openList(b?: GameBundle) {
    jest.mocked(fetchRosterCandidates).mockResolvedValueOnce([CANDIDATE]);
    await renderIt(b);
    await fireEvent.press(screen.getByTestId('organiser-add-toggle'));
    await screen.findByTestId('organiser-candidate-user-new');
  }
  /** To trykk før knappen er tegnet på nytt. */
  async function pressTwice(testID: string) {
    const button = screen.getByTestId(testID);
    await act(async () => {
      fireEvent.press(button);
      fireEvent.press(button);
    });
  }

  it('et navn i lista: tastaturet lukkes, og to raske trykk legger til én gang', async () => {
    await openList();
    expect(dismiss).not.toHaveBeenCalled();
    await pressTwice('organiser-candidate-user-new');
    expect(dismiss).toHaveBeenCalled();
    expect(addPlayerToGame).toHaveBeenCalledTimes(1);
  });

  it('invitasjonen: tastaturet lukkes, to raske trykk sender én gang, og et nytt trykk etterpå virker', async () => {
    await openList();
    await fireEvent.changeText(screen.getByTestId('organiser-invite-email'), 'ny@example.com');
    await pressTwice('organiser-invite-submit');
    expect(dismiss).toHaveBeenCalled();
    expect(inviteToGame).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('organiser-invite-submit'));
    expect(inviteToGame).toHaveBeenCalledTimes(2);
  });

  it('«Start runden nå»: tastaturet lukkes, og to raske svar starter én gang', async () => {
    jest.mocked(startRoundNow).mockResolvedValue({ ok: true, alreadyRunning: false } as never);
    await renderIt();
    await pressTwice('organiser-start');
    expect(dismiss).toHaveBeenCalled();
    expect(startRoundNow).toHaveBeenCalledTimes(1);
  });

  it('«Trekk meg»: tastaturet lukkes', async () => {
    await renderIt(bundle('active'));
    await waitFor(() => expect(screen.getByTestId('organiser-withdraw-self')).toBeEnabled());
    await fireEvent.press(screen.getByTestId('organiser-withdraw-self'));
    await waitFor(() => expect(withdrawSelf).toHaveBeenCalled());
    expect(dismiss).toHaveBeenCalled();
  });

  it('et navn i lista: feiler det, virker et nytt trykk på samme navn', async () => {
    jest.mocked(addPlayerToGame).mockResolvedValueOnce({ ok: false, reason: 'db' } as never);
    await openList();
    await fireEvent.press(screen.getByTestId('organiser-candidate-user-new'));
    await fireEvent.press(screen.getByTestId('organiser-candidate-user-new'));
    expect(addPlayerToGame).toHaveBeenCalledTimes(2);
  });

  it('en invitasjon til en ny adresse går også mens den forrige er på vei', async () => {
    let finish: (result: never) => void = () => undefined;
    jest.mocked(inviteToGame).mockImplementationOnce(() => new Promise((resolve) => (finish = resolve as never)));
    await openList();
    await fireEvent.changeText(screen.getByTestId('organiser-invite-email'), 'en@example.com');
    // Navnet blir ferdig først og åpner knappene igjen.
    const [invite, name] = ['organiser-invite-submit', 'organiser-candidate-user-new'].map((id) => screen.getByTestId(id));
    await act(async () => {
      fireEvent.press(invite);
      fireEvent.press(name);
    });
    await fireEvent.changeText(screen.getByTestId('organiser-invite-email'), 'to@example.com');
    await fireEvent.press(screen.getByTestId('organiser-invite-submit'));
    expect(jest.mocked(inviteToGame).mock.calls.map(([, email]) => email)).toEqual(['en@example.com', 'to@example.com']);
    await act(async () => finish({ ok: true, kind: 'sent' } as never));
  });

  it('«Trekk» uteblir ikke når en annen handling lagres i mellomtiden', async () => {
    let finish: (result: { ok: true }) => void = () => undefined;
    jest.mocked(reopenScorecard).mockImplementationOnce(() => new Promise((resolve) => (finish = resolve as never)));
    const b = bundle('active');
    b.players = b.players.map((p) => ({ ...p, submittedAt: '2026-06-01T12:00:00Z' })) as never;
    await renderIt(b);
    await openLine(MATE);
    await waitFor(() => expect(screen.getByTestId(`organiser-withdraw-${MATE}`)).toBeEnabled());
    const [withdraw, reopen] = ['withdraw', 'reopen'].map((a) => screen.getByTestId(`organiser-${a}-${MATE}`));
    // Trekket leser slagkøen først. Gjenåpningen kommer imens.
    await act(async () => {
      fireEvent.press(withdraw);
      fireEvent.press(reopen);
    });
    expect(reopenScorecard).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(withdrawPlayer).toHaveBeenCalledWith('game-1', MATE));
    await act(async () => finish({ ok: true }));
    expect(withdrawPlayer).toHaveBeenCalledTimes(1);
  });

  // #3044: ikonet og luften tar 24 pt. Uten krymping ble raden så mye bredere enn
  // knappen når teksten gikk over to linjer.
  it('teksten på knapper med ikon får plass ved siden av ikonet', async () => {
    await openList();
    for (const label of ['Lukk listen', 'Legg til gjest']) {
      expect(StyleSheet.flatten(screen.getByText(label).props.style).flexShrink).toBe(1);
    }
  });

  it('gjesteskjemaet: to raske trykk lager én gjest', async () => {
    jest.mocked(createGuest).mockResolvedValue({ ok: true, guest: { id: 'g1', tee: 'M' } } as never);
    jest.mocked(addGuestRows).mockResolvedValue({ ok: true } as never);
    await openList();
    await fireEvent.press(screen.getByTestId('organiser-guest-toggle'));
    await fireEvent.changeText(screen.getByTestId('organiser-guest-form-name'), 'Hilde Moen');
    await fireEvent.changeText(screen.getByTestId('organiser-guest-form-hcp'), '24');
    await pressTwice('organiser-guest-form-submit');
    expect(createGuest).toHaveBeenCalledTimes(1);
  });

  // #3174: reglene for lista er `GuestForm.test.tsx` sine. Her låses koblingen til runden.
  it('gjestene fra før: bare den som ikke er i runden, og den samme gjesten legges til', async () => {
    jest.mocked(addGuestRows).mockResolvedValue({ ok: true } as never);
    jest.mocked(fetchEarlierGuests).mockResolvedValueOnce([
      { id: 'anna', name: 'Anna', hcpIndex: 24.6, tee: 'D' },
      { id: 'bo', name: 'Bo', hcpIndex: 18.4, tee: 'M' },
    ]);
    const round = bundle('scheduled');
    round.players.push(player({ userId: 'anna', name: 'Anna', isGuest: true }));
    await openList(round);
    expect(fetchEarlierGuests).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('organiser-guest-toggle'));
    expect(screen.queryByTestId('organiser-guest-form-earlier-anna')).toBeNull();
    await fireEvent.press(screen.getByTestId('organiser-guest-form-earlier-bo'));
    await fireEvent.press(screen.getByTestId('organiser-guest-form-submit'));
    expect(createGuest).not.toHaveBeenCalled();
    expect(addGuestRows).toHaveBeenCalledWith('game-1', [{ userId: 'bo', teamNumber: null, flightNumber: null, tee: 'M' }]);
    expect(screen.queryByTestId('organiser-guest-form')).toBeNull();
  });

  it('gjesteskjemaet ser etter navnet hos alle i runden, ikke bare hos gjestene', async () => {
    await openList();
    await fireEvent.press(screen.getByTestId('organiser-guest-toggle'));
    await fireEvent.changeText(screen.getByTestId('organiser-guest-form-name'), 'Makker Makkersen');
    expect(screen.getByTestId('organiser-guest-form-same-name')).toBeTruthy();
  });

  // #3174: starter runden, går skjemaet bort, og gjesten ble borte uten et ord.
  it('en gjest som er skrevet, men ikke lagt til: «Start runden nå» stopper til feltene er tomme', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await openList();
    await fireEvent.press(screen.getByTestId('organiser-guest-toggle'));
    await fireEvent.changeText(screen.getByTestId('organiser-guest-form-name'), 'Hilde Moen');
    await fireEvent.press(screen.getByTestId('organiser-start'));
    expect(alert).not.toHaveBeenCalled();
    expect(screen.getByTestId('organiser-guest-form-not-added')).toHaveTextContent(
      'Trykk «Legg til gjest» først, eller tøm feltene.',
    );

    await fireEvent.changeText(screen.getByTestId('organiser-guest-form-name'), '');
    await fireEvent.press(screen.getByTestId('organiser-start'));
    expect(alert).toHaveBeenCalledTimes(1);
    alert.mockRestore();
  });

  // #3174: samme regel for adressen, også når lista er lukket over den.
  it.each([false, true])('en adresse som er skrevet, men ikke sendt, stopper «Start runden nå» (lista lukket: %s)', async (closed) => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await openList();
    await fireEvent.changeText(screen.getByTestId('organiser-invite-email'), 'ny@example.com');
    if (closed) await fireEvent.press(screen.getByTestId('organiser-add-toggle'));
    await fireEvent.press(screen.getByTestId('organiser-start'));
    expect(alert).not.toHaveBeenCalled();
    expect(screen.getByTestId('organiser-invite-not-sent')).toHaveTextContent(
      'Trykk «Send invitasjon» først, eller tøm feltet.',
    );
    expect(screen.getByTestId('organiser-invite-email').props.value).toBe('ny@example.com');

    await fireEvent.changeText(screen.getByTestId('organiser-invite-email'), '');
    expect(screen.queryByTestId('organiser-invite-not-sent')).toBeNull();
    await fireEvent.press(screen.getByTestId('organiser-start'));
    expect(alert).toHaveBeenCalledTimes(1);
    alert.mockRestore();
  });

  it.each(['organiser-guest-toggle', 'organiser-add-toggle'])('lukker du skjemaet selv med %s, er gjesten forkastet', async (toggle) => {
    await openList();
    await fireEvent.press(screen.getByTestId('organiser-guest-toggle'));
    await fireEvent.changeText(screen.getByTestId('organiser-guest-form-name'), 'Hilde Moen');
    await fireEvent.press(screen.getByTestId(toggle));
    expect(screen.queryByTestId('organiser-guest-form')).toBeNull();
    await fireEvent.press(screen.getByTestId(toggle));
    if (!screen.queryByTestId('organiser-guest-form')) await fireEvent.press(screen.getByTestId('organiser-guest-toggle'));
    expect(screen.getByTestId('organiser-guest-form-name').props.value).toBe('');
  });

  it('teksten ved siden av et ikon midtstilles ikke (#3044)', async () => {
    await openList();
    for (const label of ['Lukk listen', GUEST_FORM.sectionHeading]) {
      expect(screen.getByText(label)).toHaveStyle({ textAlign: 'auto' });
    }
  });

  it('en gjest fra før som har fått konto: skjemaet sier hvem, og hva du gjør', async () => {
    jest.mocked(addGuestRows).mockResolvedValueOnce({ ok: false, reason: 'not_guest' });
    jest.mocked(fetchEarlierGuests).mockResolvedValueOnce([{ id: 'bo', name: 'Bo', hcpIndex: 18.4, tee: 'M' }]);
    await openList();
    await fireEvent.press(screen.getByTestId('organiser-guest-toggle'));
    await fireEvent.press(screen.getByTestId('organiser-guest-form-earlier-bo'));
    await fireEvent.press(screen.getByTestId('organiser-guest-form-submit'));
    expect(screen.getByText('Bo har trolig fått egen konto. Legg til personen som spiller.')).toBeTruthy();
  });

  it('gjesteskjemaet: feiler det, virker et nytt trykk', async () => {
    jest.mocked(createGuest).mockResolvedValue({ ok: false, reason: 'db_error' } as never);
    await openList();
    await fireEvent.press(screen.getByTestId('organiser-guest-toggle'));
    await fireEvent.changeText(screen.getByTestId('organiser-guest-form-name'), 'Hilde Moen');
    await fireEvent.changeText(screen.getByTestId('organiser-guest-form-hcp'), '24');
    await fireEvent.press(screen.getByTestId('organiser-guest-form-submit'));
    await fireEvent.press(screen.getByTestId('organiser-guest-form-submit'));
    expect(createGuest).toHaveBeenCalledTimes(2);
  });

  // Et ark som åpnes mens tastaturet er oppe, løftes ikke over det.
  it('kategoritegnet og tee-tegnet lukker tastaturet før arket åpnes', async () => {
    const tee = (id: string, name: string): TeeOption => ({ id, name, color: null, ratings: null }) as never;
    jest.mocked(fetchCourseTees).mockResolvedValueOnce([tee('tee-1', 'Gul'), tee('tee-2', 'Rød')]);
    await renderIt();
    await openLine(MATE);
    await fireEvent.press(screen.getByTestId(`organiser-tee-${MATE}`));
    expect(dismiss).toHaveBeenCalledTimes(1);
    await fireEvent.press(await screen.findByTestId(`organiser-tee-chip-${MATE}`));
    expect(dismiss).toHaveBeenCalledTimes(2);
  });
});

// #3209: poengene som er vunnet, står, så dialogene sier noe annet enn i de andre
// formatene. Setningene er dekket i `mixedRoundWithdraw.test.ts`.
describe('OrganiserSection — trekk i Byttelag', () => {
  const show = async (bundle: GameBundle) => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    alert.mockClear();
    await render(
      <OrganiserSection
        bundle={bundle}
        scores={cupScores({ through: 6, lost: {} }).filter((s) => s.userId !== 'even' || s.holeNumber !== 5)}
        userId="selma"
        onChanged={jest.fn()}
        onFinish={jest.fn()}
        onOpenPayments={jest.fn()}
      />,
    );
    await openLine('even');
    return { body: () => alert.mock.calls.at(-1)?.[1] };
  };
  const withEven = (fields: Partial<BundlePlayer>): GameBundle => {
    const bundle = mixedBundle();
    return { ...bundle, players: bundle.players.map((p) => (p.userId === 'even' ? { ...p, ...fields } : p)) };
  };
  const withdrawnAt = '2026-12-26T12:00:00.000Z';

  it('spør med Byttelags egne tekster, for en annen og for deg selv', async () => {
    const { body } = await show(mixedBundle());
    await fireEvent.press(screen.getByTestId('organiser-withdraw-even'));
    expect(body()).toMatch(/^Even får ingen plassering\..*\n\nEven mangler score på hull 5\./);
    await fireEvent.press(screen.getByTestId('organiser-withdraw-self'));
    expect(body()).toMatch(/Poengene du har vunnet, står/);
  });

  it('en trukket spiller med plass kan komme tilbake, en uten kan ikke', async () => {
    const { body } = await show(withEven({ withdrawnAt }));
    await fireEvent.press(screen.getByTestId('organiser-undo-withdraw-even'));
    expect(body()).toMatch(/^Angrer du, regnes runden som om Even aldri trakk seg/);
    await screen.unmount();
    await show(withEven({ withdrawnAt, teamNumber: null }));
    expect(screen.queryByTestId('organiser-undo-withdraw-even')).toBeNull();
  });
});
