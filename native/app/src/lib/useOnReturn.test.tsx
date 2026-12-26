// Skjermen blir liggende levende under det som åpnes oppå den. Skjermtestene fyrer
// bare «appen våknet», så her låses det at også nytt fokus henter.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, renderHook } from '@testing-library/react-native';
import { fireForeground } from '../test/syncTriggersMock';
import { useOnReturn } from './useOnReturn';

jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));
jest.mock('../supabase', () => require('../test/supabaseMock'));
const mockEffects = new Set<() => (() => void) | void>();
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (effect: () => (() => void) | void) => {
    mockEffects.add(effect);
  },
}));

it('henter hver gang skjermen får fokus, og når appen våkner mens den har fokus', async () => {
  const load = jest.fn();
  await renderHook(() => useOnReturn(load));
  const focus = () => [...mockEffects].map((effect) => effect());

  const blur = focus();
  expect(load).toHaveBeenCalledTimes(1);
  await act(async () => fireForeground());
  expect(load).toHaveBeenCalledTimes(2);

  blur.forEach((cleanup) => cleanup?.());
  await act(async () => fireForeground());
  expect(load).toHaveBeenCalledTimes(2);

  focus();
  expect(load).toHaveBeenCalledTimes(3);
});
