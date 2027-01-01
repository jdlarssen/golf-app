// #3174: når skjermen ruller tilbake til gjestene fra før (Type A).
import { act, renderHook } from '@testing-library/react-native';
import { useGuestScroll } from './EarlierGuests';

const mockShow = jest.fn();
jest.mock('../../data/guests', () => ({ fetchEarlierGuests: async () => [] }));
// En ny funksjon ved hver tegning.
jest.mock('../KeyboardInset', () => ({ useShowOnScreen: () => (...args: unknown[]) => mockShow(...args) }));

it('ruller tilbake én gang per gjest som er lagt til, og ikke når skjermen tegnes på nytt', async () => {
  const { result, rerender } = await renderHook(() => useGuestScroll());
  await rerender({});
  expect(mockShow).not.toHaveBeenCalled();
  await act(async () => result.current.showList());
  expect(mockShow).toHaveBeenCalledTimes(1);
  await rerender({});
  expect(mockShow).toHaveBeenCalledTimes(1);
  await act(async () => result.current.showList());
  expect(mockShow).toHaveBeenCalledTimes(2);
});
