import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { AddGuestForm } from './AddGuestForm';

/**
 * Type C render-test (én per komponent, #1009): gjeste-skjemaet monterer med
 * navn-/hcp-/tee-feltene `parseGuestProfile` forventer, og next-intl-katalogen
 * har nøklene. Valideringsreglene testes i lib/games/createGuestPlayer.test.ts
 * (Type A) — her verifiseres kun struktur via testid/feltnavn, aldri norsk copy.
 */
describe('AddGuestForm', () => {
  it('monterer skjemaet med guest_name/guest_hcp/guest_tee-feltene', () => {
    const { getByTestId, container } = render(
      <AddGuestForm action={vi.fn(async () => {})} />,
    );

    const form = getByTestId('add-guest-form');
    expect(form).toBeTruthy();
    expect(container.querySelector('input[name="guest_name"]')).toBeTruthy();
    expect(container.querySelector('input[name="guest_hcp"]')).toBeTruthy();
    const tee = container.querySelector('select[name="guest_tee"]');
    expect(tee).toBeTruthy();
    const values = Array.from(tee!.querySelectorAll('option')).map(
      (o) => (o as HTMLOptionElement).value,
    );
    expect(values).toEqual(['M', 'D', 'J']);
  });

  it('a guest from before fills the form, and it is empty after the answer', async () => {
    const action = vi.fn<(fd: FormData) => Promise<void>>(async () => {});
    render(
      <AddGuestForm
        action={action}
        earlierGuests={[
          { id: 'anna', name: 'Anna', hcpIndex: 24.6, tee: 'D' },
          { id: 'bo', name: 'Bo', hcpIndex: 9, tee: 'M' },
        ]}
        inRound={[{ id: 'bo', name: 'Bo' }]}
      />,
    );
    expect(screen.queryByRole('button', { name: /^Bo,/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Anna, handicap 24,6' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Legg til gjest' })));
    expect(Object.fromEntries(action.mock.calls[0]![0])).toEqual({
      guest_id: 'anna',
      guest_name: 'Anna',
      guest_hcp: '24,6',
      guest_tee: 'D',
    });
    expect(screen.getByLabelText('Navn')).toHaveValue('');
    expect(screen.getByLabelText('Tee-kategori')).toHaveValue('M');
    expect(screen.getByRole('button', { name: /^Anna,/ })).toHaveAttribute('aria-pressed', 'false');
  });
});
