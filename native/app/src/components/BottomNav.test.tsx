// #3101: selve menyen (Type B). Hvilke faner som finnes og hvilken som er markert,
// kommer utenfra (`lib/tabBar.ts`); her låses det menyen tegner av det.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { setBottomInset } from '../test/safeAreaMock';
import { BottomNav } from './BottomNav';

jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));

afterEach(() => setBottomInset(0));

const labels = () =>
  within(screen.getByTestId('bottom-nav'))
    .getAllByRole('tab')
    .map((tab) => tab.props.accessibilityLabel as string);

it('Hjem, Klubbhuset og Profil i den rekkefølgen, med den markerte valgt', async () => {
  const onPress = jest.fn();
  await render(
    <BottomNav tabs={['home', 'clubhouse', 'profile']} active="clubhouse" unread={0} onPress={onPress} />,
  );
  expect(labels()).toEqual(['Hjem', 'Klubbhuset', 'Profil']);
  expect(screen.getByTestId('bottom-nav').props.accessibilityLabel).toBe('Hovednavigasjon');
  expect(screen.getByTestId('tab-clubhouse').props.accessibilityState).toEqual({ selected: true });
  expect(screen.getByTestId('tab-home').props.accessibilityState).toEqual({ selected: false });
  expect(screen.queryByTestId('tab-inbox')).toBeNull();

  await fireEvent.press(screen.getByTestId('tab-profile'));
  expect(onPress).toHaveBeenCalledWith('profile');
});

it('Innboks med uleste: gull prikk, og skjermleseren får tallet', async () => {
  await render(
    <BottomNav tabs={['home', 'inbox', 'clubhouse', 'profile']} active="home" unread={2} onPress={jest.fn()} />,
  );
  expect(labels()).toEqual(['Hjem', 'Innboks, 2 uleste', 'Klubbhuset', 'Profil']);
  expect(screen.getByTestId('tab-inbox-dot')).toBeTruthy();
});

it('Innboks uten uleste: ingen prikk', async () => {
  await render(
    <BottomNav tabs={['home', 'inbox', 'clubhouse', 'profile']} active="inbox" unread={0} onPress={jest.fn()} />,
  );
  expect(screen.getByTestId('tab-inbox').props.accessibilityLabel).toBe('Innboks');
  expect(screen.queryByTestId('tab-inbox-dot')).toBeNull();
});

it('legger på systemlinja nederst, og hver fane er minst 56 pt høy', async () => {
  setBottomInset(34);
  await render(<BottomNav tabs={['home', 'clubhouse', 'profile']} active="home" unread={0} onPress={jest.fn()} />);
  const bar = StyleSheet.flatten(screen.getByTestId('bottom-nav').props.style) as { paddingBottom?: number };
  expect(bar.paddingBottom).toBe(34);
  const tab = StyleSheet.flatten(screen.getByTestId('tab-home').props.style) as { minHeight?: number };
  expect(tab.minHeight).toBeGreaterThanOrEqual(56);
});

it('ordene vokser til de fortsatt får plass på en 320 pt bred skjerm, ikke lenger', async () => {
  await render(
    <BottomNav tabs={['home', 'inbox', 'clubhouse', 'profile']} active="clubhouse" unread={0} onPress={jest.fn()} />,
  );
  const cap = screen.getByText('Klubbhuset').props.maxFontSizeMultiplier as number;
  // «Klubbhuset» i halvfet Inter er 5,54 ganger skriftstørrelsen, målt i Chromium.
  expect(11 * 5.54 * cap).toBeLessThanOrEqual(320 / 4);
  expect(cap).toBeGreaterThan(1);
});
