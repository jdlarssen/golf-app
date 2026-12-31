// The rule for the bar at the bottom (#3044, `components/FixedBar.tsx`), asked on a drawn screen.
// With large text: at 200 of 600 the bar stands still, and at 201 it is the last thing in the page.
// With ordinary text it stands still at any height, also when a refusal has made it higher.
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Dimensions } from 'react-native';

const height = (value: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 375, height: value } } });

export async function expectBarFollowsTheRule({ area, scroll, bar }: { area: string; scroll: string; bar: string }) {
  const before = Dimensions.get('window');
  const text = (fontScale: number) => act(async () => Dimensions.set({ window: { ...before, fontScale } }));
  const inPage = () => within(screen.getByTestId(scroll)).queryAllByTestId(bar).length;
  const expectInPage = (count: number) =>
    expect({ inPage: inPage(), drawn: screen.getAllByTestId(bar).length }).toEqual({ inPage: count, drawn: 1 });
  await text(1.35);
  await fireEvent(screen.getByTestId(area), 'layout', height(600));
  await fireEvent(screen.getByTestId(bar), 'layout', height(200));
  expectInPage(0);
  await fireEvent(screen.getByTestId(bar), 'layout', height(201));
  expectInPage(1);
  await fireEvent(screen.getByTestId(bar), 'layout', height(200));
  expectInPage(0);
  await text(1);
  await fireEvent(screen.getByTestId(area), 'layout', height(650));
  await fireEvent(screen.getByTestId(bar), 'layout', height(247));
  expectInPage(0);
  await act(async () => Dimensions.set({ window: before }));
}
