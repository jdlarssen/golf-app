import type { AppLocale } from '@/i18n/routing';
import { getLocale, getTranslations } from 'next-intl/server';
import { missingChoicesMessage, type MissingChoices } from '@/lib/games/missingChoices';
import { readMissingChoices } from '@/lib/games/readMissingChoices';
import { formatListLocale } from '@/lib/i18n/format';
import type { GameMode } from '@/lib/scoring/modes/types';

/**
 * «Hull 5 mangler Wolf-valget til Kari. Hullet gir ingen poeng.», and the holes
 * it is about. `null` when there is nothing to say (`readMissingChoices`).
 */
export async function missingChoicesLine(
  gameId: string,
  gameMode: GameMode,
): Promise<{ text: string; missing: MissingChoices } | null> {
  const read = await readMissingChoices(gameId, gameMode);
  if (read === null) return null;
  const [t, locale] = await Promise.all([getTranslations('game.missingChoices'), getLocale()]);
  const message = missingChoicesMessage(
    read.missing,
    (userId) => read.names.get(userId) ?? null,
    (items) => formatListLocale(items, locale as AppLocale),
  );
  return { text: t(message.key, message.values), missing: read.missing };
}

/** The same line for the organiser, on the pages that finish a round. It never stops the finish. */
export async function MissingChoicesNote({
  gameId,
  gameMode,
  className = 'mb-4',
}: {
  gameId: string;
  gameMode: GameMode;
  /** Spacing around the box, to fit each page's rhythm. */
  className?: string;
}) {
  const line = await missingChoicesLine(gameId, gameMode);
  if (line === null) return null;
  return (
    <p
      data-testid="missing-choices"
      className={`${className} rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-3 text-sm text-warning-text`}
    >
      {line.text}
    </p>
  );
}
