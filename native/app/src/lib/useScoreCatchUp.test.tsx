// #2580: utslagene hentes på de samme tidspunktene som slagene, i samme hook
// (ingen egen catch-up ved siden av), og bare for spill med innstillingen.
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { GAME_BUNDLE_TIMEOUT_MS } from './useGameData';
import { useScoreCatchUp } from './useScoreCatchUp';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require
jest.mock('../supabase', () => require('../test/supabaseMock'));

const mockFocus: { callback: (() => void) | null } = { callback: null };
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => {
    mockFocus.callback = callback;
  },
}));
jest.mock('./useOnResume', () => ({ useOnResume: () => undefined }));

const mockSeedScores = jest.fn(async () => 0);
const mockSeedTeeShots = jest.fn(async () => 0);
jest.mock('../data/seedScores', () => ({
  seedGameScores: () => mockSeedScores(),
  seedGameTeeShots: () => mockSeedTeeShots(),
}));
const mockSubscribeScores = jest.fn((_gameId: string, _handlers: unknown) => () => undefined);
const mockSubscribeTeeShots = jest.fn(
  (_gameId: string, _handlers: { onMerge?: () => void }) => () => undefined,
);
jest.mock('../data/realtime', () => ({
  subscribeGameScores: (gameId: string, handlers: unknown) => mockSubscribeScores(gameId, handlers),
  subscribeGameTeeShots: (gameId: string, handlers: { onMerge?: () => void }) => mockSubscribeTeeShots(gameId, handlers),
}));

const GAME = 'game-1';

beforeEach(() => {
  jest.clearAllMocks();
  mockFocus.callback = null;
});

describe('useScoreCatchUp', () => {
  it('uten innstillingen spørres det aldri etter utslag', async () => {
    const reload = jest.fn(async () => undefined);
    await renderHook(() => useScoreCatchUp(GAME, reload, { live: true }));
    mockFocus.callback?.();

    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(mockSeedScores).toHaveBeenCalledTimes(1);
    expect(mockSeedTeeShots).not.toHaveBeenCalled();
    expect(mockSubscribeTeeShots).not.toHaveBeenCalled();
  });

  it('med innstillingen hentes utslagene ved fokus og leses på nytt, og kanalen åpnes', async () => {
    const reload = jest.fn(async () => undefined);
    const reloadTeeShots = jest.fn(async () => undefined);
    await renderHook(() => useScoreCatchUp(GAME, reload, { live: true, reloadTeeShots }));
    mockFocus.callback?.();

    await waitFor(() => expect(reloadTeeShots).toHaveBeenCalled());
    expect(mockSeedTeeShots).toHaveBeenCalledTimes(1);
    expect(mockSubscribeTeeShots).toHaveBeenCalledWith(GAME, expect.any(Object));

    // En merge fra kanalen leser utslagene på nytt.
    reloadTeeShots.mockClear();
    mockSubscribeTeeShots.mock.calls[0]![1].onMerge?.();
    expect(reloadTeeShots).toHaveBeenCalledTimes(1);
  });

  // #3209: avslutningen nevner hull som mangler score, og må vite at slagene er med.
  it('slagene er ferske når en henting har lyktes OG de lokale er lest på nytt, ikke etter en som feilet', async () => {
    let read: () => void = () => undefined;
    const reload = jest.fn(() => new Promise<void>((resolve) => (read = resolve)));
    const { result } = await renderHook(() => useScoreCatchUp(GAME, reload));
    // Slik skjermene i Byttelag leser svaret.
    const fresh = () => result.current.scoresState === 'fetched' && !result.current.seedFailed;
    expect(fresh()).toBe(false);

    await act(async () => mockFocus.callback?.());
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(fresh()).toBe(false);
    await act(async () => read());
    expect(fresh()).toBe(true);

    mockSeedScores.mockRejectedValueOnce(new Error('offline'));
    await act(async () => mockFocus.callback?.());
    await act(async () => read());
    expect(fresh()).toBe(false);
  });

  it('uten live åpnes ingen kanal, men utslagene hentes fortsatt ved fokus', async () => {
    const reloadTeeShots = jest.fn(async () => undefined);
    await renderHook(() => useScoreCatchUp(GAME, jest.fn(async () => undefined), { reloadTeeShots }));
    mockFocus.callback?.();

    await waitFor(() => expect(mockSeedTeeShots).toHaveBeenCalledTimes(1));
    expect(mockSubscribeTeeShots).not.toHaveBeenCalled();
  });

  // #3174: til slagene er hentet, er et tomt hull ikke nødvendigvis tomt.
  describe('om slagene er hentet siden skjermen ble åpnet', () => {
    type Answer = { ok: () => void; fail: () => void };
    let fetches: Answer[];
    const reload = jest.fn(async () => true);
    const open = async (opts: Parameters<typeof useScoreCatchUp>[2] = {}) => {
      const view = await renderHook(({ id }: { id: string }) => useScoreCatchUp(id, reload, opts), {
        initialProps: { id: GAME },
      });
      await act(async () => mockFocus.callback?.());
      return view;
    };

    beforeEach(() => {
      jest.useFakeTimers();
      fetches = [];
      mockSeedScores.mockImplementation(
        () => new Promise((resolve, reject) => {
          fetches.push({ ok: () => resolve(0), fail: () => reject(new Error('uten nett')) });
        }),
      );
    });
    afterEach(() => {
      jest.useRealTimers();
      mockSeedScores.mockImplementation(async () => 0);
      mockSeedTeeShots.mockImplementation(async () => 0);
    });

    it('feilet, og hentet etter et nytt forsøk', async () => {
      const { result } = await open();
      expect(result.current.scoresState).toBe('waiting');
      await act(async () => fetches[0]!.fail());
      expect(result.current.scoresState).toBe('failed');

      await act(async () => result.current.retry());
      expect(result.current.scoresState).toBe('waiting');
      await act(async () => fetches[1]!.ok());
      expect(result.current.scoresState).toBe('fetched');
    });

    it('et nytt forsøk har sitt eget tak, og et sent svar gjelder likevel', async () => {
      const { result } = await open();
      await act(async () => { jest.advanceTimersByTime(GAME_BUNDLE_TIMEOUT_MS - 1); });
      expect(result.current.scoresState).toBe('waiting');
      await act(async () => { jest.advanceTimersByTime(1); });
      expect(result.current.scoresState).toBe('failed');

      await act(async () => result.current.retry());
      await act(async () => { jest.advanceTimersByTime(GAME_BUNDLE_TIMEOUT_MS - 1); });
      expect(result.current.scoresState).toBe('waiting');
      await act(async () => { jest.advanceTimersByTime(1); });
      expect(result.current.scoresState).toBe('failed');

      await act(async () => fetches[0]!.ok());
      expect(result.current.scoresState).toBe('fetched');
    });

    it('et eldre forsøk som feiler, stopper ikke det nye', async () => {
      const { result } = await open();
      await act(async () => { jest.advanceTimersByTime(GAME_BUNDLE_TIMEOUT_MS); });
      await act(async () => result.current.retry());
      await act(async () => fetches[0]!.fail());
      expect(result.current.scoresState).toBe('waiting');
      await act(async () => fetches[1]!.fail());
      expect(result.current.scoresState).toBe('failed');
    });

    it('hentet én gang gjelder, også når en senere henting feiler', async () => {
      const { result } = await open();
      await act(async () => fetches[0]!.ok());
      await act(async () => mockFocus.callback?.());
      await act(async () => fetches[1]!.fail());
      expect(result.current.scoresState).toBe('fetched');
      expect(result.current.seedFailed).toBe(true);
    });

    it.each([
      ['feiler', () => Promise.reject(new Error('uten nett'))],
      ['henger', () => new Promise<number>(() => undefined)],
    ])('utslag som %s, holder ikke slagene igjen', async (_what, teeShots) => {
      mockSeedTeeShots.mockImplementation(teeShots);
      const { result } = await open({ reloadTeeShots: async () => undefined });
      await act(async () => fetches[0]!.ok());
      expect(result.current.scoresState).toBe('fetched');
    });

    it('slag som ikke kunne leses på telefonen etterpå, er ikke hentet', async () => {
      reload.mockResolvedValueOnce(false);
      const { result } = await open();
      await act(async () => fetches[0]!.ok());
      expect(result.current.scoresState).toBe('failed');
    });

    it('en ny levering venter på slag hentet etter den, og et sent svar for den forrige teller ikke', async () => {
      const { result, rerender } = await renderHook(
        ({ delivery }: { delivery: string }) => useScoreCatchUp(GAME, reload, { delivery }),
        { initialProps: { delivery: 'kl. 12.00' } },
      );
      await act(async () => mockFocus.callback?.());
      await rerender({ delivery: 'kl. 12.20' });
      await act(async () => mockFocus.callback?.());
      await act(async () => fetches[0]!.ok());
      expect(result.current.scoresState).toBe('waiting');
      await act(async () => fetches[1]!.ok());
      expect(result.current.scoresState).toBe('fetched');
    });

    it('ingenting hentes før runden er lest', async () => {
      await open({ delivery: null });
      expect(mockSeedScores).not.toHaveBeenCalled();
    });

    it('uten spill hentes ingenting, selv med en levering, og taket går ikke', async () => {
      const { result } = await renderHook(() => useScoreCatchUp(null, reload, { delivery: 'kl. 12.00' }));
      await act(async () => mockFocus.callback?.());
      await act(async () => jest.advanceTimersByTime(GAME_BUNDLE_TIMEOUT_MS));
      await act(async () => result.current.retry());
      expect(mockSeedScores).not.toHaveBeenCalled();
      expect(result.current.scoresState).toBe('waiting');
    });

    it('et nytt spill venter på sitt eget svar', async () => {
      const { result, rerender } = await open();
      await act(async () => fetches[0]!.ok());
      await rerender({ id: 'game-2' });
      expect(result.current.scoresState).toBe('waiting');
    });
  });
});
