import { Activity } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render } from '@testing-library/react';

type Configure = (ch: { on: (...a: unknown[]) => unknown }) => unknown;
type Opts = { onResubscribed?: () => void };
const subscribeRealtimeChannel = vi.fn<
  (topic: string, configure: Configure, opts?: Opts) => () => void
>(() => vi.fn());
const refresh = vi.fn();
// Each test is a visit of its own (see `useOnReturn`).
let visit = 0;
beforeEach(() => {
  visit += 1;
});

vi.mock('@/lib/sync/realtimeChannel', () => ({
  subscribeRealtimeChannel: (topic: string, configure: Configure, opts?: Opts) =>
    subscribeRealtimeChannel(topic, configure, opts),
}));

// Mirror the partial mock the format-view tests use (useRouter only) — the
// component must work without a useParams export so it doesn't break them.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh, bfcacheId: `visit-${visit}` }),
}));

import { LeaderboardRealtime } from './LeaderboardRealtime';

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', {
    value: state,
    configurable: true,
  });
}

describe('LeaderboardRealtime', () => {
  beforeEach(() => {
    subscribeRealtimeChannel.mockClear();
    refresh.mockClear();
    setVisibility('visible');
    window.history.pushState({}, '', '/no/games/game-from-route/leaderboard');
  });

  it('subscribes to scores INSERT + UPDATE (#745), catches up on return (#1366), and skips when inactive', () => {
    // Default (chrome mount): no gameId prop → reads it from the URL, subscribes.
    const { unmount } = render(<LeaderboardRealtime />);
    expect(subscribeRealtimeChannel).toHaveBeenCalledTimes(1);
    const [topic, configure, opts] = subscribeRealtimeChannel.mock.calls[0]!;
    expect(topic).toBe('leaderboard-live:game-from-route');

    // The channel config registers scores-INSERT and scores-UPDATE handlers,
    // both routing through the same debounced router.refresh.
    vi.useFakeTimers();
    const registrations: { event?: string; table?: string; filter?: string; handler: () => void }[] = [];
    const fakeChannel = {
      on: (...args: unknown[]) => {
        const opts = args[1] as Record<string, string>;
        const handler = args[2] as () => void;
        registrations.push({ ...opts, handler });
        return fakeChannel;
      },
    };
    configure(fakeChannel);
    expect(registrations).toHaveLength(2);

    const insertReg = registrations.find((r) => r.event === 'INSERT')!;
    const updateReg = registrations.find((r) => r.event === 'UPDATE')!;
    expect(insertReg.table).toBe('scores');
    expect(insertReg.filter).toBe('game_id=eq.game-from-route');
    expect(updateReg.table).toBe('scores');
    expect(updateReg.filter).toBe('game_id=eq.game-from-route');

    // INSERT triggers a debounced refresh.
    insertReg.handler();
    vi.advanceTimersByTime(300);
    expect(refresh).toHaveBeenCalledTimes(1);

    // UPDATE goes the same way, so it waits out the 15 seconds.
    refresh.mockClear();
    updateReg.handler();
    vi.advanceTimersByTime(15_000);
    expect(refresh).toHaveBeenCalledTimes(1);

    // #1366 catch-up: events lost while the tab was backgrounded (iOS suspends
    // the socket) are pulled in on return — but not while still hidden.
    refresh.mockClear();
    setVisibility('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(300);
    expect(refresh).not.toHaveBeenCalled();

    setVisibility('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(300);
    expect(refresh).toHaveBeenCalledTimes(1);

    // Same catch-up when the network comes back.
    refresh.mockClear();
    window.dispatchEvent(new Event('online'));
    vi.advanceTimersByTime(300);
    expect(refresh).toHaveBeenCalledTimes(1);

    // #2093: and when the channel rejoins after an outage — events committed
    // while it was down are never replayed, even if `online` never fired.
    refresh.mockClear();
    opts?.onResubscribed?.();
    vi.advanceTimersByTime(300);
    expect(refresh).toHaveBeenCalledTimes(1);

    unmount();

    // Both catch-up listeners are unhooked on unmount.
    refresh.mockClear();
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    vi.advanceTimersByTime(300);
    expect(refresh).not.toHaveBeenCalled();

    vi.useRealTimers();

    // Finished game (active=false): never opens a websocket.
    subscribeRealtimeChannel.mockClear();
    render(<LeaderboardRealtime gameId="g-finished" active={false} />);
    expect(subscribeRealtimeChannel).not.toHaveBeenCalled();
  });
});

/** The scores-INSERT handler from the newest subscription. */
function strokeHandler(): () => void {
  const [, configure] = subscribeRealtimeChannel.mock.calls.at(-1)!;
  let handler: (() => void) | null = null;
  const channel = {
    on: (...args: unknown[]) => {
      if ((args[1] as { event?: string }).event === 'INSERT') handler = args[2] as () => void;
      return channel;
    },
  };
  configure(channel);
  return handler!;
}

describe('LeaderboardRealtime — at most one fetch every 15 seconds', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    subscribeRealtimeChannel.mockClear();
    refresh.mockClear();
    setVisibility('visible');
  });
  afterEach(() => vi.useRealTimers());

  it('a stroke every third second for a minute gives at most five fetches, and the last stroke is fetched', () => {
    render(<LeaderboardRealtime gameId="g1" />);
    const stroke = strokeHandler();
    let lastFetchAt = 0;
    refresh.mockImplementation(() => {
      lastFetchAt = Date.now();
    });

    stroke();
    vi.advanceTimersByTime(300);
    expect(refresh).toHaveBeenCalledTimes(1);

    let lastStrokeAt = 0;
    for (let i = 1; i < 20; i++) {
      vi.advanceTimersByTime(i === 1 ? 2_700 : 3_000);
      stroke();
      lastStrokeAt = Date.now();
    }
    vi.advanceTimersByTime(60_000);

    expect(refresh.mock.calls.length).toBeLessThanOrEqual(5);
    expect(lastFetchAt).toBeGreaterThan(lastStrokeAt);
    refresh.mockReset();
  });

  it('coming back to the tab does not wait, not even when a stroke lands right after', () => {
    render(<LeaderboardRealtime gameId="g1" />);
    const stroke = strokeHandler();
    stroke();
    vi.advanceTimersByTime(300);
    stroke();
    refresh.mockClear();

    document.dispatchEvent(new Event('visibilitychange'));
    stroke();
    vi.advanceTimersByTime(300);
    expect(refresh).toHaveBeenCalledTimes(1);

    // The 15 seconds count from that fetch.
    stroke();
    vi.advanceTimersByTime(14_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1_000);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('fetches once when the page is shown again, never on the first showing', () => {
    const page = (mode: 'visible' | 'hidden', active = true) => (
      <Activity mode={mode}>
        <LeaderboardRealtime gameId="g1" active={active} />
      </Activity>
    );
    const { rerender, unmount } = render(page('visible'));
    vi.advanceTimersByTime(60_000);
    expect(refresh).not.toHaveBeenCalled();

    rerender(page('hidden'));
    rerender(page('visible'));
    vi.advanceTimersByTime(60_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    unmount();

    // A finished round has nothing to catch up on.
    refresh.mockClear();
    const finished = render(page('visible', false));
    finished.rerender(page('hidden', false));
    finished.rerender(page('visible', false));
    vi.advanceTimersByTime(60_000);
    expect(refresh).not.toHaveBeenCalled();
  });
});
