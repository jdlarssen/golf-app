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
 * `notice` is what the bar says when a tap on it went wrong. The page goes to its end once
 * for each new notice, when the bar is in the page or the notice puts it there. A bar that
 * changes place for another reason leaves the page where it is.
 */
export function useFixedBar(scroll?: RefObject<ScrollView | null>, notice?: unknown) {
  const stacked = useStackedText();
  const [area, setArea] = useState(0);
  const [height, setHeight] = useState(0);
  const onAreaLayout = useCallback((event: LayoutChangeEvent) => setArea(event.nativeEvent.layout.height), []);
  const onBarHeight = useCallback((next: number) => setHeight(next), []);
  const onBarLayout = useCallback((event: LayoutChangeEvent) => setHeight(event.nativeEvent.layout.height), []);
  const fixed = !stacked || barStaysFixed(height, area);
  /** The notice that has not been shown yet, and how high the bar was without it. */
  const unseen = useRef<{ notice: unknown; height: number } | null>(null);
  const last = useRef<unknown>(null);
  useEffect(() => {
    if (notice !== last.current) {
      last.current = notice;
      unseen.current = notice ? { notice, height } : null;
    }
    if (!unseen.current) return;
    if (!fixed) scroll?.current?.scrollToEnd({ animated: false });
    // Still fixed at its new height: the notice is in sight, and there is nothing to go to.
    if (!fixed || height !== unseen.current.height) unseen.current = null;
  }, [fixed, height, notice, scroll]);
  return { fixed, height, onAreaLayout, onBarLayout, onBarHeight };
}
