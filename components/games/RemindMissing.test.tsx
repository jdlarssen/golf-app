import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import noMessages from '@/messages/no.json';

vi.mock('@/lib/games/remindUnsubmitted', () => ({
  previewReminder: vi.fn(),
}));

import { previewReminder } from '@/lib/games/remindUnsubmitted';
import { RemindMissing } from './RemindMissing';

const preview = vi.mocked(previewReminder);

const NOBODY_LEFT_OUT = { unfinished: 0, guests: 0, guestsAlone: 0, splitDay: 0 };

/**
 * Én render-test for purreknappen (#1889) — de tre presentasjonelle grenene
 * (noen å purre / ingen å purre / nettopp purret), som er hele komponentens
 * oppførsel. De tre avslutt-flatene hadde ingen dekning fra før.
 *
 * Målregelen selv er dekket av Type A-suiten til `lib/games/remindUnsubmitted`;
 * her asserteres bare at tallet i knappen kommer DERFRA og ikke fra kallstedet
 * (det var hele poenget med å hente det fra `previewReminder`), og at knappen
 * forsvinner når det ikke er noen å purre. Copy-en sammenlignes mot katalogen,
 * aldri mot en håndskrevet norsk streng (Type C-disiplin).
 */
describe('RemindMissing (#1889)', () => {
  beforeEach(() => preview.mockReset());

  const t = createTranslator({
    locale: 'no',
    messages: noMessages,
    namespace: 'game.remind',
  });

  const renderBlock = async (justReminded = false) =>
    render(
      (await RemindMissing({
        gameId: 'game-1',
        remindAction: async () => {},
        justReminded,
      })) as React.ReactElement,
    );

  it('viser knappen med antallet previewReminder returnerer', async () => {
    preview.mockResolvedValue({
      ok: true,
      targets: 3,
      targetUserIds: ['a', 'b', 'c'],
      unremindable: NOBODY_LEFT_OUT,
      lastRemindedAt: null,
      holes: { total: 18, byUser: {} },
    });

    await renderBlock();

    expect(preview).toHaveBeenCalledWith('game-1');
    expect(screen.getByRole('button')).toHaveTextContent('3');
    expect(screen.queryByTestId('remind-missing-none')).not.toBeInTheDocument();
  });

  it('bytter knappen mot én setning per grunn når ingen kan purres (#1933)', async () => {
    // Én er en ferdig gjest, og to spiller resten av dagen i en annen match.
    preview.mockResolvedValue({
      ok: true,
      targets: 0,
      targetUserIds: [],
      unremindable: { unfinished: 0, guests: 1, guestsAlone: 0, splitDay: 2 },
      lastRemindedAt: null,
      holes: { total: 18, byUser: {} },
    });

    await renderBlock();

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByTestId('remind-missing-none').textContent).toBe(
      `${t('guests', { count: 1 })} ${t('splitDay', { count: 2 })}`,
    );
    expect(
      screen.queryByText(noMessages.game.remind.sent),
    ).not.toBeInTheDocument();
  });

  it('#3174: gjester ingen kan levere for, får sin egen setning', async () => {
    preview.mockResolvedValue({
      ok: true,
      targets: 0,
      targetUserIds: [],
      unremindable: { unfinished: 0, guests: 1, guestsAlone: 2, splitDay: 0 },
      lastRemindedAt: null,
      holes: { total: 18, byUser: {} },
    });
    await renderBlock();
    expect(screen.getByTestId('remind-missing-none').textContent).toBe(
      `${t('guests', { count: 1 })} ${t('guestsAlone', { count: 2 })}`,
    );
  });

  it('sier ikke «har ikke ført alle hullene» når hulltallene står i lista over', async () => {
    const answer = {
      ok: true as const,
      targets: 0,
      targetUserIds: [],
      lastRemindedAt: null,
      holes: { total: 18, byUser: { a: 13 } },
    };
    preview.mockResolvedValue({ ...answer, unremindable: { unfinished: 1, guests: 1, guestsAlone: 0, splitDay: 0 } });
    const { unmount } = await renderBlock();
    expect(screen.getByTestId('remind-missing-none').textContent).toBe(t('guests', { count: 1 }));
    unmount();

    preview.mockResolvedValue({ ...answer, unremindable: { unfinished: 1, guests: 0, guestsAlone: 0, splitDay: 0 } });
    await renderBlock();
    expect(screen.queryByTestId('remind-missing-none')).not.toBeInTheDocument();
  });

  it('viser kvitteringen etter purring, med knappen fortsatt der', async () => {
    preview.mockResolvedValue({
      ok: true,
      targets: 2,
      targetUserIds: ['a', 'b'],
      unremindable: NOBODY_LEFT_OUT,
      lastRemindedAt: null,
      holes: { total: 18, byUser: {} },
    });

    await renderBlock(true);

    // Ingen sperre etter purring (eiervalg #1891) — knappen blir stående.
    expect(screen.getByText(noMessages.game.remind.sent)).toBeInTheDocument();
    expect(screen.getByRole('button')).toHaveTextContent('2');
  });
});
