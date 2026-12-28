// #3199: «Avgjør matchen» (Type C). Tekstene er låst i `lib/knockoutDecide.test.ts`;
// her låses knappen, det som sendes, og hva siden gjør med svaret.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { awardMatch, fetchKnockout, type AwardMatchAnswer } from '../data/knockout';
import { backTo } from '../lib/backTo';
import type { ScreenProps } from '../navigation';
import { knockoutFixture, ROUND_1, type FixtureBall } from '../test/knockoutFixtures';
import { KnockoutDecide } from './KnockoutDecide';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useFocusEffect: (run: () => void) => require('react').useEffect(run, [run]),
}));
jest.mock('../lib/backTo', () => ({ backTo: jest.fn() }));
let mockAnswers: AwardMatchAnswer[] = [];
jest.mock('../data/knockout', () => ({ fetchKnockout: jest.fn(), awardMatch: jest.fn(async () => mockAnswers.shift()) }));

const navigation = { setOptions: jest.fn(), isFocused: () => true };
const open = async (matchId = 'sf1', from: { fromBoard?: true } = {}) => {
  const [ballA, ballB] = ROUND_1;
  jest.mocked(fetchKnockout).mockResolvedValue({
    ok: true,
    knockout: knockoutFixture({ balls: [ballA, { ...ballB, status: 'active' }] }),
    canManage: true,
  });
  await render(
    <KnockoutDecide
      {...({
        navigation,
        route: { key: 'd', name: 'KnockoutDecide', params: { knockoutId: 'k1', gameId: 'r1-2', matchId, ...from } },
      } as unknown as ScreenProps<'KnockoutDecide'>)}
    />,
  );
};
beforeEach(() => jest.clearAllMocks());

it('knappen venter på et valg, sender det, og går tilbake til sluttspillet', async () => {
  mockAnswers = [{ ok: true, resultUpdated: true }];
  await open();
  await waitFor(() => screen.getByText('Kvartfinale · runde 1, ball B'));
  const button = screen.getByTestId('knockout-decide-submit');
  expect(button.props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(screen.getByTestId('knockout-option-hanne'));
  expect(screen.getByTestId('knockout-option-hanne').props.accessibilityState.selected).toBe(true);
  await fireEvent.press(button);
  expect(awardMatch).toHaveBeenCalledWith('k1', { gameId: 'r1-2', matchId: 'sf1', winnerUserId: 'hanne', shownWinnerUserId: null });
  await waitFor(() => expect(backTo).toHaveBeenCalledWith(navigation, 'Knockout', { knockoutId: 'k1' }));
});

it('åpnet fra tavla: går tilbake til tavla', async () => {
  mockAnswers = [{ ok: true, resultUpdated: true }];
  await open('sf1', { fromBoard: true });
  await waitFor(() => screen.getByTestId('knockout-option-hanne'));
  await fireEvent.press(screen.getByTestId('knockout-option-hanne'));
  await fireEvent.press(screen.getByTestId('knockout-decide-submit'));
  await waitFor(() => expect(backTo).toHaveBeenCalledWith(navigation, 'Leaderboard', { gameId: 'r1-2' }));
  expect(backTo).toHaveBeenCalledTimes(1);
});

it('et avslag vises og siden leses på nytt, og et gammelt resultat kan prøves igjen', async () => {
  mockAnswers = [{ ok: false, reason: 'changed' }, { ok: true, resultUpdated: false }];
  await open();
  await waitFor(() => screen.getByTestId('knockout-option-eva'));
  await fireEvent.press(screen.getByTestId('knockout-option-eva'));
  await fireEvent.press(screen.getByTestId('knockout-decide-submit'));
  await waitFor(() => screen.getByText(/^Matchen er endret siden du åpnet siden/));
  expect(fetchKnockout).toHaveBeenCalledTimes(2);
  await fireEvent.press(screen.getByTestId('knockout-decide-submit'));
  await waitFor(() => screen.getByText(/^Valget er lagret, men historikken/));
  expect(backTo).not.toHaveBeenCalled();
  expect(screen.getByTestId('knockout-decide-submit').props.accessibilityState.disabled).toBe(false);
});

/** Ball B slik den leses etter svaret. */
const nextRead = (over: Partial<FixtureBall>) =>
  jest.mocked(fetchKnockout).mockResolvedValue({
    ok: true,
    knockout: knockoutFixture({ balls: [ROUND_1[0], { ...ROUND_1[1], status: 'active', ...over }] }),
    canManage: true,
  });
const button = () => screen.getByTestId('knockout-decide-submit').props.accessibilityState;

it.each(['network', 'save_failed', 'write_failed'])(
  'svaret %s: er valget lagret likevel, kan det samme valget sendes en gang til',
  async (reason) => {
    mockAnswers = [{ ok: false, reason }, { ok: true, resultUpdated: true }];
    await open();
    await waitFor(() => screen.getByTestId('knockout-option-eva'));
    await fireEvent.press(screen.getByTestId('knockout-option-eva'));
    nextRead({ awarded: [{ match: 'sf1', seat: 1 }] });
    await fireEvent.press(screen.getByTestId('knockout-decide-submit'));
    await waitFor(() => screen.getByText('Avgjort av arrangøren'));
    expect(screen.getByText(/prøv igjen\.$/i)).toBeTruthy();
    expect(button().disabled).toBe(false);
    await fireEvent.press(screen.getByTestId('knockout-decide-submit'));
    expect(jest.mocked(awardMatch).mock.calls[1][1]).toMatchObject({ winnerUserId: 'eva' });
    await waitFor(() => expect(backTo).toHaveBeenCalled());
  },
);

it('er den valgte ikke lenger i matchen, må arrangøren velge på nytt', async () => {
  mockAnswers = [{ ok: false, reason: 'not_in_match' }];
  await open();
  await waitFor(() => screen.getByTestId('knockout-option-eva'));
  await fireEvent.press(screen.getByTestId('knockout-option-eva'));
  nextRead({ players: ['finn', 'hanne', 'eva', 'geir'] });
  await fireEvent.press(screen.getByTestId('knockout-decide-submit'));
  await waitFor(() => screen.getByTestId('knockout-option-finn'));
  expect(button().disabled).toBe(true);
  await fireEvent.press(screen.getByTestId('knockout-option-finn'));
  expect(button().disabled).toBe(false);
});

it('en match som ikke kan avgjøres, sier det', async () => {
  await open('final');
  await waitFor(() => screen.getByText('Matchen kan ikke avgjøres nå.'));
  expect(screen.queryByTestId('knockout-decide-submit')).toBeNull();
});
