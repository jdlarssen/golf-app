'use client';

import { useTranslations } from 'next-intl';
import { useQueueLockGate } from '@/components/sync/QueueGatedSubmitButton';

/**
 * «Trekk» on a player's row (#1362's one-tap withdraw). K11-2b (#3042): held
 * while this browser still has strokes queued for that player's card, which
 * the withdrawal would lock. Every row shares the page's one queue read
 * (`queueLockStore`); a row only applies the rule for its player.
 */
export function WithdrawPlayerButton({
  gameIds,
  playerId,
  label,
}: {
  gameIds: readonly string[];
  playerId: string;
  label: string;
}) {
  const t = useTranslations('game.submit');
  const { blocked, syncing, state, onClick } = useQueueLockGate({ gameIds, playerId });
  return (
    <button
      type="submit"
      data-testid="withdraw-player"
      disabled={blocked}
      data-queue-gate={state}
      onClick={onClick}
      className="min-h-[44px] whitespace-nowrap rounded-full border border-border px-3.5 py-2 text-sm font-medium text-muted transition-colors hover:border-danger/40 hover:text-danger disabled:cursor-not-allowed disabled:opacity-50"
    >
      {syncing ? t('syncingPending') : label}
    </button>
  );
}
