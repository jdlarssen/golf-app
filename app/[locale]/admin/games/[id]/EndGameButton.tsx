'use client';

import { Link } from '@/i18n/navigation';
import { useTranslations } from 'next-intl';
import { QueueGatedSubmitButton } from '@/components/sync/QueueGatedSubmitButton';
import type { resultPlace } from '@/lib/games/groupScorecard';
import { buttonClasses } from '@/components/ui/Button';

type SideTournamentConfig = {
  enabled: boolean;
  ldCount: number;
  ctpCount: number;
};

type Props = {
  // The end action arrives pre-bound with the game id; submitting empty
  // FormData is enough to trigger it.
  endAction: () => void | Promise<void>;
  gameId: string;
  /** K11-2b (#3042): the games whose queued strokes the finish waits for (`lockScopeGameIds`). */
  lockGameIds: readonly string[];
  disabled?: boolean;
  // When the game has LD/CTP side-tournament rows configured, the admin
  // must first record winners in the dedicated /avslutt wizard. The
  // button then becomes a navigation link instead of a direct action.
  sideTournament?: SideTournamentConfig;
  // `bar` is the organiser desk's fixed finish bar (#2268): Button's `large`
  // size, 52 px at 16 px / 600. The default keeps the pill every other
  // surface draws.
  size?: 'default' | 'bar';
  /** Where the result is read, for the question. */
  result: ReturnType<typeof resultPlace>;
};

// Pill-shape + min-height match the primary <Button> styling so the Link
// variant is visually indistinguishable from the form-action button.
const LINK_CLASSES =
  'inline-flex w-full items-center justify-center min-h-[44px] px-[18px] py-2.5 rounded-full font-medium transition-[background-color,transform,opacity] duration-100 bg-primary hover:bg-primary-hover hover:-translate-y-px text-white dark:text-bg shadow-sm';

const LINK_DISABLED_CLASSES = 'opacity-50 cursor-not-allowed pointer-events-none hover:translate-y-0';

export function EndGameButton({
  endAction,
  gameId,
  lockGameIds,
  disabled = false,
  sideTournament,
  size = 'default',
  result,
}: Props) {
  const t = useTranslations('admin.game.buttons');
  const needsWizard =
    !!sideTournament?.enabled &&
    sideTournament.ldCount + sideTournament.ctpCount > 0;

  if (needsWizard) {
    return (
      <Link
        href={`/admin/games/${gameId}/avslutt`}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : undefined}
        className={`${size === 'bar' ? `${buttonClasses('primary', 'large')} w-full` : LINK_CLASSES} ${disabled ? LINK_DISABLED_CLASSES : ''}`}
      >
        {t('endGame')}
      </Link>
    );
  }

  return (
    <form
      action={endAction}
      onSubmit={(event) => {
        const ok = window.confirm(t('endGameConfirm', { result }));
        if (!ok) {
          event.preventDefault();
        }
      }}
    >
      {/* K11-2b (#3042): finishing locks every card in the game. */}
      <QueueGatedSubmitButton
        gameIds={lockGameIds}
        className="w-full"
        size={size === 'bar' ? 'large' : 'default'}
        disabled={disabled}
        pendingLabel={t('endingGame')}
      >
        {t('endGame')}
      </QueueGatedSubmitButton>
    </form>
  );
}
