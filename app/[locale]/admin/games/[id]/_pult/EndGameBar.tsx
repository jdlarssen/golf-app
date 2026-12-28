import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { MissingChoicesNote } from '@/components/games/MissingChoicesNote';
import { OpenMatchesNote } from '@/components/games/OpenMatchesNote';
import { SmartLink } from '@/components/ui/SmartLink';
import type { resultPlace } from '@/lib/games/groupScorecard';
import type { EndGameReadiness } from '@/lib/games/organizerDesk';
import type { GameMode } from '@/lib/scoring/modes/types';
import { EndGameButton } from '../EndGameButton';

/**
 * «Avslutt spillet», fixed at the bottom of the desk in all three tabs
 * (#2268). It sticks just above the bottom nav: the same `5rem + safe area`
 * reserve `AdminShell` keeps under its content. Opaque, so content scrolling
 * under it never shows through. The nav is shorter than that reserve (about
 * 60 px at 390), so a 24 px strip of the page colour hangs under the bar and
 * closes the gap; at the end of the page it only covers the version footer's
 * 40 px top margin.
 *
 *  - `ready`: today's finish button (confirm and side-tournament wizard as
 *    before), with the «all handed in» line over it, and the holes that lack
 *    a Wolf or bingo choice.
 *  - `only_missing` / `blocked`: a grey, disabled button and what it waits
 *    for. Only when missing deliveries are the sole blocker does «Avslutt
 *    likevel →» appear, to today's pages.
 *  - `no_active` (everyone withdrew): no bar.
 */
export async function EndGameBar({
  readiness,
  total,
  requirePeerApproval,
  matchesNote,
  result,
  gameId,
  gameMode,
  lockGameIds,
  endAction,
  sideTournament,
  forceEndHref,
  readyNote,
}: {
  readiness: EndGameReadiness;
  total: number;
  requirePeerApproval: boolean;
  /** `matchesFinishNote`: this bar finishes without opening a page that says it. */
  matchesNote: string | null;
  /** Where the result is read, for the texts. */
  result: ReturnType<typeof resultPlace>;
  gameId: string;
  gameMode: GameMode;
  /** K11-2b (#3042): the games whose queued strokes the finish waits for. */
  lockGameIds: readonly string[];
  endAction: () => void | Promise<void>;
  sideTournament: { enabled: boolean; ldCount: number; ctpCount: number };
  forceEndHref: string;
  /** Over the button when it finishes straight from here. */
  readyNote?: ReactNode;
}) {
  if (readiness === 'no_active') return null;
  const t = await getTranslations('admin.game.pult');
  const tCta = await getTranslations('admin.game.cta');
  const tButtons = await getTranslations('admin.game.buttons');

  return (
    <div
      data-testid="pult-end-bar"
      data-readiness={readiness}
      className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] z-20 -mx-5 mt-6 flex flex-col gap-1.5 border-t border-border bg-admin-bg px-4 pt-3 pb-5 leading-[normal] after:absolute after:inset-x-0 after:top-full after:h-6 after:bg-admin-bg"
    >
      {readiness === 'ready' ? (
        <>
          {readyNote}
          <MissingChoicesNote gameId={gameId} gameMode={gameMode} className="" />
          <OpenMatchesNote gameId={gameId} gameMode={gameMode} className="" />
          <p className="whitespace-pre-line text-[12px] text-muted">
            {tCta('allReadyBody', {
              result,
              andApproved: requirePeerApproval ? tCta('allReadyAndApproved') : '',
            })}{' '}
            {matchesNote}
          </p>
          <EndGameButton
            endAction={endAction}
            gameId={gameId}
            lockGameIds={lockGameIds}
            sideTournament={sideTournament}
            size="bar"
            result={result}
          />
        </>
      ) : (
        <>
          <button
            type="button"
            disabled
            aria-describedby="pult-end-hint"
            className="h-[52px] w-full rounded-full bg-border text-base font-semibold text-disabled-fg"
          >
            {tButtons('endGame')}
          </button>
          <div className="flex items-center justify-between gap-3 text-[12px] text-muted">
            <span id="pult-end-hint">
              {requirePeerApproval ? t('endHintApproved', { total }) : t('endHint', { total })}
            </span>
            {readiness === 'only_missing' && (
              <SmartLink
                href={forceEndHref}
                data-testid="pult-force-end"
                className="flex min-h-11 shrink-0 items-center font-semibold text-primary underline"
              >
                {tCta('forceEndButton')}
              </SmartLink>
            )}
          </div>
        </>
      )}
    </div>
  );
}
