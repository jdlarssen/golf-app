import { describe, expect, it, vi } from 'vitest';
import { createBriefShare } from './shareBriefly';

// Type A: when an answer is shared, and when it is worked out again. The clock
// is passed in, so no test waits.
describe('createBriefShare', () => {
  const TTL = 15_000;
  /** Works out answers that the test finishes itself, in any order. */
  function rig() {
    let at = 1_000_000;
    const runs: { resolve: (value: string | null) => void; reject: (reason: Error) => void }[] = [];
    const work = vi.fn(() => new Promise<string | null>((resolve, reject) => runs.push({ resolve, reject })));
    const share = createBriefShare<string>({ ttlMs: TTL, now: () => at });
    return { runs, work, ask: (key = 'a') => share(key, work), wait: (ms: number) => (at += ms) };
  }

  it('counts the age from the start of the work, not from the answer', async () => {
    const { runs, work, ask, wait } = rig();
    const first = ask();
    wait(TTL - 1);
    runs[0].resolve('one');
    await expect(first).resolves.toBe('one');
    await expect(ask()).resolves.toBe('one');
    wait(1);
    const next = ask();
    runs[1].resolve('two');
    await expect(next).resolves.toBe('two');
    expect(work).toHaveBeenCalledTimes(2);
  });

  it('works it out again when the clock has gone back', () => {
    const { work, ask, wait } = rig();
    void ask();
    wait(-1);
    void ask();
    expect(work).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['fails', (run: ReturnType<typeof rig>['runs'][number]) => run.reject(new Error('boom'))],
    ['answers null', (run: ReturnType<typeof rig>['runs'][number]) => run.resolve(null)],
  ])('old work that %s late does not remove the newer answer', async (_label, end) => {
    const { runs, work, ask, wait } = rig();
    const old = ask().catch(() => null);
    wait(TTL);
    const newer = ask();
    end(runs[0]);
    await old;
    runs[1].resolve('two');
    await expect(newer).resolves.toBe('two');
    await expect(ask()).resolves.toBe('two');
    expect(work).toHaveBeenCalledTimes(2);
  });

  it('keeps two keys apart', async () => {
    const { runs, ask } = rig();
    const [a, b] = [ask('a'), ask('b')];
    runs[1].resolve('for b');
    runs[0].resolve('for a');
    await expect(Promise.all([a, b])).resolves.toEqual(['for a', 'for b']);
  });
});
