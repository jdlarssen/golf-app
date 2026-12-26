import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// IMPORTANT: mocks must be declared before importing the component under test.
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: vi.fn() }));
vi.mock('@/lib/sync/db', () => ({
  localDb: {
    transaction: vi.fn((_mode: string, _table: unknown, run: () => Promise<unknown>) => run()),
    conflicts: {
      bulkGet: vi.fn(async (ids: string[]) => ids.map((id) => stored.conflicts.find((c) => c.id === id))),
      bulkDelete: vi.fn().mockResolvedValue(undefined),
    },
  },
}));
// The notices as they are when the player answers.
const stored = vi.hoisted(() => ({ conflicts: [] as ConflictRecord[] }));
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
  discardUnsent: vi.fn(async () => true),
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
import { discardUnsent } from '@/lib/sync/syncWorker';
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
  stored.conflicts = conflicts;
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

const notice = (holeNumber: number, over: Partial<ConflictRecord> = {}): ConflictRecord => ({
  id: `g1:ola:${holeNumber}`, gameId: 'g1', userId: 'ola', holeNumber, localStrokes: 6, serverStrokes: 4,
  resolvedAt: '2026-12-26T10:00:00.000Z', forOwnScore: false, ...over,
});

// The bar follows the page when it scrolls, so what it stands on must not show through.
describe('SyncBanner: the page never shows through a notice', () => {
  it.each<[string, SyncQueueItem[], ConflictRecord[]]>([
    ['refused strokes', [refused('ola', 4)], []],
    ['strokes in quarantine', [qItem({ scoreId: 'g1:me:7', lastError: 'permission denied' })], []],
    ['a stroke that failed', [refused('me', 3, { lastError: 'Load failed' })], []],
    ['strokes on their way', [refused('me', 3, { lastError: null, attemptCount: 0 })], []],
    ['a number somebody else replaced', [], [notice(4)]],
    ['a stroke the card did not take', [], [notice(4, { locked: 'closed' })]],
  ])('%s', async (_name, queue, conflicts) => {
    mockDexieData(queue, conflicts, [stroke('ola', 4, 5)]);
    render(<SyncBanner gameId="g1" people={PEOPLE} />);
    const boxes = [...(await screen.findByRole('status')).children];
    expect(boxes).toHaveLength(1);
    expect(boxes[0].className).toMatch(/\bbg-/);
    expect(boxes[0].className).not.toMatch(/\bbg-[\w-]+\/|transparent/);
  });
});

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
    expect(discardUnsent).not.toHaveBeenCalled();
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

  it('outside a round it says so once per round, with the way to the numbers', async () => {
    mockDexieData([refused('ola', 4), refused('ola', 5)], [], []);
    render(<SyncBanner />);
    expect(await screen.findByTestId('refused-strokes')).toHaveTextContent(
      'Noe du førte for andre, er ikke sendt.',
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

  it('«Fjern varselet» spør først, tar bare slagene i karantene, og sier fra når nettet mangler', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const lost = qItem({ scoreId: 'g1:u1:7' });
    mockDexieData([lost, qItem({ scoreId: 'g1:u1:9', abandonedAt: null, attemptCount: 1 })]);
    vi.mocked(discardUnsent).mockResolvedValueOnce(false);
    const { rerender } = render(<SyncBanner gameId="g1" />);

    fireEvent.click(screen.getByRole('button', { name: 'Fjern varselet' }));
    expect(confirm).toHaveBeenCalledWith('Vil du fjerne varselet? Da er tallene borte fra telefonen.');
    expect(await screen.findByTestId('quarantine-dismiss-failed')).toHaveTextContent('Prøv igjen når du har nett.');
    expect(discardUnsent).toHaveBeenCalledWith([lost]);

    fireEvent.click(screen.getByRole('button', { name: 'Fjern varselet' }));
    await waitFor(() => expect(screen.queryByTestId('quarantine-dismiss-failed')).toBeNull());

    // #2211: only locked-card refusals → the banner says why, and the dismiss
    // skips the confirm (such a stroke can never be sent anyway).
    confirm.mockClear();
    const locked = qItem({ scoreId: 'g1:u1:8', lastError: REFUSED_WRITE_ERROR });
    mockDexieData([locked]);
    rerender(<SyncBanner gameId="g1" />);
    expect(screen.getByTestId('quarantine-locked-hint')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fjern varselet' }));
    await waitFor(() => expect(discardUnsent).toHaveBeenLastCalledWith([locked]));
    expect(confirm).not.toHaveBeenCalled();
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
    expect(discardUnsent).not.toHaveBeenCalled();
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
  it('byttet ut av en annen telefon: hvem, hullet og begge tallene', async () => {
    const cleared = notice(7, { id: 'g1:me:7', userId: 'me', localStrokes: null, forOwnScore: true });
    mockDexieData([], [cleared, notice(5)]);
    render(<SyncBanner gameId="g1" people={PEOPLE} />);
    expect(screen.getByText('Ola, hull 5: du førte 6. Nå står det 4.')).toBeInTheDocument();
    expect(screen.getByText('Hull 7: du tømte hullet. Nå står det 4.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    await waitFor(() => expect(localDb.conflicts.bulkDelete).toHaveBeenCalledWith(['g1:ola:5', 'g1:me:7']));
  });

  it('kortet var låst: en liste per kort, og «Fjern varselet» spør først', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    mockDexieData([], [
      notice(14, { serverStrokes: null, localStrokes: 5, locked: 'closed' }),
      notice(5, { locked: 'closed' }),
      notice(3, { id: 'g1:me:3', userId: 'me', forOwnScore: true, locked: 'withdrawn' }),
    ]);
    render(<SyncBanner gameId="g1" people={PEOPLE} />);
    const box = screen.getByTestId('lost-strokes');
    expect(within(box).getByText('Kom ikke med på kortet til Ola')).toBeInTheDocument();
    expect(within(box).getByText('Kom ikke med på kortet ditt')).toBeInTheDocument();
    expect(within(box).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Hull 5: du førte 6. Kortet har 4.',
      'Hull 14: du førte 5. Kortet er tomt der.',
      'Hull 3: du førte 6. Kortet har 4.',
    ]);
    expect(within(box).getByText('Du er trukket fra runden, så endringen kom ikke med.')).toBeInTheDocument();
    expect(within(box).getAllByText(/^Kortet er levert eller runden er over/)).toHaveLength(1);

    fireEvent.click(screen.getByTestId('lost-dismiss'));
    expect(localDb.conflicts.bulkDelete).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByTestId('lost-dismiss'));
    await waitFor(() => expect(localDb.conflicts.bulkDelete).toHaveBeenCalledWith(['g1:me:3', 'g1:ola:5', 'g1:ola:14']));
  });

  it('et nytt tap på hullet mens spørsmålet står, blir ikke fjernet', async () => {
    mockDexieData([], [notice(5, { locked: 'closed' }), notice(7, { locked: 'closed' })]);
    render(<SyncBanner gameId="g1" people={PEOPLE} />);
    vi.spyOn(window, 'confirm').mockImplementation(() => {
      stored.conflicts = [notice(5, { locked: 'closed', localStrokes: 7, serverStrokes: 3, resolvedAt: '2026-12-26T10:01:00.000Z' }), notice(7, { locked: 'closed' })];
      return true;
    });
    fireEvent.click(screen.getByTestId('lost-dismiss'));
    await waitFor(() => expect(localDb.conflicts.bulkDelete).toHaveBeenCalledWith(['g1:ola:7']));
  });

  it('et låst kort i en annen runde: antallet, med vei til runden', () => {
    mockDexieData([], [notice(5, { locked: 'closed' })]);
    render(<SyncBanner />);
    expect(screen.getByTestId('lost-strokes')).toHaveTextContent('Ett slag kom ikke med.');
    expect(screen.getByTestId('quarantine-open-game')).toHaveAttribute('href', '/games/g1');
  });

  it('et tall en annen telefon byttet ut, utenfor rundene: samme linje, og «Fjern varselet» spør først', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    mockDexieData([], [notice(5, { resolvedAt: new Date().toISOString() })]);
    render(<SyncBanner />);
    expect(screen.getByTestId('lost-strokes')).toHaveTextContent('Ett slag kom ikke med.');
    expect(screen.getByTestId('quarantine-open-game')).toHaveAttribute('href', '/games/g1');
    fireEvent.click(screen.getByTestId('lost-dismiss'));
    expect(confirm).toHaveBeenCalled();
    expect(localDb.conflicts.bulkDelete).not.toHaveBeenCalled();
  });

  it('laget har levert: hullene med begge tallene i én melding, og «Fjern varselet» spør først (#3174)', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const late = (holeNumber: number, over: Partial<ConflictRecord> = {}): ConflictRecord => ({
      id: `g1:u1:${holeNumber}`, gameId: 'g1', userId: 'u1', holeNumber, localStrokes: 6, serverStrokes: 4,
      resolvedAt: '2026-12-25T10:00:00.000Z', forOwnScore: true, teamDelivered: true, ...over,
    });
    mockDexieData([], [late(10, { serverStrokes: null }), late(7), late(3, { teamDelivered: undefined })]);
    render(<SyncBanner gameId="g1" />);

    const box = screen.getByTestId('lost-strokes');
    expect(within(box).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Hull 7: du førte 6. Kortet har 4.',
      'Hull 10: du førte 6. Kortet er tomt der.',
    ]);
    expect(within(box).getByText('Laget har levert, så endringen kom ikke med. Har du et eget kort som ikke er levert, må du fortsatt levere det.')).toBeInTheDocument();
    expect(within(box).queryByText(/^Kom ikke med på kortet/)).toBeNull();
    expect(screen.getByTestId('conflict-notice')).toHaveTextContent('Hull 3: du førte 6. Nå står det 4.');

    fireEvent.click(screen.getByTestId('lost-dismiss'));
    expect(localDb.conflicts.bulkDelete).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByTestId('lost-dismiss'));
    await waitFor(() => expect(localDb.conflicts.bulkDelete).toHaveBeenCalledWith(['g1:u1:7', 'g1:u1:10']));
  });

  it.each([
    ['fra en annen runde', 'g2', 'Ett slag fra en annen runde ble ikke lagret.', true],
    ['fra en annen runde, ført på makkerens rad', 'g2', 'Ett slag fra en annen runde ble ikke lagret.', false],
    ['uten runde på skjermen', undefined, 'Ett slag kom ikke med.', true],
    ['uten runde på skjermen, ført på makkerens rad', undefined, 'Ett slag kom ikke med.', false],
  ])('et slag som kom etter at laget leverte, varsles også %s (#3174)', async (_name, gameId, text, forOwnScore) => {
    const late: ConflictRecord = {
      id: 'g1:u1:7', gameId: 'g1', userId: 'u1', holeNumber: 7, localStrokes: 5, serverStrokes: 4,
      resolvedAt: '2026-12-26T10:00:00.000Z', forOwnScore, teamDelivered: true,
    };
    mockDexieData([], [late, { ...late, id: 'g1:u1:8', holeNumber: 8, teamDelivered: undefined, resolvedAt: '2026-01-01T10:00:00.000Z' }]);
    render(<SyncBanner gameId={gameId} />);

    expect(screen.getAllByTestId('lost-strokes')).toHaveLength(1);
    expect(screen.queryByTestId('conflict-notice')).toBeNull();
    expect(screen.getByText(text, { exact: false })).toBeInTheDocument();
    // Den samme grunnen og påminnelsen som inne i runden.
    expect(screen.getByText('Laget har levert, så endringen kom ikke med. Har du et eget kort som ikke er levert, må du fortsatt levere det.')).toBeInTheDocument();
    expect(screen.queryByTestId('quarantine-locked-hint')).toBeNull();
    expect(screen.getByTestId('quarantine-open-game')).toHaveAttribute('href', '/games/g1');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByTestId('lost-dismiss'));
    await waitFor(() => expect(localDb.conflicts.bulkDelete).toHaveBeenCalledWith(['g1:u1:7']));
  });
});
