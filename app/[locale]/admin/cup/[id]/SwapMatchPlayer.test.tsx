import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SwapMatchPlayer } from './SwapMatchPlayer';

// Type C render-test per docs/test-discipline.md, kun struktur:
// panelet er skjult bak knappen, og åpnet viser det begge nedtrekkene med
// valgene serveren sendte inn. Selve byttet (guards, bunt-oppløsning,
// kompensering) er dekket av lib/cup/matchSwapValidation.test.ts og
// lib/cup/actions.test.ts — server-action-en mockes bort her.
vi.mock('@/lib/cup/actions', () => ({
  swapCupMatchPlayer: vi.fn(async () => ({ error: '' })),
}));

const OUT_OPTIONS = [
  { userId: 'p1', label: 'Kari (Ørnen)' },
  { userId: 'p2', label: 'Ola (Falken)' },
];
const IN_OPTIONS = [{ userId: 'r1', label: 'Reserve Reidun' }];

describe('SwapMatchPlayer', () => {
  it('åpner byttepanelet med begge nedtrekkene fylt fra propsene', () => {
    render(
      <SwapMatchPlayer
        tournamentId="cup-1"
        gameId="g-1"
        outOptions={OUT_OPTIONS}
        inOptions={IN_OPTIONS}
      />,
    );

    // Lukket: kun åpne-knappen, ingen nedtrekk.
    expect(screen.queryByTestId('cup-swap-panel-g-1')).toBeNull();
    fireEvent.click(screen.getByTestId('cup-swap-open-g-1'));

    const outSelect = screen.getByTestId('cup-swap-out-g-1') as HTMLSelectElement;
    const inSelect = screen.getByTestId('cup-swap-in-g-1') as HTMLSelectElement;
    expect([...outSelect.options].map((o) => o.value)).toEqual(['p1', 'p2']);
    expect([...inSelect.options].map((o) => o.value)).toEqual(['r1']);
    expect(screen.getByTestId('cup-swap-submit-g-1')).toBeTruthy();
  });

  it('den som spiller i en annen gruppe, har gruppa på raden og en setning når hen er valgt (#3174)', () => {
    render(
      <SwapMatchPlayer
        tournamentId="cup-1"
        gameId="g-1"
        outOptions={OUT_OPTIONS}
        inOptions={[...IN_OPTIONS, { userId: 'ola', label: 'Ola', otherGroup: 2 }]}
      />,
    );
    fireEvent.click(screen.getByTestId('cup-swap-open-g-1'));
    const inSelect = screen.getByTestId('cup-swap-in-g-1') as HTMLSelectElement;
    expect([...inSelect.options].map((o) => o.text)).toEqual(['Reserve Reidun', 'Ola (Gruppe 2)']);
    expect(inSelect.value).toBe('r1');
    expect(screen.queryByTestId('cup-swap-other-group-g-1')).toBeNull();

    fireEvent.change(inSelect, { target: { value: 'ola' } });
    expect(screen.getByTestId('cup-swap-other-group-g-1')).toHaveTextContent(
      'Ola spiller også i gruppe 2. Husk å bytte hen ut der etterpå.',
    );
  });

  it.each([
    [{ otherGroup: 1, otherGroupBlocked: 'already_started' as const }, 'Ola (Gruppe 1)', 'Ola spiller i gruppe 1, som har startet. Der kan du ikke bytte hen ut.'],
    [{ otherGroup: 1, otherGroupBlocked: 'match_has_withdrawal' as const }, 'Ola (Gruppe 1)', 'Ola spiller i gruppe 1, der noen har trukket seg. Der kan du ikke bytte hen ut.'],
    [{ withdrawn: true }, 'Ola (Trukket)', null],
  ])('ber ikke om et bytte som ikke går an: %o (#3174)', (over, option, line) => {
    render(<SwapMatchPlayer tournamentId="cup-1" gameId="g-1" outOptions={OUT_OPTIONS} inOptions={[{ userId: 'ola', label: 'Ola', ...over }]} />);
    fireEvent.click(screen.getByTestId('cup-swap-open-g-1'));
    expect((screen.getByTestId('cup-swap-in-g-1') as HTMLSelectElement).options[0].text).toBe(option);
    if (line) expect(screen.getByTestId('cup-swap-other-group-g-1')).toHaveTextContent(line);
    else expect(screen.queryByTestId('cup-swap-other-group-g-1')).toBeNull();
  });

  it('den som står valgt inn, følger laget til den som går ut (#3174)', () => {
    const outOptions = [{ ...OUT_OPTIONS[0], team: 1 as const }, { ...OUT_OPTIONS[1], team: 2 as const }];
    const inOptions = [{ userId: 'even', label: 'Even', team: 2 as const }, { userId: 'selma', label: 'Selma', team: 1 as const }];
    render(<SwapMatchPlayer tournamentId="cup-1" gameId="g-1" outOptions={outOptions} inOptions={inOptions} />);
    fireEvent.click(screen.getByTestId('cup-swap-open-g-1'));
    const inSelect = screen.getByTestId('cup-swap-in-g-1') as HTMLSelectElement;
    expect(inSelect.value).toBe('selma');
    fireEvent.change(screen.getByTestId('cup-swap-out-g-1'), { target: { value: 'p2' } });
    expect(inSelect.value).toBe('even');
  });
});
