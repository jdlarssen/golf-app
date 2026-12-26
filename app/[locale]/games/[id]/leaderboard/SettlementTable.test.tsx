import { Activity } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { SettlementTable, type SettlementPlayerInfo } from './SettlementTable';
import type { Settlement } from '@/lib/scoring/settlement';
import { block } from '@/app/__tests__/cssTokens';

/**
 * Type C (#2296): the receipt's structure and the copy button. The amounts are
 * the engine's (lib/scoring/settlement.test.ts) and the text's
 * (lib/format/settlementText.test.ts); this only checks what is shown when.
 */

const writeTextMock = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  vi.clearAllMocks();
  writeTextMock.mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: writeTextMock },
    configurable: true,
  });
});

const PLAYERS = new Map<string, SettlementPlayerInfo>([
  ['marte', { name: 'Marte Holm', nickname: 'Marte' }],
  ['kristian', { name: 'Kristian', nickname: null }],
  ['anders', { name: 'Anders', nickname: null }],
  ['jonas', { name: 'Jonas', nickname: null }],
]);

const SETTLEMENT: Settlement = {
  krPerUnit: 20,
  unitLabel: 'skin',
  perPlayer: [
    { userId: 'marte', units: 4, netKr: 40 },
    { userId: 'kristian', units: 3, netKr: 20 },
    { userId: 'anders', units: 1, netKr: -20 },
    { userId: 'jonas', units: 0, netKr: -40 },
  ],
  payments: [
    { fromUserId: 'jonas', toUserId: 'marte', kr: 40 },
    { fromUserId: 'anders', toUserId: 'kristian', kr: 20 },
  ],
};

function renderTable(props: { settlement?: Settlement; isFinal: boolean }) {
  return render(
    <SettlementTable
      settlement={props.settlement ?? SETTLEMENT}
      playersById={PLAYERS}
      gameName="Lørdagsrunden"
      mode="skins"
      isFinal={props.isFinal}
    />,
  );
}

describe('SettlementTable', () => {
  it('shows the receipt, and the copy button only when the game is over and someone pays', () => {
    const { rerender } = renderTable({ isFinal: true });

    const section = screen.getByRole('region', { name: 'Oppgjøret' });
    expect(within(section).getAllByRole('listitem')).toHaveLength(2);
    expect(within(section).getByTestId('settlement-copy')).toBeInTheDocument();

    // Live: «så langt», no button.
    rerender(
      <SettlementTable
        settlement={SETTLEMENT}
        playersById={PLAYERS}
        gameName="Lørdagsrunden"
        mode="skins"
        isFinal={false}
      />,
    );
    expect(screen.getByRole('region', { name: 'Oppgjøret så langt' })).toBeInTheDocument();
    expect(screen.queryByTestId('settlement-copy')).not.toBeInTheDocument();

    // Over, but nobody pays: no list and no button.
    rerender(
      <SettlementTable
        settlement={{ ...SETTLEMENT, payments: [] }}
        playersById={PLAYERS}
        gameName="Lørdagsrunden"
        mode="skins"
        isFinal
      />,
    );
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByTestId('settlement-copy')).not.toBeInTheDocument();

    // The stake is formatted like the amounts: «1 000», not «1000».
    rerender(
      <SettlementTable
        settlement={{ ...SETTLEMENT, krPerUnit: 1000 }}
        playersById={PLAYERS}
        gameName="Lørdagsrunden"
        mode="skins"
        isFinal
      />,
    );
    expect(screen.getByText('1 000 kr per skin · 4 spillere')).toBeInTheDocument();

    // Inside a club's iframe (/embed) the browser refuses the clipboard: no button.
    const top = vi.spyOn(window, 'top', 'get').mockReturnValue({} as Window);
    try {
      rerender(
        <SettlementTable
          settlement={SETTLEMENT}
          playersById={PLAYERS}
          gameName="Lørdagsrunden"
          mode="skins"
          isFinal
        />,
      );
      expect(screen.getAllByRole('listitem')).toHaveLength(2);
      expect(screen.queryByTestId('settlement-copy')).not.toBeInTheDocument();
    } finally {
      top.mockRestore();
    }
  });

  it('«Kopiert» does not stay when the player leaves the page at once', async () => {
    vi.useFakeTimers();
    try {
      const page = (mode: 'visible' | 'hidden') => (
        <Activity mode={mode}>
          <SettlementTable settlement={SETTLEMENT} playersById={PLAYERS} gameName="Lørdagsrunden" mode="skins" isFinal />
        </Activity>
      );
      const { rerender } = render(page('visible'));
      const label = screen.getByTestId('settlement-copy').textContent;
      await act(async () => fireEvent.click(screen.getByTestId('settlement-copy')));
      expect(screen.getByTestId('settlement-copy').textContent).not.toBe(label);
      rerender(page('hidden'));
      rerender(page('visible'));
      act(() => vi.advanceTimersByTime(5_000));
      expect(screen.getByTestId('settlement-copy').textContent).toBe(label);
    } finally {
      vi.useRealTimers();
    }
  });

  it('copies the settlement as plain text and says so', async () => {
    renderTable({ isFinal: true });

    fireEvent.click(screen.getByTestId('settlement-copy'));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Kopiert');
    });
    expect(writeTextMock).toHaveBeenCalledTimes(1);
    expect(writeTextMock.mock.calls[0][0]).toMatchInlineSnapshot(`
      "Oppgjør: Lørdagsrunden (Skins)
      20 kr per skin · 4 spillere

      Jonas betaler Marte Holm 40 kr
      Anders betaler Kristian 20 kr

      Sluttsum:
      Marte Holm +40 kr
      Kristian +20 kr
      Anders −20 kr
      Jonas −40 kr"
    `);
  });

  it('hides the copy block inside the embed page, from the server HTML on', () => {
    // The real rule from app/globals.css, so markup and selector must agree.
    const style = document.createElement('style');
    style.textContent = `[data-embed] [data-settlement-copy] {${block('[data-embed] [data-settlement-copy] {')}}`;
    document.head.appendChild(style);
    try {
      const { unmount } = renderTable({ isFinal: true });
      expect(screen.getByTestId('settlement-copy')).toBeVisible();
      unmount();

      render(
        <div data-embed>
          <SettlementTable
            settlement={SETTLEMENT}
            playersById={PLAYERS}
            gameName="Lørdagsrunden"
            mode="skins"
            isFinal
          />
        </div>,
      );
      expect(screen.getByTestId('settlement-copy')).not.toBeVisible();
    } finally {
      style.remove();
    }
  });

  it('gives the duel card the outlined copy button and every other board the filled one', () => {
    // Owner's choice B (19.10): on the duel page «Del resultat» is the main
    // button, so the copy button steps back to the outlined (secondary) pill.
    const { rerender } = renderTable({ isFinal: true });
    // Whole class names: the outlined pill has hover:bg-primary-soft.
    const classes = () => screen.getByTestId('settlement-copy').className.split(/\s+/);
    expect(classes()).toContain('bg-primary');

    rerender(
      <SettlementTable
        settlement={SETTLEMENT}
        playersById={PLAYERS}
        gameName="Lørdagsrunden"
        mode="skins"
        isFinal
        copyVariant="secondary"
      />,
    );
    expect(classes()).not.toContain('bg-primary');
    expect(classes()).toContain('border-border');
  });
});
