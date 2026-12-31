// The rule for the bar at the bottom (#3044, `components/FixedBar.tsx`), asked on a drawn screen:
// at 200 of 600 the bar stands still, and at 201 it is the last thing in the page.
import { fireEvent, screen, within } from '@testing-library/react-native';

const height = (value: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 375, height: value } } });

export async function expectBarFollowsTheRule({ area, scroll, bar }: { area: string; scroll: string; bar: string }) {
  const inPage = () => within(screen.getByTestId(scroll)).queryAllByTestId(bar).length;
  await fireEvent(screen.getByTestId(area), 'layout', height(600));
  await fireEvent(screen.getByTestId(bar), 'layout', height(200));
  expect({ inPage: inPage(), drawn: screen.getAllByTestId(bar).length }).toEqual({ inPage: 0, drawn: 1 });
  await fireEvent(screen.getByTestId(bar), 'layout', height(201));
  expect({ inPage: inPage(), drawn: screen.getAllByTestId(bar).length }).toEqual({ inPage: 1, drawn: 1 });
  await fireEvent(screen.getByTestId(bar), 'layout', height(200));
  expect({ inPage: inPage(), drawn: screen.getAllByTestId(bar).length }).toEqual({ inPage: 0, drawn: 1 });
}
