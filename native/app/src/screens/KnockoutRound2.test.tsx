// #3199: «Sett opp runde 2» (Type C). Regnestykket er låst i `lib/knockoutRound2.test.ts`;
// her låses skjermen: hva som sendes, og veien når en spiller ikke kan bli med.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { fetchKnockout, setUpRound2, type SetUpRound2Answer } from '../data/knockout';
import { createGuest, fetchEarlierGuests } from '../data/guests';
import { backTo } from '../lib/backTo';
import type { ScreenProps } from '../navigation';
import { themeFor } from '../theme';
import { mockKeyboard } from '../test/keyboardMock';
import { knockoutFixture, ROUND_1, ROUND_2, type FixtureBall } from '../test/knockoutFixtures';
import { KnockoutRound2 } from './KnockoutRound2';

jest.mock('../supabase', () => ({ ...require('../test/supabaseMock'), currentDeviceUserId: async () => 'anna' }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useIsFocused: () => true,
  useFocusEffect: (run: () => void) => require('react').useEffect(run, [run]),
}));
jest.mock('../lib/backTo', () => ({ backTo: jest.fn() }));
let mockAnswers: SetUpRound2Answer[] = [];
jest.mock('../data/knockout', () => ({
  fetchKnockout: jest.fn(),
  fetchBallCourse: async () => ({ courseId: 'bjorkli', teeBoxId: 'gul' }),
  setUpRound2: jest.fn(async () => mockAnswers.shift()),
}));
const mockTee = { id: 'gul', name: 'Gul', color: null, hasMens: true, hasLadies: true, hasJuniors: false };
jest.mock('../data/createGame', () => ({
  fetchCourses: async () => [
    { id: 'bjorkli', name: 'Bjørkli', tees: [mockTee] },
    { id: 'fjord', name: 'Fjord', tees: [{ ...mockTee, id: 'hvit', name: 'Hvit' }, { ...mockTee, id: 'rod', name: 'Rød' }] },
  ],
  fetchRosterCandidates: async () => [
    { id: 'eva', name: 'Eva Dahl', hcpIndex: 9 },
    { id: 'geir', name: 'Geir Nes', hcpIndex: 11 },
    { id: 'siri', name: 'Siri Aa', hcpIndex: 14.2 },
  ],
}));
jest.mock('../data/guests', () => ({ ...jest.requireActual('../data/guests'), createGuest: jest.fn(), fetchEarlierGuests: jest.fn(async () => []) }));
jest.mock('../data/profile', () => ({ fetchOwnProfile: async () => ({ name: 'Anna Lie', hcpIndex: 8 }) }));

const navigation = { setOptions: jest.fn(), isFocused: () => true };
const open = async (balls: FixtureBall[] = ROUND_1) => {
  jest.mocked(fetchKnockout).mockResolvedValue({ ok: true, knockout: knockoutFixture({ balls }), canManage: true });
  await render(
    <KnockoutRound2
      {...({ navigation, route: { key: 'r', name: 'KnockoutRound2', params: { knockoutId: 'k1' } } } as unknown as ScreenProps<'KnockoutRound2'>)}
    />,
  );
};
const hint = () => screen.getByTestId('knockout-round2-hint');
const pressSubmit = () => fireEvent.press(screen.getByTestId('knockout-round2-submit'));

/** Dag og tid får forslaget når raden åpnes: dagen etter runde 1, på samme klokkeslett. */
const chooseDayAndTime = async () => {
  await fireEvent.press(screen.getByTestId('knockout-round2-day'));
  await fireEvent.press(screen.getByTestId('knockout-round2-time'));
};

// Testmiljøet står på dobbel skrift; skjermene prøves på vanlig skrift når ikke testen sier noe annet.
const testWindow = Dimensions.get('window');
const setFontScale = (fontScale: number) => Dimensions.set({ window: { ...testWindow, fontScale } });

// Bare klokka står: «i dag» er dagen runde 1 ble spilt.
beforeEach(() => {
  jest.useFakeTimers({
    now: new Date('2027-10-09T16:00:00Z'),
    doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'],
  });
  jest.clearAllMocks();
  setFontScale(1);
});
afterEach(async () => {
  jest.useRealTimers();
  await cleanup();
  Dimensions.set({ window: testWindow });
});

// En rad som kan brytes, legger linja øverst når ingenting sier noe annet.
it('teksten står midt i raden', async () => {
  await open();
  expect(StyleSheet.flatten(screen.getByTestId('knockout-round2-day-words').props.style)).toMatchObject({ flexWrap: 'wrap', alignContent: 'center' });
});

// På største skrift ble «Velg tid» klemt til én bokstav per linje. Får ikke
// svaret plass ved siden av, skal det ned på en egen linje i full bredde.
it('svaret i en rad klemmes ikke, det går ned på neste linje', async () => {
  await open();
  expect(StyleSheet.flatten(screen.getByText('Velg tid').props.style)).toMatchObject({ flexShrink: 0, maxWidth: '100%' });
});

it('banen og teen er foreslått, og når dag og tid er valgt, sendes ballene fra runde 1', async () => {
  mockAnswers = [{ ok: true, guestOnlyBalls: [2] }];
  await open();
  await waitFor(() => screen.getByLabelText('Bane, Bjørkli'));
  expect(screen.getByLabelText('Tee, Gul')).toBeTruthy();
  expect(hint()).toHaveTextContent('Velg dag og tid først.');
  expect(screen.getByTestId('knockout-round2-submit').props.accessibilityState.disabled).toBe(true);

  await chooseDayAndTime();
  expect(screen.getByLabelText('Dag, Søndag 10. oktober')).toBeTruthy();
  expect(hint()).toHaveTextContent('Resultatet fra runde 1 låses.');
  await pressSubmit();
  expect(setUpRound2).toHaveBeenCalledWith('k1', {
    balls: [['anna', 'eva', 'bo', 'finn'], ['cato', 'geir', 'dina', 'hanne']],
    courseId: 'bjorkli',
    teeBoxId: 'gul',
    firstTeeOffAt: '2027-10-10T07:10:00.000Z',
    intervalMinutes: 10,
    timezone: expect.any(String),
  });
  await waitFor(() => expect(backTo).toHaveBeenCalledWith(navigation, 'Knockout', { knockoutId: 'k1', guestOnlyBalls: [2] }));
});

it('en som ikke kan bli med: arrangøren velger en annen, og valget sendes', async () => {
  mockAnswers = [
    { ok: false, reason: 'pick_another', userIds: ['geir'], balls: [] },
    { ok: true, guestOnlyBalls: [] },
  ];
  await open();
  await waitFor(() => screen.getByLabelText('Bane, Bjørkli'));
  await chooseDayAndTime();
  await pressSubmit();
  await waitFor(() => screen.getByTestId('knockout-other-geir'));
  expect(hint()).toHaveTextContent('Velg en spiller i ball 2 først.');

  await fireEvent.press(screen.getByTestId('knockout-other-geir'));
  await waitFor(() => screen.getByTestId('knockout-player-siri'));
  // Som i tegningen: lenka står fast rett over knappen, og knappen er grå til noen er valgt.
  expect(within(screen.getByTestId('knockout-player-footer')).getByTestId('knockout-add-guest')).toBeTruthy();
  expect(screen.getByTestId('knockout-choose-player')).toHaveStyle({ backgroundColor: themeFor('light').colors.border });
  // Handicapet klemmer ikke navnet: får det ikke plass, går det ned på neste linje.
  expect(StyleSheet.flatten(screen.getByText('Siri Aa').props.style)).toMatchObject({ flexShrink: 0, maxWidth: '100%' });
  expect(screen.getByText('Spilleren får plassen til nr. 3 i ball B og møter Cato.')).toBeTruthy();
  // De som alt spiller, og den som ikke kan bli med, står ikke i lista.
  for (const id of ['anna', 'eva', 'geir']) expect(screen.queryByTestId(`knockout-player-${id}`)).toBeNull();
  await fireEvent.press(screen.getByTestId('knockout-player-siri'));
  await fireEvent.press(screen.getByText('Velg Siri'));
  await pressSubmit();
  expect(jest.mocked(setUpRound2).mock.calls[1][1].balls[1]).toEqual(['cato', 'siri', 'dina', 'hanne']);
});

it('en gjest som blir ferdig etter at arket er lukket, tar ikke plassen, men står i lista', async () => {
  mockAnswers = [{ ok: false, reason: 'pick_another', userIds: ['geir'], balls: [] }, { ok: true, guestOnlyBalls: [] }];
  let answer!: (value: Awaited<ReturnType<typeof createGuest>>) => void;
  jest.mocked(createGuest).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  await open();
  await waitFor(() => screen.getByLabelText('Bane, Bjørkli'));
  await chooseDayAndTime();
  await pressSubmit();
  await fireEvent.press(await screen.findByTestId('knockout-other-geir'));
  await fireEvent.press(await screen.findByTestId('knockout-add-guest'));
  await fireEvent.changeText(screen.getByTestId('knockout-guest-form-name'), 'Jo Gjest');
  await fireEvent.changeText(screen.getByTestId('knockout-guest-form-hcp'), '20');
  await fireEvent.press(screen.getByTestId('knockout-guest-form-submit'));
  await fireEvent.press(screen.getByTestId('knockout-guest-scrim', { includeHiddenElements: true }));

  await fireEvent.press(screen.getByTestId('knockout-other-geir'));
  await fireEvent.press(await screen.findByTestId('knockout-player-siri'));
  await act(async () => answer({ ok: true, guest: { id: 'jo', name: 'Jo Gjest', hcpIndex: 20, tee: 'M', gender: 'mens', level: 'normal' } }));
  expect(screen.getByTestId('knockout-player-jo')).toBeTruthy();
  await fireEvent.press(screen.getByText('Velg Siri'));
  await pressSubmit();
  expect(jest.mocked(setUpRound2).mock.calls[1][1].balls[1]).toEqual(['cato', 'siri', 'dina', 'hanne']);
});

// #3174: med et rettet handicap er gjesten en ny, med en annen id. Da er det navnet som teller.
it('gjestene fra før: en som alt er i runden, tilbys ikke, heller ikke med et eldre handicap', async () => {
  const before = (id: string, name: string) => ({ id, name, hcpIndex: 18.4, tee: 'M' as const });
  // Første svar er tomt, og «Legg til gjest» henter på nytt.
  jest.mocked(fetchEarlierGuests).mockResolvedValueOnce([]).mockResolvedValue([before('jo-før', 'Jo Gjest'), before('hanne-før', 'Hanne Li'), before('ida', 'Ida Gjest')]);
  mockAnswers = [{ ok: false, reason: 'pick_another', userIds: ['geir'], balls: [] }];
  jest.mocked(createGuest).mockResolvedValueOnce({
    ok: true,
    guest: { id: 'jo', name: 'Jo Gjest', hcpIndex: 20, tee: 'M', gender: 'mens', level: 'normal' },
  });
  await open();
  await waitFor(() => screen.getByLabelText('Bane, Bjørkli'));
  await chooseDayAndTime();
  await pressSubmit();
  const addGuest = async () => {
    await fireEvent.press(await screen.findByTestId('knockout-other-geir'));
    await fireEvent.press(await screen.findByTestId('knockout-add-guest'));
  };
  await addGuest();
  await fireEvent.press(screen.getByTestId('knockout-guest-form-earlier-jo-før'));
  await fireEvent.changeText(screen.getByTestId('knockout-guest-form-hcp'), '20');
  await fireEvent.press(screen.getByTestId('knockout-guest-form-submit'));

  await addGuest();
  const offered = screen.getAllByTestId(/^knockout-guest-form-earlier-/).map((pill) => pill.props.testID);
  expect(offered).toEqual(['knockout-guest-form-earlier-ida']);
});

// Et trykk går gjennom hvert rullefelt over knappen i React-treet, også skjermens eget
// når knappen står i et ark. Ett av dem uten «handled» tar det første trykket.
const everyListLetsTheTapThrough = (testID: string) => {
  const lists: unknown[] = [];
  for (let node = screen.getByTestId(testID).parent; node; node = node.parent) {
    if (node.type === 'RCTScrollView') lists.push(node.props.keyboardShouldPersistTaps);
  }
  expect(lists).toEqual(['handled', 'handled']);
};

it('med tastaturet oppe er ett trykk nok i søket etter bane, søket etter spiller og «Legg til gjest»', async () => {
  mockAnswers = [{ ok: false, reason: 'pick_another', userIds: ['geir'], balls: [] }];
  await open();
  await waitFor(() => screen.getByLabelText('Bane, Bjørkli'));
  await fireEvent.press(screen.getByTestId('knockout-round2-course'));
  expect(screen.getByTestId('knockout-course-search')).toBeTruthy();
  everyListLetsTheTapThrough('knockout-course-fjord');
  await fireEvent.press(screen.getByTestId('knockout-course-bjorkli'));

  await chooseDayAndTime();
  await pressSubmit();
  await fireEvent.press(await screen.findByTestId('knockout-other-geir'));
  everyListLetsTheTapThrough((await screen.findByTestId('knockout-player-siri')).props.testID);
  await fireEvent.press(screen.getByTestId('knockout-add-guest'));
  everyListLetsTheTapThrough('knockout-guest-form-submit');
});

it('med tastaturet oppe lukker et trykk utenfor arket bare tastaturet, så gjestens navn står', async () => {
  mockAnswers = [{ ok: false, reason: 'pick_another', userIds: ['geir'], balls: [] }];
  const keyboard = mockKeyboard();
  try {
    await open();
    await waitFor(() => screen.getByLabelText('Bane, Bjørkli'));
    await chooseDayAndTime();
    await pressSubmit();
    await fireEvent.press(await screen.findByTestId('knockout-other-geir'));
    await fireEvent.press(await screen.findByTestId('knockout-add-guest'));
    await fireEvent.changeText(screen.getByTestId('knockout-guest-form-name'), 'Jo Gjest');
    await keyboard.up();
    const outside = () => screen.getByTestId('knockout-guest-scrim', { includeHiddenElements: true });
    await fireEvent.press(outside());
    expect(keyboard.dismiss).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('knockout-guest-form-name').props.value).toBe('Jo Gjest');
    await fireEvent.press(outside());
    expect(screen.queryByTestId('knockout-guest-form-name')).toBeNull();
  } finally {
    keyboard.restore();
  }
});

// Med stor skrift og tastaturet oppe dekket knappen og lenka hele lista.
it('på stor skrift kommer knappen i arket først når noen er valgt', async () => {
  setFontScale(3);
  mockAnswers = [{ ok: false, reason: 'pick_another', userIds: ['geir'], balls: [] }];
  await open();
  await waitFor(() => screen.getByLabelText('Bane, Bjørkli'));
  await chooseDayAndTime();
  await pressSubmit();
  await waitFor(() => screen.getByTestId('knockout-other-geir'));
  await fireEvent.press(screen.getByTestId('knockout-other-geir'));
  await waitFor(() => screen.getByTestId('knockout-player-siri'));
  expect(screen.queryByTestId('knockout-player-footer')).toBeNull();
  expect(screen.getByTestId('knockout-add-guest')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('knockout-player-siri'));
  expect(within(screen.getByTestId('knockout-player-footer')).getByText('Velg Siri')).toBeTruthy();
});

it('en ny bane tømmer teen, og en satt opp runde kan ikke settes opp igjen', async () => {
  await open();
  await waitFor(() => screen.getByLabelText('Bane, Bjørkli'));
  await fireEvent.press(screen.getByTestId('knockout-round2-course'));
  await fireEvent.press(screen.getByTestId('knockout-course-fjord'));
  expect(screen.getByLabelText('Tee, Velg tee')).toBeTruthy();
  await screen.unmount();

  await open(ROUND_2);
  await waitFor(() => screen.getByText('Runde 2 er satt opp.'));
  expect(screen.queryByTestId('knockout-round2-submit')).toBeNull();
});
