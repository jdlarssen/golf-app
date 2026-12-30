// native/app/src/components/round/CoursePositionAsk.test.tsx
// #2464 del 3: kortet «Står du på <bane>?». Telefonens spørsmål kommer først
// etter «Fortsett», og svaret huskes per bane.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikkene heises over importene */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { COURSE_POSITION_KEY_PREFIX, CoursePositionAsk } from './CoursePositionAsk';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest'));

jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  Accuracy: { Low: 2 },
}));
const mockLocation = require('expo-location') as {
  requestForegroundPermissionsAsync: jest.Mock;
  getCurrentPositionAsync: jest.Mock;
  getLastKnownPositionAsync: jest.Mock;
};

const mockConfirmed = jest.fn();
const mockSend = jest.fn();
jest.mock('../../data/coursePositionReport', () => ({
  courseConfirmedByPlayers: (...args: unknown[]) => mockConfirmed(...args),
  sendCoursePositionReport: (...args: unknown[]) => mockSend(...args),
}));

const COURSE = 'course-1';

beforeEach(async () => {
  await AsyncStorage.clear();
  mockConfirmed.mockReset().mockResolvedValue(false);
  mockSend.mockReset().mockResolvedValue('sent');
  mockLocation.requestForegroundPermissionsAsync.mockReset().mockResolvedValue({ granted: true, status: 'granted' });
  mockLocation.getCurrentPositionAsync
    .mockReset()
    .mockResolvedValue({ coords: { latitude: 63.81734, longitude: 11.41455, accuracy: 1200 } });
  mockLocation.getLastKnownPositionAsync.mockReset().mockResolvedValue(null);
});

const NOW = Date.parse('2026-12-22T12:00:00Z');
const ask = (active = true, over: { teeOffAt?: string | null; leagueRound?: boolean } = {}) =>
  render(
    <CoursePositionAsk
      courseId={COURSE}
      courseName="Stiklestad Golfklubb"
      active={active}
      teeOffAt={over.teeOffAt === undefined ? '2026-12-22T10:00:00Z' : over.teeOffAt}
      leagueRound={over.leagueRound ?? false}
      nowMs={NOW}
    />,
  );

describe('CoursePositionAsk', () => {
  it('asks «Står du på <bane>?» in a round on a course the players have not confirmed', async () => {
    await ask();
    expect(await screen.findByText('Står du på Stiklestad Golfklubb?')).toBeTruthy();
    expect(
      screen.getByText('Da kan Tørny vise riktig vær. Vi leser omtrentlig posisjon én gang og lagrer den på kontoen din.'),
    ).toBeTruthy();
    // One button (the owner, 30.12: A). The no is given in the phone's own question.
    expect(screen.getAllByRole('button').map((b) => b.props.testID)).toEqual(['course-position-continue']);
    expect(screen.getByText('Fortsett')).toBeTruthy();
    // The phone's window has not been asked for yet.
    expect(mockLocation.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  });

  it('is not there outside a running round, or when the players confirmed the course', async () => {
    await ask(false);
    expect(screen.queryByTestId('course-position-ask')).toBeNull();
    expect(mockConfirmed).not.toHaveBeenCalled();

    mockConfirmed.mockResolvedValue(true);
    await ask();
    await waitFor(() => expect(mockConfirmed).toHaveBeenCalled());
    expect(screen.queryByTestId('course-position-ask')).toBeNull();
  });

  it('is not there for a round that teed off more than 12 hours ago, or without a tee-off', async () => {
    await ask(true, { teeOffAt: '2026-12-21T23:00:00Z' });
    expect(screen.queryByTestId('course-position-ask')).toBeNull();
    await ask(true, { teeOffAt: null });
    expect(screen.queryByTestId('course-position-ask')).toBeNull();
    expect(mockConfirmed).not.toHaveBeenCalled();
  });

  it('is not there in a league round (the app cannot tell a simulator league)', async () => {
    await ask(true, { leagueRound: true });
    expect(screen.queryByTestId('course-position-ask')).toBeNull();
    expect(mockConfirmed).not.toHaveBeenCalled();
  });

  it('is not there when the course cannot be read (no net)', async () => {
    mockConfirmed.mockResolvedValue(null);
    await ask();
    await waitFor(() => expect(mockConfirmed).toHaveBeenCalled());
    expect(screen.queryByTestId('course-position-ask')).toBeNull();
  });

  it('«Fortsett» asks the phone first, then sends the place once, rounded to 2 decimals', async () => {
    await ask();
    await fireEvent.press(await screen.findByTestId('course-position-continue'));
    await waitFor(() => expect(mockSend).toHaveBeenCalled());
    expect(mockLocation.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(mockLocation.getCurrentPositionAsync).toHaveBeenCalledWith({ accuracy: 2 });
    expect(mockSend).toHaveBeenCalledWith(COURSE, { lat: 63.82, lng: 11.41 });
    // Never an old position from earlier.
    expect(mockLocation.getLastKnownPositionAsync).not.toHaveBeenCalled();
    expect(screen.queryByTestId('course-position-ask')).toBeNull();
    expect(await AsyncStorage.getItem(COURSE_POSITION_KEY_PREFIX + COURSE)).toBe('sent');
  });

  it('a no from the phone sends nothing, and the card does not come back', async () => {
    mockLocation.requestForegroundPermissionsAsync.mockResolvedValue({ granted: false, status: 'denied' });
    await ask();
    await fireEvent.press(await screen.findByTestId('course-position-continue'));
    await waitFor(() => expect(screen.queryByTestId('course-position-ask')).toBeNull());
    expect(mockLocation.getCurrentPositionAsync).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(COURSE_POSITION_KEY_PREFIX + COURSE)).toBe('denied');

    // Next time on this phone: the stored answer stops the card before the course is even read.
    mockConfirmed.mockClear();
    await ask();
    await waitFor(() => expect(screen.queryByTestId('course-position-ask')).toBeNull());
    expect(mockConfirmed).not.toHaveBeenCalled();
  });

  it('stays until the player answers, and goes when the round is over', async () => {
    const card = (active: boolean) => (
      <CoursePositionAsk
        courseId={COURSE}
        courseName="Stiklestad Golfklubb"
        active={active}
        teeOffAt="2026-12-22T10:00:00Z"
        leagueRound={false}
        nowMs={NOW}
      />
    );
    const { rerender } = await render(card(true));
    await screen.findByTestId('course-position-ask');
    await rerender(card(true));
    expect(screen.getByTestId('course-position-ask')).toBeTruthy();
    await rerender(card(false));
    expect(screen.queryByTestId('course-position-ask')).toBeNull();
    // Nobody answered, so nothing is remembered.
    expect(await AsyncStorage.getItem(COURSE_POSITION_KEY_PREFIX + COURSE)).toBeNull();
  });

  it('«Ikke nå» from an older build still counts', async () => {
    await AsyncStorage.setItem(COURSE_POSITION_KEY_PREFIX + COURSE, 'notNow');
    const read = jest.spyOn(AsyncStorage, 'getItem');
    await ask();
    await waitFor(() => expect(read).toHaveBeenCalledWith(COURSE_POSITION_KEY_PREFIX + COURSE));
    expect(screen.queryByTestId('course-position-ask')).toBeNull();
    expect(mockConfirmed).not.toHaveBeenCalled();
    read.mockRestore();
  });

  it('a place that did not reach the server is not remembered, so the card may come again', async () => {
    mockSend.mockResolvedValue('failed');
    await ask();
    await fireEvent.press(await screen.findByTestId('course-position-continue'));
    await waitFor(() => expect(mockSend).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByTestId('course-position-ask')).toBeNull());
    expect(await AsyncStorage.getItem(COURSE_POSITION_KEY_PREFIX + COURSE)).toBeNull();
  });
});
