// K11-2a (#3042): «Trekk deg fra spillet» låser spillerens kort og tar fra
// telefonen retten til å føre for makkerne. Et slag i telefonens kø for runden
// avvises etterpå og er tapt, så lenka venter til køen er tom. Regelen for hva
// som teller, er låst i `lib/sync/queueScope.test.ts`; her låses koblingen.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikker henter modulen med require */
import { Alert } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { withdrawSelf } from '../../data/withdrawSelf';
import { drainQueue } from '../../data/syncWorker';
import { listQueue } from '../../data/db';
import type { PlayerWithdrawKind } from '../../lib/playerWithdraw';
import { mockQueueState, queuedStroke, resetQueue } from '../../test/queueGateMock';
import { PlayerWithdraw } from './PlayerWithdraw';

// Fokus = montering, og testen kan gi siden fokus på nytt.
const mockFocus = new Set<() => void>();
jest.mock('../../supabase', () => require('../../test/supabaseMock'));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useFocusEffect: (callback: () => void) => {
    mockFocus.add(callback);
    require('react').useEffect(callback, [callback]);
  },
}));
jest.mock('../../data/db', () => require('../../test/queueGateMock').queueDbMock());
jest.mock('../../data/syncWorker', () => require('../../test/queueGateMock').drainMock());
jest.mock('../../data/withdrawSelf', () => ({
  withdrawSelf: jest.fn(async () => ({ ok: true, kept: true })),
}));

beforeEach(() => {
  mockFocus.clear();
  jest.clearAllMocks();
  // Bekreftelsen svarer ja med én gang: det som testes, er kallet bak lenka.
  jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
    buttons?.find((b) => b.style === 'destructive')?.onPress?.();
  });
});

afterEach(() => {
  resetQueue();
  jest.restoreAllMocks();
});

async function renderLink() {
  await render(
    <PlayerWithdraw
      gameId="game-1"
      gameName="Torsdagsrunden"
      kind="active"
      onChanged={jest.fn(async () => undefined)}
      onLeft={jest.fn()}
    />,
  );
}

describe('PlayerWithdraw: køsperren (K11-2a)', () => {
  it('et slag i køen for runden, også for makkeren, sperrer lenka og viser hvorfor', async () => {
    mockQueueState.strokes = [queuedStroke('game-1:user-mate:12')];
    await renderLink();

    await waitFor(() => expect(screen.getByTestId('player-withdraw-queue-guard')).toBeTruthy());
    expect(screen.getByTestId('player-withdraw')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('player-withdraw'));
    expect(withdrawSelf).not.toHaveBeenCalled();
  });

  it('en avledet kamp venter på slagene under vertsspillet, der telefonen lagrer dem', async () => {
    mockQueueState.strokes = [queuedStroke('host-1:user-me:4')];
    await render(
      <PlayerWithdraw
        gameId="game-1"
        scoresGameId="host-1"
        gameName="Torsdagsrunden"
        kind="active"
        onChanged={jest.fn(async () => undefined)}
        onLeft={jest.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('player-withdraw')).toBeDisabled());
    await fireEvent.press(screen.getByTestId('player-withdraw'));
    expect(withdrawSelf).not.toHaveBeenCalled();
  });

  it('tom kø: trekket går, én gang', async () => {
    await renderLink();
    await waitFor(() => expect(screen.getByTestId('player-withdraw')).toBeEnabled());
    await fireEvent.press(screen.getByTestId('player-withdraw'));

    await waitFor(() => expect(withdrawSelf).toHaveBeenCalledTimes(1));
  });

  it('et slag som kommer i køen etter siste lesing, holder trekket igjen', async () => {
    await renderLink();
    await waitFor(() => expect(screen.getByTestId('player-withdraw')).toBeEnabled());

    mockQueueState.strokes = [queuedStroke('game-1:user-me:12')];
    await fireEvent.press(screen.getByTestId('player-withdraw'));

    await waitFor(() => expect(screen.getByTestId('player-withdraw')).toBeDisabled());
    expect(withdrawSelf).not.toHaveBeenCalled();
  });
});

describe('PlayerWithdraw: avslaget når runden har startet (#3199)', () => {
  const link = (kind: PlayerWithdrawKind | null) => (
    <PlayerWithdraw
      gameId="game-1"
      gameName="Torsdagsrunden"
      kind={kind}
      onChanged={jest.fn(async () => undefined)}
      onLeft={jest.fn()}
    />
  );
  const notice = () => screen.queryByTestId('player-withdraw-notice')?.props.children ?? null;

  /** Trykket får nei, og siden er hentet på nytt: spilleren kan ikke trekke seg lenger. */
  async function refused() {
    jest.mocked(withdrawSelf).mockResolvedValueOnce({ ok: false, reason: 'game_locked' });
    const view = await render(link('pre-start'));
    await waitFor(() => expect(screen.getByTestId('player-withdraw')).toBeEnabled());
    await fireEvent.press(screen.getByTestId('player-withdraw'));
    await waitFor(() => expect(notice()).not.toBeNull());
    await view.rerender(link(null));
    expect(screen.queryByTestId('player-withdraw')).toBeNull();
    expect(notice()).toBe('Spillet er i gang eller ferdig. Du kan ikke trekke deg nå.');
    return view;
  }

  it('er borte når spilleren kan trekke seg igjen', async () => {
    const view = await refused();
    await view.rerender(link('active'));
    expect(screen.getByTestId('player-withdraw')).toBeTruthy();
    expect(notice()).toBeNull();
  });

  it('er borte når spilleren kommer tilbake til siden', async () => {
    await refused();
    await act(async () => mockFocus.forEach((focus) => focus()));
    expect(notice()).toBeNull();
  });

  it.each([[null], ['cup' as const]])('uten noe å låse (%s) leses køen ikke', async (kind) => {
    await render(link(kind));
    await act(async () => undefined);
    expect(listQueue).not.toHaveBeenCalled();
    expect(drainQueue).not.toHaveBeenCalled();
  });
});
