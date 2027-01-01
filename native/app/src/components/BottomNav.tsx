// native/app/src/components/BottomNav.tsx
// #3101: bunnmenyen, som nettets `components/ui/BottomNav.tsx`. Hvilke faner som
// finnes, hvor menyen står og hvilken fane som er markert, avgjør `lib/tabBar.ts`.
//
// Menyen står under stakken, ikke i en fane-navigator (`TabBarFrame`). Stakken
// krymper når menyen står, så ingen skjerm ruller under den. Menyen legger selv
// på systemlinja nederst (hjemindikatoren, navigasjonslinja), og skjermene i
// stakken får 0 der så lenge den står. Ellers fikk de luften to ganger.
//
// Et trykk bytter stakken til fanens (`tabRoutes`). Hjem beholder nøkkelen sin og
// monteres ikke på nytt. Står du alt på fanens forside, skjer ingenting.
//
// Menyen er borte mens tastaturet er oppe, så den aldri står over tastaturet.
//
// Et ark (`Modal`) arver luften fra skjermen det åpnes fra, altså 0 nederst mens
// menyen står. Arkene leser vinduets egen luft med `useWindowInsets`. En skjerm som
// regner i vinduets mål, trekker fra menyens høyde (`useTabBarHeight`).
//
// Innboks-fanen har gull prikk når noe er ulest, uten tall, som på nettet. Tallet
// hentes når skjermen øverst skifter og når appen kommer i forgrunnen, som
// konvolutten på Hjem. Står Innboks av, hentes ingenting.
import type { NavigationContainerRefWithCurrent } from '@react-navigation/native';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchInboxUnreadCount } from '../data/inbox';
import { addForegroundListener } from '../data/syncTriggers';
import { inboxButtonLabel } from '../lib/inboxCopy';
import {
  ENABLED_TABS,
  TAB_TEXT,
  activeTab,
  showsTabBar,
  tabRoutes,
  visibleTabs,
  type TabKey,
} from '../lib/tabBar';
import type { RootStackParamList } from '../navigation';
import { FONTS, interLine, useTheme } from '../theme';
import { useKeyboardShown } from './KeyboardInset';
import { RemountOnTextScale } from './RemountOnTextScale';
import { TabBarHeightProvider, WindowInsetsProvider } from './windowInsets';
import { Tap } from './Tap';
import { HjemIcon, KlubbhusIcon, KonvoluttIcon, ProfilIcon, type IconProps } from './icons/Icons';

const ICONS: Record<TabKey, ComponentType<IconProps>> = {
  home: HjemIcon,
  inbox: KonvoluttIcon,
  clubhouse: KlubbhusIcon,
  profile: ProfilIcon,
};

/** «Klubbhuset» er 61 pt bredt og får plass i en firedel av 320 pt opp til 1,31. */
const LABEL_TEXT_CAP = 1.3;

/** Selve menyen. Hvilke faner, hvilken som er markert og tallet kommer utenfra. */
export function BottomNav({
  tabs,
  active,
  unread,
  onPress,
  onHeight,
}: {
  tabs: readonly TabKey[];
  active: TabKey;
  unread: number;
  onPress: (key: TabKey) => void;
  onHeight?: (height: number) => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={TAB_TEXT.ariaLabel}
      style={[
        styles.bar,
        { backgroundColor: colors.surface, borderTopColor: colors.border, paddingBottom: insets.bottom },
      ]}
      onLayout={onHeight ? (event) => onHeight(event.nativeEvent.layout.height) : undefined}
      testID="bottom-nav"
    >
      {tabs.map((key) => {
        const Icon = ICONS[key];
        const selected = key === active;
        const color = selected ? colors.primary : colors.muted;
        const dot = key === 'inbox' && unread > 0;
        return (
          <Tap
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={key === 'inbox' ? inboxButtonLabel(unread) : TAB_TEXT[key]}
            onPress={() => onPress(key)}
            style={styles.tab}
            testID={`tab-${key}`}
          >
            <View>
              <Icon color={color} size={24} />
              {dot ? (
                <View
                  pointerEvents="none"
                  style={[styles.dot, { backgroundColor: colors.accent, borderColor: colors.surface }]}
                  testID="tab-inbox-dot"
                />
              ) : null}
            </View>
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={LABEL_TEXT_CAP}
              style={[styles.label, { color }, selected ? styles.labelActive : null]}
            >
              {TAB_TEXT[key]}
            </Text>
          </Tap>
        );
      })}
    </View>
  );
}

type ContainerRef = NavigationContainerRefWithCurrent<RootStackParamList>;

/**
 * Stakken med menyen under. Lytter på navigatoren for skjermen øverst, og
 * bytter stakken når en fane trykkes.
 */
export function TabBarFrame({
  navigationRef,
  children,
}: {
  navigationRef: ContainerRef;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardShown();
  // Navnene i stakken, nederst først, som én streng, så samme stakk ikke tegner på nytt.
  const readStack = useCallback(() => {
    if (!navigationRef.isReady()) return '';
    const state = navigationRef.getRootState();
    return state ? state.routes.slice(0, state.index + 1).map((route) => route.name).join('/') : '';
  }, [navigationRef]);
  const [stackKey, setStackKey] = useState(readStack);
  const stack = useMemo(() => (stackKey === '' ? [] : stackKey.split('/')), [stackKey]);
  const routeName = stack.at(-1);
  useEffect(() => {
    const read = () => setStackKey(readStack());
    const offState = navigationRef.addListener('state', read);
    const offReady = navigationRef.addListener('ready', read);
    if (navigationRef.isReady()) read();
    return () => {
      offState();
      offReady();
    };
  }, [navigationRef, readStack]);

  const tabs = visibleTabs(ENABLED_TABS);
  const placed = showsTabBar(stack, ENABLED_TABS);
  const [barHeight, setBarHeight] = useState(0);
  const shownHeight = placed && !keyboard ? barHeight : 0;
  const withInbox = placed && tabs.includes('inbox');
  // Samme objekt så lenge ingenting endres, så skjermene ikke tegnes på nytt ved hvert skifte.
  const stackInsets = useMemo(() => (placed ? { ...insets, bottom: 0 } : insets), [insets, placed]);

  const [unread, setUnread] = useState(0);
  const latestUnread = useRef(0);
  const refreshUnread = useCallback(() => {
    // Bare det siste svaret teller; et kall som feiler, lar tallet stå.
    const call = ++latestUnread.current;
    void fetchInboxUnreadCount().then((count) => {
      if (count !== null && call === latestUnread.current) setUnread(count);
    });
  }, []);
  useEffect(() => {
    if (withInbox) refreshUnread();
  }, [withInbox, routeName, refreshUnread]);
  useEffect(() => (withInbox ? addForegroundListener(refreshUnread) : undefined), [withInbox, refreshUnread]);

  const onPress = (key: TabKey) => {
    const state = navigationRef.getRootState();
    const names = tabRoutes(key);
    const current = state?.routes.slice(0, state.index + 1).map((route) => route.name) ?? [];
    if (current.length === names.length && current.every((name, i) => name === names[i])) return;
    // Hjem beholder nøkkelen, så skjermen står montert som før.
    const home = state?.routes.find((route) => route.name === 'Home');
    const routes = names.map((name) => (name === 'Home' && home ? home : { name }));
    navigationRef.reset({ index: routes.length - 1, routes } as never);
  };

  // Treet er det samme med og uten menyen: et annet tre ville montert hele
  // stakken på nytt, og alt du har åpent, ville forsvunnet.
  return (
    <View style={styles.frame}>
      <WindowInsetsProvider insets={insets}>
        <SafeAreaInsetsContext.Provider value={stackInsets}>
          <TabBarHeightProvider height={shownHeight} placed={placed}>
            <View style={styles.frame}>{children}</View>
          </TabBarHeightProvider>
        </SafeAreaInsetsContext.Provider>
      </WindowInsetsProvider>
      {!placed || keyboard ? null : (
        <RemountOnTextScale>
          <BottomNav
            tabs={tabs}
            active={activeTab(routeName ?? 'Home', ENABLED_TABS)}
            unread={unread}
            onPress={onPress}
            onHeight={setBarHeight}
          />
        </RemountOnTextScale>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1 },
  bar: { flexDirection: 'row', borderTopWidth: 1 },
  // Minst 56 pt høy, som nettets fane (`min-h-[56px]`).
  tab: {
    flex: 1,
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: 8,
  },
  label: { ...interLine(11, 14), fontFamily: FONTS.sansMedium },
  labelActive: { fontFamily: FONTS.sansSemiBold },
  // Nettets prikk: 8 pt med kant i flatens farge, oppe til høyre på ikonet.
  dot: {
    position: 'absolute',
    top: -2,
    right: -4,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
  },
});
