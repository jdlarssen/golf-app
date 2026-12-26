/**
 * Works an answer out once for everyone who asks within `ttlMs`, also while the
 * work is under way. Held per server instance. Only for answers that are the same
 * for everyone, and the caller checks access first. The age counts by the clock
 * from when the work started (Vercel pauses the instance, so no timer), and an
 * answer past its age is never given. A failure or `null` is not kept.
 *
 * Not `unstable_cache`, which gives an old answer whatever its age. Not plain
 * `'use cache'`, which Vercel does not keep.
 */
export function createBriefShare<T>({ ttlMs, now = () => Date.now() }: { ttlMs: number; now?: () => number }) {
  const held = new Map<string, { startedAt: number; answer: Promise<T | null> }>();
  return (key: string, work: () => Promise<T | null>): Promise<T | null> => {
    const at = now();
    const fresh = (entry: { startedAt: number }) => at >= entry.startedAt && at - entry.startedAt < ttlMs;
    const hit = held.get(key);
    if (hit && fresh(hit)) return hit.answer;
    for (const [oldKey, old] of held) if (!fresh(old)) held.delete(oldKey);
    const entry = { startedAt: at, answer: work() };
    held.set(key, entry);
    const drop = () => held.get(key) === entry && held.delete(key);
    entry.answer.then((value) => value === null && drop(), drop);
    return entry.answer;
  };
}
