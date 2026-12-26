import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// IMPORTANT: mocks must be declared before importing the component under test.
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: vi.fn() }));
vi.mock('@/lib/sync/db', () => ({
  localDb: {
    syncQueue: {
      bulkDelete: vi.fn().mockResolvedValue(undefined),
      update: vi.fn().mockResolvedValue(1),
      // p18: the dismiss re-reads each item inside a transaction.
      get: vi.fn(),
    },
    teeShotQueue: { bulkDelete: vi.fn(), update: vi.fn(), get: vi.fn() },
    transaction: vi.fn(async (...args: unknown[]) => (args.at(-1) as () => Promise<unknown>)()),
    conflicts: { bulkDelete: vi.fn().mockResolvedValue(undefined) },
  },
}));
// The reader's own id: a refusal is only «you can no longer score» on another player's card.
// `undefined`: no network, and the access token has run out.
const viewer = vi.hoisted(() => ({ id: 'me' as string | null | undefined }));
vi.mock('@/lib/sync/currentUser', () => ({
  signedInUserId: vi.fn(async () => viewer.id),
}));
vi.mock('@/lib/sync/syncWorker', () => ({
  drainQueue: vi
    .fn()
    .mockResolvedValue({ pushed: 0, rejected: 0, errored: 0, abandoned: 0 }),
}));

import { useLiveQuery } from 'dexie-react-hooks';
import {
  localDb,
  type SyncQueueItem,
  type ConflictRecord,
  type LocalScore,
} from '@/lib/sync/db';
import { REFUSED_WRITE_ERROR } from '@/lib/sync/classifyError';
import { signedInUserId } from '@/lib/sync/currentUser';
import { SyncBanner } from './SyncBanner';

/**
 * Type C render-test (én per komponent): karantene-varianten (#1369) —
 * hull-navngiving + lenker, fremmed-runde-linje, mobil-lesbar feildetalj og
 * dismiss-med-confirm. Grupperings-/parse-logikken testes i
 * `lib/sync/quarantineSummary.test.ts` (Type A) og re-asserteres ikke her.
 */

function qItem(
  overrides: Partial<SyncQueueItem> & { scoreId: string },
): SyncQueueItem {
  return {
    id: overrides.scoreId,
    attemptCount: 6,
    lastError: null,
    createdAt: '2026-08-13T10:00:00.000Z',
    abandonedAt: '2026-08-13T10:05:00.000Z',
    ...overrides,
  };
}

// SyncBanner calls useLiveQuery twice per render, queue first, conflicts
// second — a call-counter modulo keeps the pair stable across re-renders.
// The strokes behind refused items are read with the item ids as deps.
function mockDexieData(
  queue: SyncQueueItem[],
  conflicts: ConflictRecord[] = [],
  scores: LocalScore[] = [],
) {
  let call = 0;
  vi.mocked(useLiveQuery).mockImplementation((_query, deps) =>
    deps && deps.length > 0 ? scores : call++ % 2 === 0 ? queue : conflicts,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  viewer.id = 'me';
});

const RLS = 'new row violates row-level security policy for table "scores"';
const PEOPLE = [
  { userId: 'me', name: 'Per', locked: false },
  { userId: 'ola', name: 'Ola', locked: false },
  { userId: 'kari', name: 'Kari', locked: true },
];
function refused(userId: string, hole: number, over: Partial<SyncQueueItem> = {}) {
  return qItem({ scoreId: `g1:${userId}:${hole}`, attemptCount: 2, lastError: RLS, abandonedAt: null, ...over });
}
function stroke(userId: string, hole: number, strokes: number | null, putts: number | null = null): LocalScore {
  return {
    id: `g1:${userId}:${hole}`, gameId: 'g1', userId, holeNumber: hole, strokes, putts,
    enteredBy: 'me', clientUpdatedAt: '2026-12-26T10:00:00.000Z', serverUpdatedAt: null,
  };
}

describe('SyncBanner: strokes the server refuses for another player', () => {
  it('names the player, the holes and the numbers, and does not say «Du mangler tilgang»', async () => {
    mockDexieData(
      [refused('ola', 4), refused('ola', 5), refused('ola', 6, { lastError: null, attemptCount: 0 }), refused('ola', 7)],
      [],
      [stroke('ola', 4, 5), stroke('ola', 5, 4), stroke('ola', 6, 6), stroke('ola', 7, null)],
    );
    render(<SyncBanner gameId="g1" people={PEOPLE} />);

    expect(
      await screen.findByText('Du kan ikke lenger føre for Ola. Ikke sendt: 5 på hull 4, 4 på hull 5, 6 på hull 6 og tomt på hull 7.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Gi tallene til den som fører for Ola nå.')).toBeInTheDocument();
    expect(screen.queryByText(/Du mangler tilgang/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Prøv igjen' })).toBeInTheDocument();
    // Nothing to dismiss: the numbers are the only copy.
    expect(screen.queryByRole('button', { name: 'Fjern varselet' })).toBeNull();
    expect(localDb.syncQueue.bulkDelete).not.toHaveBeenCalled();
  });

  it('stands beside «ikke lagret» for another hole, and the rest of the queue keeps its own line', async () => {
    mockDexieData(
      [refused('ola', 4), qItem({ scoreId: 'g1:me:9', lastError: 'permission denied' }), refused('me', 3, { lastError: 'Load failed' })],
      [],
      [stroke('ola', 4, 5)],
    );
    render(<SyncBanner gameId="g1" people={PEOPLE} />);
    expect(await screen.findByTestId('refused-strokes')).toHaveTextContent('Ikke sendt: 5 på hull 4.');
    expect(screen.getByText('Hull 9 ble ikke lagret.')).toBeInTheDocument();
  });

  it('my own card, a delivered card and a signed-out phone keep the ordinary line', async () => {
    mockDexieData([refused('me', 3), refused('kari', 4)], [], [stroke('me', 3, 4), stroke('kari', 4, 4)]);
    const { unmount } = render(<SyncBanner gameId="g1" people={PEOPLE} />);
    expect(await screen.findByText('Du mangler tilgang. 2 slag venter.')).toBeInTheDocument();
    expect(screen.queryByTestId('refused-strokes')).toBeNull();
    unmount();

    viewer.id = null;
    mockDexieData([refused('ola', 4)], [], [stroke('ola', 4, 5)]);
    render(<SyncBanner gameId="g1" people={PEOPLE} />);
    expect(await screen.findByText('Du mangler tilgang. 1 slag venter.')).toBeInTheDocument();
  });

  it('a session lost while the page is open: the ordinary line, not «Du kan ikke lenger føre»', async () => {
    const strokes = [stroke('ola', 4, 5)];
    mockDexieData([refused('ola', 4)], [], strokes);
    const { rerender } = render(<SyncBanner gameId="g1" people={PEOPLE} />);
    await screen.findByTestId('refused-strokes');

    viewer.id = null;
    mockDexieData([refused('ola', 4, { attemptCount: 2 })], [], strokes);
    rerender(<SyncBanner gameId="g1" people={PEOPLE} />);
    expect(await screen.findByText('Du mangler tilgang. 1 slag venter.')).toBeInTheDocument();
    expect(screen.queryByTestId('refused-strokes')).toBeNull();
  });

  it('no network and an expired token: still signed in, so the notice with the numbers stands', async () => {
    const strokes = [stroke('ola', 4, 5)];
    mockDexieData([refused('ola', 4)], [], strokes);
    const { rerender } = render(<SyncBanner gameId="g1" people={PEOPLE} />);
    await screen.findByTestId('refused-strokes');

    viewer.id = undefined;
    vi.mocked(signedInUserId).mockClear();
    mockDexieData([refused('ola', 4, { attemptCount: 3 })], [], strokes);
    rerender(<SyncBanner gameId="g1" people={PEOPLE} />);
    await waitFor(() => expect(signedInUserId).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.getByTestId('refused-strokes')).toHaveTextContent('Ikke sendt: 5 på hull 4.');
    expect(screen.queryByText(/Du mangler tilgang/)).toBeNull();
  });

  it('opened without network and with an expired token: the round knows who the viewer is', async () => {
    viewer.id = undefined;
    mockDexieData([refused('ola', 4)], [], [stroke('ola', 4, 5)]);
    render(<SyncBanner gameId="g1" viewerId="me" people={PEOPLE} />);
    expect(await screen.findByTestId('refused-strokes')).toHaveTextContent('Ikke sendt: 5 på hull 4.');
  });

  it('outside a round it says how many and links to the round, where the numbers are', async () => {
    mockDexieData([refused('ola', 4), refused('ola', 5)], [], []);
    render(<SyncBanner />);
    expect(await screen.findByTestId('refused-strokes')).toHaveTextContent(
      '2 slag er ikke sendt, for du kan ikke lenger føre for spilleren.',
    );
    expect(screen.getByRole('link', { name: 'Åpne runden' })).toHaveAttribute('href', '/games/g1');
  });
});

describe('SyncBanner — karantene-varianten', () => {
  it('navngir hullene og lenker til dem (locale-bevart via @/i18n/navigation)', () => {
    mockDexieData([
      qItem({ scoreId: 'g1:u1:7', lastError: 'row-level security' }),
      qItem({ scoreId: 'g1:u1:3', lastError: 'row-level security' }),
    ]);
    render(<SyncBanner gameId="g1" />);

    expect(screen.getByText('Hull 3 og 7 ble ikke lagret.')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Åpne hull 3' });
    expect(link).toHaveAttribute('href', '/games/g1/holes/3');
    expect(screen.getByRole('link', { name: 'Åpne hull 7' })).toHaveAttribute(
      'href',
      '/games/g1/holes/7',
    );
  });

  it('fremmed rundes karantene får egen linje med lenke til runden', () => {
    mockDexieData([qItem({ scoreId: 'g2:u1:5' })]);
    render(<SyncBanner gameId="g1" />);

    expect(
      screen.getByText(/Ett slag fra en annen runde ble ikke lagret\./),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Åpne runden' })).toHaveAttribute(
      'href',
      '/games/g2',
    );
  });

  it('lastError er i DOM uten hover (Disclosure), og title-attributtet er borte', () => {
    mockDexieData([qItem({ scoreId: 'g1:u1:7', lastError: 'permission denied' })]);
    const { container } = render(<SyncBanner gameId="g1" />);

    // Native <details> keeps children in the DOM also when collapsed.
    expect(screen.getByText('permission denied')).toBeInTheDocument();
    expect(screen.getByText('Tekniske detaljer')).toBeInTheDocument();
    expect(container.querySelector('[title]')).toBeNull();
  });

  // Audit 20.11 (p18): dismissing used to DELETE the item, and with it the
  // only record that the stroke never reached the server — the hole then read
  // «saved». An unsent stroke is now only marked dismissed: the notice goes,
  // the hole keeps «not saved».
  it('dismiss med bekreftelse merker usendte slag som avvist, uten å slette dem', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockDexieData([
      qItem({ scoreId: 'g1:u1:7' }),
      qItem({ scoreId: 'g1:u1:9', abandonedAt: null, attemptCount: 1 }),
    ]);
    vi.mocked(localDb.syncQueue.get).mockResolvedValue(qItem({ scoreId: 'g1:u1:7' }));
    const { rerender } = render(<SyncBanner gameId="g1" />);

    fireEvent.click(screen.getByRole('button', { name: 'Fjern varselet' }));
    await waitFor(() =>
      expect(localDb.syncQueue.update).toHaveBeenCalledWith('g1:u1:7', {
        dismissedAt: expect.any(String),
      }),
    );
    expect(localDb.syncQueue.update).toHaveBeenCalledTimes(1);
    expect(localDb.syncQueue.bulkDelete).not.toHaveBeenCalled();
    expect(screen.queryByTestId('quarantine-locked-hint')).toBeNull();

    // #2211: only locked-card refusals → the banner says why, and the dismiss
    // skips the confirm (such a stroke can never be sent anyway).
    vi.mocked(window.confirm).mockClear();
    mockDexieData([
      qItem({ scoreId: 'g1:u1:8', lastError: REFUSED_WRITE_ERROR }),
    ]);
    rerender(<SyncBanner gameId="g1" />);

    expect(screen.getByTestId('quarantine-locked-hint')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fjern varselet' }));
    await waitFor(() =>
      expect(localDb.syncQueue.bulkDelete).toHaveBeenCalledWith(['g1:u1:8']),
    );
    expect(window.confirm).not.toHaveBeenCalled();
  });

  // Opus review of p18: the stamp used to land on whatever item had the id.
  // A hole re-entered between render and confirm is an active item again; it
  // must not be stamped, or its next quarantine would stay hidden.
  it('dismiss stempler ikke et slag som er tastet på nytt før bekreftelsen', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockDexieData([qItem({ scoreId: 'g1:u1:7' })]);
    vi.mocked(localDb.syncQueue.get).mockResolvedValue(
      qItem({ scoreId: 'g1:u1:7', abandonedAt: null, attemptCount: 0 }),
    );
    render(<SyncBanner gameId="g1" />);

    fireEvent.click(screen.getByRole('button', { name: 'Fjern varselet' }));
    await waitFor(() => expect(localDb.syncQueue.get).toHaveBeenCalledWith('g1:u1:7'));
    expect(localDb.syncQueue.update).not.toHaveBeenCalled();
  });

  it('et avvist varsel vises ikke igjen', () => {
    mockDexieData([
      qItem({ scoreId: 'g1:u1:7', dismissedAt: '2026-11-20T10:06:00.000Z' }),
    ]);
    render(<SyncBanner gameId="g1" />);

    expect(screen.queryByTestId('quarantine-banner')).toBeNull();
  });

  it('avbrutt bekreftelse sletter ingenting', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    mockDexieData([qItem({ scoreId: 'g1:u1:7' })]);
    render(<SyncBanner gameId="g1" />);

    fireEvent.click(screen.getByRole('button', { name: 'Fjern varselet' }));
    expect(localDb.syncQueue.bulkDelete).not.toHaveBeenCalled();
    expect(localDb.syncQueue.update).not.toHaveBeenCalled();
  });

  it('kun aktive elementer → kompakt variant uten dismiss, med retry', () => {
    mockDexieData([
      qItem({
        scoreId: 'g1:u1:4',
        abandonedAt: null,
        attemptCount: 2,
        lastError: 'TypeError: Failed to fetch',
      }),
    ]);
    render(<SyncBanner gameId="g1" />);

    expect(screen.queryByRole('button', { name: 'Fjern varselet' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Prøv igjen' }),
    ).toBeInTheDocument();
  });

  it('auth-feil i aktiv kø → «Logg inn»-lenke med next-param (#1371)', () => {
    mockDexieData([
      qItem({
        scoreId: 'g1:u1:4',
        abandonedAt: null,
        attemptCount: 2,
        lastError: 'invalid JWT: token has expired (401)',
      }),
    ]);
    render(<SyncBanner gameId="g1" />);

    // Global usePathname-mock gir '/', så unit-testen ser kun next=%2F —
    // locale-prefikset verifiseres i staging-klikket (kontraktens NB).
    expect(screen.getByRole('link', { name: 'Logg inn' })).toHaveAttribute(
      'href',
      '/login?next=%2F',
    );
  });

  it('aktivt slag fra en annen runde gir ingen status her (#1370)', () => {
    // Still-retrying items belong to the round they were entered in — dette
    // banneret snakker for runden på skjermen. Selve filter-reglene testes i
    // lib/sync/queueScope.test.ts og re-asserteres ikke her.
    mockDexieData([
      qItem({
        scoreId: 'g2:u1:4',
        abandonedAt: null,
        attemptCount: 2,
        lastError: 'TypeError: Failed to fetch',
      }),
    ]);
    const { container } = render(<SyncBanner gameId="g1" />);

    expect(container).toBeEmptyDOMElement();
  });

  it('malformet scoreId degraderer til generisk melding uten crash', () => {
    mockDexieData([qItem({ scoreId: 'not-a-score-key' })]);
    render(<SyncBanner gameId="g1" />);

    expect(
      screen.getByText('Kunne ikke lagre 1 slag. Kontakt arrangøren.'),
    ).toBeInTheDocument();
  });
});

/**
 * Type C: én render-assertion for medspiller-varianten (#1368). Selve gaten som
 * setter `forOwnScore` testes i `lib/sync/syncWorker.test.ts` (Type A).
 */
describe('SyncBanner — konflikt-varsel', () => {
  it('score du førte for en medspiller får sin egen tekst (#1368)', () => {
    const conflict: ConflictRecord = {
      id: 'g1:mate:7',
      gameId: 'g1',
      userId: 'mate',
      holeNumber: 7,
      localStrokes: 5,
      serverStrokes: 7,
      resolvedAt: '2026-08-14T10:00:00.000Z',
      forOwnScore: false,
    };
    mockDexieData([], [conflict]);
    render(<SyncBanner gameId="g1" />);

    expect(
      screen.getByText(
        'Hull 7: tallet du førte for en medspiller ble endret. Det nyeste gjelder nå.',
      ),
    ).toBeInTheDocument();
  });

  it('flere hull med samme grunn er én melding, og OK fjerner alle (#3174)', () => {
    const late = (holeNumber: number, userId = 'u1'): ConflictRecord => ({
      id: `g1:${userId}:${holeNumber}`, gameId: 'g1', userId, holeNumber, localStrokes: 5, serverStrokes: null,
      resolvedAt: '2026-12-25T10:00:00.000Z', forOwnScore: true, teamDelivered: true,
    });
    mockDexieData([], [late(10), late(7), late(7, 'mate'), { ...late(3), teamDelivered: undefined }]);
    render(<SyncBanner gameId="g1" />);

    expect(screen.getAllByTestId('conflict-notice')).toHaveLength(2);
    expect(screen.getByText(/^Hull 7 og 10: Laget har levert, så endringen kom ikke med\./)).toBeInTheDocument();
    expect(screen.getByText(/^Hull 3 ble endret av en medspiller\./)).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'OK' })[0]!);
    expect(localDb.conflicts.bulkDelete).toHaveBeenCalledWith(['g1:u1:10', 'g1:u1:7', 'g1:mate:7']);
  });

  it.each([
    ['fra en annen runde', 'g2', 'Ett slag fra en annen runde ble ikke lagret.', true],
    ['fra en annen runde, ført på makkerens rad', 'g2', 'Ett slag fra en annen runde ble ikke lagret.', false],
    ['uten runde på skjermen', undefined, 'Ett slag ble ikke lagret.', true],
    ['uten runde på skjermen, ført på makkerens rad', undefined, 'Ett slag ble ikke lagret.', false],
  ])('et slag som kom etter at laget leverte, varsles også %s (#3174)', (_name, gameId, text, forOwnScore) => {
    const late: ConflictRecord = {
      id: 'g1:u1:7', gameId: 'g1', userId: 'u1', holeNumber: 7, localStrokes: 5, serverStrokes: 4,
      resolvedAt: '2026-12-26T10:00:00.000Z', forOwnScore, teamDelivered: true,
    };
    mockDexieData([], [late, { ...late, id: 'g1:u1:8', holeNumber: 8, teamDelivered: undefined }]);
    render(<SyncBanner gameId={gameId} />);

    expect(screen.getAllByTestId('conflict-notice')).toHaveLength(1);
    expect(screen.getByText(text, { exact: false })).toBeInTheDocument();
    // Den samme grunnen og påminnelsen som inne i runden: OK fjerner varselet der også.
    expect(screen.getByText('Laget har levert, så endringen kom ikke med. Har du et eget kort som ikke er levert, må du fortsatt levere det.')).toBeInTheDocument();
    expect(screen.queryByTestId('quarantine-locked-hint')).toBeNull();
    expect(screen.getByTestId('quarantine-open-game')).toHaveAttribute('href', '/games/g1');
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(localDb.conflicts.bulkDelete).toHaveBeenCalledWith(['g1:u1:7']);
  });
});
