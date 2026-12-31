import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Mock } from 'vitest';

// IMPORTANT: mocks must be declared before importing the component under test.
// Dexie and the sync worker are system boundaries; `isBlockingItem` is our own
// logic and stays REAL so the render test proves the wiring, not a stub.
const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: vi.fn() }));
vi.mock('@/lib/sync/db', () => ({
  localDb: { syncQueue: { filter: vi.fn() }, teeShotQueue: { filter: vi.fn() } },
}));
vi.mock('@/lib/sync/syncWorker', () => ({
  drainQueue: vi.fn().mockResolvedValue(undefined),
  getLastDrainAt: vi.fn(() => null),
}));

import { act, Suspense, use, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { REFUSED_WRITE_ERROR } from '@/lib/sync/classifyError';
import { localDb, type SyncQueueItem, type TeeShotQueueItem } from '@/lib/sync/db';
import { getLastDrainAt } from '@/lib/sync/syncWorker';
import { SubmitForm } from './SubmitForm';

/**
 * Type C render-test (én per komponent): at «Lever» faktisk låses av et
 * køet slag leveringen kan fryse — og bare av det (#1370) — og av en kø som
 * ikke er lest ennå (#2219: `useLiveQuery` gir `undefined` fram til Dexie har
 * svart, også i serverens HTML). Selve
 * scope-reglene er Type A i `lib/sync/queueScope.test.ts` og re-asserteres
 * ikke her; testen kjører dem gjennom komponenten i stedet for å telle på nytt.
 * #2661: og av en markør som ikke er valgt i en simulatorliga. #2814: og
 * markørlinja står bare der siden sender den.
 *
 * `next-intl` er globalt mocket i `vitest.setup.ts` (ekte no.json).
 */

const useLiveQueryMock = useLiveQuery as unknown as Mock;
const filterMock = localDb.syncQueue.filter as unknown as Mock;
const teeShotFilterMock = localDb.teeShotQueue.filter as unknown as Mock;

function qItem(scoreId: string): SyncQueueItem {
  return {
    id: scoreId,
    scoreId,
    attemptCount: 0,
    lastError: null,
    createdAt: '2026-08-14T10:00:00.000Z',
    abandonedAt: null,
  };
}

/** #2580: a tee-shot queue item, keyed `${gameId}:${teamNumber}:${holeNumber}`. */
function teeShotItem(teeShotId: string): TeeShotQueueItem {
  return {
    id: teeShotId,
    teeShotId,
    attemptCount: 0,
    lastError: null,
    createdAt: '2026-08-14T10:00:00.000Z',
    abandonedAt: null,
  };
}

/**
 * Komponenten spør `syncQueue.filter(pred).count()`. Kjør det ekte
 * predikatet over `items` så tellingen er den samme som Dexie ville gitt.
 */
function setQueue(items: SyncQueueItem[], teeShots: TeeShotQueueItem[] = []) {
  filterMock.mockImplementation((pred: (item: SyncQueueItem) => boolean) => ({
    count: () => items.filter(pred).length,
  }));
  // #2580: the tee-shot queue is asked the same way.
  teeShotFilterMock.mockImplementation((pred: (item: TeeShotQueueItem) => boolean) => ({
    count: () => teeShots.filter(pred).length,
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  // useLiveQuery er en gjennomstikker her: kjør spørringen, returner verdien.
  useLiveQueryMock.mockImplementation((querier: () => number) => querier());
});

describe('SubmitForm', () => {
  it('spørsmålet før et kort med tomme hull sier hva de betyr for matchen (#3174)', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    setQueue([]);
    render(<SubmitForm submitAction={vi.fn()} missingHoles={1} blockingGameIds={['g1']} matchNote="Matchen kan bli stående." />);
    fireEvent.submit(screen.getByTestId('submit-scorecard').closest('form')!);
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/ikke spilt\.\n\nMatchen kan bli stående\.$/));
    confirm.mockClear();
    // The cards of others: the page has written the question, with each player's name.
    cleanup();
    render(<SubmitForm submitAction={vi.fn()} missingHoles={1} blockingGameIds={['g1']} confirmText="Tuva mangler slag på 1 hull." />);
    fireEvent.submit(screen.getByTestId('submit-scorecard').closest('form')!);
    expect(confirm).toHaveBeenCalledWith('Tuva mangler slag på 1 hull.');
    confirm.mockRestore();
  });

  it('låser «Lever» til køen er lest, og for et køet slag i denne runden, men ikke for en urelatert runde', () => {
    const props = {
      submitAction: vi.fn(),
      missingHoles: 0,
      blockingGameIds: ['g1'],
    };

    // #2219: Dexie har ikke svart ennå (første render, og serverens HTML).
    useLiveQueryMock.mockImplementation(() => undefined);
    const { rerender } = render(<SubmitForm {...props} />);
    expect(screen.getByTestId('submit-scorecard')).toBeDisabled();

    useLiveQueryMock.mockImplementation((querier: () => number) => querier());
    setQueue([qItem('g1:u1:7')]);
    rerender(<SubmitForm {...props} />);
    expect(screen.getByTestId('submit-scorecard')).toBeDisabled();

    setQueue([qItem('g2:u1:7')]);
    rerender(<SubmitForm {...props} />);
    expect(screen.getByTestId('submit-scorecard')).toBeEnabled();

    // #2580: a tee shot for this round still in its queue locks it too.
    setQueue([], [teeShotItem('g1:1:7')]);
    rerender(<SubmitForm {...props} />);
    expect(screen.getByTestId('submit-scorecard')).toBeDisabled();

    // #2580: someone lacks tee shots — the button stays focusable, is
    // described by the box, and a tap moves focus there instead of delivering.
    setQueue([]);
    rerender(
      <>
        <div id="tee-shot-short" tabIndex={-1} data-testid="box" />
        <SubmitForm {...props} teeShotBlocked />
      </>,
    );
    const locked = screen.getByTestId('submit-scorecard');
    expect(locked).toBeEnabled();
    expect(locked).toHaveAttribute('aria-disabled', 'true');
    expect(locked).toHaveAttribute('aria-describedby', 'tee-shot-short');
    fireEvent.click(locked);
    expect(screen.getByTestId('box')).toHaveFocus();
    expect(props.submitAction).not.toHaveBeenCalled();

    // #2661: a simulator league locks «Lever» until a marker is picked, and the
    // pick is the form's `marker` field.
    rerender(
      <SubmitForm
        {...props}
        markerOptions={[
          { userId: 'u2', name: 'Kari' },
          { userId: 'u3', name: null },
        ]}
      />,
    );
    expect(screen.getByTestId('submit-scorecard')).toBeDisabled();
    expect(screen.getByTestId('marker-option-u3')).toHaveTextContent('Ukjent spiller');
    fireEvent.click(screen.getByText('Kari'));
    expect(screen.getByTestId('submit-scorecard')).toBeEnabled();
    const picked = new FormData(screen.getByTestId('submit-scorecard').closest('form')!);
    expect(picked.get('marker')).toBe('u2');
    expect(screen.queryByTestId('marker-note')).toBeNull();

    // #2814: a flightmate kept my card and is my marker. No picker, the line
    // in its place, and «Lever» is open.
    rerender(<SubmitForm {...props} markerNote="Anders er markøren din." />);
    expect({
      picker: screen.queryByTestId('marker-picker'),
      note: screen.getByTestId('marker-note').textContent,
      enabled: !(screen.getByTestId('submit-scorecard') as HTMLButtonElement).disabled,
    }).toEqual({ picker: null, note: 'Anders er markøren din.', enabled: true });
  });

  // K11-3 (#3042): a stroke the server refused for a card this delivery leaves
  // open blocks only until a drain has finished after the page mounted. Then
  // it has had one more try, and waiting changes nothing. A refusal on a card
  // the delivery locks (mine, `alsoFor`) still blocks, and a team format
  // (`deliveredUserIds` omitted) keeps today's rule. The rule itself is
  // `isBlockingDelivery` in queueScope.test.ts.
  it('a refusal for a card the delivery leaves open stops blocking once a drain has finished since mount', () => {
    vi.useFakeTimers();
    try {
      const lastDrainAt = vi.mocked(getLastDrainAt);
      const refused = (scoreId: string) => ({ ...qItem(scoreId), attemptCount: 5, lastError: REFUSED_WRITE_ERROR });
      const props = {
        submitAction: vi.fn(),
        missingHoles: 0,
        blockingGameIds: ['g1'],
        deliveredUserIds: ['me', 'mate'],
      };
      setQueue([refused('g1:other:18')]);

      // A drain that finished before the page mounted proves nothing.
      lastDrainAt.mockReturnValue(Date.now() - 1000);
      const { rerender } = render(<SubmitForm {...props} />);
      act(() => vi.advanceTimersByTime(1500));
      expect(screen.getByTestId('submit-scorecard')).toBeDisabled();

      // A drain finishes after mount: the other player's card is not delivered.
      lastDrainAt.mockReturnValue(Date.now());
      act(() => vi.advanceTimersByTime(1500));
      expect(screen.getByTestId('submit-scorecard')).toBeEnabled();

      // The same refusal for a mate in `alsoFor` still blocks.
      setQueue([refused('g1:mate:18')]);
      rerender(<SubmitForm {...props} />);
      expect(screen.getByTestId('submit-scorecard')).toBeDisabled();

      // A team format locks the whole team: today's rule.
      setQueue([refused('g1:other:18')]);
      rerender(<SubmitForm {...props} deliveredUserIds={undefined} />);
      expect(screen.getByTestId('submit-scorecard')).toBeDisabled();
    } finally {
      vi.useRealTimers();
    }
  });

  // The page is read again because strokes saved while it was open are not on it yet.
  it('når køen er avgjort, åpner «Lever» først når siden er lest på nytt', async () => {
    let arrive = () => {};
    const reread = new Promise<string>((resolve) => { arrive = () => resolve('nytt kort'); });
    function Page() {
      const [card, setCard] = useState<Promise<string> | null>(null);
      refresh.mockImplementation(() => setCard(reread));
      return (
        <Suspense>
          <SubmitForm submitAction={vi.fn()} missingHoles={0} blockingGameIds={['g1']} />
          {card && use(card)}
        </Suspense>
      );
    }
    setQueue([qItem('g1:u1:7')]);
    const { rerender } = render(<Page />);
    expect(refresh).not.toHaveBeenCalled();

    setQueue([]);
    await act(async () => rerender(<Page />));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('submit-scorecard')).toBeDisabled();

    await act(async () => { arrive(); await reread; });
    expect(screen.getByText('nytt kort')).toBeInTheDocument();
    expect(screen.getByTestId('submit-scorecard')).toBeEnabled();
  });

  // #2666: the marker list is the whole league. Six rows, a search over
  // everyone, and the pick stays in the form even when the search hides it.
  it('markørvalget i en lang liga: seks rader, søk, og valget følger skjemaet selv om søket skjuler det', () => {
    setQueue([]);
    const options = Array.from({ length: 9 }, (_, i) => ({ userId: `u${i}`, name: `Spiller ${i}` }));
    render(
      <SubmitForm submitAction={vi.fn()} missingHoles={0} blockingGameIds={['g1']} markerOptions={options} />,
    );
    const rows = () => screen.queryAllByTestId(/^marker-option-/).map((el) => el.getAttribute('data-testid'));
    expect(rows()).toHaveLength(6);

    fireEvent.click(screen.getByTestId('marker-show-all'));
    expect(rows()).toHaveLength(9);
    fireEvent.click(screen.getByText('Spiller 8'));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'spiller 1' } });
    expect(rows()).toEqual(['marker-option-u1']);
    expect(screen.getByTestId('submit-scorecard')).toBeEnabled();
    const form = screen.getByTestId('submit-scorecard').closest('form')!;
    expect(new FormData(form).get('marker')).toBe('u8');

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ingen' } });
    expect(rows()).toEqual([]);
    expect(screen.getByTestId('marker-no-match')).toBeInTheDocument();
  });

  it('en kort liga har verken søk eller «Vis alle»', () => {
    setQueue([]);
    const options = Array.from({ length: 6 }, (_, i) => ({ userId: `u${i}`, name: `Spiller ${i}` }));
    render(
      <SubmitForm submitAction={vi.fn()} missingHoles={0} blockingGameIds={['g1']} markerOptions={options} />,
    );
    expect([screen.queryByRole('searchbox'), screen.queryByTestId('marker-show-all')]).toEqual([null, null]);
  });

  // #2666: the marker rows paint at once in night mode (see RoundStartClient.test).
  it('markørradene har ingen fargeovergang', () => {
    setQueue([]);
    render(
      <SubmitForm
        submitAction={vi.fn()}
        missingHoles={0}
        blockingGameIds={['g1']}
        markerOptions={[{ userId: 'u1', name: 'Kari' }]}
      />,
    );
    const row = screen.getByTestId('marker-option-u1');
    expect(row.className).not.toMatch(/transition/);
    expect(row.querySelector('span[aria-hidden]')!.className).not.toMatch(/transition/);
  });

  // Wolf and Bingo Bango Bongo: a hole without the choice the points come from.
  // One sheet asks about both kinds, and it never stops the delivery.
  it('spør i ett ark når et valg mangler: «Gå til hull 5» og «Lever likevel»', async () => {
    setQueue([]);
    refresh.mockReset();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const submitAction = vi.fn();
    const line = 'Hull 5 mangler Wolf-valget til Kari. Hullet gir ingen poeng.';
    render(
      <SubmitForm
        submitAction={submitAction}
        missingHoles={2}
        missingChoices={{ text: line, gameId: 'g1', firstHole: 5 }}
        blockingGameIds={['g1']}
      />,
    );
    const deliver = () => fireEvent.click(screen.getByTestId('submit-scorecard'));

    deliver();
    expect(screen.getByRole('dialog', { name: 'Levere scorekortet?' })).toBeInTheDocument();
    expect([...screen.getByTestId('missing-choices-ask').children].map((p) => p.textContent)).toEqual([
      '2 hull mangler og blir lagret som ikke spilt.',
      line,
      'Dette kan bare angres av arrangøren.',
    ]);
    // The text is from when the page was built. It is read again as the sheet opens.
    expect(refresh).toHaveBeenCalledTimes(1);
    const toHole = screen.getByRole('link', { name: 'Gå til hull 5' });
    expect(toHole).toHaveAttribute('href', '/games/g1/holes/5');
    // The second half of a double tap on «Lever» may land anywhere in the sheet,
    // and must not answer a question the player has not seen.
    clock.mockReturnValue(1_000_399);
    expect(fireEvent.click(toHole)).toBe(false);
    fireEvent.click(screen.getByTestId('bottom-sheet-backdrop'));
    await act(async () => fireEvent.click(screen.getByText('Lever likevel')));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(submitAction).not.toHaveBeenCalled();
    clock.mockReturnValue(1_000_400);
    fireEvent.click(toHole);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(submitAction).not.toHaveBeenCalled();

    // The cross takes it back; the next tap asks again.
    deliver();
    clock.mockReturnValue(1_000_800);
    fireEvent.click(screen.getByRole('button', { name: 'Lukk' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(submitAction).not.toHaveBeenCalled();
    deliver();
    clock.mockReturnValue(1_001_200);
    await act(async () => fireEvent.click(screen.getByText('Lever likevel')));
    expect(submitAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    // Not two boxes after each other.
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
    clock.mockRestore();
  });

  // A refresh that fails loads the whole page, and the offline page takes over.
  it.each([
    [false, 0],
    [true, 2],
  ])('arket blir stående uten nett: siden leses bare på nytt med nett (%s)', (online, reads) => {
    setQueue([]);
    refresh.mockReset();
    const network = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    render(
      <SubmitForm
        submitAction={vi.fn()}
        missingHoles={0}
        missingChoices={{ text: 'x', gameId: 'g1', firstHole: 5 }}
        blockingGameIds={['g1']}
      />,
    );
    fireEvent.click(screen.getByTestId('submit-scorecard'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    clock.mockReturnValue(1_000_400);
    fireEvent.click(screen.getByRole('button', { name: 'Lukk' }));
    expect(refresh).toHaveBeenCalledTimes(reads);
    network.mockRestore();
    clock.mockRestore();
  });

  it('arket lukker seg når valget er gjort imens, og åpner seg ikke av seg selv', () => {
    setQueue([]);
    const props = { submitAction: vi.fn(), missingHoles: 0, blockingGameIds: ['g1'] };
    const lacks = { text: 'Hull 5 mangler Wolf-valget til Kari.', gameId: 'g1', firstHole: 5 };
    const { rerender } = render(<SubmitForm {...props} missingChoices={lacks} />);
    fireEvent.click(screen.getByTestId('submit-scorecard'));
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(/Hull 5 mangler Wolf-valget til Kari\./);
    rerender(<SubmitForm {...props} missingChoices={null} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(<SubmitForm {...props} missingChoices={lacks} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
