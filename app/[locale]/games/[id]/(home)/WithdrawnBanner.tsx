import { getTranslations } from 'next-intl/server';
import { LinkButton } from '@/components/ui/Button';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { submitUndoWithdraw } from '../trekk-fra/actions';

/**
 * WD-banneret på spill-hjem (#386): står i stedet for scorekort-CTA-en når
 * spilleren er trukket.
 *
 * #2358: angre-skjemaet vises bare til den som trakk seg selv. Et trekk
 * arrangøren eller en admin satte, er deres å angre — kjernen nekter uansett
 * (`withdrawn_by_other`), og en knapp som alltid feiler er en blindvei.
 * Spilleren får i stedet vite hvem som trakk dem, og hvem de kan snakke med.
 *
 * #2752: samme blindvei i et format uten frafall, som en match-play-cupkamp der
 * makkeren spiller alene: kjernen svarer `game_locked`, så `canUndo` følger samme
 * regel (`softWithdrawOpen`).
 *
 * `mateHole`: den som er trukket, kan fortsatt føre for resten av gruppa. Knappen
 * vises når noen der har et åpent kort (`loadMateScoringHole`).
 */
export async function WithdrawnBanner({
  gameId,
  selfWithdrawn,
  canUndo,
  mateHole,
}: {
  gameId: string;
  /** `game_players.withdrawn_by_user_id` er spilleren selv. */
  selfWithdrawn: boolean;
  /** `softWithdrawOpen`: spillet lar et trekk angres nå. */
  canUndo: boolean;
  /** Hullet «Før for de andre» åpner, eller null når ingen har et åpent kort. */
  mateHole: number | null;
}) {
  const t = await getTranslations('game.home');
  const offerUndo = selfWithdrawn && canUndo;
  return (
    <div
      className="rounded-2xl border border-danger/40 bg-danger/5 px-4 py-4"
      data-testid="withdrawn-banner"
    >
      <p className="mb-3 font-sans text-[14px] font-medium text-text">
        {selfWithdrawn ? t('withdrawnHeading') : t('withdrawnByOrganiserHeading')}
      </p>
      <p
        className={`font-sans text-[12px] leading-relaxed text-muted ${offerUndo || mateHole != null ? 'mb-4' : ''}`}
      >
        {offerUndo
          ? t('withdrawnBody')
          : selfWithdrawn
            ? t('withdrawnBodyNoUndo')
            : t('withdrawnByOrganiserBody')}
      </p>
      {mateHole != null && (
        <LinkButton
          href={`/games/${gameId}/holes/${mateHole}`}
          full
          className={offerUndo ? 'mb-3' : ''}
          data-testid="withdrawn-score-mates"
        >
          {t('withdrawnScoreMates')}
        </LinkButton>
      )}
      {offerUndo && (
        <form action={submitUndoWithdraw}>
          <input type="hidden" name="gameId" value={gameId} />
          <SubmitButton
            variant={mateHole != null ? 'secondary' : 'primary'}
            className="w-full"
            data-testid="undo-withdraw-submit"
            pendingLabel={t('undoWithdrawPending')}
          >
            {t('undoWithdraw')}
          </SubmitButton>
        </form>
      )}
    </div>
  );
}
