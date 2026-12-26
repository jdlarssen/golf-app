// native/app/src/components/sync/SyncBanner.test.tsx
// Native #1980: den ene render-testen (Type C) for appens SyncBanner.
//
// Copyen er låst mot webben i `lib/syncBannerCopy.test.ts`, og grupperingen per
// hull er webbens egen `summarizeQuarantine`. Det som blir igjen her er
// koblingen: at karantene-radene fra basen blir til et varsel med hullnumrene,
// at «Fjern varselet» spør FØR noe slettes, og at bare de strandede radene
// slettes. Komponenten har ingen staging-gate — det er hele poenget.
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
} = {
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
  deleteTeeShotQueueItem: jest.fn(async (_db: unknown, id: string) => {
    mockState.teeShots = mockState.teeShots.filter((i) => i.id !== id);
  }),
  listConflictsForGame: jest.fn(async () => mockState.conflicts),
  deleteQueueItem: jest.fn(async (_db: unknown, id: string) => {
    mockState.queue = mockState.queue.filter((i) => i.id !== id);
  }),
  // p18: et usendt slag slettes ikke når varselet fjernes, det merkes.
  markQueueDismissed: jest.fn(async (_db: unknown, id: string, dismissedAt: string) => {
    mockState.queue = mockState.queue.map((i) => (i.id === id ? { ...i, dismissedAt } : i));
  }),
  markTeeShotQueueDismissed: jest.fn(async (_db: unknown, id: string, dismissedAt: string) => {
    mockState.teeShots = mockState.teeShots.map((i) => (i.id === id ? { ...i, dismissedAt } : i));
  }),
  deleteConflict: jest.fn(async (_db: unknown, id: string) => {
    mockState.conflicts = mockState.conflicts.filter((c) => c.id !== id);
  }),
}));
jest.mock('../../data/syncWorker', () => ({ drainQueue: jest.fn(async () => undefined) }));

const { deleteQueueItem, deleteConflict, deleteTeeShotQueueItem, markQueueDismissed } = require('../../data/db') as {
  markQueueDismissed: jest.Mock;
  deleteQueueItem: jest.Mock;
  deleteConflict: jest.Mock;
  deleteTeeShotQueueItem: jest.Mock;
};
const { drainQueue } = require('../../data/syncWorker') as { drainQueue: jest.Mock };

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
    expect(deleteQueueItem).not.toHaveBeenCalled();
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
      'Vil du fjerne varselet? Slagene er ikke sendt til arrangøren. Tallene blir bare stående på denne telefonen.',
      expect.any(Array),
    );
    expect(deleteQueueItem).not.toHaveBeenCalled();

    confirm!();
    await waitFor(() => expect(screen.queryByTestId('quarantine-banner')).toBeNull());
    // Revisjonen 20.11 (p18): slagene ble aldri sendt. De slettes ikke, de merkes
    // som avvist, så hullet fortsatt sier «ikke lagret». Bare karantene-radene —
    // hull 5 prøver fortsatt og blir liggende urørt.
    expect(deleteQueueItem).not.toHaveBeenCalled();
    expect(markQueueDismissed.mock.calls.map((c) => c[1]).sort()).toEqual(['q3', 'q7', 'q9']);
    // Gjennom `withTxn`: en skriving på den delte forbindelsen mens en drain står
    // i en transaksjon gir «database is locked» på enheten (#1954 A4).
    expect(markQueueDismissed.mock.calls.every((c) => (c[0] as { txn?: boolean }).txn)).toBe(true);
    expect(mockState.queue.map((i) => i.id).sort()).toEqual(['q3', 'q5', 'q7', 'q9']);
    expect(mockState.queue.find((i) => i.id === 'q5')?.dismissedAt).toBeUndefined();

    // #2211: bare låste avslag → varselet sier hvorfor, og fjernes uten å
    // spørre (et slikt slag kan aldri sendes). Samme skjerm: neste lesing av
    // køen tar med seg det nye avslaget.
    alert.mockClear();
    deleteQueueItem.mockClear();
    mockState.queue = [item('q4', GAME, 4, true, REFUSED_WRITE_ERROR)];
    await waitFor(() => expect(screen.getByTestId('quarantine-locked-hint')).toBeTruthy(), {
      timeout: 3000,
    });
    await fireEvent.press(screen.getByTestId('quarantine-dismiss'));
    await waitFor(() => expect(screen.queryByTestId('quarantine-banner')).toBeNull());
    expect(alert).not.toHaveBeenCalled();
    expect(deleteQueueItem.mock.calls.map((c) => c[1])).toEqual(['q4']);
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
    expect(deleteTeeShotQueueItem.mock.calls.map((c) => c[1])).toEqual([`${GAME}:1:7`]);
    expect(deleteTeeShotQueueItem).toHaveBeenCalledWith({ txn: true }, `${GAME}:1:7`);
    expect(deleteQueueItem).not.toHaveBeenCalled();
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
        screen.getByText('Hull 4 ble endret av en medspiller. Det nyeste tallet gjelder nå.'),
      ).toBeTruthy(),
    );
    await fireEvent.press(screen.getByTestId('conflict-dismiss'));
    expect(deleteConflict).toHaveBeenCalledWith({ txn: true }, 'k1');
    await waitFor(() => expect(screen.queryByTestId('sync-banner')).toBeNull());
  });

  it('flere hull med samme grunn er én melding, og OK fjerner alle (#3174)', async () => {
    const late = (holeNumber: number): ConflictRecord => ({
      id: `k${holeNumber}`, gameId: GAME, userId: ME, holeNumber, localStrokes: 5, serverStrokes: null,
      resolvedAt: '2026-12-25T10:00:00.000Z', forOwnScore: true, teamDelivered: true,
    });
    mockState.conflicts = [late(10), late(7)];

    await render(<SyncBanner gameId={GAME} viewerId={ME} people={PEOPLE} />);

    await waitFor(() => expect(screen.getByText(/^Hull 7 og 10: Laget har levert/)).toBeTruthy());
    await fireEvent.press(screen.getByTestId('conflict-dismiss'));
    expect(deleteConflict.mock.calls.map((call) => call[1])).toEqual(['k10', 'k7']);
  });

  it.each([true, false])('et slag fra en annen runde som kom etter at laget leverte, varsles også her (#3174), egen rad: %s', async (forOwnScore) => {
    const late: ConflictRecord = {
      id: 'k7', gameId: OTHER, userId: ME, holeNumber: 7, localStrokes: 5, serverStrokes: 4,
      resolvedAt: '2026-12-26T10:00:00.000Z', forOwnScore, teamDelivered: true,
    };
    mockState.conflicts = [late];

    await render(<SyncBanner gameId={GAME} viewerId={ME} people={PEOPLE} />);

    await waitFor(() =>
      expect(
        screen.getByText(
          'Ett slag fra en annen runde ble ikke lagret. Laget har levert, så endringen kom ikke med. Har du et eget kort som ikke er levert, må du fortsatt levere det.',
        ),
      ).toBeTruthy(),
    );
    await fireEvent.press(screen.getByTestId('conflict-dismiss'));
    expect(deleteConflict.mock.calls.map((call) => call[1])).toEqual(['k7']);
  });
});
