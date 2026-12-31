// The bar with the buttons at the bottom of a screen: does it stand still, or does it
// scroll with the page?
//
// With the largest text a bar can grow past the room it has. It then covered the page,
// and on a small iPhone its own button: nobody could start a league round.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { LayoutChangeEvent, ScrollView } from 'react-native';
import { useStackedText } from '../lib/useStackedText';

/** The most a fixed bar may take of the height between the top and the bottom menu, with large text. */
export const FIXED_BAR_MAX_SHARE = 1 / 3;

/** Before both are measured the bar stands still, as it does with ordinary text. */
export function barStaysFixed(bar: number, area: number): boolean {
  return area <= 0 || bar <= area * FIXED_BAR_MAX_SHARE;
}

/**
 * Put `onAreaLayout` on the View that holds the page and the bar, and `onBarLayout` on the
 * bar (`onBarHeight` if the bar gives its height itself). While `fixed` is true the bar stands
 * under or over the scroll; otherwise it is the last thing in it. Draw the same bar both
 * places, as wide and as high, or it can jump back and forth between them.
 *
 * With ordinary text the bar always stands still, also when a refusal makes it higher.
 *
 * `notice` is what the bar says when a tap on it went wrong. It stands at the top of the bar.
 * For each new notice the page goes to the end once, or to the top of a bar that is higher
 * than the screen, when the bar is in the page or the notice puts it there. A bar that
 * changes place for another reason leaves the page where it is.
 */
export function useFixedBar(scroll?: RefObject<ScrollView | null>, notice?: unknown) {
  const stacked = useStackedText();
  const [area, setArea] = useState(0);
  /** `top` is where the bar stands in the page, and null while it stands still. */
  const [bar, setBar] = useState<{ height: number; top: number | null }>({ height: 0, top: null });
  const { height, top } = bar;
  const onAreaLayout = useCallback((event: LayoutChangeEvent) => setArea(event.nativeEvent.layout.height), []);
  const onBarHeight = useCallback((next: number) => setBar({ height: next, top: null }), []);
  const fixed = !stacked || barStaysFixed(height, area);
  const onBarLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { height: next, y } = event.nativeEvent.layout;
      setBar({ height: next, top: fixed ? null : y });
    },
    [fixed],
  );
  /**
   * The notice that has not been shown yet, how high the bar was when it came, and if the bar
   * was on its way into the page then.
   */
  const unseen = useRef<{ height: number; moving: boolean } | null>(null);
  const last = useRef<unknown>(null);
  useEffect(() => {
    if (notice !== last.current) {
      last.current = notice;
      unseen.current = notice ? { height, moving: !fixed && top === null } : null;
    } else if (unseen.current?.height === height && !unseen.current.moving) {
      // Something else changed, and the notice left the bar as high as it was: it is shown.
      unseen.current = null;
    }
    if (!unseen.current) return;
    const measured = height !== unseen.current.height;
    if (fixed) {
      // Still fixed at its new height: the notice is in sight, and there is nothing to go to.
      if (measured) unseen.current = null;
      return;
    }
    // Moved into the page, but not drawn there yet.
    if (top === null) return;
    if (height > area) scroll?.current?.scrollTo({ y: top, animated: false });
    else scroll?.current?.scrollToEnd({ animated: false });
    unseen.current.moving = false;
    if (measured) unseen.current = null;
  }, [area, fixed, height, notice, scroll, top]);
  return { fixed, height, onAreaLayout, onBarLayout, onBarHeight };
}
