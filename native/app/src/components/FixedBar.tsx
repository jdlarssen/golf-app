// The bar with the buttons at the bottom of a screen: does it stand still, or does it
// scroll with the page?
//
// With the largest text a bar can grow past the room it has. It then covered the page,
// and on a small iPhone its own button: nobody could start a league round.
import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { LayoutChangeEvent, ScrollView } from 'react-native';

/** The most a fixed bar may take of the height between the top and the bottom menu. */
export const FIXED_BAR_MAX_SHARE = 1 / 3;

/** Before both are measured the bar stands still, as it does with ordinary text. */
export function barStaysFixed(bar: number, area: number): boolean {
  return area <= 0 || bar <= area * FIXED_BAR_MAX_SHARE;
}

/**
 * Put `onAreaLayout` on the View that holds the page and the bar, and `onBarLayout` on the
 * bar (`onBarHeight` if the bar gives its height itself). While `fixed` is true the bar stands under or over the scroll; otherwise it is the
 * last thing in it. Draw the same bar both places, as wide and as high, or it can jump
 * back and forth between them.
 *
 * `notice` is what the bar says when a tap on it went wrong. It can be the line that makes the
 * bar too high, so the page goes to its end, where the bar and the line are.
 */
export function useFixedBar(scroll?: RefObject<ScrollView | null>, notice?: unknown) {
  const [area, setArea] = useState(0);
  const [height, setHeight] = useState(0);
  const onAreaLayout = useCallback((event: LayoutChangeEvent) => setArea(event.nativeEvent.layout.height), []);
  const onBarHeight = useCallback((next: number) => setHeight(next), []);
  const onBarLayout = useCallback((event: LayoutChangeEvent) => setHeight(event.nativeEvent.layout.height), []);
  const fixed = barStaysFixed(height, area);
  const says = Boolean(notice);
  useEffect(() => {
    if (says && !fixed) scroll?.current?.scrollToEnd({ animated: false });
  }, [fixed, says, scroll]);
  return { fixed, height, onAreaLayout, onBarLayout, onBarHeight };
}
