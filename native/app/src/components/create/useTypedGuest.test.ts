// #3174: siden flytter seg til feltet arrangøren ble stoppet ved (Type A). Når «Neste» stopper,
// låses i `CreateGame.test.tsx`.
import { act, renderHook } from '@testing-library/react-native';
import { Keyboard, Platform, type View } from 'react-native';
import { useShowStopped, type TypedGuest } from './useTypedGuest';

const mockShow = jest.fn();
jest.mock('../KeyboardInset', () => ({ useShowOnScreen: () => (...args: unknown[]) => mockShow(...args) }));

const NAME = { current: {} as View };
const HCP = { current: { hcp: true } as unknown as View };
type Stop = Pick<TypedGuest, 'stopped' | 'stops'>;
let keyboardUp: (() => Promise<void>) | null;

beforeEach(() => {
  mockShow.mockClear();
  keyboardUp = null;
  jest.replaceProperty(Platform, 'OS', 'ios');
  jest.spyOn(Keyboard, 'isVisible').mockReturnValue(false);
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((_event: string, done: (e: unknown) => void) => {
    keyboardUp = () => act(async () => done({ endCoordinates: { screenY: 434 } }));
    return { remove: () => (keyboardUp = null) };
  }) as never);
});
afterEach(() => jest.restoreAllMocks());

const open = (initialProps: Stop) => renderHook((stop: Stop) => useShowStopped(stop, NAME, HCP), { initialProps });

it('viser feltet, og en gang til når tastaturet er oppe', async () => {
  const { rerender } = await open({ stopped: null, stops: 0 });
  expect(mockShow).not.toHaveBeenCalled();
  await rerender({ stopped: 'hcp', stops: 1 });
  expect(mockShow.mock.calls).toEqual([[HCP.current, HCP.current, undefined]]);
  await keyboardUp!();
  expect(mockShow).toHaveBeenLastCalledWith(HCP.current, HCP.current, 434);
  // Et tastatur som åpnes senere, flytter ikke siden.
  expect(keyboardUp).toBeNull();
});

it('står tastaturet oppe alt, kommer det ingen melding om det', async () => {
  jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
  jest.spyOn(Keyboard, 'metrics').mockReturnValue({ screenX: 0, screenY: 434, width: 375, height: 233 });
  const { rerender } = await open({ stopped: null, stops: 0 });
  await rerender({ stopped: 'name', stops: 1 });
  expect(mockShow.mock.calls).toEqual([[NAME.current, NAME.current, 434]]);
  await rerender({ stopped: 'name', stops: 2 });
  expect(mockShow).toHaveBeenCalledTimes(2);
});

it('et skjema som åpnes igjen etter et steg tilbake, flytter ikke siden', async () => {
  await open({ stopped: 'name', stops: 1 });
  expect(mockShow).not.toHaveBeenCalled();
});
