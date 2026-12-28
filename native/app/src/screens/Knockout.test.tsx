// #3199: siden for hele sluttspillet (Type C). Teksten på radene er låst i
// `lib/knockout/listText.test.ts`; her låses det skjermen svarer for: «Prøv
// igjen», den sammenslåtte runden, og veien videre for arrangøren.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { Dimensions, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { drawnKnockout } from '../../../../lib/knockout/testing/drawnKnockout';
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
jest.mock('../components/windowInsets', () => ({ useWindowInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }) }));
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

it('en feil gir «Prøv igjen», og så din match, treet, matchene om plass og plasskampene i runde 1 sammenslått', async () => {
  mockReads = [{ ok: false, reason: 'load_failed' }, { ok: true, knockout: knockoutFixture({ balls: ROUND_2 }), canManage: false }];
  await open();
  await waitFor(() => screen.getByText('Fikk ikke hentet sluttspillet.'));
  await fireEvent.press(screen.getByText('Prøv igjen'));

  await waitFor(() => screen.getByText('Helgecupen'));
  expect(screen.getByTestId('knockout-top')).toHaveTextContent('Du møter Eva i finalenSøndag 10.10 · ball 1 · kl. 09:10');
  // «åttedelsfinalen» og «Åttedelsfinale:» skal ha plass på én linje på største skrift.
  expect(screen.getByText('Du møter Eva i finalen').props.maxFontSizeMultiplier).toBeLessThanOrEqual(2.4);
  expect(screen.getByText(/^Bronsefinale: Bo mot Finn/).props.maxFontSizeMultiplier).toBeLessThanOrEqual(2.8);
  expect(within(screen.getByTestId('knockout-tree')).getByLabelText('Finale: Anna mot Eva, Hull 1–18')).toBeTruthy();
  expect(screen.getByText('Matchene om plass')).toBeTruthy();
  expect(screen.getByLabelText(/^Ball 2, plass 5–8/)).toBeTruthy();
  // Matchene i treet står ikke en gang til i lista under.
  expect(screen.queryByText(/^Finale: /)).toBeNull();

  expect(screen.queryByText('Ball A')).toBeNull();
  const fold = screen.getByTestId('knockout-placings');
  expect(fold).toHaveTextContent('Plasskampene i runde 12 matcher ferdige');
  expect(fold.props.accessibilityState).toEqual({ expanded: false });
  await fireEvent.press(fold);
  expect(screen.getByText('Ball A')).toBeTruthy();
  expect(screen.queryByTestId('knockout-undecided')).toBeNull();
  expect(screen.queryByTestId('knockout-set-up')).toBeNull();
});

it('arrangøren setter opp runde 2 og avgjør en match', async () => {
  mockReads = [{ ok: true, knockout: knockoutFixture({ balls: ROUND_1 }), canManage: true }];
  const done = await open();
  await waitFor(() => screen.getByTestId('knockout-set-up'));
  await fireEvent.press(screen.getByTestId('knockout-set-up'));
  expect(navigation.push).toHaveBeenLastCalledWith('KnockoutRound2', { knockoutId: 'k1' });
  await done.unmount();

  // Dina og Cato gikk hjem, så ingen vant matchene deres. De står over treet med knappen.
  const left = { ...ROUND_1[0], holes: { dina: 3, cato: 3 } };
  mockReads = [{ ok: true, knockout: knockoutFixture({ balls: [left, ROUND_1[1]] }), canManage: true }];
  await open();
  await waitFor(() => screen.getByTestId('knockout-undecided'));
  const waiting = within(screen.getByTestId('knockout-undecided'));
  expect(waiting.getByLabelText('Avgjør matchen, Bo mot Cato')).toBeTruthy();
  await fireEvent.press(waiting.getByLabelText('Avgjør matchen, Anna mot Dina'));
  expect(navigation.push).toHaveBeenLastCalledWith('KnockoutDecide', { knockoutId: 'k1', gameId: 'r1-1', matchId: 'sf1' });
  expect(screen.getByTestId('knockout-placings').props.accessibilityState).toEqual({ expanded: false });
});

it('en plasskamp uten vinner: raden er åpen fra start', async () => {
  const awarded = [{ match: 'sf1', seat: 1 }, { match: 'sf2', seat: 3 }, { match: 'final', seat: 1 }] as const;
  const left = { ...ROUND_1[0], holes: { dina: 3, cato: 3 }, awarded: [...awarded] };
  mockReads = [{ ok: true, knockout: knockoutFixture({ balls: [left, ROUND_1[1]] }), canManage: true }];
  await open();
  await waitFor(() => screen.getByTestId('knockout-placings'));
  expect(screen.getByTestId('knockout-placings').props.accessibilityState).toEqual({ expanded: true });
});

it('mens runde 1 spilles, står det hvem som er i hver ball og når', async () => {
  const playing = { ...ROUND_1[0], status: 'active' as const, holes: 0 };
  mockReads = [{ ok: true, knockout: knockoutFixture({ balls: [playing, ROUND_1[1]] }), canManage: false }];
  await open();
  await waitFor(() => screen.getByTestId('knockout-placings'));
  expect(screen.getByTestId('knockout-placings').props.accessibilityState).toEqual({ expanded: true });
  expect(within(screen.getByTestId('knockout-ball-1-1')).getByText('Anna, Dina, Bo, Cato')).toBeTruthy();
});

it('en ball som er rettet etter at runde 2 ble satt opp, står over treet', async () => {
  const knockout = knockoutFixture({ balls: ROUND_2 });
  knockout.balls[0].changedAfterLock = true;
  mockReads = [{ ok: true, knockout, canManage: false }];
  await open();
  await waitFor(() => screen.getByTestId('knockout-tree'));
  expect(screen.getByLabelText('Ball A, Rettet etter at runde 2 ble satt opp')).toBeTruthy();
});

it('et sluttspill som er stanset, viser lista uten tre', async () => {
  mockReads = [{ ok: true, knockout: knockoutFixture({ balls: [ROUND_1[0]] }), canManage: false }];
  await open();
  await waitFor(() => screen.getByText('En ball er slettet. Sluttspillet kan ikke fortsette.'));
  expect(screen.queryByTestId('knockout-tree')).toBeNull();
  expect(screen.getByLabelText('Kvartfinale: Anna mot Dina, Anna vant, 5&4, Hull 1–9')).toBeTruthy();
  expect(screen.getByText('Ballen er slettet')).toBeTruthy();
});

it('åtte kort får plass på en lav telefon, med tettere topp', async () => {
  const before = Dimensions.get('window');
  Dimensions.set({ window: { ...before, width: 375, height: 667, fontScale: 1 } });
  mockReads = [{ ok: true, knockout: drawnKnockout(), canManage: false }];
  await open();
  await waitFor(() => screen.getByTestId('knockout-tree'));
  expect(StyleSheet.flatten(screen.getByText('Helgecupen').props.style).fontSize).toBe(24);
  // Skjermen har 538 mellom toppen og fanene, og treet starter 107 ned: 409 igjen under kolonnenavnene.
  await fireEvent(screen.getByTestId('knockout-screen'), 'layout', { nativeEvent: { layout: { width: 375, height: 538 } } });
  await fireEvent(screen.getByTestId('knockout-tree-place'), 'layout', { nativeEvent: { layout: { y: 107 } } });
  expect(StyleSheet.flatten(screen.getByTestId('knockout-tree-field').props.style).height).toBeLessThanOrEqual(409);
  await act(async () => Dimensions.set({ window: before }));
});

describe('arket for en match', () => {
  const refresh = () => act(async () => screen.getByTestId('knockout-screen').props.refreshControl.props.onRefresh());
  const row = (key: string) => screen.getByTestId(`knockout-tree-${key}`);

  // React Natives jest-oppsett har `fontScale: 2`; vanlig tekst er 1.
  const window = Dimensions.get('window');
  beforeEach(() => Dimensions.set({ window: { ...window, fontScale: 1 } }));
  afterEach(() => act(async () => Dimensions.set({ window })));

  it('et trykk på matchen viser den hull for hull, og krysset lukker arket', async () => {
    mockReads = [{ ok: true, knockout: drawnKnockout(), canManage: false }];
    await open();
    await waitFor(() => row('r1-2-sf1'));
    await fireEvent.press(row('r1-2-sf1'));
    expect(screen.getByTestId('knockout-sheet')).toHaveTextContent(/^Eva mot HanneKvartfinale · hull 1\S+9Eva vant 2&1 på hull 8HullParEvaHanneStilling/);
    expect(screen.getByLabelText('Hull 2, par 5. Eva 5 slag. Hanne 5 slag, får 1 slag på hullet. Hanne vant hullet. Hanne 1 opp.')).toBeTruthy();
    expect(screen.getByText('Avgjort på hull 8. Hull 9 teller ikke i matchen.')).toBeTruthy();
    expect(screen.getByTestId('knockout-sheet-legend', { includeHiddenElements: true })).toHaveTextContent('Vant hulletFår 1 slag på hullet');
    expect(screen.queryByTestId('knockout-sheet-decide')).toBeNull();
    // Tegningen har 34 under det siste i arket på en telefon uten hjemknapp, ikke 34 og 16 til.
    expect(StyleSheet.flatten(screen.getByTestId('knockout-sheet').props.style).paddingBottom).toBe(34);
    // Med stor skrift fyller sirkelen raden. Luften holder to sirkler på rad fra hverandre.
    expect(StyleSheet.flatten(screen.getByTestId('knockout-hole-1').props.style)).toMatchObject({ minHeight: 36, paddingVertical: 1 });
    // Prikken er tegnet øverst til høyre for tallet: 8 over midten av en rute på 26, og 16 til høyre for den.
    expect(StyleSheet.flatten(screen.getByTestId('knockout-gets-2-1').props.style)).toMatchObject({ top: 5, left: 48 });
    await fireEvent.press(screen.getByLabelText('Lukk'));
    expect(screen.queryByTestId('knockout-sheet')).toBeNull();
  });

  it('bare hullene ruller, og med stor tekst på en liten telefon ruller hele arket', async () => {
    const before = Dimensions.get('window');
    const holesScroll = async (height: number, fontScale: number) => {
      Dimensions.set({ window: { ...before, width: 375, height, fontScale } });
      mockReads = [{ ok: true, knockout: drawnKnockout(), canManage: false }];
      const page = await open();
      await waitFor(() => row('r1-2-sf1'));
      await fireEvent.press(row('r1-2-sf1'));
      const inside = screen.queryByTestId('knockout-sheet-holes') !== null;
      await page.unmount();
      return inside;
    };
    expect(await holesScroll(667, 1)).toBe(true);
    expect(await holesScroll(667, 2)).toBe(false);
    Dimensions.set({ window: before });
  });

  it('en match uten slag fra begge åpner ingenting', async () => {
    mockReads = [{ ok: true, knockout: drawnKnockout({ b: { through: 5 } }), canManage: false }];
    await open();
    await waitFor(() => row('r1-2-sf1'));
    expect(row('r1-2-sf1').props.accessibilityRole).toBe('button');
    expect(row('r1-2-final').props.accessibilityRole).toBeUndefined();
  });

  it('et svar uten hullene, fra en eldre server: ingen pil, og arrangøren kan fortsatt avgjøre', async () => {
    const knockout = drawnKnockout({ b: { through: 5 } });
    for (const match of knockout.balls.flatMap((ball) => ball.matches)) {
      delete match.holes;
      delete match.decidedOn;
    }
    mockReads = [{ ok: true, knockout, canManage: true }];
    await open();
    await waitFor(() => row('r1-2-sf1'));
    await fireEvent.press(row('r1-2-sf1'));
    expect(screen.queryByTestId('knockout-sheet')).toBeNull();
    expect(navigation.push).toHaveBeenLastCalledWith('KnockoutDecide', { knockoutId: 'k1', gameId: 'r1-2', matchId: 'sf1' });
  });

  it('siden hentes på nytt: arket følger med, og lukkes når matchen ikke lenger kan åpnes', async () => {
    const at = (through: number): KnockoutRead => ({ ok: true, knockout: drawnKnockout({ b: { through } }), canManage: false });
    mockReads = [at(5), at(8), at(0), at(5)];
    await open();
    await waitFor(() => row('r1-2-sf2'));
    await fireEvent.press(row('r1-2-sf2'));
    expect(screen.getByText('Finn leder med 1 hull etter hull 5')).toBeTruthy();
    await refresh();
    expect(screen.getByText(/^Finn .* hull 8$/)).toBeTruthy();
    await refresh();
    expect(screen.queryByTestId('knockout-sheet')).toBeNull();
    // Den spretter ikke opp igjen av seg selv.
    await refresh();
    expect(screen.queryByTestId('knockout-sheet')).toBeNull();
  });

  it('arrangøren avgjør fra arket, og arket er lukket når valget åpnes', async () => {
    const lacks = { Finn: [17, 18], Eva: [18] };
    mockReads = [{ ok: true, knockout: drawnKnockout({ b: { lacks } }), canManage: true }];
    await open();
    await waitFor(() => row('r1-2-final'));
    await fireEvent.press(row('r1-2-final'));
    expect(navigation.push).not.toHaveBeenCalled();
    expect(screen.getByText('Hull 17 og 18 mangler slag.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('knockout-sheet-decide'));
    expect(navigation.push).toHaveBeenLastCalledWith('KnockoutDecide', { knockoutId: 'k1', gameId: 'r1-2', matchId: 'final' });
    expect(screen.queryByTestId('knockout-sheet')).toBeNull();
  });
});
