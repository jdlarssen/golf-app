// KeyboardInset (#1954 Del B): the keyboard must never cover the field you type in.
//
// The app draws edge to edge on every Android version: the Expo SDK 57 prebuild
// template sets `edgeToEdgeEnabled=true` in gradle.properties, and Expo removed
// the option to turn it off (`withEdgeToEdge`). Edge to edge,
// `windowSoftInputMode=adjustResize` no longer shrinks the window when the
// keyboard opens: the window stays full height and the keyboard is drawn on top
// of it. On the emulator (API 36) the e-mail field for invitations on the start
// ticket sat under the keyboard (window frame 0–2400 px with the keyboard shown).
//
// This restores what adjustResize used to do, in one place for the whole app:
// the root shrinks by the part of it the keyboard actually covers. A shorter
// ScrollView then scrolls the focused field into view on its own (Android's
// ScrollView does that when its size changes), so no screen needs its own
// keyboard code.
//
// The overlap is measured, not assumed: the root's bottom edge (its own layout)
// minus the keyboard's top edge (`endCoordinates.screenY`, the bottom of the
// visible display frame in ReactRootView). Should a window still be resized by
// the system, the root already ends at the keyboard and the overlap is 0, so the
// keyboard is never subtracted twice. The root is the first view under the
// window, and in a full-screen window (the normal case on a phone) the window
// and the screen share the same origin. Known limit: when the window starts
// below the screen's top, the root's layout bottom is smaller than its real
// bottom on screen. In the lower pane of a usual split screen `covered` comes
// out 0; in a free-form window it comes out too small. There the keyboard can still cover
// a field, as it did before #1954 Del B.
//
// The band the padding opens below the content gets the app's own background;
// otherwise the Activity window (grey or white from DayNight) shows through it
// in dark mode and beside a one-handed keyboard.
//
// iOS gets the same measurement from RN itself: the window does not resize there
// either, and with `automaticallyAdjustKeyboardInsets` the ScrollView measures how
// much of it the keyboard covers and scrolls the focused field into view
// (RCTScrollViewComponentView `_keyboardWillChangeFrame`). A root inset would not
// scroll the field there, so the root is left alone on iOS and every screen with a
// text field spreads KEYBOARD_SCROLL_PROPS on its ScrollView. Android ignores
// `automaticallyAdjustKeyboardInsets`, so the two never add up.
//
// The same props also let the first tap through while the keyboard is up, on both
// platforms (KEYBOARD_TAP_PROPS). The backdrop of a sheet with a text field asks
// `useKeyboardGuard` first, so there the first tap still only closes the keyboard.
//
// A search field is different: the hits stand below it, and lifting only the field
// leaves them behind the keyboard. On iOS such a field goes to the top of the screen
// (`useSearchToTop`), so the hits get all the room the keyboard leaves (#3044).
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import {
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type LayoutChangeEvent,
  type ScrollViewProps,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReduceMotion } from '../lib/useReduceMotion';
import { useTheme } from '../theme';
import { useTabBarPlaced, useWindowInsets } from './windowInsets';

/**
 * #3097 G/J: a tap on a button, card or chip goes through while the keyboard is
 * up; a tap on empty space still closes it. With RN's default (`'never'`) the
 * ScrollView takes the first tap and only closes the keyboard. One such ScrollView
 * above the button in the React tree is enough, and a sheet (Modal) gets its
 * touches through the screen's ScrollView too. So a screen without a text field of
 * its own spreads this when a sheet on it has one, and so does a sheet's own
 * ScrollView, where the sheet's KeyboardAvoidingView does the lifting.
 */
export const KEYBOARD_TAP_PROPS = { keyboardShouldPersistTaps: 'handled' } as const;

/**
 * Spread on the ScrollView of every screen with a text field. iOS keeps the focused
 * field above the keyboard (Android ignores that part and uses KeyboardInset), and
 * the first tap on a button goes through on both.
 */
export const KEYBOARD_SCROLL_PROPS: Pick<
  ScrollViewProps,
  'automaticallyAdjustKeyboardInsets' | 'keyboardShouldPersistTaps'
> = { automaticallyAdjustKeyboardInsets: true, ...KEYBOARD_TAP_PROPS };

/**
 * Whether the software keyboard is up, on both platforms. A screen that pads its
 * scroll content by the bottom safe-area inset drops that inset while it is: the
 * keyboard then covers the system bar, and the measured overlap (Android) or
 * RN's content inset (iOS) already reaches past it.
 */
export function useKeyboardShown(): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    // iOS løfter arkene (KeyboardAvoidingView) på `keyboardWill…`; følger luften
    // `Did…`, hopper arket etter animasjonen. Android har bare `Did…`.
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => setShown(true));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setShown(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return shown;
}

type SearchHold = {
  /** The field is typed in, and the keyboard's top is `keyboardTop` down the screen. */
  hold: (field: View, keyboardTop: number) => void;
  /** The field let go. Does nothing if another field holds the screen by now. */
  release: (field: View) => void;
  show: (from: View, to: View | null, keyboardTop?: number) => void;
  /** Moves the page just far enough to show all of a message. In sight already: nothing moves. */
  showMessage: (message: Measured) => void;
};

/** What is on the page and can say where it stands. */
type Measured = Pick<View, 'measureLayout'>;

const SearchScroll = createContext<SearchHold | null>(null);

/** The air over a search field at the top of the screen. */
const SEARCH_GAP = 8;

/**
 * The ScrollView of a long screen with a search field on it: the field finds it, and
 * stays at its top while you type. Otherwise a ScrollView like any other.
 *
 * While a field is held there is room for a whole screen below the content. Without it
 * a search with few hits makes the page short, the field slides down, and the next hits
 * come behind the keyboard.
 */
export function SearchScrollView({
  ref,
  contentContainerStyle,
  onContentSizeChange,
  onScroll,
  onScrollBeginDrag,
  onLayout,
  ...props
}: ScrollViewProps & { ref?: Ref<ScrollView> }) {
  const scroll = useRef<ScrollView>(null);
  const content = useRef<View>(null);
  const held = useRef<View | null>(null);
  /** Where the field stood the last time it was put at the top; null before the room is drawn. */
  const heldAt = useRef<number | null>(null);
  const scrollY = useRef(0);
  const height = useRef(0);
  const padding = Number(StyleSheet.flatten(contentContainerStyle)?.paddingBottom ?? 0);
  const paddingNow = useRef(padding);
  // Read at the scroll, and not part of `value`: the padding changes as the keyboard opens, and a
  // new `value` would make the search field let go (#3044).
  useEffect(() => {
    paddingNow.current = padding;
  }, [padding]);
  /** The field let go, and the room waits for the screen to get its height back. */
  const letGo = useRef(false);
  const [room, setRoom] = useState(0);
  /** The room the content was last measured with: not the one that is asked for but not drawn. */
  const drawnRoom = useRef(0);
  const menu = useTabBarPlaced();
  const reduceMotion = useReduceMotion();
  useImperativeHandle<ScrollView | null, ScrollView | null>(ref, () => scroll.current, []);

  const toTop = useCallback(
    (y: number) => scroll.current?.scrollTo({ y: Math.max(0, y - SEARCH_GAP), animated: !reduceMotion }),
    [reduceMotion],
  );
  /**
   * What goes to the top when the end of a part is to be in sight. `seen` is how much of the
   * page is not covered: the padding is as high as the bar that stands over the end of it.
   */
  const showsEnd = useCallback(
    (y: number, h: number, seen = height.current - paddingNow.current) => y + h + 2 * SEARCH_GAP - seen,
    [],
  );
  const reveal = useCallback(
    (message: Measured) => {
      const page = content.current;
      if (!page) return;
      message.measureLayout(page, (_x, top, _width, h) => {
        const end = showsEnd(top, h);
        // Higher than the page: the first line is in sight.
        if (scrollY.current < end) toTop(Math.min(end, top));
        else if (scrollY.current > top) toTop(top);
      });
    },
    [showsEnd, toTop],
  );
  /**
   * A message that came while the keyboard was up. The bottom menu is away then, so the page is
   * higher than it will be: the message is measured again when the page has its height back.
   */
  const behindKeyboard = useRef<Measured | null>(null);
  const measure = useCallback((done: (y: number) => void) => {
    if (held.current && content.current) held.current.measureLayout(content.current, (_x, y) => done(y));
  }, []);
  // The bottom menu is away while the keyboard is up. iOS places the page the moment the room
  // goes, so the menu must be back first: otherwise the end of the page is left behind it.
  // `onLayout` says so. Without the menu the height stays the same, and the room goes at once.
  const dropRoom = useCallback(() => {
    if (!letGo.current) return;
    letGo.current = false;
    drawnRoom.current = 0;
    setRoom(0);
  }, []);
  const value = useMemo<SearchHold>(
    () => ({
      hold: (field, keyboardTop) => {
        held.current = field;
        heldAt.current = null;
        letGo.current = false;
        setRoom(keyboardTop);
        measure((y) => {
          // From another field the room is there already, and this scroll goes all the way.
          // The next change of content is then a choice, not the room (see below).
          if (drawnRoom.current === keyboardTop) heldAt.current = y;
          toTop(y);
        });
      },
      release: (field) => {
        if (held.current !== field) return;
        held.current = null;
        letGo.current = true;
        if (!menu || !Keyboard.isVisible()) dropRoom();
      },
      showMessage: (message) => {
        behindKeyboard.current = Keyboard.isVisible() ? message : null;
        reveal(message);
      },
      show: (from, to, keyboardTop) => {
        const page = content.current;
        if (!page) return;
        from.measureLayout(page, (_x, top) => {
          if (!to) return toTop(top);
          const over = (seen?: number) =>
            to.measureLayout(page, (_left, y, _width, h) => toTop(Math.max(top, showsEnd(y, h, seen))));
          if (keyboardTop === undefined) return over();
          page.measureInWindow((_left, y) => over(keyboardTop - (y + scrollY.current)));
        });
      },
    }),
    [dropRoom, measure, menu, reveal, showsEnd, toTop],
  );
  useEffect(() => {
    const hidden = Keyboard.addListener('keyboardDidHide', () => {
      if (behindKeyboard.current) reveal(behindKeyboard.current);
      // On iOS the menu is back by now. On Android it comes after this, and `onLayout` says so.
      if (Platform.OS === 'ios') behindKeyboard.current = null;
    });
    return () => hidden.remove();
  }, [reveal]);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const hidden = Keyboard.addListener('keyboardDidHide', dropRoom);
    return () => hidden.remove();
  }, [dropRoom]);

  return (
    <SearchScroll.Provider value={value}>
      <ScrollView
        scrollEventThrottle={16}
        {...props}
        ref={scroll}
        // RN types this ref without the null that React gives it before the first draw.
        innerViewRef={content as RefObject<View>}
        contentContainerStyle={room > 0 ? [contentContainerStyle, { paddingBottom: room }] : contentContainerStyle}
        onContentSizeChange={(width, height) => {
          onContentSizeChange?.(width, height);
          drawnRoom.current = room;
          // The first time the room is there, so the scroll can go all the way. After that
          // the page moves as far as the field did, when something over it came or went: the
          // field stays at the top, or the hits you have scrolled to stay under your finger.
          measure((y) => {
            const before = heldAt.current;
            heldAt.current = y;
            if (before === null) toTop(y);
            else if (y !== before) scroll.current?.scrollTo({ y: scrollY.current + y - before, animated: false });
          });
        }}
        onScroll={(event) => {
          scrollY.current = event.nativeEvent.contentOffset.y;
          onScroll?.(event);
        }}
        onScrollBeginDrag={(event) => {
          onScrollBeginDrag?.(event);
          // The page is yours to move from here.
          behindKeyboard.current = null;
        }}
        onLayout={(event) => {
          onLayout?.(event);
          height.current = event.nativeEvent.layout.height;
          dropRoom();
          if (behindKeyboard.current) reveal(behindKeyboard.current);
          if (!Keyboard.isVisible()) behindKeyboard.current = null;
        }}
      />
    </SearchScroll.Provider>
  );
}

/**
 * Puts a search field at the top of the screen while you type, so the hits below it
 * are not behind the keyboard. Put `ref` on a View around the field, and `onFocus` and
 * `onBlur` on the field. Outside a `SearchScrollView` nothing moves. iOS only.
 *
 * It waits for `keyboardDidShow`: before that iOS has not made room for the keyboard,
 * and its own scroll to the focused field would come after ours.
 */
export function useSearchToTop() {
  const screen = useContext(SearchScroll);
  const view = useRef<View | null>(null);
  const focused = useRef(false);

  const hold = useCallback(
    (keyboardTop: number) => {
      if (focused.current && view.current) screen?.hold(view.current, keyboardTop);
    },
    [screen],
  );

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const shown = Keyboard.addListener('keyboardDidShow', (e) => hold(e.endCoordinates.screenY));
    return () => shown.remove();
  }, [hold]);

  const onFocus = useCallback(() => {
    focused.current = true;
    // From another field: the keyboard is already up, and no event comes.
    const keyboard = Platform.OS === 'ios' && Keyboard.isVisible() ? Keyboard.metrics() : undefined;
    if (keyboard) hold(keyboard.screenY);
  }, [hold]);
  const onBlur = useCallback(() => {
    focused.current = false;
    if (view.current) screen?.release(view.current);
  }, [screen]);
  // A field that is removed while you type in it gets no `onBlur`.
  const ref = useCallback(
    (node: View | null) => {
      if (node === null && view.current) {
        focused.current = false;
        screen?.release(view.current);
      }
      view.current = node;
    },
    [screen],
  );

  return { ref, onFocus, onBlur };
}

/**
 * Scrolls a part of the screen into sight after a tap: `from` goes to the top, or as much
 * of the part as there is room for with `to` still on the screen. With `keyboardTop`, the
 * room ends where the keyboard begins. Outside a `SearchScrollView` nothing moves.
 */
export function useShowOnScreen(): (from: View | null, to?: View | null, keyboardTop?: number) => void {
  const screen = useContext(SearchScroll);
  return useCallback(
    (from, to = null, keyboardTop) => {
      if (from) screen?.show(from, to, keyboardTop);
    },
    [screen],
  );
}

/** The same for a message that came under its button. `NoticeText` uses it. */
export function useShowMessage(): ((message: Measured) => void) | undefined {
  return useContext(SearchScroll)?.showMessage;
}

/** Before API 30 Android guesses the keyboard from layout changes, so the events are not certain. */
const KEYBOARD_EVENTS_RELIABLE_FROM = 30;

/**
 * For the backdrop of a sheet with a text field: while the keyboard is up, the
 * first tap only closes it, so what the player typed is not lost. Call the returned
 * function first in the handler, and stop when it answers `true`.
 *
 * It reads at the tap, with the rule RN's ScrollView uses (`_keyboardIsDismissible`):
 * a field has focus, and the keyboard is up or may be. Without a focused field there
 * is nothing to close, and the tap goes through.
 */
export function useKeyboardGuard(): () => boolean {
  const shown = useKeyboardShown();
  return useCallback(() => {
    if (TextInput.State.currentlyFocusedInput() == null) return false;
    const unsure = Platform.OS === 'android' && Number(Platform.Version) < KEYBOARD_EVENTS_RELIABLE_FROM;
    if (!shown && !Keyboard.isVisible() && !unsure) return false;
    Keyboard.dismiss();
    return true;
  }, [shown]);
}

/**
 * #1954 D3: bunnluften en rullende skjerm med tekstfelt legger under innholdet
 * for systemlinja (navigasjonslinja på Android, hjemindikatoren på iPhone), og
 * 0 mens tastaturet er oppe. Da dekker tastaturet linja, og luften ville ellers
 * kommet to ganger. Ett hjem for regelen; skjermene legger sin egen base til.
 */
export function useBottomInsetUnlessKeyboard(): number {
  const insets = useSafeAreaInsets();
  const keyboardShown = useKeyboardShown();
  return keyboardShown ? 0 : insets.bottom;
}

/**
 * Det samme for et ark over hele vinduet (#3101): vinduets systemlinje, også mens
 * bunnmenyen står og skjermene under får 0 (`windowInsets.tsx`).
 */
export function useSheetBottomInsetUnlessKeyboard(): number {
  const insets = useWindowInsets();
  const keyboardShown = useKeyboardShown();
  return keyboardShown ? 0 : insets.bottom;
}

export function KeyboardInset({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const [rootBottom, setRootBottom] = useState(0);
  const [keyboardTop, setKeyboardTop] = useState<number | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      setKeyboardTop(e.endCoordinates.screenY);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardTop(null));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const onLayout = (e: LayoutChangeEvent) => {
    const { y, height } = e.nativeEvent.layout;
    setRootBottom(y + height);
  };

  const covered = keyboardTop === null ? 0 : Math.max(0, rootBottom - keyboardTop);

  return (
    <View
      testID="keyboard-inset"
      onLayout={onLayout}
      style={{ flex: 1, paddingBottom: covered, backgroundColor: colors.bg }}
    >
      {children}
    </View>
  );
}
