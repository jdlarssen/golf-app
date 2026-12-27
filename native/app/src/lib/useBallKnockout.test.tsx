// #3199: fra en ball til hele sluttspillet (Type A). Bare en avsluttet ball i runde 1
// spør om plassen, og en lesing som feiler gir verken lenke eller plass.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { renderHook, waitFor } from '@testing-library/react-native';
import { fetchKnockout, fetchKnockoutIdOf } from '../data/knockout';
import { knockoutFixture, ROUND_1 } from '../test/knockoutFixtures';
import { ballSetup } from '../test/miniCupFixtures';
import { useBallKnockout } from './useBallKnockout';

jest.mock('../supabase', () => require('../test/supabaseMock'));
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
  await waitFor(() => expect(hook.current).toEqual({ knockoutId: 'k1', sharedPlace: 5 }));
});

it('en som går videre, får bare lenka', async () => {
  const hook = await show(ball(), 'anna');
  await waitFor(() => expect(fetchKnockout).toHaveBeenCalled());
  expect(hook.current).toEqual({ knockoutId: 'k1', sharedPlace: null });
});

it('en ball som pågår, og en i runde 2, spør ikke om plassen', async () => {
  const active = await show(ball({ status: 'active' }));
  await waitFor(() => expect(active.current.knockoutId).toBe('k1'));
  const second = await show(ball({ modeConfig: ballSetup(8, 2, 1) }));
  await waitFor(() => expect(second.current.knockoutId).toBe('k1'));
  expect(fetchKnockout).not.toHaveBeenCalled();
});

it('fire spillere har ikke noe større sluttspill, og en feil gir ingen lenke', async () => {
  await show(ball({ modeConfig: { kind: 'mini_cup' } }));
  expect(fetchKnockoutIdOf).not.toHaveBeenCalled();
  jest.mocked(fetchKnockoutIdOf).mockResolvedValue(null);
  const hook = await show(ball());
  await waitFor(() => expect(fetchKnockoutIdOf).toHaveBeenCalled());
  expect(hook.current).toEqual({ knockoutId: null, sharedPlace: null });
});
