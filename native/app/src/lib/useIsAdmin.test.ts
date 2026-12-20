// #3042 K16-4 (Type A): adminsvaret skiller «vet ikke ennå» fra «nei».
import { renderHook, waitFor } from '@testing-library/react-native';
import { useIsAdmin } from './useIsAdmin';

const mockFetchOwnProfile = jest.fn((..._args: unknown[]): Promise<unknown> => Promise.resolve({ isAdmin: false }));
jest.mock('../data/profile', () => ({
  fetchOwnProfile: (...args: unknown[]) => mockFetchOwnProfile(...args),
}));

beforeEach(() => mockFetchOwnProfile.mockClear());

describe('useIsAdmin', () => {
  it('null mens profilen hentes, så svaret', async () => {
    let answer: (value: unknown) => void = () => undefined;
    mockFetchOwnProfile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { result } = await renderHook(() => useIsAdmin('anne'));
    expect(result.current).toBeNull();
    answer({ isAdmin: true });
    await waitFor(() => expect(result.current).toBe(true));
    expect(mockFetchOwnProfile).toHaveBeenCalledWith('anne');
  });

  it('en feil gir false: uten svar er ingen admin', async () => {
    mockFetchOwnProfile.mockImplementationOnce(() => Promise.reject(new Error('uten nett')));
    const { result } = await renderHook(() => useIsAdmin('anne'));
    await waitFor(() => expect(result.current).toBe(false));
  });

  it('henter ingenting når svaret ikke trengs', async () => {
    const { result } = await renderHook(() => useIsAdmin('anne', false));
    expect(result.current).toBeNull();
    expect(mockFetchOwnProfile).not.toHaveBeenCalled();
  });

  it('en ny bruker gir null til den nye profilen er lest', async () => {
    mockFetchOwnProfile.mockImplementationOnce(() => Promise.resolve({ isAdmin: true }));
    const { result, rerender } = await renderHook(({ userId }: { userId: string }) => useIsAdmin(userId), {
      initialProps: { userId: 'anne' },
    });
    await waitFor(() => expect(result.current).toBe(true));
    let answer: (value: unknown) => void = () => undefined;
    mockFetchOwnProfile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await rerender({ userId: 'kari' });
    expect(result.current).toBeNull();
    answer({ isAdmin: false });
    await waitFor(() => expect(result.current).toBe(false));
  });
});
