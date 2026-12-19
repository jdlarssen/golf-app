// #3101: banesiden bak «Baner» i Klubbhuset (Type C). Hva som står, hva søket treffer, og hvor
// «Legg til en bane» fører. Veien tilbake etter en lagret bane står i
// `components/BottomNav.navigator.test.tsx`, i en ekte navigator.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { fetchCourses } from '../data/createGame';
import { fetchOwnCourses } from '../data/courses';
import type { ScreenProps } from '../navigation';
import { SessionProvider } from '../session';
import { Courses } from './Courses';

jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
jest.mock('../supabase', () => require('../test/supabaseMock'));
// Fokus kommer fra navigatoren; her er skjermen alltid i front.
jest.mock('@react-navigation/native', () => {
  const { useEffect } = require('react');
  return {
    ...jest.requireActual('@react-navigation/native'),
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('../data/courses', () => ({ fetchOwnCourses: jest.fn() }));
jest.mock('../data/createGame', () => ({ fetchCourses: jest.fn() }));

const ALL = [
  { id: 'c-losby', name: 'Losby Golfklubb', tees: [{ id: 't1' }] },
  { id: 'c-oslo', name: 'Oslo Golfklubb', tees: [{ id: 't2' }, { id: 't3' }] },
  { id: 'c-byneset', name: 'Byneset North', tees: [{ id: 't4' }] },
  { id: 'c-kloster', name: 'Klosterskogen', tees: [] },
];
const OWN = [
  { id: 'c-byneset', name: 'Byneset North', holeCount: 9, par: 35, teeCount: 2 },
  { id: 'c-losby', name: 'Losby Golfklubb', holeCount: 18, par: 72, teeCount: 1 },
];

beforeEach(() => {
  (fetchCourses as jest.Mock).mockResolvedValue(ALL);
  (fetchOwnCourses as jest.Mock).mockResolvedValue(OWN);
});

async function renderCourses(params?: ScreenProps<'Courses'>['route']['params']) {
  const navigate = jest.fn();
  const setParams = jest.fn();
  const listeners: Record<string, () => void> = {};
  const addListener = (event: string, listener: () => void) => {
    listeners[event] = listener;
    return () => undefined;
  };
  const props = {
    navigation: { navigate, addListener, setParams },
    route: { key: 'courses', name: 'Courses', params },
  } as unknown as ScreenProps<'Courses'>;
  await render(
    <SessionProvider value={{ userId: 'me', email: 'kari@example.test' }}>
      <Courses {...props} />
    </SessionProvider>,
  );
  return { navigate, setParams, listeners };
}

it('har tittelen «Baner», søkefeltet, «Lagt inn av deg» og «Legg til en bane»', async () => {
  await renderCourses();
  expect(screen.getByRole('header', { name: 'Baner' })).toBeTruthy();
  expect(screen.getByTestId('klubbhus-course-search').props.placeholder).toBe('Søk etter bane eller klubb');
  expect(screen.getByRole('header', { name: 'Lagt inn av deg' })).toBeTruthy();
  expect(screen.getByTestId('klubbhus-add-course')).toHaveTextContent('Legg til en bane');
  // Pila til Klubbhuset er navigatorens topp, ikke skjermens.
  expect(screen.queryByLabelText('Tilbake')).toBeNull();
});

it('«Lagt inn av deg» viser dine baner med hull, par og tee-er', async () => {
  await renderCourses();
  const list = await screen.findByTestId('klubbhus-own-courses');
  expect(within(list).getByTestId('klubbhus-course-c-byneset')).toHaveTextContent('Byneset North9 hull · par 35 · 2 tee-er');
  expect(within(list).getByTestId('klubbhus-course-c-losby')).toHaveTextContent('Losby Golfklubb18 hull · par 72 · 1 tee');
  expect(fetchOwnCourses).toHaveBeenCalledWith('me');
});

it('har du ingen baner, står én rolig linje', async () => {
  (fetchOwnCourses as jest.Mock).mockResolvedValue([]);
  await renderCourses();
  expect(await screen.findByTestId('klubbhus-own-empty')).toHaveTextContent('Du har ikke lagt inn noen baner ennå.');
});

it('søket på «los» viser alle baner med «los» i navnet, og tomt søk viser dine igjen', async () => {
  await renderCourses();
  await screen.findByTestId('klubbhus-own-courses');
  await fireEvent.changeText(screen.getByTestId('klubbhus-course-search'), 'los');

  const results = screen.getByTestId('klubbhus-search-results');
  expect(within(results).getByTestId('klubbhus-course-c-losby')).toHaveTextContent('Losby Golfklubb1 tee');
  expect(within(results).getByTestId('klubbhus-course-c-kloster')).toHaveTextContent('Klosterskogen0 tee-er');
  expect(within(results).queryByTestId('klubbhus-course-c-oslo')).toBeNull();
  expect(screen.queryByTestId('klubbhus-own-courses')).toBeNull();
  expect(screen.queryByRole('header', { name: 'Lagt inn av deg' })).toBeNull();

  await fireEvent.changeText(screen.getByTestId('klubbhus-course-search'), '  ');
  expect(screen.getByTestId('klubbhus-own-courses')).toBeTruthy();
  expect(screen.queryByTestId('klubbhus-search-results')).toBeNull();
});

it('et søk uten treff sier det', async () => {
  await renderCourses();
  await fireEvent.changeText(screen.getByTestId('klubbhus-course-search'), 'Stiklestad');
  expect(await screen.findByTestId('klubbhus-no-match')).toHaveTextContent('Ingen baner heter det');
});

it('uten nett står feilen, og «Prøv igjen» henter på nytt', async () => {
  (fetchOwnCourses as jest.Mock).mockRejectedValueOnce(new Error('nett'));
  (fetchCourses as jest.Mock).mockRejectedValueOnce(new Error('nett'));
  await renderCourses();
  expect(await screen.findByTestId('klubbhus-courses-error')).toBeTruthy();

  await act(async () => {
    fireEvent.press(screen.getByTestId('klubbhus-courses-retry'));
  });
  expect(await screen.findByTestId('klubbhus-own-courses')).toBeTruthy();
  expect(screen.queryByTestId('klubbhus-courses-error')).toBeNull();
});

it('et trykk på en bane åpner «Rett banen», fra lista og fra søket (PR 2)', async () => {
  const { navigate } = await renderCourses();
  await fireEvent.press(await screen.findByTestId('klubbhus-course-c-byneset'));
  expect(navigate).toHaveBeenLastCalledWith('CreateCourse', { courseId: 'c-byneset', returnTo: 'Courses' });

  await fireEvent.changeText(screen.getByTestId('klubbhus-course-search'), 'oslo');
  await fireEvent.press(screen.getByTestId('klubbhus-course-c-oslo'));
  expect(navigate).toHaveBeenLastCalledWith('CreateCourse', { courseId: 'c-oslo', returnTo: 'Courses' });
  expect(screen.getByTestId('klubbhus-course-c-oslo').props.accessibilityRole).toBe('button');
});

it.each([
  ['course_saved', 'Banen er lagret', 'Endringen på Losby Golfklubb gjelder fra nå.'],
  ['course_proposed', 'Forslaget er sendt', 'Takk. Admin får beskjed, og du får svar i innboksen.'],
] as const)('kvitteringen %s står øverst på banesiden og nullstilles når du går videre', async (notice, heading, body) => {
  const { setParams, listeners } = await renderCourses({ notice, courseName: 'Losby Golfklubb' });
  const card = screen.getByTestId(`courses-notice-${notice}`);
  expect(card).toHaveTextContent(`${heading}${body}`);
  listeners.blur?.();
  expect(setParams).toHaveBeenCalledWith({ notice: undefined, courseName: undefined });
});

it('«Legg til en bane» åpner «Ny bane» med vei tilbake til banesiden', async () => {
  const { navigate } = await renderCourses();
  await fireEvent.press(screen.getByTestId('klubbhus-add-course'));
  expect(navigate).toHaveBeenCalledWith('CreateCourse', { returnTo: 'Courses' });
});
