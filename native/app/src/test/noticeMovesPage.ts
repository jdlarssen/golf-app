import { act, fireEvent, screen } from '@testing-library/react-native';
import { ScrollView } from 'react-native';

/** Lays out a message far below what the page shows. Did the page go to it? (`NoticeText`, #3044) */
export async function noticeMovesPage(pageTestID: string, noticeTestID: string): Promise<boolean> {
  const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => undefined);
  const page = screen.getByTestId(pageTestID);
  // jest's ScrollView does not fill in `innerViewRef` the way the real one does.
  await act(async () => {
    page.props.innerViewRef.current = {};
  });
  await fireEvent(page, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 375, height: 600 } } });
  scrollTo.mockClear();
  await fireEvent(screen.getByTestId(noticeTestID), 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: 343, height: 36 } },
    currentTarget: {
      measureLayout: (_to: unknown, done: (x: number, y: number, w: number, h: number) => void) => done(0, 5000, 343, 36),
    },
  });
  const moved = scrollTo.mock.calls.length > 0;
  scrollTo.mockRestore();
  return moved;
}
