/**
 * `Promise.allSettled` with a ceiling on how many calls are in flight at once.
 *
 * Runs `fn` over `items`, in order, with at most `batchSize` in flight. The next
 * item starts as soon as one settles, so a call that hangs keeps one slot and
 * holds nobody else back. The returned array is index-aligned with `items`:
 * `result[i]` belongs to `items[i]`, so callers can keep matching results
 * against their own recipient list by position, exactly as with a plain
 * `Promise.allSettled(items.map(...))`.
 *
 * Used by the best-effort notification fan-outs (#1544): a club-scale cup has
 * ~150 participants, and firing one DB insert plus one mail per participant in
 * a single burst risks a Vercel timeout mid-flight, leaving the field partly
 * notified. The ceiling trades a little wall-clock time for a bounded burst.
 *
 * Rejections are contained the same way `Promise.allSettled` contains them: a
 * rejected item never stops the others.
 *
 * `batchSize` is clamped to a whole number >= 1 (0, negatives, fractions and
 * NaN all become 1) rather than validated — these are best-effort paths, and a
 * bad size must never throw where a notification would otherwise have been
 * sent.
 */
export async function allSettledInBatches<T, R>(
  items: readonly T[],
  fn: (item: T) => Promise<R>,
  batchSize = 20,
): Promise<PromiseSettledResult<R>[]> {
  const size = Number.isFinite(batchSize) ? Math.max(1, Math.floor(batchSize)) : 1;

  const results = new Array<PromiseSettledResult<R>>(items.length);
  let next = 0;
  const slot = async () => {
    while (next < items.length) {
      const i = next++;
      // The `async` wrapper turns a synchronous throw from `fn` into a rejected
      // result too, so one bad item cannot abort the whole run.
      [results[i]] = await Promise.allSettled([(async () => fn(items[i]!))()]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, slot));
  return results;
}
