'use client';

import { useId, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Kicker } from '@/components/ui/Kicker';
import { EarlierGuests } from '@/components/games/EarlierGuests';
import { GuestProfileFields } from '@/components/games/GuestProfileFields';
import { useTypedGuest, type GuestInRound } from '@/components/games/useTypedGuest';
import { clampGenderToTee, type TeeGenderAvailability } from '@/lib/games/clampGenderToTee';
import type { EarlierGuest } from '@/lib/games/earlierGuests';
import type { BringGuestError } from './actions';

/** The server has left out those in the round (`guestsToBring`). */
const NOBODY: readonly GuestInRound[] = [];

/**
 * Screen 2 of the «Ta med en gjest» drawing (#2607): the wizard's guest card
 * (`GuestProfileFields`) with a filled primary button, the page's one action.
 * Success redirects to the page with the guest («Gjesten din»); a refusal is
 * shown in the card. The player's guests from before stand over it (#3174).
 */
export function BringGuestForm({
  action,
  earlierGuests,
  avail,
  notRatedTitle,
}: {
  action: (formData: FormData) => Promise<{ ok: false; error: BringGuestError }>;
  /** `null`: could not be read. */
  earlierGuests: readonly EarlierGuest[] | null;
  avail: TeeGenderAvailability;
  /** From the server: the `wizard` namespace is not sent to this route (#2227). */
  notRatedTitle: string;
}) {
  const t = useTranslations('game.bringGuest');
  const tPlayers = useTranslations('game.players');
  const fieldId = useId();
  const cardRef = useRef<HTMLFormElement>(null);
  const { name, hcp, tee, ownTee, setTee, change, offered, isUnread, again, pick, isAdding, startAdding, error, setError } =
    useTypedGuest(earlierGuests, NOBODY);
  // #2437: the category the tee rates, as the wizard's card does.
  // A guest has no gender (J stores none), so a junior falls to the first set.
  const teeShown = clampGenderToTee(tee, avail, null);
  const canSubmit = !isAdding && name.trim() !== '' && hcp.trim() !== '';

  function submit() {
    if (!canSubmit) return;
    setError(null);
    const fd = new FormData();
    fd.set('guest_name', name);
    fd.set('guest_hcp', hcp);
    // Stored on the guest. The seat follows the tee (`bringGuest`).
    fd.set('guest_tee', ownTee ?? teeShown);
    if (again) fd.set('guest_id', again.id);
    startAdding(async () => {
      const res = await action(fd);
      if (res && !res.ok) setError(res.error);
    });
  }

  // The page's own words first, then the guest card's (guest_invalid_*),
  // then the generic one.
  const ownKey = `errors.${error}` as Parameters<typeof t>[0];
  const cardKey = `errorMessages.${error}` as Parameters<typeof tPlayers>[0];
  const errorText =
    error === null
      ? null
      : t.has(ownKey)
        ? t(ownKey)
        : tPlayers.has(cardKey)
          ? tPlayers(cardKey)
          : t('errors.db_error');

  return (
    <>
      <EarlierGuests
        guests={offered}
        isUnread={isUnread}
        flush
        pickedId={again?.id ?? null}
        disabled={isAdding}
        onPick={(guest) => {
          if (pick(guest)) cardRef.current?.scrollIntoView?.({ block: 'center' });
        }}
      />
      <Kicker as="h2" className="mt-[18px] mb-2">
        {t('guestLabel')}
      </Kicker>
      <form
        ref={cardRef}
        data-testid="bring-guest-form"
        className="-mx-1 flex flex-col gap-3 rounded-2xl border border-border bg-surface p-3.5"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <GuestProfileFields
          idPrefix={fieldId}
          name={name}
          onNameChange={(v) => change('name', v)}
          hcp={hcp}
          onHcpChange={(v) => change('hcp', v)}
          tee={teeShown}
          onTeeChange={setTee}
          avail={avail}
          disabled={isAdding}
          notRatedTitle={notRatedTitle}
        />
        {errorText && (
          <p role="alert" data-testid="bring-guest-error" className="font-sans text-sm text-danger">
            {errorText}
          </p>
        )}
        <Button
          type="submit"
          variant="primary"
          size="medium"
          disabled={!canSubmit}
          className="w-full"
          data-testid="bring-guest-submit"
        >
          {isAdding ? t('submitPending') : t('submit')}
        </Button>
      </form>
    </>
  );
}
