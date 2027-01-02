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

  it('a guest from before who is in the round before the answer is here: nothing is said about the name', () => {
    const action = vi.fn<(fd: FormData) => Promise<void>>(async () => {});
    const anna = { id: 'anna', name: 'Anna', hcpIndex: 24.6, tee: 'D' as const };
    const form = (inRound: { id: string; name: string }[]) => (
      <AddGuestForm action={action} earlierGuests={[anna]} inRound={inRound} />
    );
    const { rerender } = render(form([]));
    fireEvent.click(screen.getByRole('button', { name: 'Anna, handicap 24,6' }));
    rerender(form([{ id: 'anna', name: 'Anna' }]));
    expect(screen.queryByText(/Det er alt en Anna her/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Handicap'), { target: { value: '20' } });
    expect(screen.getByText(/Det er alt en Anna her/)).toBeInTheDocument();
  });

  it('a name that is in the round already: asks for a last name, and the guest can still be added', async () => {
    const action = vi.fn<(fd: FormData) => Promise<void>>(async () => {});
    render(<AddGuestForm action={action} inRound={[{ id: 'ola', name: 'Ola' }]} />);
    const HINT = 'Det er alt en Ola her. Legg til etternavn, så ser dere forskjell.';
    fireEvent.change(screen.getByLabelText('Navn'), { target: { value: 'Ola Hansen' } });
    expect(screen.queryByText(HINT)).toBeNull();
    fireEvent.change(screen.getByLabelText('Navn'), { target: { value: 'Ola' } });
    expect(screen.getByText(HINT)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Handicap'), { target: { value: '12' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Legg til gjest' })));
    expect(action).toHaveBeenCalledTimes(1);
  });

  const guest = (i: number) => ({ id: `g${i}`, name: `Gjest ${i}`, hcpIndex: 9, tee: 'M' as const });
  const pills = () => screen.queryAllByRole('button', { name: /handicap/ });

  it('a list that could not be read says so, and the form still works', async () => {
    const action = vi.fn<(fd: FormData) => Promise<void>>(async () => {});
    render(<AddGuestForm action={action} earlierGuests={null} />);
    expect(screen.getByText('Fikk ikke hentet gjestene dine fra før. Last siden på nytt.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Navn'), { target: { value: 'Anna' } });
    fireEvent.change(screen.getByLabelText('Handicap'), { target: { value: '12' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Legg til gjest' })));
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('twelve guests, and «Vis alle» for the rest', () => {
    const { rerender } = render(<AddGuestForm action={vi.fn()} earlierGuests={Array.from({ length: 12 }, (_, i) => guest(i))} />);
    expect(screen.queryByRole('button', { name: /^Vis alle/ })).toBeNull();
    rerender(<AddGuestForm action={vi.fn()} earlierGuests={Array.from({ length: 14 }, (_, i) => guest(i))} />);
    expect(pills()).toHaveLength(12);
    fireEvent.click(screen.getByRole('button', { name: 'Vis alle 14' }));
    expect(pills()).toHaveLength(14);
    expect(screen.queryByRole('button', { name: /^Vis alle/ })).toBeNull();
  });

  it('a second tap on the chosen guest empties the form', () => {
    render(<AddGuestForm action={vi.fn()} earlierGuests={[guest(1)]} />);
    fireEvent.click(pills()[0]!);
    expect(screen.getByLabelText('Navn')).toHaveValue('Gjest 1');
    fireEvent.click(pills()[0]!);
    expect(screen.getByLabelText('Navn')).toHaveValue('');
    expect(pills()[0]).toHaveAttribute('aria-pressed', 'false');
  });
});
