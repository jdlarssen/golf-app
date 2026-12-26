// native/app/src/components/sync/SyncBanner.test.tsx
// Native #1980: den ene render-testen (Type C) for appens SyncBanner.
//
// Copyen er låst mot webben i `lib/syncBannerCopy.test.ts`, og grupperingen per
// hull er webbens egen. Det som blir igjen her er koblingen: at radene fra basen
// blir til varsler, at «Fjern varselet» spør FØR noe fjernes, og at bare de
// strandede radene går. Komponenten har ingen staging-gate — det er hele poenget.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { Alert } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ConflictRecord, LocalScore, SyncQueueItem, TeeShotQueueItem } from '../../data/db';
import { REFUSED_TEE_SHOT_ERROR, REFUSED_WRITE_ERROR } from '../../../../../lib/sync/classifyError';
import { SyncBanner } from './SyncBanner';

const GAME = 'game-1';
const OTHER = 'game-2';
const ME = 'user-me';

const PEOPLE = [
  { userId: ME, name: 'Meg', locked: false },
  { userId: 'ola', name: 'Ola', locked: false },
];

const mockState: {
  queue: SyncQueueItem[];
  teeShots: TeeShotQueueItem[];
  conflicts: ConflictRecord[];
  scores: LocalScore[];
  online: boolean;
} = {
  online: true,
  scores: [],
  queue: [],
  teeShots: [],
  conflicts: [],
};

jest.mock('../../data/db', () => ({
  getDb: jest.fn(async () => ({})),
  // #1954 A4: slettingene står i transaksjonskøen; testen ser hvilken
  // forbindelse de fikk.
  withTxn: require('../../test/txnPassthrough').txnPassthrough(),
  listQueue: jest.fn(async () => mockState.queue),
  listTeeShotQueue: jest.fn(async () => mockState.teeShots),
  listScoresForGame: jest.fn(async () => mockState.scores),
  // #2751: et utslagsvalg i køen. Banneret skal ikke lese det.
  listPendingTeeStarters: jest.fn(async () => [
    { gameId: 'game-1', teamNumber: 1, teeStarterId: 'me', pending: true, attemptCount: 0 },
  ]),
  listConflictsForGame: jest.fn(async () => mockState.conflicts),
  getConflict: jest.fn(async (_db: unknown, id: string) => mockState.conflicts.find((c) => c.id === id)),
  deleteConflict: jest.fn(async (_db: unknown, id: string) => {
    mockState.conflicts = mockState.conflicts.filter((c) => c.id !== id);
  }),
}));
jest.mock('../../data/syncWorker', () => ({
  drainQueue: jest.fn(async () => undefined),
  // Selve bytet til basens tall testes i `data/syncWorker.test.ts`.
  discardUnsent: jest.fn(async (items: { id: string }[]) => {
    if (!mockState.online) return false;
    const gone = new Set(items.map((i) => i.id));
    mockState.queue = mockState.queue.filter((i) => !gone.has(i.id));
    mockState.teeShots = mockState.teeShots.filter((i) => !gone.has(i.id));
    return true;
  }),
}));

const { deleteConflict } = require('../../data/db') as { deleteConflict: jest.Mock };
const { drainQueue, discardUnsent } = require('../../data/syncWorker') as { drainQueue: jest.Mock; discardUnsent: jest.Mock };
/** Id-ene i det siste kallet på `discardUnsent`. */
const discarded = () => (discardUnsent.mock.lastCall![0] as { id: string }[]).map((i) => i.id);

function item(
  id: string,
  gameId: string,
  hole: number,
  abandoned: boolean,
  // En permanent feil som IKKE er et låst kort: den har webbens vanlige tekst og
  // bekreftelse. Et låst avslag (#2211) får sin egen gren, se testen under.
  abandonedError = 'permission denied for table scores',
): SyncQueueItem {
  return {
    id,
    scoreId: `${gameId}:${ME}:${hole}`,
    attemptCount: abandoned ? 5 : 1,
    lastError: abandoned ? abandonedError : 'Network request failed',
    createdAt: '2026-09-21T10:00:00.000Z',
    abandonedAt: abandoned ? '2026-09-21T10:05:00.000Z' : null,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockState.queue = [];
  mockState.teeShots = [];
  mockState.conflicts = [];
  mockState.scores = [];
  mockState.online = true;
});

describe('SyncBanner', () => {
  it('slag serveren sier nei til for en medspiller: navn, hull og tall, og ingen knapp som fjerner dem', async () => {
    mockState.queue = [4, 5, 6].map((hole) => ({
      ...item(`ola${hole}`, GAME, hole, false),
      scoreId: `${GAME}:ola:${hole}`,
      lastError: hole === 6 ? 'Network request failed' : 'new row violates row-level security policy for table "scores"',
    }));
    mockState.scores = [
      [4, 5],
      [5, 4],
      [6, 6],
    ].map(([holeNumber, strokes]) => ({
      id: `${GAME}:ola:${holeNumber}`,
      gameId: GAME,
      userId: 'ola',
      holeNumber,
      strokes,
      putts: null,
      enteredBy: ME,
      clientUpdatedAt: '2026-09-21T10:00:00.000Z',
      serverUpdatedAt: null,
    }));
    await render(<SyncBanner gameId={GAME} viewerId={ME} people={PEOPLE} />);
    expect(
      await screen.findByText('Du kan ikke lenger føre for Ola. Ikke sendt: 5 på hull 4, 4 på hull 5 og 6 på hull 6.'),
    ).toBeTruthy();
    expect(screen.getByText('Gi tallene til den som fører for Ola nå.')).toBeTruthy();
    expect(screen.queryByTestId('quarantine-dismiss')).toBeNull();
    await fireEvent.press(screen.getByTestId('refused-retry'));
    expect(drainQueue).toHaveBeenCalledTimes(1);
    expect(discardUnsent).not.toHaveBeenCalled();
  });

  it('tegner ingenting når køen er tom og ingen konflikter finnes', async () => {
    await render(<SyncBanner gameId={GAME} viewerId={ME} people={PEOPLE} />);
    await waitFor(() => expect(require('../../data/db').listQueue).toHaveBeenCalled());
    expect(screen.queryByTestId('sync-banner')).toBeNull();
  });

  it('et utslagsvalg som venter, er ikke noe banneret sier fra om', async () => {
    await render(<SyncBanner gameId={GAME} viewerId={ME} people={PEOPLE} />);
    await waitFor(() => expect(require('../../data/db').listQueue).toHaveBeenCalled());
    expect(require('../../data/db').listPendingTeeStarters).not.toHaveBeenCalled();
    expect(screen.queryByTestId('sync-banner')).toBeNull();
  });

  it('navngir de strandede hullene, viser feilen og spør før varselet fjernes', async () => {
    mockState.queue = [
      item('q3', GAME, 3, true),
      item('q7', GAME, 7, true),
      item('q9', OTHER, 9, true),
      item('q5', GAME, 5, false),
    ];
    let confirm: (() => void) | undefined;
    const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
      confirm = buttons?.find((b) => b.style === 'destructive')?.onPress as () => void;
    });

    await render(<SyncBanner gameId={GAME} viewerId={ME} people={PEOPLE} />);

    await waitFor(() =>
      expect(screen.getByTestId('quarantine-holes')).toHaveTextContent(
        'Hull 3 og 7 ble ikke lagret.',
      ),
    );
    expect(screen.getByText('Ett slag fra en annen runde ble ikke lagret.')).toBeTruthy();
    expect(screen.getByText('permission denied for table scores')).toBeTruthy();
    expect(screen.queryByTestId('quarantine-locked-hint')).toBeNull();

    // «Prøv igjen» finnes fordi hull 5 fortsatt prøver.
    await fireEvent.press(screen.getByTestId('quarantine-retry'));
    expect(drainQueue).toHaveBeenCalled();

    // Første trykk spør bare — ingenting slettes før svaret.
    await fireEvent.press(screen.getByTestId('quarantine-dismiss'));
    expect(alert).toHaveBeenCalledWith(
      'Fjern varselet',
      'Vil du fjerne varselet? Da er tallene borte fra telefonen.',
      expect.any(Array),
    );
    expect(discardUnsent).not.toHaveBeenCalled();

    // Uten nett kan ikke hullet få basens tall: varselet står og sier det.
    mockState.online = false;
    confirm!();
    expect(await screen.findByTestId('quarantine-dismiss-failed')).toHaveTextContent('Får ikke kontakt med Tørny nå. Prøv igjen når du har nett.');
    expect(screen.getByTestId('quarantine-banner')).toBeTruthy();
    // Svaret gjelder forsøket: et nytt slag i varselet står uten det.
    const before = mockState.queue;
    mockState.queue = [...before, { ...before[0]!, id: 'q11', scoreId: `${GAME}:${ME}:11` }];
    await waitFor(() => expect(screen.queryByTestId('quarantine-dismiss-failed')).toBeNull(), { timeout: 4000 });
    mockState.queue = before;

    mockState.online = true;
    confirm!();
    await waitFor(() => expect(screen.queryByTestId('quarantine-banner')).toBeNull());
    // Bare karantene-radene: hull 5 prøver fortsatt.
    expect(discarded()).toEqual(['q3', 'q7', 'q9']);

    // #2211: bare låste avslag → varselet sier hvorfor, og fjernes uten å
    // spørre (et slikt slag kan aldri sendes). Samme skjerm: neste lesing av
    // køen tar med seg det nye avslaget.
    alert.mockClear();
    mockState.queue = [item('q4', GAME, 4, true, REFUSED_WRITE_ERROR)];
    await waitFor(() => expect(screen.getByTestId('quarantine-locked-hint')).toBeTruthy(), {
      timeout: 3000,
    });
    await fireEvent.press(screen.getByTestId('quarantine-dismiss'));
    await waitFor(() => expect(screen.queryByTestId('quarantine-banner')).toBeNull());
    expect(alert).not.toHaveBeenCalled();
    expect(discarded()).toEqual(['q4']);
    alert.mockRestore();
  });

  // #2580: et utslag som ble avvist (laget har levert), står i utslagskøen. Det
  // navngis som hullet sitt, leses som låst, og fjernes fra sin egen tabell.
  it('viser et avvist utslag som låst og fjerner det fra utslagskøen', async () => {
    mockState.teeShots = [
      {
        id: `${GAME}:1:7`,
        teeShotId: `${GAME}:1:7`,
        attemptCount: 1,
        lastError: REFUSED_TEE_SHOT_ERROR,
        createdAt: '2026-10-15T10:00:00.000Z',
        abandonedAt: '2026-10-15T10:00:05.000Z',
      },
    ];
    const alert = jest.spyOn(Alert, 'alert');

    await render(<SyncBanner gameId={GAME} viewerId={ME} people={PEOPLE} />);

    await waitFor(() => expect(screen.getByTestId('quarantine-holes')).toHaveTextContent('Hull 7 ble ikke lagret.'));
    expect(screen.getByTestId('quarantine-locked-hint')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('quarantine-dismiss'));
    await waitFor(() => expect(screen.queryByTestId('quarantine-banner')).toBeNull());
    expect(alert).not.toHaveBeenCalled();
    expect(discarded()).toEqual([`${GAME}:1:7`]);
    alert.mockRestore();
  });

  it('viser konfliktvarselet og lar spilleren avvise det', async () => {
    mockState.conflicts = [
      {
        id: 'k1',
        gameId: GAME,
        userId: ME,
        holeNumber: 4,
        localStrokes: 5,
        serverStrokes: 4,
        resolvedAt: '2026-09-21T10:00:00.000Z',
        forOwnScore: true,
      },
    ];

    await render(<SyncBanner gameId={GAME} viewerId={ME} people={PEOPLE} />);

    await waitFor(() =>
      expect(
        screen.getByText('Hull 4: du førte 5. Nå står det 4.'),
      ).toBeTruthy(),
    );
    await fireEvent.press(screen.getByTestId('conflict-dismiss'));
    await waitFor(() => expect(screen.queryByTestId('sync-banner')).toBeNull());
    expect(deleteConflict).toHaveBeenCalledWith({ txn: true }, 'k1');
  });

  const notice = (holeNumber: number, over: Partial<ConflictRecord>): ConflictRecord => ({
    id: `k${holeNumber}`, gameId: GAME, userId: 'ola', holeNumber, localStrokes: 6, serverStrokes: 4,
    resolvedAt: '2026-12-26T10:00:00.000Z', forOwnScore: false, locked: 'closed', ...over,
  });

  /** Spørsmålet ved «Fjern varselet», og svaret ja. */
  const answerDismiss = () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    return {
      confirm: () => (alert.mock.calls[0]![2]!.find((b) => b.style === 'destructive')!.onPress as () => void)(),
      restore: () => alert.mockRestore(),
    };
  };

  it('kortet var låst: en liste per kort med begge tallene, og «Fjern varselet» spør først', async () => {
    mockState.conflicts = [
      notice(14, { localStrokes: 5, serverStrokes: null }),
      notice(5, {}),
      notice(7, { userId: ME, forOwnScore: true, localStrokes: null, serverStrokes: 5 }),
    ];
    const answer = answerDismiss();
    await render(<SyncBanner gameId={GAME} viewerId={ME} people={PEOPLE} />);

    expect(await screen.findByText('Kom ikke med på kortet til Ola')).toBeTruthy();
    expect(screen.getByText('Hull 5: du førte 6. Kortet har 4.')).toBeTruthy();
    expect(screen.getByText('Hull 14: du førte 5. Kortet er tomt der.')).toBeTruthy();
    expect(screen.getByText('Kom ikke med på kortet ditt')).toBeTruthy();
    expect(screen.getByText('Hull 7: du tømte hullet. Kortet har 5.')).toBeTruthy();
    expect(screen.getAllByText(/^Kortet er levert eller runden er over/)).toHaveLength(1);

    await fireEvent.press(screen.getByTestId('lost-dismiss'));
    expect(deleteConflict).not.toHaveBeenCalled();
    answer.confirm();
    await waitFor(() => expect(screen.queryByTestId('sync-banner')).toBeNull());
    expect(deleteConflict.mock.calls.map((call) => call[1])).toEqual(['k5', 'k7', 'k14']);
    answer.restore();
  });

  it('et nytt tap på hullet mens spørsmålet står, blir ikke fjernet', async () => {
    mockState.conflicts = [notice(5, {}), notice(7, {})];
    const answer = answerDismiss();
    await render(<SyncBanner gameId={GAME} viewerId={ME} people={PEOPLE} />);
    await fireEvent.press(await screen.findByTestId('lost-dismiss'));
    mockState.conflicts = [notice(5, { localStrokes: 7, serverStrokes: 3, resolvedAt: '2026-12-26T10:01:00.000Z' }), notice(7, {})];
    answer.confirm();
    expect(await screen.findByText('Hull 5: du førte 7. Kortet har 3.')).toBeTruthy();
    await waitFor(() => expect(deleteConflict.mock.calls.map((call) => call[1])).toEqual(['k7']));
    answer.restore();
  });

  it('et låst kort i en annen runde: bare antallet', async () => {
    mockState.conflicts = [notice(5, { gameId: OTHER })];
    await render(<SyncBanner gameId={GAME} viewerId={ME} people={PEOPLE} />);
    expect(await screen.findByText('Ett slag fra en annen runde ble ikke lagret.')).toBeTruthy();
    expect(screen.queryByText(/hull 5/i)).toBeNull();
  });

  it('laget har levert: hullene med begge tallene i én melding, og «Fjern varselet» spør først (#3174)', async () => {
    const team = { userId: ME, forOwnScore: true, locked: undefined, teamDelivered: true };
    mockState.conflicts = [notice(10, { ...team, serverStrokes: null }), notice(7, team)];
    const answer = answerDismiss();
    await render(<SyncBanner gameId={GAME} viewerId={ME} people={PEOPLE} />);

    expect(await screen.findByText('Hull 7: du førte 6. Kortet har 4.')).toBeTruthy();
    expect(screen.getByText('Hull 10: du førte 6. Kortet er tomt der.')).toBeTruthy();
    expect(screen.getByText('Laget har levert, så endringen kom ikke med. Har du et eget kort som ikke er levert, må du fortsatt levere det.')).toBeTruthy();
    expect(screen.queryByText(/^Kom ikke med på kortet/)).toBeNull();

    await fireEvent.press(screen.getByTestId('lost-dismiss'));
    expect(deleteConflict).not.toHaveBeenCalled();
    answer.confirm();
    await waitFor(() => expect(deleteConflict.mock.calls.map((call) => call[1])).toEqual(['k7', 'k10']));
    answer.restore();
  });

  it.each([true, false])('et slag fra en annen runde som kom etter at laget leverte, varsles også her (#3174), egen rad: %s', async (forOwnScore) => {
    const late: ConflictRecord = {
      id: 'k7', gameId: OTHER, userId: ME, holeNumber: 7, localStrokes: 5, serverStrokes: 4,
      resolvedAt: '2026-12-26T10:00:00.000Z', forOwnScore, teamDelivered: true,
    };
    mockState.conflicts = [late];

    await render(<SyncBanner gameId={GAME} viewerId={ME} people={PEOPLE} />);

    expect(await screen.findByText('Ett slag fra en annen runde ble ikke lagret.')).toBeTruthy();
    expect(screen.getByText('Laget har levert, så endringen kom ikke med. Har du et eget kort som ikke er levert, må du fortsatt levere det.')).toBeTruthy();
    const answer = answerDismiss();
    await fireEvent.press(screen.getByTestId('lost-dismiss'));
    answer.confirm();
    await waitFor(() => expect(deleteConflict.mock.calls.map((call) => call[1])).toEqual(['k7']));
    answer.restore();
  });
});
