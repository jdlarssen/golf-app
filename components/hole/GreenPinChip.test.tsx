import { Activity } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

const saveGreenPin = vi.hoisted(() => vi.fn());
vi.mock('@/app/[locale]/games/[id]/holes/[holeNumber]/greenPinActions', () => ({ saveGreenPin }));

import { GreenPinChip } from './GreenPinChip';

const chip = () => screen.getByTestId<HTMLButtonElement>('green-pin-chip');
const page = (mode: 'visible' | 'hidden') => (
  <Activity mode={mode}>
    <GreenPinChip courseId="course-1" holeNumber={7} />
  </Activity>
);

beforeEach(() => {
  saveGreenPin.mockReset();
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition: (ok: (p: unknown) => void) =>
        ok({ coords: { latitude: 63.4, longitude: 10.4, accuracy: 4 } }),
    },
  });
});
afterEach(() => vi.useRealTimers());

describe('GreenPinChip', () => {
  it('can be tried again when the call to the server breaks', async () => {
    saveGreenPin.mockRejectedValue(new Error('network'));
    render(page('visible'));
    await act(async () => fireEvent.click(chip()));
    expect(chip().disabled).toBe(false);
    expect(screen.getByTestId('green-pin-error')).toHaveTextContent('Kunne ikke lagre punktet');
  });

  it('the thanks do not stay when the player leaves the hole before they are gone', async () => {
    vi.useFakeTimers();
    saveGreenPin.mockResolvedValue({ ok: true });
    const { rerender } = render(page('visible'));
    await act(async () => fireEvent.click(chip()));
    expect(screen.getByTestId('green-pin-thanks')).toBeInTheDocument();
    rerender(page('hidden'));
    rerender(page('visible'));
    act(() => vi.advanceTimersByTime(5_000));
    expect(screen.queryByTestId('green-pin-thanks')).toBeNull();
    expect(screen.queryByTestId('green-pin-chip')).toBeNull();
  });
});
