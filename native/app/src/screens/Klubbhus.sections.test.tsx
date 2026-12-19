// #3101: Klubbhuset tegner gruppene og radene fra `KLUBBHUS_SECTIONS`, i
// lista-rekkefølgen, og hopper over rader som står av og grupper uten rader som står
// på. Lista byttes ut her, så et nytt rom («Liga») er én rad. Appens egen liste står
// nederst her.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ScreenProps } from '../navigation';
import { SessionProvider } from '../session';
import { Klubbhus } from './Klubbhus';

jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('../data/profile', () => ({ fetchOwnProfile: jest.fn(() => new Promise(() => undefined)) }));
jest.mock('../lib/klubbhusSections', () => {
  const row = (key: string, enabled: boolean) => ({
    key,
    label: `Rad ${key}`,
    sublabel: `Linje ${key}`,
    enabled,
    open: jest.fn(),
  });
  return {
    KLUBBHUS_SECTIONS: [
      { key: 'one', heading: 'Gruppe en', rows: [row('courses', true), row('league', true), row('games', false)] },
      { key: 'two', heading: 'Gruppe to', rows: [row('hidden', false)] },
    ],
  };
});

const navigate = jest.fn();
const renderKlubbhus = () =>
  render(
    <SessionProvider value={{ userId: 'me', email: 'kari@example.test' }}>
      <Klubbhus {...props} />
    </SessionProvider>,
  );

const props = {
  navigation: { navigate },
  route: { key: 'klubbhus', name: 'Klubbhus' },
} as unknown as ScreenProps<'Klubbhus'>;

it('tegner radene som står på, i lista-rekkefølgen, og hopper over en gruppe uten rader', async () => {
  await renderKlubbhus();
  const headers = screen.getAllByRole('header').map((node) => node.props.children as string);
  expect(headers).toEqual(['Klubbhuset', 'Gruppe en']);
  expect(screen.getAllByRole('button').map((node) => node.props.testID)).toEqual([
    'klubbhus-row-courses',
    'klubbhus-row-league',
  ]);
  expect(screen.queryByTestId('klubbhus-row-games')).toBeNull();
  expect(screen.queryByTestId('klubbhus-section-two')).toBeNull();
});

it('en rad får navigasjonen og initialene når den trykkes', async () => {
  const { KLUBBHUS_SECTIONS } = require('../lib/klubbhusSections') as typeof import('../lib/klubbhusSections');
  await renderKlubbhus();
  await fireEvent.press(screen.getByTestId('klubbhus-row-league'));
  expect(KLUBBHUS_SECTIONS[0]!.rows[1]!.open).toHaveBeenCalledWith({ navigation: props.navigation, selfInitials: undefined });
});

it('appens egen liste har fire rader i to grupper, og alle står på', () => {
  const { KLUBBHUS_SECTIONS } = jest.requireActual<typeof import('../lib/klubbhusSections')>(
    '../lib/klubbhusSections',
  );
  expect(
    KLUBBHUS_SECTIONS.map(({ key, heading, rows }) => ({
      key,
      heading,
      rows: rows.map(({ key: rowKey, enabled }) => [rowKey, enabled]),
    })),
  ).toEqual([
    { key: 'games', heading: 'Spill', rows: [['tournaments', true]] },
    {
      key: 'club',
      heading: 'Klubben',
      rows: [
        ['courses', true],
        ['toppliste', true],
        ['aeresliste', true],
      ],
    },
  ]);
});
