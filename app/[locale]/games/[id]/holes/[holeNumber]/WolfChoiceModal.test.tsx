import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { clearUnsavedChoices, getUnsavedChoices } from '@/lib/choices/unsavedChoices';
import { wolfPayout } from '@/lib/wolf/wolfPayout';
import { WolfChoiceModal } from './WolfChoiceModal';

// Mock server-action — vi tester at modalen kaller den med riktige args og
// håndterer suksess/feil-respons. Selve server-side-validering er testet i
// `lib/wolf/setWolfChoice.test.ts`.
const setWolfChoiceMock = vi.fn();
vi.mock('@/lib/wolf/setWolfChoice', () => ({
  setWolfChoice: (...args: unknown[]) => setWolfChoiceMock(...args),
}));

const OTHER_PLAYERS = [
  { userId: 'u2', name: 'Anders' },
  { userId: 'u3', name: 'Bente' },
  { userId: 'u4', name: 'Carl' },
];

function defaultProps(overrides: Partial<Parameters<typeof WolfChoiceModal>[0]> = {}) {
  return {
    isOpen: true,
    gameId: 'game-1',
    holeNumber: 3,
    wolfUserId: 'u1',
    otherPlayers: OTHER_PLAYERS,
    payout: wolfPayout(4, 1),
    stake: 1,
    onClose: vi.fn(),
    onChoiceSaved: vi.fn(),
    ...overrides,
  };
}

describe('WolfChoiceModal', () => {
  beforeEach(() => {
    clearUnsavedChoices();
    setWolfChoiceMock.mockReset();
    setWolfChoiceMock.mockResolvedValue({ ok: true });
  });

  it('rendrer ingenting når isOpen=false', () => {
    render(<WolfChoiceModal {...defaultProps({ isOpen: false })} />);
    expect(screen.queryByTestId('wolf-choice-modal')).toBeNull();
    expect(screen.queryByTestId('wolf-lone-button')).toBeNull();
  });

  it('rendrer 5 knapper når åpen (3 partnere + Lone + Blind)', () => {
    render(<WolfChoiceModal {...defaultProps()} />);
    expect(screen.getByTestId('wolf-partner-button-u2')).toBeTruthy();
    expect(screen.getByTestId('wolf-partner-button-u3')).toBeTruthy();
    expect(screen.getByTestId('wolf-partner-button-u4')).toBeTruthy();
    expect(screen.getByTestId('wolf-lone-button')).toBeTruthy();
    expect(screen.getByTestId('wolf-blind-button')).toBeTruthy();
  });

  it('viser navn på partner-knapper', () => {
    render(<WolfChoiceModal {...defaultProps()} />);
    expect(screen.getByText(/Partner: Anders/)).toBeTruthy();
    expect(screen.getByText(/Partner: Bente/)).toBeTruthy();
    expect(screen.getByText(/Partner: Carl/)).toBeTruthy();
  });

  it('klikk på partner-knapp kaller setWolfChoice med choice=partner + partnerUserId', async () => {
    const onChoiceSaved = vi.fn();
    const onClose = vi.fn();
    render(
      <WolfChoiceModal
        {...defaultProps({ onChoiceSaved, onClose })}
      />,
    );
    fireEvent.click(screen.getByTestId('wolf-partner-button-u3'));
    await waitFor(() => {
      expect(setWolfChoiceMock).toHaveBeenCalledWith({
        gameId: 'game-1',
        holeNumber: 3,
        wolfUserId: 'u1',
        choice: 'partner',
        partnerUserId: 'u3',
      });
    });
    expect(onChoiceSaved).toHaveBeenCalledWith('partner', 'u3');
    expect(onClose).toHaveBeenCalled();
  });

  it('klikk på Lone Wolf kaller setWolfChoice med choice=lone, partnerUserId=null', async () => {
    const onChoiceSaved = vi.fn();
    render(<WolfChoiceModal {...defaultProps({ onChoiceSaved })} />);
    fireEvent.click(screen.getByTestId('wolf-lone-button'));
    await waitFor(() => {
      expect(setWolfChoiceMock).toHaveBeenCalledWith(
        expect.objectContaining({
          choice: 'lone',
          partnerUserId: null,
        }),
      );
    });
    expect(onChoiceSaved).toHaveBeenCalledWith('lone', null);
  });

  it('klikk på Blind Wolf kaller setWolfChoice med choice=blind, partnerUserId=null', async () => {
    const onChoiceSaved = vi.fn();
    render(<WolfChoiceModal {...defaultProps({ onChoiceSaved })} />);
    fireEvent.click(screen.getByTestId('wolf-blind-button'));
    await waitFor(() => {
      expect(setWolfChoiceMock).toHaveBeenCalledWith(
        expect.objectContaining({
          choice: 'blind',
          partnerUserId: null,
        }),
      );
    });
    expect(onChoiceSaved).toHaveBeenCalledWith('blind', null);
  });

  it('legger fokus på første valg-knapp og holder Tab inne i modalen', () => {
    render(<WolfChoiceModal {...defaultProps()} />);
    const firstChoice = screen.getByTestId('wolf-partner-button-u2');
    const closeButton = screen.getByTestId('wolf-modal-close');

    expect(firstChoice).toHaveFocus();

    // Tab fra siste element wrapper til første i stedet for å havne bak modalen.
    act(() => closeButton.focus());
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(firstChoice).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(closeButton).toHaveFocus();
  });

  it('i et reveal-spill som pågår (uten payout) viser valget ingen tall og ingen innsats', () => {
    // #2313/#2314: tallene røper delte hull, og dermed slag, før runden er over.
    // Fiksturnavnene har ingen sifre, så ethvert siffer i dialogen er en lekkasje.
    render(<WolfChoiceModal {...defaultProps({ payout: null, stake: 2 })} />);
    expect(screen.getByTestId('wolf-choice-modal').textContent).not.toMatch(/\d/);
    expect(screen.getByTestId('wolf-lone-button').textContent).toContain(
      'Alene mot resten',
    );
    expect(screen.getByTestId('wolf-blind-button').textContent).toContain(
      'Meldt før utslag',
    );
    expect(screen.queryByTestId('wolf-stake-line')).toBeNull();
  });

  it('viser feilmelding ved rls_denied uten å lukke modalen', async () => {
    setWolfChoiceMock.mockResolvedValueOnce({ ok: false, error: 'rls_denied' });
    const onClose = vi.fn();
    const onChoiceSaved = vi.fn();
    render(
      <WolfChoiceModal {...defaultProps({ onClose, onChoiceSaved })} />,
    );
    fireEvent.click(screen.getByTestId('wolf-lone-button'));
    await waitFor(() => {
      expect(screen.getByTestId('wolf-modal-error').textContent).toContain(
        'Wolf på dette hullet',
      );
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(onChoiceSaved).not.toHaveBeenCalled();
  });

  // Each refusal has its own sentence. A hole another player already saved must
  // not read as «du må være Wolf».
  it.each([
    ['hole_taken', 'En annen spiller har alt lagret Wolf-valget på dette hullet'],
    ['not_wolf_on_hole', 'Du er ikke Wolf på dette hullet'],
    ['game_not_active', 'mens runden pågår'],
    ['partner_not_in_game', 'Partneren er ikke med i dette spillet'],
    ['save_failed', 'Fikk ikke lagret valget'],
  ])('viser egen tekst for %s', async (error, text) => {
    setWolfChoiceMock.mockResolvedValueOnce({ ok: false, error });
    const onClose = vi.fn();
    render(<WolfChoiceModal {...defaultProps({ onClose })} />);
    fireEvent.click(screen.getByTestId('wolf-lone-button'));
    await waitFor(() => {
      expect(screen.getByTestId('wolf-modal-error').textContent).toContain(text);
    });
    expect(screen.getByTestId('wolf-modal-error').textContent).not.toContain('Du må være Wolf');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('en kode modalen ikke kjenner, gir den generelle feilen', async () => {
    setWolfChoiceMock.mockResolvedValueOnce({ ok: false, error: 'a_code_from_a_newer_server' });
    render(<WolfChoiceModal {...defaultProps()} />);
    fireEvent.click(screen.getByTestId('wolf-lone-button'));
    await waitFor(() => {
      expect(screen.getByTestId('wolf-modal-error').textContent).toContain('Noe gikk galt');
    });
  });

  it('changing a saved choice: the same buttons, the current one marked, and no steps', () => {
    render(<WolfChoiceModal {...defaultProps({ current: { choice: 'partner', partnerUserId: 'u3' } })} />);
    expect(screen.getByTestId('wolf-partner-button-u3')).toHaveTextContent('Valgt nå');
    expect(screen.getByTestId('wolf-partner-button-u3')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('wolf-partner-button-u2')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('wolf-lone-button')).not.toHaveTextContent('Valgt nå');
    expect(screen.queryByTestId('wolf-flow-steps')).toBeNull();
  });

  it('a failed choice is on the list after «Lukk», so the next hole can tell it, and it stands when the window opens again', async () => {
    setWolfChoiceMock.mockResolvedValueOnce({ ok: false, error: 'save_failed' });
    const { rerender } = render(<WolfChoiceModal {...defaultProps()} />);
    fireEvent.click(screen.getByTestId('wolf-lone-button'));
    const error = (await screen.findByTestId('wolf-modal-error')).textContent;
    fireEvent.click(screen.getByTestId('wolf-modal-close'));
    expect(getUnsavedChoices()).toEqual([
      expect.objectContaining({ gameId: 'game-1', holeNumber: 3, key: 'wolf', what: 'Wolf-valget', error }),
    ]);
    rerender(<WolfChoiceModal {...defaultProps({ isOpen: false })} />);
    rerender(<WolfChoiceModal {...defaultProps()} />);
    expect(screen.getByTestId('wolf-modal-error')).toHaveTextContent(error!);
    fireEvent.click(screen.getByTestId('wolf-lone-button'));
    await waitFor(() => expect(getUnsavedChoices()).toEqual([]));
  });

  it.each([
    ['«Lukk»', () => fireEvent.click(screen.getByTestId('wolf-modal-close'))],
    ['Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
    ['a tap outside', () => fireEvent.click(screen.getByTestId('wolf-choice-modal'))],
  ])('%s after a failed change settles for the saved choice: no old error', async (_, close) => {
    setWolfChoiceMock.mockResolvedValueOnce({ ok: false, error: 'save_failed' });
    const onClose = vi.fn();
    render(<WolfChoiceModal {...defaultProps({ onClose, current: { choice: 'blind', partnerUserId: null } })} />);
    fireEvent.click(screen.getByTestId('wolf-lone-button'));
    await screen.findByTestId('wolf-modal-error');
    close();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(getUnsavedChoices()).toEqual([]);
    expect(screen.queryByTestId('wolf-modal-error')).toBeNull();
  });
});
