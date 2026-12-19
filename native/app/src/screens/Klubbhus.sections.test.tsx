// #3101 tillegg 1: Klubbhuset tegner seksjonene fra `KLUBBHUS_SECTIONS`, i
// lista-rekkefølgen, og hopper over dem som står av. Lista byttes ut her, så en
// seksjon til («Liga») er én rad og én komponent. Appens egen liste står i
// `Klubbhus.test.tsx` og nederst her.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { render, screen } from '@testing-library/react-native';
import type { ScreenProps } from '../navigation';
import { Klubbhus } from './Klubbhus';

jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('../lib/klubbhusSections', () => {
  const { createElement } = require('react');
  const { Text } = require('react-native');
  const section = (key: string, enabled: boolean) => ({
    key,
    heading: `Overskrift ${key}`,
    Component: () => createElement(Text, { testID: `content-${key}` }, key),
    enabled,
  });
  return { KLUBBHUS_SECTIONS: [section('courses', true), section('league', true), section('games', false)] };
});

const props = {
  navigation: { navigate: jest.fn(), addListener: () => () => undefined, setParams: jest.fn() },
  route: { key: 'klubbhus', name: 'Klubbhus' },
} as unknown as ScreenProps<'Klubbhus'>;

it('tegner seksjonene som står på, i lista-rekkefølgen', async () => {
  await render(<Klubbhus {...props} />);
  const headers = screen.getAllByRole('header').map((node) => node.props.children as string);
  expect(headers).toEqual(['Klubbhuset', 'Overskrift courses', 'Overskrift league']);
  expect(screen.getByTestId('content-courses')).toBeTruthy();
  expect(screen.getByTestId('content-league')).toBeTruthy();
  expect(screen.queryByTestId('content-games')).toBeNull();
  expect(screen.queryByTestId('klubbhus-section-games')).toBeNull();
});

it('appens egen liste har bare «Baner», og den står på', () => {
  const { KLUBBHUS_SECTIONS } = jest.requireActual<typeof import('../lib/klubbhusSections')>(
    '../lib/klubbhusSections',
  );
  expect(KLUBBHUS_SECTIONS.map(({ key, heading, enabled }) => ({ key, heading, enabled }))).toEqual([
    { key: 'courses', heading: 'Baner', enabled: true },
  ]);
});
