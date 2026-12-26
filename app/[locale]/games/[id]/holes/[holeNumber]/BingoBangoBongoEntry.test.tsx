import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { Activity } from 'react';
import { clearUnsavedChoices } from '@/lib/choices/unsavedChoices';
import { BingoBangoBongoEntry } from './BingoBangoBongoEntry';

// Mock server-action — vi tester at komponenten kaller den med riktige args og
// håndterer suksess/feil-respons. Selve server-side-validering er testet i
// `lib/bbb/setBingoBangoBongoHole.test.ts`.
const setBingoBangoBongoHoleMock = vi.fn();
vi.mock('@/lib/bbb/setBingoBangoBongoHole', () => ({
  setBingoBangoBongoHole: (...args: unknown[]) =>
    setBingoBangoBongoHoleMock(...args),
}));

const PLAYERS = [
  { userId: 'u1', name: 'Anders' },
  { userId: 'u2', name: 'Bente' },
  { userId: 'u3', name: 'Carl' },
];

function defaultProps(
  overrides: Partial<Parameters<typeof BingoBangoBongoEntry>[0]> = {},
) {
  return {
    gameId: 'game-1',
    holeNumber: 5,
    players: PLAYERS,
    savedHole: null,
    disabled: false,
    onSaved: vi.fn(),
    onRefresh: vi.fn(),
    ...overrides,
  };
}

describe('BingoBangoBongoEntry', () => {
  beforeEach(() => {
    clearUnsavedChoices();
    setBingoBangoBongoHoleMock.mockReset();
    setBingoBangoBongoHoleMock.mockResolvedValue({ ok: true });
  });

  it('rendrer tre rader — Bingo, Bango, Bongo', () => {
    render(<BingoBangoBongoEntry {...defaultProps()} />);
    expect(screen.getByTestId('bbb-row-bingoUserId')).toBeTruthy();
    expect(screen.getByTestId('bbb-row-bangoUserId')).toBeTruthy();
    expect(screen.getByTestId('bbb-row-bongoUserId')).toBeTruthy();
  });

  it('rendrer alle spillere som chips pluss Ingen-knapp for alle rader', () => {
    render(<BingoBangoBongoEntry {...defaultProps()} />);
    // Tre kategorier × tre spillere
    expect(screen.getAllByTestId(/bbb-chip-bingoUserId-u\d/)).toHaveLength(3);
    expect(screen.getAllByTestId(/bbb-chip-bangoUserId-u\d/)).toHaveLength(3);
    expect(screen.getAllByTestId(/bbb-chip-bongoUserId-u\d/)).toHaveLength(3);
    // Ingen-knapp per rad
    expect(screen.getByTestId('bbb-chip-bingoUserId-ingen')).toBeTruthy();
    expect(screen.getByTestId('bbb-chip-bangoUserId-ingen')).toBeTruthy();
    expect(screen.getByTestId('bbb-chip-bongoUserId-ingen')).toBeTruthy();
  });

  it('reflekterer lagret valg — valgt spiller er markert som pressed', () => {
    render(
      <BingoBangoBongoEntry
        {...defaultProps({
          savedHole: {
            holeNumber: 5,
            bingoUserId: 'u1',
            bangoUserId: 'u2',
            bongoUserId: null,
          },
        })}
      />,
    );
    expect(
      screen.getByTestId('bbb-chip-bingoUserId-u1').getAttribute('aria-pressed'),
    ).toBe('true');
    expect(
      screen.getByTestId('bbb-chip-bangoUserId-u2').getAttribute('aria-pressed'),
    ).toBe('true');
    // Bongo er null → Ingen-knappen er pressed
    expect(
      screen.getByTestId('bbb-chip-bongoUserId-ingen').getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('klikk på spiller-chip kaller setBingoBangoBongoHole og onSaved', async () => {
    const onSaved = vi.fn();
    render(<BingoBangoBongoEntry {...defaultProps({ onSaved })} />);

    fireEvent.click(screen.getByTestId('bbb-chip-bingoUserId-u2'));

    // #1950: only the tapped category travels, to the server and to the
    // parent's merge, so a flight-mate's concurrent category is not overwritten.
    await waitFor(() => {
      expect(setBingoBangoBongoHoleMock).toHaveBeenCalledWith({
        gameId: 'game-1',
        holeNumber: 5,
        key: 'bingoUserId',
        userId: 'u2',
      });
    });
    expect(onSaved).toHaveBeenCalledWith('bingoUserId', 'u2');
  });

  // #2090: the chips can show an old snapshot while realtime lags. «Ingen» on a
  // category that already shows empty sends nothing (it could only write NULL
  // over a flight-mate's registration) and asks for a fresh read instead.
  it('«Ingen» på en tom kategori sender ingenting og ber om en fersk lesing', () => {
    const onSaved = vi.fn();
    const onRefresh = vi.fn();
    render(
      <BingoBangoBongoEntry
        {...defaultProps({
          onSaved,
          onRefresh,
          savedHole: { holeNumber: 5, bingoUserId: null, bangoUserId: 'u2', bongoUserId: null },
        })}
      />,
    );

    fireEvent.click(screen.getByTestId('bbb-chip-bingoUserId-ingen'));

    expect(setBingoBangoBongoHoleMock).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(onRefresh).toHaveBeenCalledTimes(1);
    // No save in flight, so the chips stay tappable.
    expect(
      (screen.getByTestId('bbb-chip-bingoUserId-u1') as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('«Ingen» på en valgt kategori tømmer den som før', async () => {
    const onSaved = vi.fn();
    const onRefresh = vi.fn();
    render(
      <BingoBangoBongoEntry
        {...defaultProps({
          onSaved,
          onRefresh,
          savedHole: { holeNumber: 5, bingoUserId: null, bangoUserId: 'u2', bongoUserId: null },
        })}
      />,
    );

    fireEvent.click(screen.getByTestId('bbb-chip-bangoUserId-ingen'));

    await waitFor(() => {
      expect(setBingoBangoBongoHoleMock).toHaveBeenCalledWith({
        gameId: 'game-1',
        holeNumber: 5,
        key: 'bangoUserId',
        userId: null,
      });
    });
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('bangoUserId', null));
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('viser feilmelding og tilbakestiller ved ok:false', async () => {
    setBingoBangoBongoHoleMock.mockResolvedValueOnce({
      ok: false,
      error: 'rls_denied',
    });
    const onSaved = vi.fn();
    render(<BingoBangoBongoEntry {...defaultProps({ onSaved })} />);

    fireEvent.click(screen.getByTestId('bbb-chip-bingoUserId-u1'));

    await waitFor(() => {
      expect(screen.getByTestId('bbb-error').textContent).toContain(
        'Kunne ikke lagre',
      );
    });
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('følger savedHole når den endrer seg etter mount (flight-kamerat live, #1836)', () => {
    const { rerender } = render(
      <BingoBangoBongoEntry {...defaultProps({ savedHole: null })} />,
    );
    expect(
      screen.getByTestId('bbb-chip-bingoUserId-u1').getAttribute('aria-pressed'),
    ).toBe('false');

    rerender(
      <BingoBangoBongoEntry
        {...defaultProps({
          savedHole: {
            holeNumber: 5,
            bingoUserId: 'u1',
            bangoUserId: null,
            bongoUserId: null,
          },
        })}
      />,
    );

    expect(
      screen.getByTestId('bbb-chip-bingoUserId-u1').getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('disabler alle knapper når disabled=true', () => {
    render(<BingoBangoBongoEntry {...defaultProps({ disabled: true })} />);
    const buttons = screen
      .getAllByRole('button')
      .filter((b) => b.getAttribute('data-testid')?.startsWith('bbb-chip'));
    expect(buttons.length).toBeGreaterThan(0);
    buttons.forEach((btn) => {
      expect((btn as HTMLButtonElement).disabled).toBe(true);
    });
  });

  // One tap too many on the chosen name used to empty the category without a word.
  it('a tap on the name that is already chosen does not empty it', () => {
    const onRefresh = vi.fn();
    render(
      <BingoBangoBongoEntry
        {...defaultProps({
          onRefresh,
          savedHole: { holeNumber: 5, bingoUserId: 'u1', bangoUserId: null, bongoUserId: null },
        })}
      />,
    );
    fireEvent.click(screen.getByTestId('bbb-chip-bingoUserId-u1'));
    expect(setBingoBangoBongoHoleMock).not.toHaveBeenCalled();
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('«Ingen» on an empty row clears the error and sends nothing', async () => {
    setBingoBangoBongoHoleMock.mockResolvedValueOnce({ ok: false, error: 'rls_denied' });
    render(<BingoBangoBongoEntry {...defaultProps()} />);
    fireEvent.click(screen.getByTestId('bbb-chip-bangoUserId-u2'));
    await screen.findByTestId('bbb-error');
    fireEvent.click(screen.getByTestId('bbb-chip-bangoUserId-ingen'));
    expect(screen.queryByTestId('bbb-error')).toBeNull();
    expect(setBingoBangoBongoHoleMock).toHaveBeenCalledTimes(1);
  });

  it('the error stands on its own row after the hole is left and opened again, until the choice is saved', async () => {
    setBingoBangoBongoHoleMock.mockResolvedValueOnce({ ok: false, error: 'rls_denied' });
    const { unmount } = render(<BingoBangoBongoEntry {...defaultProps()} />);
    fireEvent.click(screen.getByTestId('bbb-chip-bangoUserId-u2'));
    unmount();
    render(<BingoBangoBongoEntry {...defaultProps()} />);
    await waitFor(() =>
      expect(within(screen.getByTestId('bbb-row-bangoUserId')).getByTestId('bbb-error')).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByTestId('bbb-chip-bangoUserId-u2'));
    await waitFor(() => expect(screen.queryByTestId('bbb-error')).toBeNull());
  });

  it('a save that fails while the hole is hidden: the chip has snapped back when the player returns', async () => {
    let answer!: (a: unknown) => void;
    setBingoBangoBongoHoleMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const hole = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <BingoBangoBongoEntry {...defaultProps()} />
      </Activity>
    );
    const { rerender } = render(hole('visible'));
    fireEvent.click(screen.getByTestId('bbb-chip-bangoUserId-u2'));
    rerender(hole('hidden'));
    await act(async () => answer({ ok: false, error: 'rls_denied' }));
    rerender(hole('visible'));
    expect(screen.getByTestId('bbb-chip-bangoUserId-u2')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('bbb-chip-bangoUserId-u2')).toBeEnabled();
    expect(screen.getByTestId('bbb-error')).toBeInTheDocument();
  });
});
