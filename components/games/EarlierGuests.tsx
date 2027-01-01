'use client';

/**
 * «Gjester fra før» over the guest form (#3174): one tap fills the fields. The same list
 * as in the app (`native/app/src/components/create/EarlierGuests.tsx`). Nothing is drawn
 * when there is nobody to offer.
 */

import type { Ref } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { choiceStateClass } from '@/components/ui/ChoiceCard';
import { FormSection } from '@/components/ui/FormSection';
import type { EarlierGuest } from '@/lib/games/earlierGuests';
import { formatHcpDisplay } from '@/lib/handicap/signFormat';

export function EarlierGuests({
  guests,
  pickedId,
  disabled,
  onPick,
  ref,
}: {
  guests: readonly EarlierGuest[];
  pickedId: string | null;
  disabled: boolean;
  onPick: (guest: EarlierGuest) => void;
  ref?: Ref<HTMLDivElement>;
}) {
  const t = useTranslations('game.players.guestForm');
  const locale = useLocale();
  if (guests.length === 0) return null;
  return (
    <FormSection variant="bare" legend={t('earlierHeading')} data-testid="earlier-guests">
      <div ref={ref} className="flex flex-wrap gap-2">
        {guests.map((guest) => {
          const hcp = formatHcpDisplay(guest.hcpIndex, locale);
          const isPicked = guest.id === pickedId;
          return (
            <button
              key={guest.id}
              type="button"
              aria-pressed={isPicked}
              aria-label={t('earlierGuest', { name: guest.name, hcp })}
              disabled={disabled}
              onClick={() => onPick(guest)}
              // The thicker border of a picked guest must not push the next one.
              className={`inline-flex min-h-[44px] max-w-full items-center gap-2 rounded-full py-2 font-sans text-sm text-text transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${isPicked ? 'px-[13px]' : 'px-3.5'} ${choiceStateClass(isPicked)}`}
            >
              <span className="truncate font-semibold">{guest.name}</span>
              <span className="tabular-nums text-muted">{hcp}</span>
            </button>
          );
        })}
      </div>
    </FormSection>
  );
}
