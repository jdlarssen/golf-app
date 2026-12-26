import { Activity } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render } from '@testing-library/react';

type Configure = (ch: { on: (...a: unknown[]) => unknown }) => unknown;
const subscribeRealtimeChannel = vi.fn<(topic: string, configure: Configure) => () => void>(
  () => vi.fn(),
);
const refresh = vi.fn();
// Each test is a visit of its own (see `useOnReturn`).
let visit = 0;
beforeEach(() => {
  visit += 1;
});

vi.mock('@/lib/sync/realtimeChannel', () => ({
  subscribeRealtimeChannel: (topic: string, configure: Configure) =>
    subscribeRealtimeChannel(topic, configure),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh, bfcacheId: `visit-${visit}` }) }));

import { FINISH_FOLLOW_UP_DELAYS_MS, PreRoundLeaderboardRealtime } from './PreRoundLeaderboard';
import { LeaderboardRealtime } from './LeaderboardRealtime';
import { RevealHiddenView } from './RevealHiddenView';

/** The handlers the component registers on its channel, per table. */
function handlersFor(table: string): ((payload: unknown) => void)[] {
  const [, configure] = subscribeRealtimeChannel.mock.calls[0]!;
  const handlers: ((payload: unknown) => void)[] = [];
  const channel = {
    on: (...args: unknown[]) => {
      if ((args[1] as { table?: string }).table === table) {
        handlers.push(args[2] as (payload: unknown) => void);
      }
      return channel;
    },
  };
  configure(channel);
  return handlers;
}
const gamesHandler = () => handlersFor('games')[0]!;

// Audit 2026-11-20: the finish flips the game row before its server action
// returns, and Next expires the game cache only when the action returns. The
// refresh at the flip can still read the cached «active» game, and no new event
// comes after the action. On a flip to finished the listener refreshes a few
// more times with backoff, and stops as soon as the view changes (unmount).
describe('PreRoundLeaderboardRealtime — finish follow-up', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    subscribeRealtimeChannel.mockClear();
    refresh.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it('backs off: at most five more refreshes, the last after a minute', () => {
    expect(FINISH_FOLLOW_UP_DELAYS_MS).toEqual([2_000, 4_000, 8_000, 16_000, 32_000]);
    render(<PreRoundLeaderboardRealtime gameId="g1" />);
    gamesHandler()({ new: { id: 'g1', status: 'finished' } });
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2_000);
    expect(refresh).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(4_000);
    expect(refresh).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(10 * 60_000);
    expect(refresh).toHaveBeenCalledTimes(6);
  });

  it('stops when the view goes away, and a second finished event starts no second chain', () => {
    const { unmount } = render(<PreRoundLeaderboardRealtime gameId="g1" />);
    const handler = gamesHandler();
    handler({ new: { status: 'finished' } });
    handler({ new: { status: 'finished' } });
    vi.advanceTimersByTime(2_000);
    // Two immediate refreshes (one per event) plus the first follow-up.
    expect(refresh).toHaveBeenCalledTimes(3);
    unmount();
    vi.advanceTimersByTime(10 * 60_000);
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it('an update that is not a finish refreshes once and starts no chain', () => {
    render(<PreRoundLeaderboardRealtime gameId="g1" />);
    gamesHandler()({ new: { status: 'active' } });
    vi.advanceTimersByTime(10 * 60_000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe('PreRoundLeaderboardRealtime — strokes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    subscribeRealtimeChannel.mockClear();
    refresh.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it('waits like the open board: one fetch for a second stroke within 15 seconds, a finish at once', () => {
    render(<PreRoundLeaderboardRealtime gameId="g1" />);
    const [inserted, updated] = handlersFor('scores');
    inserted!({});
    vi.advanceTimersByTime(300);
    expect(refresh).toHaveBeenCalledTimes(1);

    updated!({});
    vi.advanceTimersByTime(14_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    gamesHandler()({ new: { status: 'active' } });
    expect(refresh).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1_000);
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it('a stroke that waits when the view turns into the open board is fetched there', () => {
    window.history.pushState({}, '', '/no/games/g1/leaderboard');
    const { rerender } = render(<PreRoundLeaderboardRealtime gameId="g1" />);
    const stroke = handlersFor('scores')[0]!;
    stroke({});
    vi.advanceTimersByTime(300);
    stroke({});
    rerender(<LeaderboardRealtime />);
    vi.advanceTimersByTime(300);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('the view without numbers does not listen for strokes, only for the round', () => {
    render(<RevealHiddenView gameId="g1" gameName="Nord mot Sør" backHref="/games/g1" />);
    expect(handlersFor('scores')).toHaveLength(0);
    gamesHandler()({ new: { status: 'finished' } });
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe('PreRoundLeaderboardRealtime — shown again', () => {
  it('refreshes once when the page is shown again, never on the first showing', () => {
    refresh.mockClear();
    const page = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <PreRoundLeaderboardRealtime gameId="g1" />
      </Activity>
    );
    const { rerender } = render(page('visible'));
    expect(refresh).not.toHaveBeenCalled();
    rerender(page('hidden'));
    rerender(page('visible'));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
