'use client';

/**
 * «Legg til gjest» i spillersteget (#1009). Skygge-brukeren opprettes
 * umiddelbart via `createGuestForWizard`; roster-raden skrives først ved
 * publish (createGameInternal ruter gjeste-rader via service-role).
 *
 * VIKTIG form-kontekst: hele veiviseren og GameForm er ETT `<form>`, så denne
 * komponenten kan ikke rendre et nested skjema — og feltene kan ikke bære
 * `name`/`required`-attributter (de ville blitt med i publish-POST-en og
 * tomme `required`-felter ville blokkert submit). Derfor kontrollerte felter
 * + en `type="button"`-knapp som bygger FormData selv. Uten `name` er det også
 * trygt å fjerne feltene fra DOM-en når skjemaet lukkes.
 *
 * #2321: two pieces. `GuestPlayerFields` is the card the step 4 artboards draw
 * (LEGG TIL GJEST on `Nyttspill-4-tee-gjest`); the wizard opens it from the
 * «+ Gjest» card. `GuestPlayerAdd` is GameForm's «Legg til gjest» row that
 * opens the same card under itself. The card's fields are `GuestProfileFields`,
 * shared with the player's «Ta med en gjest» (#2607).
 *
 * #3174: the guests from before stand over the card. What is typed belongs to the
 * wizard or GameForm (`useTypedGuest`), which stops «Neste» and «Lagre» until the
 * guest is added.
 */

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'next-intl';
import { createGuestForWizard } from '@/app/[locale]/games/guestPlayerActions';
import { Button } from '@/components/ui/Button';
import { FormSection } from '@/components/ui/FormSection';
import { EarlierGuests } from '@/components/games/EarlierGuests';
import { GuestProfileFields } from '@/components/games/GuestProfileFields';
import { SameNameHint } from '@/components/games/SameNameHint';
import type { TypedGuest } from '@/components/games/useTypedGuest';
import { clampGenderToTee } from '@/lib/games/clampGenderToTee';
import type { EarlierGuest } from '@/lib/games/earlierGuests';
import type { GameFormState } from '../useGameFormState';

export function GuestPlayerFields({
  state,
  typed,
  disabled = false,
  isLastPlace = false,
  withHeading = false,
  onDone,
  id,
}: {
  state: GameFormState;
  typed: TypedGuest;
  disabled?: boolean;
  /** Room for one more only: the form is done after it. */
  isLastPlace?: boolean;
  /** «Legg til gjest» over the card, where no button says it already. */
  withHeading?: boolean;
  /**
   * The guest is added and selected, and there are no more from before to add: the
   * opener closes the form. With more of them it stays open.
   */
  onDone?: (guestId: string) => void;
  /** The card's id, for the opener's `aria-controls`. */
  id?: string;
}) {
  const {
    name, hcp, tee, ownTee, setTee, change, nameRef, hcpRef,
    offered, isUnread, again, pick, clear, hasMoreAfter, isTyped,
    isAdding, startAdding, error, setError, stop, sameName,
  } = typed;
  const t = useTranslations('game.players');
  const tTeams = useTranslations('wizard.sections.teams');
  const fieldId = useId();
  // #2437: clamp on read, not in state, so the card shows a category
  // the current tee rates, also when the tee has no men's rating or is changed
  // while the card is open (GameForm has both on one page). A tee changed
  // while the request runs is caught by `teeChoiceFor`, which reads the tee live.
  const avail = state.teeGenderAvailability;
  // A guest has no gender (J stores none), so a junior falls to the first set.
  const teeShown = clampGenderToTee(tee, avail, null);

  // After the draw: the added guest is gone from the list, and the buttons are awake again.
  const listRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [added, setAdded] = useState(0);
  const shown = useRef(0);
  useEffect(() => {
    if (isAdding || added === shown.current) return;
    shown.current = added;
    listRef.current?.querySelector('button')?.focus({ preventScroll: true });
    listRef.current?.scrollIntoView?.({ block: 'center' });
  }, [added, isAdding]);

  // The organiser was stopped, here or on the way to another part: to the field.
  useEffect(() => {
    if (!stop) return;
    const input = (stop.field === 'name' ? nameRef : hcpRef).current;
    // «Spillere» is a closed panel when a draft is edited.
    input?.closest('details')?.setAttribute('open', '');
    input?.focus({ preventScroll: true });
    input?.scrollIntoView?.({ block: 'center' });
  }, [stop, nameRef, hcpRef]);

  function pickGuest(guest: EarlierGuest) {
    if (pick(guest)) cardRef.current?.scrollIntoView?.({ block: 'center' });
  }

  const blocked = disabled || isAdding;
  const canAdd = !blocked && name.trim() !== '' && hcp.trim() !== '';

  function handleAdd() {
    if (!canAdd) return;
    setError(null);
    const fd = new FormData();
    fd.set('guest_name', name);
    fd.set('guest_hcp', hcp);
    // Stored on the guest. The seat follows the tee (`addGuestPlayer`).
    fd.set('guest_tee', ownTee ?? teeShown);
    if (again) fd.set('guest_id', again.id);
    startAdding(async () => {
      const res = await createGuestForWizard(fd);
      if (res.ok) {
        state.addGuestPlayer(res.player, res.tee);
        clear();
        if (!isLastPlace && hasMoreAfter(res.player)) setAdded((n) => n + 1);
        else onDone?.(res.player.id);
      } else {
        setError(res.error);
      }
    });
  }

  // The whole wizard is one form: Enter in a field must add the guest, not
  // submit the form.
  function onEnter(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    handleAdd();
  }

  const errorKey = `errorMessages.${error}` as Parameters<typeof t>[0];
  const errorText =
    error === null
      ? null
      : t.has(errorKey)
        ? t(errorKey)
        : t('errorMessages.guest_auth_create_failed');

  const notAdded = (field: 'name' | 'hcp') => (stop?.field === field ? t('earlierGuests.notAdded') : undefined);

  const card = (
    <div
      ref={cardRef}
      data-testid="wizard-guest-add"
      className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-3.5"
    >
      <GuestProfileFields
        idPrefix={fieldId}
        name={name}
        onNameChange={(v) => change('name', v)}
        nameRef={nameRef}
        nameError={notAdded('name')}
        hcp={hcp}
        onHcpChange={(v) => change('hcp', v)}
        hcpRef={hcpRef}
        hcpError={notAdded('hcp')}
        tee={teeShown}
        onTeeChange={setTee}
        avail={avail}
        // In a full round the fields stay open until what was typed is cleared.
        disabled={isAdding || (disabled && !isTyped)}
        onEnter={onEnter}
        notRatedTitle={tTeams('categoryNotRated')}
      />
      <SameNameHint hint={sameName} />
      {errorText && (
        <p role="alert" className="font-sans text-sm text-danger">
          {errorText}
        </p>
      )}
      <Button
        type="button"
        variant="outline"
        size="medium"
        onClick={handleAdd}
        disabled={!canAdd}
        className="w-full"
      >
        {isAdding ? t('guestForm.submitPending') : t('guestForm.submitButton')}
      </Button>
    </div>
  );

  return (
    <div id={id}>
      <EarlierGuests
        ref={listRef}
        guests={offered}
        isUnread={isUnread}
        pickedId={again?.id ?? null}
        disabled={blocked}
        onPick={pickGuest}
      />
      {withHeading ? (
        <FormSection variant="bare" legend={t('guestForm.sectionHeading')}>
          {card}
        </FormSection>
      ) : (
        <div className={offered.length > 0 || isUnread ? 'mt-3' : undefined}>{card}</div>
      )}
    </div>
  );
}

/**
 * GameForm's «Legg til gjest» row (#2321, `Nyttspill-4-spillere`): a 52 px card
 * with «+» that opens `GuestPlayerFields` under itself and closes it once the
 * guest is added. Closing it keeps what is typed.
 */
export function GuestPlayerAdd({
  state,
  typed,
  disabled = false,
  isLastPlace,
}: {
  state: GameFormState;
  typed: TypedGuest;
  disabled?: boolean;
  isLastPlace: boolean;
}) {
  const t = useTranslations('game.players');
  const panelId = useId();
  const [open, setOpen] = useState(typed.isTyped);
  // A stop points at a field, so the form opens for it.
  const [lastStop, setLastStop] = useState(typed.stop);
  if (typed.stop !== lastStop) {
    setLastStop(typed.stop);
    if (typed.stop) setOpen(true);
  }
  return (
    <div className="space-y-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
        className="flex min-h-[54px] w-full items-center justify-between rounded-2xl border border-border bg-surface px-3.5 text-left font-sans text-[15px] font-semibold leading-[normal] text-text"
      >
        <span>{t('guestForm.sectionHeading')}</span>
        <span aria-hidden="true" className="text-xl leading-none text-muted">
          {open ? '−' : '+'}
        </span>
      </button>
      {open && (
        <GuestPlayerFields
          id={panelId}
          state={state}
          typed={typed}
          disabled={disabled}
          isLastPlace={isLastPlace}
          onDone={() => setOpen(false)}
        />
      )}
    </div>
  );
}
