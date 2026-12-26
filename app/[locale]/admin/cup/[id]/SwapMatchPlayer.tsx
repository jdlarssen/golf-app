'use client';

import { startTransition, useActionState, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { swapCupMatchPlayer, type CupActionError } from '@/lib/cup/actions';
import type { AppCupSwapReserve } from '@/lib/cup/appCupManageView';
import { MAX_PERSONAL_CUP_PLAYERS } from '@/lib/cup/limits';
import { pickSwapIn } from '@/lib/cup/swapPick';

/** Én valgbar spiller i byttet — `label` er ferdig formatert av serveren. */
export type SwapPlayerOption = { label: string } & Omit<AppCupSwapReserve, 'name' | 'teamName'>;

/** Setningen om den andre gruppa. Bare den første ber om et bytte til. */
const OTHER_GROUP_TEXT = { already_started: 'otherStarted', match_has_withdrawal: 'otherWithdrawal' } as const;

type Props = {
  tournamentId: string;
  /** Matchen arrangøren trykket på; server-action-en løser bunten selv. */
  gameId: string;
  /** Spillerne i bunten — den som melder forfall velges her. */
  outOptions: SwapPlayerOption[];
  /** De som kan gå inn og IKKE er i bunten fra før. `pickSwapIn` velger på forhånd. */
  inOptions: SwapPlayerOption[];
};

const INITIAL_STATE: CupActionError = { error: '' };

const SELECT_CLASSES =
  'w-full min-h-[44px] rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text';

/**
 * «Bytt spiller» på et match-kort i cup-styringen (#1473). Vises kun på
 * matcher som ennå ikke er startet — etter start er handicapene frosset og
 * byttet er et annet problem (walkover, utenfor scope).
 *
 * Skjult bak en knapp: de fleste kampene byttes aldri, og to nedtrekk per
 * kort ville druknet kamplista. Feil kommer tilbake som `{ error }` (#1397-
 * mønsteret) og rendres i panelet — en redirect ville unmontert valgene.
 * Suksess redirecter server-side, og server-komponenten monterer denne på
 * nytt med ferske lister, så et gammelt feilbanner aldri henger igjen.
 */
export function SwapMatchPlayer({
  tournamentId,
  gameId,
  outOptions,
  inOptions,
}: Props) {
  const t = useTranslations('cup.swap');
  const tManage = useTranslations('cup.manage');
  const [open, setOpen] = useState(false);
  const [outUserId, setOutUserId] = useState<string | null>(null);
  const [inUserId, setInUserId] = useState<string | null>(null);
  const outPlayer = outOptions.find((o) => o.userId === outUserId) ?? outOptions[0];
  const inPlayer = pickSwapIn(inOptions, inUserId, outPlayer?.team);

  const [state, dispatch, isPending] = useActionState(
    async (_prev: CupActionError, formData: FormData) =>
      swapCupMatchPlayer(formData),
    INITIAL_STATE,
  );

  const errorMessage = (() => {
    if (!state.error) return null;
    // `too_many_players`-strengen har en {cap}-plass; capet er regelens ene
    // hjem (lib/cup/limits), ikke en tekst-hardkodet 24 (samme grep som
    // CupParticipantsList).
    if (state.error === 'too_many_players') {
      return t('errors.too_many_players', { cap: MAX_PERSONAL_CUP_PLAYERS });
    }
    const key = `errors.${state.error}` as Parameters<typeof t>[0];
    return t.has(key) ? t(key) : t('errors.unexpected', { code: state.error });
  })();

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(() => dispatch(formData));
  }

  if (outOptions.length === 0) return null;

  if (!open) {
    return (
      <div className="mt-3">
        <Button
          type="button"
          variant="secondary"
          onClick={() => setOpen(true)}
          data-testid={`cup-swap-open-${gameId}`}
          className="text-sm"
        >
          {t('openButton')}
        </Button>
      </div>
    );
  }

  return (
    <div className="mt-3 space-y-3" data-testid={`cup-swap-panel-${gameId}`}>
      {errorMessage && (
        <Banner tone="error" testId={`cup-swap-error-${gameId}`}>
          {errorMessage}
        </Banner>
      )}

      {!inPlayer ? (
        <>
          <p className="text-sm text-muted">{t('noReserves')}</p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setOpen(false)}
            className="text-sm"
          >
            {t('cancelButton')}
          </Button>
        </>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <input type="hidden" name="tournament_id" value={tournamentId} />
          <input type="hidden" name="game_id" value={gameId} />

          <label className="block">
            <span className="font-sans text-xs font-semibold text-muted">
              {t('outLabel')}
            </span>
            <select
              name="out_user_id"
              value={outPlayer.userId}
              onChange={(e) => setOutUserId(e.target.value)}
              data-testid={`cup-swap-out-${gameId}`}
              className={`mt-1 ${SELECT_CLASSES}`}
            >
              {outOptions.map((o) => (
                <option key={o.userId} value={o.userId}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="font-sans text-xs font-semibold text-muted">
              {t('inLabel')}
            </span>
            <select
              name="in_user_id"
              value={inPlayer.userId}
              onChange={(e) => setInUserId(e.target.value)}
              data-testid={`cup-swap-in-${gameId}`}
              className={`mt-1 ${SELECT_CLASSES}`}
            >
              {inOptions.map((o) => (
                <option key={o.userId} value={o.userId}>
                  {o.withdrawn
                    ? `${o.label} (${tManage('withdrawnChip')})`
                    : o.otherGroup
                      ? `${o.label} (${t('otherGroup', { n: o.otherGroup })})`
                      : o.label}
                </option>
              ))}
            </select>
          </label>

          {inPlayer.otherGroup ? (
            <p className="text-sm text-muted" role="status" data-testid={`cup-swap-other-group-${gameId}`}>
              {t(inPlayer.otherGroupBlocked ? OTHER_GROUP_TEXT[inPlayer.otherGroupBlocked] : 'alsoPlays', { name: inPlayer.label, n: inPlayer.otherGroup })}
            </p>
          ) : null}

          <div className="flex gap-2">
            <Button
              type="submit"
              pending={isPending}
              pendingLabel={t('submitPending')}
              data-testid={`cup-swap-submit-${gameId}`}
              className="text-sm"
            >
              {t('submitButton')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={isPending}
              onClick={() => setOpen(false)}
              className="text-sm"
            >
              {t('cancelButton')}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
