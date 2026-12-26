import { getTranslations } from 'next-intl/server';
import { SmartLink } from '@/components/ui/SmartLink';
import { bundleLock, type BundleLinks, type ScheduledDoors } from '@/lib/games/roundBundle';
import type { StartBlockReason } from '@/lib/games/startBlockReasons';

/** The «Rediger» card of a scheduled game: what can be changed, and where. */
export async function ScheduledEditActions({
  gameId,
  game,
  startsByItself,
  blockReason,
  leftBehind,
  roundDecided,
  hasMatches,
  errorCode,
  canSetTime,
}: {
  gameId: string;
  game: BundleLinks & { scheduled_tee_off_at: string | null };
  /** The round has a tee-off and nothing in the way of the automatic start. */
  startsByItself: boolean;
  /** Why it would not start now (`scheduledDoors`, then `readStartBlock`). */
  blockReason: StartBlockReason | ScheduledDoors['closed'] | undefined;
  /** A match whose round started without it. */
  leftBehind: boolean;
  /** A match started on its own, because a withdrawal decided its round. */
  roundDecided: boolean;
  /** Other matches read this round. */
  hasMatches: boolean;
  /** The refusal the banner on top explains, if any. */
  errorCode: string | undefined;
  /** The move page lets the start time through (`cupTimeLock`). */
  canSetTime: boolean;
}) {
  const tCta = await getTranslations('admin.game.cta');
  const tErrors = await getTranslations('admin.game.errors');
  // #3174: a cup group's scorecard and its matches are set up from the cup. The
  // sentence is not said again when the banner has just said it.
  const lock = bundleLock(game);
  // A game that will never start is not promised a start.
  const sentence =
    blockReason === 'cup_finished'
      ? 'finished_cup_time'
      : blockReason === 'decided_by_withdrawal' || blockReason === 'play_on_pending'
        ? blockReason
        : leftBehind
          ? blockReason
            ? 'match_left_behind_blocked'
            : 'match_left_behind'
          : roundDecided
            ? blockReason
              ? 'match_round_decided_blocked'
              : 'match_round_decided'
            : (lock ?? (hasMatches ? 'bundle_host_locked' : null));
  return (
    <>
      {(!sentence || sentence !== errorCode) && (
        <p className="mb-3 text-sm text-muted">
          {sentence ? tErrors(sentence) : startsByItself ? tCta('scheduledEditBodyAutoStart') : tCta('scheduledEditBody')}
        </p>
      )}
      {!lock && (
        <SmartLink
          href={`/admin/games/${gameId}/edit`}
          className="block min-h-[44px] rounded-full bg-primary px-4 py-3 text-center font-medium text-white transition-colors hover:bg-primary-hover dark:text-bg"
        >
          {tCta('scheduledEditButton')}
        </SmartLink>
      )}
      {/* #2480: the organiser's page, also for an admin (one door). A round
          without a tee-off gets its first one there (#3174). */}
      {canSetTime && (
        <SmartLink
          href={`/games/${gameId}/flytt`}
          data-testid="admin-move-link"
          className="mt-2 block min-h-[44px] rounded-full border border-border bg-surface px-4 py-3 text-center font-medium text-text transition-colors hover:bg-primary-soft"
        >
          {tCta(game.scheduled_tee_off_at ? 'scheduledMoveButton' : 'setTeeOffButton')}
        </SmartLink>
      )}
    </>
  );
}
