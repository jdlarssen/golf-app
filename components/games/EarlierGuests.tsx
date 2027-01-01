'use client';

/**
 * «Gjester fra før» over the guest form (#3174): one tap fills the fields. The same list
 * as in the app (`native/app/src/components/create/EarlierGuests.tsx`), with the rest
 * behind «Vis alle». Nothing is drawn when there is nobody to offer.
 */

import { useState, type Ref } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { choiceStateClass } from '@/components/ui/ChoiceCard';
import { Button } from '@/components/ui/Button';
import { FormSection } from '@/components/ui/FormSection';
import { EARLIER_GUESTS_MAX, type EarlierGuest } from '@/lib/games/earlierGuests';
import { formatHcpDisplay } from '@/lib/handicap/signFormat';

export function EarlierGuests({
  guests,
  isUnread = false,
  flush = false,
  pickedId,
  disabled,
  onPick,
  ref,
}: {
  guests: readonly EarlierGuest[];
  /** The list could not be read, and the form says so. */
  isUnread?: boolean;
  /** The heading starts where the guests do, as the heading under it. In the wizard it stands 4 px in. */
  flush?: boolean;
  pickedId: string | null;
  disabled: boolean;
  onPick: (guest: EarlierGuest) => void;
  ref?: Ref<HTMLDivElement>;
}) {
  const t = useTranslations('game.players.earlierGuests');
  const locale = useLocale();
  const [showAll, setShowAll] = useState(false);
  if (isUnread) return <p className={`${flush ? '' : 'px-1 '}pt-4 font-sans text-xs text-muted`}>{t('notRead')}</p>;
  if (guests.length === 0) return null;
  const shown = showAll ? guests : guests.slice(0, EARLIER_GUESTS_MAX);
  return (
    <FormSection variant="bare" legend={t('heading')} legendFlush={flush} data-testid="earlier-guests">
      <div ref={ref} className="flex flex-wrap gap-2">
        {shown.map((guest) => {
          const hcp = formatHcpDisplay(guest.hcpIndex, locale);
          const isPicked = guest.id === pickedId;
          return (
            <button
              key={guest.id}
              type="button"
              // `StoredRound`: a guest who stands in the form, as if typed.
              data-fills-form
              aria-pressed={isPicked}
              aria-label={t('guest', { name: guest.name, hcp })}
              disabled={disabled}
              onClick={() => onPick(guest)}
              // The thicker border of a picked guest must not push the next one.
              className={`inline-flex min-h-[44px] max-w-full items-center gap-2 rounded-[22px] py-2 text-left font-sans text-sm text-text transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${isPicked ? 'px-[13px]' : 'px-3.5'} ${choiceStateClass(isPicked)}`}
            >
              <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{guest.name}</span>
              <span className="tabular-nums text-muted">{hcp}</span>
            </button>
          );
        })}
      </div>
      {shown.length < guests.length && (
        <div className="pt-2.5">
          <Button
            type="button"
            variant="secondary"
            size="chip"
            className="leading-[normal]"
            onClick={() => setShowAll(true)}
          >
            {t('showAll', { count: guests.length })}
          </Button>
        </div>
      )}
    </FormSection>
  );
}
