// The rule for the bar at the bottom of a screen (#3044): with large text it stands still only
// while it takes a third of the height or less.
import { act, renderHook } from '@testing-library/react-native';
import { Dimensions, type LayoutChangeEvent, type ScrollView } from 'react-native';
import { barStaysFixed, useFixedBar } from './FixedBar';

describe('barStaysFixed', () => {
  it('stands still up to a third of the height, and scrolls with the page over that', () => {
    expect(barStaysFixed(200, 600)).toBe(true);
    expect(barStaysFixed(201, 600)).toBe(false);
  });

  it('stands still until the screen is measured', () => {
    expect(barStaysFixed(300, 0)).toBe(true);
  });
});

describe('useFixedBar', () => {
  const before = Dimensions.get('window');
  const text = (fontScale: number) => act(async () => Dimensions.set({ window: { ...before, fontScale } }));
  afterEach(() => act(async () => Dimensions.set({ window: before })));
  const layout = (height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 375, height } } }) as LayoutChangeEvent;

  async function bar(area: number, height: number) {
    const scrollToEnd = jest.fn();
    const scroll = { current: { scrollToEnd } as Partial<ScrollView> as ScrollView };
    const view = await renderHook(({ notice }: { notice: string | null }) => useFixedBar(scroll, notice), {
      initialProps: { notice: null as string | null },
    });
    const measure = (nextArea: number, nextHeight: number) =>
      act(async () => {
        view.result.current.onAreaLayout(layout(nextArea));
        view.result.current.onBarLayout(layout(nextHeight));
      });
    await measure(area, height);
    return { scrollToEnd, measure, say: (notice: string | null) => view.rerender({ notice }), fixed: () => view.result.current.fixed };
  }

  // «Start runde» with a refusal: 247 of 650, over the limit of 217.
  it('stands still at any height with ordinary text', async () => {
    await text(1);
    const { fixed } = await bar(650, 247);
    expect(fixed()).toBe(true);
    await text(1.35);
    expect(fixed()).toBe(false);
  });

  it('goes to the end once for each new notice', async () => {
    await text(1.35);
    const { scrollToEnd, say } = await bar(600, 300);
    expect(scrollToEnd).not.toHaveBeenCalled();
    await say('offline');
    expect(scrollToEnd).toHaveBeenCalledTimes(1);
    await say(null);
    await say('offline');
    expect(scrollToEnd).toHaveBeenCalledTimes(2);
  });

  it('goes to the end when the notice itself makes the bar too high', async () => {
    await text(1.35);
    const { scrollToEnd, say, measure, fixed } = await bar(600, 180);
    await say('offline');
    expect(scrollToEnd).not.toHaveBeenCalled();
    await measure(600, 240);
    expect(fixed()).toBe(false);
    expect(scrollToEnd).toHaveBeenCalledTimes(1);
  });

  // The keyboard comes up and the screen gets lower, long after the notice.
  it('leaves the page alone when only the place of the bar changes', async () => {
    await text(1.35);
    const { scrollToEnd, say, measure, fixed } = await bar(600, 150);
    await say('offline');
    await measure(600, 190);
    await measure(300, 190);
    expect(fixed()).toBe(false);
    await measure(600, 190);
    await measure(300, 190);
    expect(scrollToEnd).not.toHaveBeenCalled();
  });
});
