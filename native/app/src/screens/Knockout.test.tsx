// #3199: siden for hele sluttspillet (Type C). Teksten på radene er låst i
// `lib/knockout/listText.test.ts`; her låses det skjermen svarer for: «Prøv
// igjen», den sammenslåtte runden, og veien videre for arrangøren.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { KnockoutRead } from '../data/knockout';
import type { ScreenProps } from '../navigation';
import { knockoutFixture, ROUND_1, ROUND_2 } from '../test/knockoutFixtures';
import { Knockout } from './Knockout';

jest.mock('../supabase', () => ({ ...require('../test/supabaseMock'), currentDeviceUserId: async () => 'anna' }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useFocusEffect: (run: () => void) => require('react').useEffect(run, [run]),
}));
let mockReads: KnockoutRead[] = [];
jest.mock('../data/knockout', () => ({ fetchKnockout: jest.fn(async () => mockReads.shift()) }));

const navigation = { setOptions: jest.fn(), navigate: jest.fn(), push: jest.fn(), setParams: jest.fn(), addListener: jest.fn() };
const open = () =>
  render(
    <Knockout
      {...({ navigation, route: { key: 'k', name: 'Knockout', params: { knockoutId: 'k1' } } } as unknown as ScreenProps<'Knockout'>)}
    />,
  );
beforeEach(() => jest.clearAllMocks());

it('en feil gir «Prøv igjen», og så din match, runde 2 per ball og runde 1 sammenslått', async () => {
  mockReads = [{ ok: false, reason: 'load_failed' }, { ok: true, knockout: knockoutFixture({ balls: ROUND_2 }), canManage: false }];
  await open();
  await waitFor(() => screen.getByText('Fikk ikke hentet sluttspillet.'));
  await fireEvent.press(screen.getByText('Prøv igjen'));

  await waitFor(() => screen.getByText('Helgecupen'));
  expect(screen.getByTestId('knockout-top')).toHaveTextContent('Du møter Eva i finalenSøndag 10.10 · ball 1 · kl. 09:10');
  // «åttedelsfinalen» og «Åttedelsfinale:» skal ha plass på én linje på største skrift.
  expect(screen.getByText('Du møter Eva i finalen').props.maxFontSizeMultiplier).toBeLessThanOrEqual(2.4);
  expect(screen.getByText(/^Finale: Anna mot Eva/).props.maxFontSizeMultiplier).toBeLessThanOrEqual(2.8);
  expect(screen.getByLabelText(/^Ball 2, plass 5–8/)).toBeTruthy();
  expect(screen.getByLabelText('Finale: Anna mot Eva, Hull 1–18')).toBeTruthy();

  expect(screen.queryByText('Ball A')).toBeNull();
  const fold = screen.getByTestId('knockout-round-1');
  expect(fold).toHaveTextContent('Runde 18 matcher ferdige');
  expect(fold.props.accessibilityState).toEqual({ expanded: false });
  await fireEvent.press(fold);
  expect(screen.getByText('Ball A')).toBeTruthy();
  expect(screen.queryByTestId('knockout-set-up')).toBeNull();
});

it('arrangøren setter opp runde 2 og avgjør en match', async () => {
  mockReads = [{ ok: true, knockout: knockoutFixture({ balls: ROUND_1 }), canManage: true }];
  const done = await open();
  await waitFor(() => screen.getByTestId('knockout-set-up'));
  await fireEvent.press(screen.getByTestId('knockout-set-up'));
  expect(navigation.push).toHaveBeenLastCalledWith('KnockoutRound2', { knockoutId: 'k1' });
  await done.unmount();

  const [ballA, ballB] = ROUND_1;
  mockReads = [{ ok: true, knockout: knockoutFixture({ balls: [ballA, { ...ballB, status: 'active' }] }), canManage: true }];
  await open();
  await waitFor(() => screen.getByTestId('knockout-match-r1-2-sf1'));
  await fireEvent.press(screen.getByTestId('knockout-match-r1-2-sf1'));
  expect(navigation.push).toHaveBeenLastCalledWith('KnockoutDecide', { knockoutId: 'k1', gameId: 'r1-2', matchId: 'sf1' });
});
