import type { ReactNode } from 'react';
import { getLocale, getTranslations } from 'next-intl/server';
import type { AppLocale } from '@/i18n/routing';
import { anyHolesLeft, leagueFinishGap, type HoleCounts } from '@/lib/games/finishGaps';
import { previewReminder } from '@/lib/games/remindUnsubmitted';
import { formatListLocale } from '@/lib/i18n/format';
import { readLeagueFlight } from '@/lib/league/leagueFlight';

// What the three finish pages say about the ones without a card: how many holes
// they have entered, and in a league flight who the round will not count for.
// Each page inserts one line per piece; the reads and the texts live here.

/** The counts the reminder already read, or null when the read failed. */
async function holeCounts(gameId: string): Promise<HoleCounts | null> {
  try {
    const preview = await previewReminder(gameId);
    return preview.ok ? (preview.holes ?? null) : null;
  } catch (err) {
    console.error('[FinishGaps] hole counts failed', err);
    return null;
  }
}

/** «13 av 18 hull ført» under a name. Nothing without a number, never «0 av 18». */
export async function HolesFilledNote({ gameId, userId }: { gameId: string; userId: string }) {
  const holes = await holeCounts(gameId);
  const filled = holes?.byUser[userId];
  if (holes === null || filled === undefined) return null;
  const t = await getTranslations('game.finishGaps');
  return (
    <span className="block text-xs text-muted tabular-nums" data-testid={`holes-filled-${userId}`}>
      {t('holesFilled', { filled, total: holes.total })}
    </span>
  );
}

/** Above the finish button, when someone without a card lacks holes. */
export async function HolesLeftNote({ gameId }: { gameId: string }) {
  const holes = await holeCounts(gameId);
  if (holes === null || !anyHolesLeft(holes, Object.keys(holes.byUser))) return null;
  const t = await getTranslations('game.finishGaps');
  return (
    <p className="text-sm text-text" data-testid="holes-left">
      {t('holesLeft')}
    </p>
  );
}

/**
 * In a league flight: who the round will not count for, in place of `children`
 * (the usual text, which promises that the scores still count). With `allowWd`
 * it also keeps what that text says about the tick and the lock. Everywhere else,
 * and when every card counts, `children` as they are.
 */
export async function LeagueFinishNote<
  P extends { user_id: string; withdrawn_at: string | null; submitted_at: string | null; approved_at: string | null },
>({
  gameId,
  players,
  nameOf,
  allowWd,
  children = null,
}: {
  gameId: string;
  players: readonly P[];
  nameOf: (player: P) => string;
  /** On the pages with a list of the missing: whether the rows have a tick. */
  allowWd?: boolean;
  children?: ReactNode;
}) {
  const shortIds = (await holeCounts(gameId))?.shortCards;
  const gapIn = (isSimulator: boolean) => leagueFinishGap(players, isSimulator, shortIds);
  const isEmpty = (gap: ReturnType<typeof gapIn>) => Object.values(gap).every((list) => list.length === 0);
  // A simulator league never says more than the others, so the league is only
  // read when there may be something to say.
  if (isEmpty(gapIn(false))) return children;
  const flight = await readLeagueFlight(gameId);
  if (!flight) return children;
  const gap = gapIn(flight.isSimulator);
  if (isEmpty(gap)) return children;
  const { notDelivered, shortCards, tooFew } = gap;

  const t = await getTranslations('game.finishGaps');
  const locale = (await getLocale()) as AppLocale;
  const names = (list: P[]) => formatListLocale(list.map(nameOf), locale);
  const lines: string[] = [];
  if (notDelivered.length > 0) {
    lines.push(t('leagueMissing', { count: notDelivered.length, names: names(notDelivered) }));
  }
  if (shortCards.length > 0) {
    lines.push(t('leagueShort', { count: shortCards.length, names: names(shortCards) }));
  }
  if (tooFew.length > 0) {
    lines.push(
      t(notDelivered.length > 0 ? 'leagueTooFewToo' : 'leagueTooFew', { names: names(tooFew) }),
    );
  }
  return (
    <>
      <p className="text-sm text-text" data-testid="league-finish-note">
        {lines.join(' ')}
      </p>
      {allowWd === undefined ? null : (
        <p className="text-sm text-muted">
          {allowWd ? `${t('leagueTick')} ${t('leagueLock')}` : t('leagueLock')}
        </p>
      )}
    </>
  );
}
