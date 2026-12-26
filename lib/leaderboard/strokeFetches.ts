/** The first fetch waits this long, so a burst of strokes becomes one fetch. */
const BURST_MS = 300;
/** The shortest time from one fetch to the next one that strokes ask for. */
const STROKE_FETCH_GAP_MS = 15_000;

/**
 * When a board on the web fetches new numbers. A fetch works out the whole
 * board again, so one open page must not cost one fetch per stroke.
 *
 * - `onStroke`: the first stroke is fetched after 300 ms. The ones that follow
 *   are gathered until 15 seconds after the last fetch made here. The last
 *   stroke is always fetched.
 * - `catchUp`: for everything we may have missed (back to the tab, network
 *   back, channel joined again). Does not wait the 15 seconds.
 * - `stop`: drops a fetch that is waiting.
 */
export function strokeFetches(refresh: () => void) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  // `performance.now()`, not the clock on the phone, which can be set back.
  let nextFetchAt = 0;
  const stop = () => {
    if (timer) clearTimeout(timer);
  };
  const onStroke = () => {
    stop();
    timer = setTimeout(() => {
      nextFetchAt = performance.now() + STROKE_FETCH_GAP_MS;
      refresh();
    }, Math.max(BURST_MS, nextFetchAt - performance.now()));
  };
  const catchUp = () => {
    // First, so a stroke right after does not bring the wait back.
    nextFetchAt = 0;
    onStroke();
  };
  return { onStroke, catchUp, stop };
}
