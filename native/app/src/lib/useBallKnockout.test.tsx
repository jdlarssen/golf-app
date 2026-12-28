// #3199: fra en ball til hele sluttspillet (Type A). Bare en avsluttet ball i runde 1
// spør om plassen, og en lesing som feiler gir verken lenke eller plass. Arrangøren med
// en match å avgjøre får hele sluttspillet, lest én gang og ikke for hvert slag.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { fetchKnockout, fetchKnockoutIdOf } from '../data/knockout';
import { knockoutFixture, ROUND_1 } from '../test/knockoutFixtures';
import { ballSetup } from '../test/miniCupFixtures';
import { useBallKnockout } from './useBallKnockout';

jest.mock('../supabase', () => require('../test/supabaseMock'));
let mockResume: () => void = () => undefined;
let mockFocus: () => void = () => undefined;
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (run: () => void) => {
    mockFocus = run;
    require('react').useEffect(run, [run]);
  },
}));
jest.mock('./useOnResume', () => ({ useOnResume: (run: () => void) => void (mockResume = run) }));
jest.mock('../data/knockout', () => ({ fetchKnockout: jest.fn(), fetchKnockoutIdOf: jest.fn() }));

const ball = (over: object = {}) =>
  ({ id: 'r1-1', gameMode: 'mini_cup', status: 'finished', modeConfig: ballSetup(8, 1, 1), ...over }) as never;
const show = async (game: never, viewerId = 'cato') => (await renderHook(() => useBallKnockout(game, viewerId))).result;

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(fetchKnockoutIdOf).mockResolvedValue('k1');
  jest.mocked(fetchKnockout).mockImplementation(async () => ({
    ok: true,
    knockout: knockoutFixture({ round2For: 'top_four', balls: ROUND_1 }),
    canManage: false,
  }));
});

it('en som ikke går videre, får den delte plassen', async () => {
  const hook = await show(ball());
  await waitFor(() => expect(hook.current).toMatchObject({ knockoutId: 'k1', sharedPlace: 5 }));
});

it('en som går videre, får bare lenka', async () => {
  const hook = await show(ball(), 'anna');
  await waitFor(() => expect(fetchKnockout).toHaveBeenCalled());
  expect(hook.current).toMatchObject({ knockoutId: 'k1', sharedPlace: null });
});

it('en ball som pågår, og en i runde 2, spør ikke om plassen', async () => {
  const active = await show(ball({ status: 'active' }));
  await waitFor(() => expect(active.current.knockoutId).toBe('k1'));
  const second = await show(ball({ modeConfig: ballSetup(8, 2, 1) }));
  await waitFor(() => expect(second.current.knockoutId).toBe('k1'));
  expect(fetchKnockout).not.toHaveBeenCalled();
});

it('lenka kommer når nettet er tilbake, og plassen når arrangøren har avgjort matchen', async () => {
  jest.mocked(fetchKnockoutIdOf).mockResolvedValueOnce(null);
  const open = knockoutFixture({ round2For: 'top_four', balls: [{ ...ROUND_1[0], holes: { anna: 18, bo: 18, cato: 9, dina: 9 } }, ROUND_1[1]] });
  jest.mocked(fetchKnockout).mockResolvedValueOnce({ ok: true, knockout: open, canManage: false });
  const hook = await show(ball());
  await waitFor(() => expect(fetchKnockoutIdOf).toHaveBeenCalledTimes(1));
  expect(hook.current).toMatchObject({ knockoutId: null, sharedPlace: null });
  await act(async () => mockResume());
  expect(hook.current).toMatchObject({ knockoutId: 'k1', sharedPlace: null });
  await act(async () => mockFocus());
  expect(hook.current).toMatchObject({ knockoutId: 'k1', sharedPlace: 5 });
});

it('et nytt forsøk uten nett tar ikke bort det som alt står', async () => {
  const hook = await show(ball());
  await waitFor(() => expect(hook.current).toMatchObject({ knockoutId: 'k1', sharedPlace: 5 }));
  jest.mocked(fetchKnockoutIdOf).mockResolvedValue(null);
  await act(async () => mockResume());
  expect(hook.current).toMatchObject({ knockoutId: 'k1', sharedPlace: 5 });
  jest.mocked(fetchKnockoutIdOf).mockResolvedValue('k1');
  jest.mocked(fetchKnockout).mockResolvedValue({ ok: false, reason: 'network' });
  await act(async () => mockResume());
  expect(hook.current).toMatchObject({ knockoutId: 'k1', sharedPlace: 5 });
});

it('fire spillere har ikke noe større sluttspill, og en feil gir ingen lenke', async () => {
  await show(ball({ modeConfig: { kind: 'mini_cup' } }));
  expect(fetchKnockoutIdOf).not.toHaveBeenCalled();
  jest.mocked(fetchKnockoutIdOf).mockResolvedValue(null);
  const hook = await show(ball());
  await waitFor(() => expect(fetchKnockoutIdOf).toHaveBeenCalled());
  expect(hook.current).toMatchObject({ knockoutId: null, sharedPlace: null });
});

describe('arrangøren har en match å avgjøre', () => {
  const active = () => ball({ status: 'active' });
  const showAs = (asksToDecide: boolean) =>
    renderHook(({ asks }: { asks: boolean }) => useBallKnockout(active(), 'anna', asks), { initialProps: { asks: asksToDecide } });
  beforeEach(() => {
    jest.mocked(fetchKnockout).mockImplementation(async () => ({
      ok: true,
      knockout: knockoutFixture({ balls: ROUND_1 }),
      canManage: true,
    }));
  });

  it('hele sluttspillet leses én gang, og nye slag gir ingen ny lesing', async () => {
    const { result, rerender } = await showAs(true);
    await waitFor(() => expect(result.current).toMatchObject({ knockout: { id: 'k1' }, canManage: true, sharedPlace: null }));
    for (let stroke = 0; stroke < 5; stroke++) await rerender({ asks: true });
    expect(fetchKnockoutIdOf).toHaveBeenCalledTimes(1);
    expect(fetchKnockout).toHaveBeenCalledTimes(1);
  });

  it('den siste matchen får en vinner: ingenting leses, og det som er lest, står', async () => {
    const { result, rerender } = await showAs(true);
    await waitFor(() => expect(result.current.knockout).not.toBeNull());
    await rerender({ asks: false });
    expect(result.current.knockout).not.toBeNull();
    expect(fetchKnockoutIdOf).toHaveBeenCalledTimes(1);
    expect(fetchKnockout).toHaveBeenCalledTimes(1);
  });

  it('leses igjen når hen kommer tilbake til tavla, og en lesing som feiler tar ikke bort svaret', async () => {
    const { result } = await showAs(true);
    await waitFor(() => expect(result.current.knockout).not.toBeNull());
    jest.mocked(fetchKnockout).mockResolvedValue({ ok: false, reason: 'network' });
    await act(async () => mockFocus());
    expect(fetchKnockout).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({ knockout: { id: 'k1' }, canManage: true });
  });

  it('uten nett ved åpning: sluttspillet kommer når nettet er tilbake', async () => {
    jest.mocked(fetchKnockoutIdOf).mockResolvedValueOnce(null);
    const { result } = await showAs(true);
    await waitFor(() => expect(fetchKnockoutIdOf).toHaveBeenCalledTimes(1));
    expect(result.current).toMatchObject({ knockout: null, canManage: false });
    await act(async () => mockResume());
    expect(result.current).toMatchObject({ knockout: { id: 'k1' }, canManage: true });
  });

  it('uten en match å avgjøre leses ikke sluttspillet', async () => {
    const { result } = await showAs(false);
    await waitFor(() => expect(result.current.knockoutId).toBe('k1'));
    expect(fetchKnockout).not.toHaveBeenCalled();
  });
});
