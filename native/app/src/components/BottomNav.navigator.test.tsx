// #3101: bunnmenyen i en ekte navigator (Type C). Ruteren, native-stack og
// `TabBarFrame` er ekte; skjermene er stubber, unntatt Klubbhuset og «Ny bane», der
// veien tilbake etter en lagret bane er det som testes. `goBack()` er det Androids
// tilbakeknapp sender. Selve trykket på telefonen står i tapptesten.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchCourseForChange, saveCourseChange } from '../data/courseChange';
import { createCourse } from '../data/createCourse';
import { fetchOwnCourses } from '../data/courses';
import { fetchInboxUnreadCount } from '../data/inbox';
import { ENABLED_TABS } from '../lib/tabBar';
import type { RootStackParamList } from '../navigation';
import { CreateCourse } from '../screens/CreateCourse';
import { Courses } from '../screens/Courses';
import { Klubbhus } from '../screens/Klubbhus';
import { SessionProvider } from '../session';
import { TabBarFrame } from './BottomNav';
import { useTabBarHeight, useTabBarPlaced, useWindowInsets } from './windowInsets';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('../data/syncTriggers', () => ({
  ...require('../test/syncTriggersMock'),
  isDeviceOnline: () => true,
}));
jest.mock('../data/inbox', () => ({ fetchInboxUnreadCount: jest.fn(async () => 0) }));
jest.mock('../data/courses', () => ({ fetchOwnCourses: jest.fn(async () => []) }));
jest.mock('../data/createGame', () => ({
  fetchCourses: jest.fn(async () => [
    { id: 'c-losby', name: 'Losby Golfklubb', tees: [{ id: 't1', name: 'Gul' }] },
    { id: 'c-byneset', name: 'Byneset North', tees: [{ id: 't2', name: 'Gul' }, { id: 't3', name: 'Rød' }] },
  ]),
}));
jest.mock('../data/similarCourses', () => ({ fetchSimilarCourses: jest.fn(async () => []) }));
jest.mock('../data/createCourse', () => ({ createCourse: jest.fn() }));
jest.mock('../data/courseChange', () => ({ fetchCourseForChange: jest.fn(), saveCourseChange: jest.fn() }));
// Tastaturet: jest har ingen, så testen sier selv når det er oppe.
const mockKeyboard = { shown: false };
jest.mock('./KeyboardInset', () => ({
  ...jest.requireActual('./KeyboardInset'),
  useKeyboardShown: () => mockKeyboard.shown,
}));

const Stack = createNativeStackNavigator<RootStackParamList>();
const ref = createNavigationContainerRef<RootStackParamList>();

let homeMounts = 0;
const HomeStub = () => {
  useEffect(() => {
    homeMounts += 1;
  }, []);
  return <View testID="home-stub" />;
};
/**
 * Skriver luften skjermen får nederst, det et ark får (`useWindowInsets`), og menyens
 * høyde, så testen ser hva menyen gjør med dem.
 */
const Stub = ({ route }: { route: { name: string } }) => {
  const insets = useSafeAreaInsets();
  const sheet = useWindowInsets();
  const bar = useTabBarHeight();
  const placed = useTabBarPlaced();
  return (
    <Text testID={`stub-${route.name}`}>{`bottom:${insets.bottom} sheet:${sheet.bottom} bar:${bar}${placed ? ' menu' : ''}`}</Text>
  );
};

const shipped = { ...ENABLED_TABS };
beforeEach(() => {
  homeMounts = 0;
  (fetchOwnCourses as jest.Mock).mockResolvedValue([]);
  mockKeyboard.shown = false;
  Object.assign(ENABLED_TABS, { clubhouse: true });
});
afterEach(() => Object.assign(ENABLED_TABS, shipped));

async function renderApp() {
  await render(
    <SafeAreaProvider
      initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } }}
    >
      <SessionProvider value={{ userId: 'me', email: 'kari@example.test' }}>
        <NavigationContainer ref={ref}>
          <TabBarFrame navigationRef={ref}>
            <Stack.Navigator>
              <Stack.Screen name="Home" component={HomeStub} />
              <Stack.Screen name="GameHome" component={Stub} />
              <Stack.Screen name="Hole" component={Stub} />
              <Stack.Screen name="CreateGame" component={Stub} />
              <Stack.Screen name="CreateCup" component={Stub} />
              <Stack.Screen name="Profile" component={Stub} />
              <Stack.Screen name="EditProfile" component={Stub} />
              <Stack.Screen name="Inbox" component={Stub} />
              <Stack.Screen name="League" component={Stub} />
              <Stack.Screen name="EndGame" component={Stub} />
              <Stack.Screen name="Leaderboard" component={Stub} />
              <Stack.Screen name="Klubbhus" component={Klubbhus} />
              <Stack.Screen name="Courses" component={Courses} />
              <Stack.Screen name="Toppliste" component={Stub} />
              <Stack.Screen name="CreateCourse" component={CreateCourse} />
            </Stack.Navigator>
          </TabBarFrame>
        </NavigationContainer>
      </SessionProvider>
    </SafeAreaProvider>,
  );
}

const stack = () => ref.getRootState()?.routes.map((route) => route.name);
const selected = () =>
  within(screen.getByTestId('bottom-nav'))
    .getAllByRole('tab')
    .filter((tab) => tab.props.accessibilityState?.selected)
    .map((tab) => tab.props.testID as string);

async function go<N extends keyof RootStackParamList>(...args: [N, RootStackParamList[N]?]) {
  await act(async () => {
    (ref.navigate as (name: N, params?: RootStackParamList[N]) => void)(...args);
  });
}

it('menyen står på Hjem med Hjem, Klubbhuset og Profil, og Hjem er markert', async () => {
  await renderApp();
  const tabs = within(await screen.findByTestId('bottom-nav')).getAllByRole('tab');
  expect(tabs.map((tab) => tab.props.accessibilityLabel)).toEqual(['Hjem', 'Klubbhuset', 'Profil']);
  expect(selected()).toEqual(['tab-home']);
});

it('appens fanevalg gir menyen med Hjem, Klubbhuset og Profil (PR 2)', async () => {
  Object.assign(ENABLED_TABS, shipped);
  await renderApp();
  const tabs = within(await screen.findByTestId('bottom-nav')).getAllByRole('tab');
  expect(tabs.map((tab) => tab.props.accessibilityLabel)).toEqual(['Hjem', 'Klubbhuset', 'Profil']);
});

it('med Klubbhuset av er det ingen meny', async () => {
  Object.assign(ENABLED_TABS, { clubhouse: false });
  await renderApp();
  await screen.findByTestId('home-stub');
  expect(screen.queryByTestId('bottom-nav')).toBeNull();
});

it('Profil fra spillets side gir [Hjem, Profil], og tilbake går til Hjem', async () => {
  await renderApp();
  await go('GameHome', { gameId: 'g1' });
  expect(selected()).toEqual(['tab-home']);
  const homeKey = ref.getRootState()?.routes[0]?.key;

  await fireEvent.press(screen.getByTestId('tab-profile'));
  expect(stack()).toEqual(['Home', 'Profile']);
  expect(ref.getRootState()?.routes[0]?.key).toBe(homeKey);
  expect(selected()).toEqual(['tab-profile']);

  await act(async () => {
    ref.goBack();
  });
  expect(stack()).toEqual(['Home']);
  expect(homeMounts).toBe(1);
});

it('Hjem fra Profil gir [Hjem] uten at Hjem monteres på nytt', async () => {
  await renderApp();
  await fireEvent.press(await screen.findByTestId('tab-profile'));
  await go('EditProfile');
  expect(selected()).toEqual(['tab-profile']);

  await fireEvent.press(screen.getByTestId('tab-home'));
  expect(stack()).toEqual(['Home']);
  expect(homeMounts).toBe(1);
});

it('et trykk på fanen du står på, gjør ingenting', async () => {
  await renderApp();
  await fireEvent.press(await screen.findByTestId('tab-profile'));
  const before = ref.getRootState();
  await fireEvent.press(screen.getByTestId('tab-profile'));
  expect(ref.getRootState()).toBe(before);
});

it.each(['Hole', 'CreateGame', 'CreateCup'] as const)('menyen står ikke på %s', async (route) => {
  await renderApp();
  await go('GameHome', { gameId: 'g1' });
  expect(screen.getByTestId('bottom-nav')).toBeTruthy();
  if (route === 'Hole') await go('Hole', { gameId: 'g1', holeNumber: 1 });
  else await go(route);
  expect(screen.queryByTestId('bottom-nav')).toBeNull();
});

it('menyen står ikke på «Ny bane»', async () => {
  await renderApp();
  await go('CreateCourse', { returnTo: 'Courses' });
  expect(await screen.findByTestId('create-course-screen')).toBeTruthy();
  expect(screen.queryByTestId('bottom-nav')).toBeNull();
});

it('menyen er borte mens tastaturet er oppe', async () => {
  mockKeyboard.shown = true;
  await renderApp();
  await screen.findByTestId('home-stub');
  expect(screen.queryByTestId('bottom-nav')).toBeNull();
  // Skjermen vet likevel at menyen hører til, og kommer tilbake.
  await go('GameHome', { gameId: 'g1' });
  expect(screen.getByTestId('stub-GameHome')).toHaveTextContent('bottom:0 sheet:34 bar:0 menu');
});

it('menyen tar systemlinja, skjermen over får ingen luft for den i tillegg, og et ark får vinduets', async () => {
  await renderApp();
  await go('GameHome', { gameId: 'g1' });
  await act(async () => {
    fireEvent(screen.getByTestId('bottom-nav'), 'layout', { nativeEvent: { layout: { height: 90 } } });
  });
  expect(screen.getByTestId('stub-GameHome')).toHaveTextContent('bottom:0 sheet:34 bar:90 menu');
  // På hullsiden står ingen meny, og skjermen får systemlinja selv.
  await go('Hole', { gameId: 'g1', holeNumber: 1 });
  expect(screen.getByTestId('stub-Hole')).toHaveTextContent('bottom:34 sheet:34 bar:0');
});

it('over en skjerm uten meny står ingen meny: veiviseren under «Rediger profil»', async () => {
  await renderApp();
  await go('CreateGame');
  await go('EditProfile');
  expect(stack()).toEqual(['Home', 'CreateGame', 'EditProfile']);
  expect(screen.queryByTestId('bottom-nav')).toBeNull();
  await act(async () => {
    ref.goBack();
  });
  await act(async () => {
    ref.goBack();
  });
  expect(screen.getByTestId('bottom-nav')).toBeTruthy();
});

it('tavla åpnet fra hullsiden har menyen, og Hjem gir [Hjem]', async () => {
  await renderApp();
  await go('GameHome', { gameId: 'g1' });
  await go('Hole', { gameId: 'g1', holeNumber: 7 });
  expect(screen.queryByTestId('bottom-nav')).toBeNull();
  await go('Leaderboard', { gameId: 'g1' });
  expect(stack()).toEqual(['Home', 'GameHome', 'Hole', 'Leaderboard']);
  expect(selected()).toEqual(['tab-home']);
  await fireEvent.press(screen.getByTestId('tab-home'));
  expect(stack()).toEqual(['Home']);
  expect(homeMounts).toBe(1);
});

it('menyen står ikke på «Avslutt runden», som sperrer tilbake mens du bekrefter', async () => {
  await renderApp();
  await go('GameHome', { gameId: 'g1' });
  await go('EndGame', { gameId: 'g1' });
  expect(screen.queryByTestId('bottom-nav')).toBeNull();
});

it('en skjerm åpnet utenfra (varsel, lenke) får riktig fane markert', async () => {
  await renderApp();
  await go('League', { leagueId: 'l1' });
  expect(selected()).toEqual(['tab-home']);
  await go('EditProfile');
  expect(selected()).toEqual(['tab-profile']);
});

it('Innboks som fane: prikken følger tallet fra serveren', async () => {
  Object.assign(ENABLED_TABS, { inbox: true });
  (fetchInboxUnreadCount as jest.Mock).mockResolvedValue(2);
  await renderApp();
  expect(await screen.findByTestId('tab-inbox-dot')).toBeTruthy();
  expect(screen.getByTestId('tab-inbox').props.accessibilityLabel).toBe('Innboks, 2 uleste');

  await fireEvent.press(screen.getByTestId('tab-inbox'));
  expect(stack()).toEqual(['Home', 'Inbox']);
  expect(selected()).toEqual(['tab-inbox']);
});

describe('Klubbhuset', () => {
  // Fanen åpner menyen, og «Baner» er raden som fører til banesiden.
  async function openCourses() {
    await renderApp();
    await fireEvent.press(await screen.findByTestId('tab-clubhouse'));
    await fireEvent.press(await screen.findByTestId('klubbhus-row-courses'));
  }

  it('fanen åpner Klubbhuset, markert, med menyen', async () => {
    await renderApp();
    await fireEvent.press(await screen.findByTestId('tab-clubhouse'));
    expect(stack()).toEqual(['Home', 'Klubbhus']);
    expect(selected()).toEqual(['tab-clubhouse']);
    expect(await screen.findByRole('header', { name: 'Klubbhuset' })).toBeTruthy();
    expect(screen.getByTestId('klubbhus-section-club')).toBeTruthy();
  });

  it('«Baner» åpner banesiden, og Klubbhuset står markert', async () => {
    await openCourses();
    expect(stack()).toEqual(['Home', 'Klubbhus', 'Courses']);
    expect(selected()).toEqual(['tab-clubhouse']);
    expect(await screen.findByTestId('klubbhus-add-course')).toBeTruthy();
  });

  it('Topplista åpnet fra Klubbhuset har Klubbhuset markert', async () => {
    await renderApp();
    await fireEvent.press(await screen.findByTestId('tab-clubhouse'));
    await fireEvent.press(await screen.findByTestId('klubbhus-row-toppliste'));
    expect(stack()).toEqual(['Home', 'Klubbhus', 'Toppliste']);
    expect(selected()).toEqual(['tab-clubhouse']);
  });

  it('«Bruk denne» i «Ny bane» fra banesiden fører tilbake til banesiden', async () => {
    const { fetchSimilarCourses } = require('../data/similarCourses') as { fetchSimilarCourses: jest.Mock };
    fetchSimilarCourses.mockResolvedValueOnce([
      { id: 'c-losby', name: 'Losby Golfklubb', holeCount: 18, par: 72, teeCount: 1, roundCount: 3 },
    ]);
    await openCourses();
    await fireEvent.press(await screen.findByTestId('klubbhus-add-course'));
    await fireEvent.changeText(await screen.findByTestId('course-name'), 'Losby');
    await fireEvent.press(await screen.findByTestId('similar-course-c-losby', {}, { timeout: 2000 }));
    expect(stack()).toEqual(['Home', 'Klubbhus', 'Courses']);
    expect(selected()).toEqual(['tab-clubhouse']);
  });

  it('et trykk på en bane åpner «Rett banen», og svaret står som kvittering på banesiden (PR 2)', async () => {
    (fetchOwnCourses as jest.Mock).mockResolvedValue([
      { id: 'c-losby', name: 'Losby Golfklubb', holeCount: 18, par: 72, teeCount: 1 },
    ]);
    (fetchCourseForChange as jest.Mock).mockResolvedValueOnce({
      mode: 'propose',
      pendingSince: null,
      layout: {
        name: 'Losby Golfklubb',
        nineHoles: false,
        holes: Array.from({ length: 18 }, (_, i) => ({
          hole_number: i + 1,
          par_mens: 4,
          par_ladies: 4,
          par_juniors: 4,
          stroke_index: i + 1,
        })),
        teeBoxes: [
          {
            id: 't1',
            name: 'Gul',
            color: 'yellow',
            length_meters: null,
            slope_mens: 125,
            course_rating_mens: 70.5,
            par_total_mens: 72,
            slope_ladies: null,
            course_rating_ladies: null,
            par_total_ladies: null,
            slope_juniors: null,
            course_rating_juniors: null,
            par_total_juniors: null,
          },
        ],
      },
    });
    (saveCourseChange as jest.Mock).mockResolvedValueOnce({ ok: true, mode: 'proposed' });
    await openCourses();
    await fireEvent.press(await screen.findByTestId('klubbhus-course-c-losby'));
    expect(stack()).toEqual(['Home', 'Klubbhus', 'Courses', 'CreateCourse']);
    expect(screen.queryByTestId('bottom-nav')).toBeNull();

    await fireEvent.changeText(await screen.findByTestId('course-name'), 'Losby GK');
    await fireEvent.press(screen.getByTestId('course-save'));

    expect(stack()).toEqual(['Home', 'Klubbhus', 'Courses']);
    expect(await screen.findByTestId('courses-notice-course_proposed')).toBeTruthy();
    expect(selected()).toEqual(['tab-clubhouse']);
  });

  it('«Legg til en bane» lagrer og fører tilbake til banesiden, med banen i lista', async () => {
    (createCourse as jest.Mock).mockResolvedValueOnce({ ok: true, courseId: 'c-new' });
    await openCourses();
    expect(await screen.findByTestId('klubbhus-own-empty')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('klubbhus-add-course'));
    expect(stack()).toEqual(['Home', 'Klubbhus', 'Courses', 'CreateCourse']);
    await fireEvent.changeText(await screen.findByTestId('course-name'), 'Ny bane');
    for (let hole = 1; hole <= 18; hole++) {
      await fireEvent.changeText(screen.getByTestId(`course-index-1-${hole}`), String(hole));
    }
    await fireEvent.press(screen.getByTestId('tee-chip-yellow'));
    await fireEvent.changeText(screen.getByTestId('tee-0-slope-mens'), '125');
    await fireEvent.changeText(screen.getByTestId('tee-0-cr-mens'), '70,5');

    (fetchOwnCourses as jest.Mock).mockResolvedValue([
      { id: 'c-new', name: 'Ny bane', holeCount: 18, par: 72, teeCount: 1 },
    ]);
    await fireEvent.press(screen.getByTestId('course-save'));

    expect(stack()).toEqual(['Home', 'Klubbhus', 'Courses']);
    expect(await screen.findByTestId('klubbhus-course-c-new')).toHaveTextContent('Ny bane18 hull · par 72 · 1 tee');
    expect(selected()).toEqual(['tab-clubhouse']);
  });
});
