'use client';

import { useTranslations } from 'next-intl';
import { SubmitButton } from '@/components/ui/SubmitButton';

type Props = {
  reopenAction: () => void | Promise<void>;
  playerName: string;
  /**
   * Set when the card is a guest's: somebody else in the group corrects and submits it.
   * `matesLocked`: one who has submitted can not enter scores for the others.
   */
  guest?: { matesLocked: boolean };
};

export function ReopenScorecardButton({ reopenAction, playerName, guest }: Props) {
  const t = useTranslations('admin.game.buttons');
  return (
    <form
      action={reopenAction}
      onSubmit={(event) => {
        const question = guest
          ? t('reopenGuestScorecardConfirm', { name: playerName, matesLocked: String(guest.matesLocked) })
          : t('reopenScorecardConfirm', { name: playerName });
        if (!window.confirm(question)) {
          event.preventDefault();
        }
      }}
    >
      <SubmitButton
        variant="secondary"
        className="whitespace-nowrap text-sm"
        pendingLabel={t('reopeningScorecardBusy')}
        data-testid="reopen-scorecard"
      >
        {t('reopenScorecard')}
      </SubmitButton>
    </form>
  );
}
