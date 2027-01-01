import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Keyboard, ScrollView, Text, View } from 'react-native';
import { SearchScrollView } from './KeyboardInset';
import { NoticeText } from './NoticeText';

// #3044: a button low on the screen wrote its refusal under itself, behind the bottom menu.
// The page is 600 high here, and the message is 36 high.
describe('NoticeText', () => {
  let scrollTo: jest.SpyInstance;
  beforeEach(() => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => undefined);
    scrollTo.mockClear();
  });
  afterEach(() => jest.restoreAllMocks());

  async function page({
    y,
    scrolled = 0,
    bar = 0,
    height = 600,
    still = false,
  }: {
    y: number;
    scrolled?: number;
    bar?: number;
    height?: number;
    still?: boolean;
  }) {
    const element = (text: string) => (
      <SearchScrollView testID="page" contentContainerStyle={{ paddingBottom: bar }}>
        <View>
          <Text>Lever</Text>
          <NoticeText testID="notice" still={still}>
            {text}
          </NoticeText>
        </View>
      </SearchScrollView>
    );
    const view = await render(element('Fikk ikke levert kortet. Prøv igjen.'));
    const list = screen.getByTestId('page');
    // jest's ScrollView does not fill in `innerViewRef` the way the real one does.
    const content = {};
    list.props.innerViewRef.current = content;
    await fireEvent(list, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 375, height } } });
    await act(async () => list.props.onScroll({ nativeEvent: { contentOffset: { x: 0, y: scrolled } } }));
    const measureLayout = jest.fn((to: unknown, done: (x: number, y: number, w: number, h: number) => void) => {
      if (to === content) done(0, y, 343, 36);
    });
    scrollTo.mockClear();
    const draw = () =>
      fireEvent(screen.getByTestId('notice'), 'layout', {
        nativeEvent: { layout: { x: 0, y: 44, width: 343, height: 36 } },
        currentTarget: { measureLayout },
      });
    await draw();
    return { draw, rewrite: (text: string) => view.rerender(element(text)) };
  }

  it('moves the page so the whole message is over the bottom edge, with the button right over it', async () => {
    await page({ y: 590 });
    expect(scrollTo).toHaveBeenCalledTimes(1);
    // 590 + 36, and 8 of air, less the 600 the page shows.
    expect(scrollTo).toHaveBeenCalledWith({ y: 34, animated: true });
  });

  it('counts a bar that lies over the page as covered', async () => {
    await page({ y: 500, bar: 90 });
    expect(scrollTo).toHaveBeenCalledWith({ y: 34, animated: true });
  });

  it('leaves the page where it is when the message is in sight', async () => {
    await page({ y: 500 });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('goes up to a message that stands over the top edge', async () => {
    await page({ y: 100, scrolled: 400 });
    expect(scrollTo).toHaveBeenCalledWith({ y: 92, animated: true });
  });

  it('moves the page once per message, and again for a new text', async () => {
    const { draw, rewrite } = await page({ y: 590 });
    await draw();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    await rewrite('Logg inn på nytt og prøv igjen.');
    await draw();
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  // The bottom menu is away while the keyboard is up, so the page is higher then than afterwards.
  describe('the keyboard is up when the message comes', () => {
    const layoutPage = (height: number) =>
      fireEvent(screen.getByTestId('page'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 375, height } } });
    let listeners: Record<string, (() => void)[]>;
    let up: jest.SpyInstance;
    const hidden = () =>
      act(async () => {
        up.mockReturnValue(false);
        for (const call of listeners.keyboardDidHide ?? []) call();
      });
    beforeEach(() => {
      listeners = {};
      up = jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
      jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, call: () => void) => {
        (listeners[event] ??= []).push(call);
        return { remove: () => undefined };
      }) as never);
    });

    it('measures again when the menu is back, and then the page is yours', async () => {
      await page({ y: 590, height: 690 });
      expect(scrollTo).not.toHaveBeenCalled();
      await layoutPage(600);
      expect(scrollTo).toHaveBeenCalledWith({ y: 34, animated: true });
      await hidden();
      scrollTo.mockClear();
      await layoutPage(500);
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it('leaves the page alone when the player has moved it in the meantime', async () => {
      await page({ y: 590, height: 690 });
      await fireEvent(screen.getByTestId('page'), 'scrollBeginDrag', { nativeEvent: {} });
      await layoutPage(600);
      await hidden();
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it('measures again when the keyboard is gone on a page without the menu', async () => {
      await page({ y: 590, scrolled: 0 });
      scrollTo.mockClear();
      await hidden();
      expect(scrollTo).toHaveBeenCalledWith({ y: 34, animated: true });
    });
  });

  it('leaves the page where it is for a message that came by itself', async () => {
    await page({ y: 590, still: true });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('is an ordinary text outside such a page', async () => {
    await render(<NoticeText testID="alone">Fikk ikke levert kortet. Prøv igjen.</NoticeText>);
    await fireEvent(screen.getByTestId('alone'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 1, height: 1 } } });
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
