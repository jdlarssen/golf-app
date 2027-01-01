'use client';

import { useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { EarlierGuests } from '@/components/games/EarlierGuests';
import { SameNameHint } from '@/components/games/SameNameHint';
import { useTypedGuest, type GuestInRound } from '@/components/games/useTypedGuest';
import { SubmitButton } from '@/components/ui/SubmitButton';
import type { EarlierGuest } from '@/lib/games/earlierGuests';
import type { GuestTee } from '@/lib/games/guestProfile';
import { PLAYER_NAME_MAX } from '@/lib/moderation/textLimits';

type Props = {
  /** `addGuestToGame` bundet med gameId — action-en redirecter selv. */
  action: (formData: FormData) => Promise<void>;
  disabled?: boolean;
  /** The caller's guests from before (#3174), over the form. */
  earlierGuests?: readonly EarlierGuest[] | null;
  /** Everyone on the roster: they are not offered. */
  inRound?: readonly GuestInRound[];
};

const NO_GUESTS: readonly EarlierGuest[] = [];
const NOBODY: readonly GuestInRound[] = [];

const inputClass =
  'w-full rounded-xl border border-border bg-surface px-3.5 py-3 text-text placeholder-muted/70 transition-[border-color,box-shadow] duration-150 focus:border-accent disabled:opacity-50';

/**
 * «Legg til gjest»-skjemaet (#1009) på roster-cockpitene: navn + handicap +
 * tee-kategori, ingen e-post. Deles av creator-flaten (`/games/[id]/spillere`
 * via CreatorRosterClient) og admin-flaten (InviteToGameClient). Server-
 * action-en oppretter skygge-brukeren og roster-raden og redirecter med
 * status-/error-param som sidenes banner-oppslag viser. Feltnavnene matcher
 * `parseGuestProfile`. React tømmer skjemaet når action-en er ferdig. Da er
 * `onReset` av, så skjemaet lytter selv og tømmer feltene her med det.
 */
export function AddGuestForm({
  action,
  disabled = false,
  earlierGuests = NO_GUESTS,
  inRound = NOBODY,
}: Props) {
  const t = useTranslations('game.players.guestForm');
  const { name, hcp, tee, change, setTee, offered, isUnread, again, pick, clear, sameName } = useTypedGuest(earlierGuests, inRound);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const form = formRef.current;
    form?.addEventListener('reset', clear);
    return () => form?.removeEventListener('reset', clear);
  });
  return (
    <div>
      <EarlierGuests
        guests={offered}
        isUnread={isUnread}
        flush
        pickedId={again?.id ?? null}
        disabled={disabled}
        onPick={(guest) => {
          if (pick(guest)) formRef.current?.scrollIntoView?.({ block: 'center' });
        }}
      />
      <h3 className={`mb-2 font-sans text-xs font-semibold text-muted ${offered.length > 0 || isUnread ? 'mt-4' : ''}`}>
        {t('sectionHeading')}
      </h3>
      <form ref={formRef} action={action} data-testid="add-guest-form" className="space-y-3">
        {again && <input type="hidden" name="guest_id" value={again.id} />}
        <p className="text-xs text-muted">{t('hint')}</p>
        <input
          type="text"
          name="guest_name"
          required
          maxLength={PLAYER_NAME_MAX}
          value={name}
          onChange={(e) => change('name', e.target.value)}
          placeholder={t('namePlaceholder')}
          aria-label={t('nameLabel')}
          disabled={disabled}
          autoComplete="off"
          className={inputClass}
        />
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            name="guest_hcp"
            required
            inputMode="decimal"
            value={hcp}
            onChange={(e) => change('hcp', e.target.value)}
            placeholder={t('hcpPlaceholder')}
            aria-label={t('hcpLabel')}
            disabled={disabled}
            autoComplete="off"
            className={`${inputClass} flex-1`}
          />
          <select
            name="guest_tee"
            value={tee}
            onChange={(e) => setTee(e.target.value as GuestTee)}
            aria-label={t('teeLabel')}
            disabled={disabled}
            className={`${inputClass} flex-1`}
          >
            <option value="M">{t('teeMens')}</option>
            <option value="D">{t('teeLadies')}</option>
            <option value="J">{t('teeJuniors')}</option>
          </select>
        </div>
        <SameNameHint hint={sameName} />
        <SubmitButton
          disabled={disabled}
          pendingLabel={t('submitPending')}
          className="min-h-[44px] rounded-full bg-primary px-4 py-3 font-medium text-white transition-colors hover:bg-primary-hover disabled:opacity-50 dark:text-bg"
        >
          {t('submitButton')}
        </SubmitButton>
      </form>
    </div>
  );
}
