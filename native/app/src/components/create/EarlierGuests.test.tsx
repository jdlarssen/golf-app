// #3174: når gjestene fra før hentes, og når skjermen ruller tilbake til dem (Type A).
import { act, render, renderHook, screen } from '@testing-library/react-native';
import type { EarlierGuest } from '../../../../../lib/games/earlierGuests';
import { fetchEarlierGuests } from '../../data/guests';
import { EarlierGuests, useEarlierGuests, useGuestScroll } from './EarlierGuests';

const mockShow = jest.fn();
jest.mock('../../data/guests', () => ({ fetchEarlierGuests: jest.fn(async () => []) }));
// En ny funksjon ved hver tegning.
jest.mock('../KeyboardInset', () => ({ useShowOnScreen: () => (...args: unknown[]) => mockShow(...args) }));

const ANNA: EarlierGuest = { id: 'anna', name: 'Anna', hcpIndex: 24.6, tee: 'D' };

it('kom lista ikke første gang, hentes den på nytt når skjemaet åpnes, og så ikke mer', async () => {
  jest.mocked(fetchEarlierGuests).mockResolvedValueOnce([]).mockResolvedValueOnce([ANNA]);
  const { result, rerender } = await renderHook(({ isFormOpen }: { isFormOpen: boolean }) => useEarlierGuests(isFormOpen), { initialProps: { isFormOpen: false } });
  expect(result.current).toEqual([]);
  await rerender({ isFormOpen: true });
  expect(result.current).toEqual([ANNA]);
  await rerender({ isFormOpen: false });
  expect(fetchEarlierGuests).toHaveBeenCalledTimes(2);
  expect(result.current).toEqual([ANNA]);
});

it('et sent, tomt svar tar ikke bort lista', async () => {
  let late!: (list: EarlierGuest[]) => void;
  jest.mocked(fetchEarlierGuests).mockReturnValueOnce(new Promise((resolve) => (late = resolve))).mockResolvedValueOnce([ANNA]);
  const { result, rerender } = await renderHook(({ isFormOpen }: { isFormOpen: boolean }) => useEarlierGuests(isFormOpen), { initialProps: { isFormOpen: false } });
  await rerender({ isFormOpen: true });
  await act(async () => late([]));
  expect(result.current).toEqual([ANNA]);
});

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

it('navnet og handicapet er én tekst, så handicapet ikke brytes alene til neste linje (#3199)', async () => {
  const bo: EarlierGuest = { id: 'bo', name: 'Bo Strand', hcpIndex: 1.5, tee: 'M' };
  await render(<EarlierGuests guests={[bo]} pickedId={null} disabled={false} onPick={jest.fn()} ref={null} testID="earlier" />);
  expect(screen.getByText(/^Bo Strand\s1,5$/)).toBeTruthy();
});
