'use client';

/**
 * What stands in «Legg til gjest» (#3174): the fields, the guests from before over them,
 * and the stop while a guest is typed but not added. The page around the form owns it, so
 * it survives a step back in the wizard, and «Neste» or «Lagre» can ask `settle` first.
 */

import { useRef, useState } from 'react';
import { useLocale } from 'next-intl';
import type { GuestTeeChoice } from '@/components/games/GuestProfileFields';
import { guestsToOffer, isUnchangedGuest, type EarlierGuest } from '@/lib/games/earlierGuests';
import { formatHcpDisplay } from '@/lib/handicap/signFormat';

export type GuestInRound = { id: string; name: string | null };

export function useTypedGuest(
  /** `myEarlierGuestsOrNone`, read with the page. */
  earlierGuests: readonly EarlierGuest[],
  /** Everyone in the round: they are not offered. */
  inRound: readonly GuestInRound[],
) {
  const locale = useLocale();
  const [name, setName] = useState('');
  const [hcp, setHcp] = useState('');
  const [tee, setTee] = useState<GuestTeeChoice>('M');
  const [picked, setPicked] = useState<EarlierGuest | null>(null);
  const [stopped, setStopped] = useState<'name' | 'hcp' | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const hcpRef = useRef<HTMLInputElement>(null);

  function change(field: 'name' | 'hcp', next: string) {
    (field === 'name' ? setName : setHcp)(next);
    if (next.trim() === '' && (field === 'name' ? hcp : name).trim() === '') setStopped(null);
  }

  return {
    name,
    hcp,
    /** What the organiser chose, not what the tee clamps it to: another tee is not another guest. */
    tee,
    setTee,
    change,
    nameRef,
    hcpRef,
    offered: guestsToOffer(earlierGuests, inRound),
    /** The guest the fields were filled with, while nothing is changed. */
    again: picked && isUnchangedGuest(picked, { name, hcp, tee }) ? picked : null,
    pick(guest: EarlierGuest) {
      setPicked(guest);
      setName(guest.name);
      setHcp(formatHcpDisplay(guest.hcpIndex, locale));
      setTee(guest.tee);
      setStopped(null);
    },
    clear() {
      setPicked(null);
      setName('');
      setHcp('');
      setTee('M');
      setStopped(null);
    },
    /** More guests from before to add once `guest` is in the round too. */
    hasMoreAfter: (guest: GuestInRound) => guestsToOffer(earlierGuests, [...inRound, guest]).length > 0,
    isTyped: name.trim() !== '' || hcp.trim() !== '',
    /** The field the reason stands at, once the organiser was stopped. */
    stopped,
    /** Before the organiser moves on: `false` means a guest is typed and not added. */
    settle(): boolean {
      if (name.trim() === '' && hcp.trim() === '') return true;
      // The empty one, or the one nearest the button.
      const field = name.trim() === '' ? 'name' : 'hcp';
      const input = (field === 'name' ? nameRef : hcpRef).current;
      setStopped(field);
      // «Spillere» is a closed panel when a draft is edited.
      input?.closest('details')?.setAttribute('open', '');
      input?.focus({ preventScroll: true });
      input?.scrollIntoView?.({ block: 'center' });
      return false;
    },
  };
}

export type TypedGuest = ReturnType<typeof useTypedGuest>;
