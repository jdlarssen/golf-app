'use client';

/**
 * What stands in «Legg til gjest» (#3174): the fields, the guests from before over them,
 * the answer that is on its way, and the stop while a guest is typed but not added. The
 * page around the form owns it, so it survives a step back in the wizard and another part
 * of «Rediger», and «Neste» or «Lagre» can ask `settle` first.
 */

import { useRef, useState, useTransition } from 'react';
import { useLocale } from 'next-intl';
import type { GuestTeeChoice } from '@/components/games/GuestProfileFields';
import { guestsToOffer, isUnchangedGuest, type EarlierGuest } from '@/lib/games/earlierGuests';
import { sameNameHint } from '@/lib/names/sameName';
import { formatHcpDisplay } from '@/lib/handicap/signFormat';

export type GuestInRound = { id: string; name: string | null };

const NONE: readonly EarlierGuest[] = [];

export function useTypedGuest(
  /** `myEarlierGuestsOrNull`, read with the page. */
  earlierGuests: readonly EarlierGuest[] | null,
  /** Everyone in the round: they are not offered. */
  inRound: readonly GuestInRound[],
) {
  const locale = useLocale();
  const [name, setName] = useState('');
  const [hcp, setHcp] = useState('');
  const [ownTee, setTee] = useState<GuestTeeChoice | null>(null);
  const tee = ownTee ?? 'M';
  const [picked, setPicked] = useState<EarlierGuest | null>(null);
  const [stop, setStop] = useState<{ field: 'name' | 'hcp' } | null>(null);
  const [isAdding, startAdding] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const hcpRef = useRef<HTMLInputElement>(null);

  const offer = (there: readonly GuestInRound[]) => guestsToOffer(earlierGuests ?? NONE, there, Infinity);
  const isTyped = name.trim() !== '' || hcp.trim() !== '';
  const again = picked && isUnchangedGuest(picked, { name, hcp, tee }) ? picked : null;

  function change(field: 'name' | 'hcp', next: string) {
    (field === 'name' ? setName : setHcp)(next);
    if (next.trim() === '' && (field === 'name' ? hcp : name).trim() === '') setStop(null);
  }

  function clear() {
    setPicked(null);
    setName('');
    setHcp('');
    setTee(null);
    setStop(null);
    setError(null);
  }

  return {
    name,
    hcp,
    /** What the organiser chose, not what the tee clamps it to: another tee is not another guest. */
    tee,
    /**
     * The guest's own category: from the guest picked, or chosen. `null` when nobody has
     * chosen one, and then the one the form shows is the guest's.
     */
    ownTee,
    setTee,
    change,
    clear,
    nameRef,
    hcpRef,
    offered: offer(inRound),
    /** The list could not be read: not the same as having nobody. */
    isUnread: earlierGuests === null,
    /** The guest the fields were filled with, while nothing is changed. */
    again,
    /** Fills the fields, or empties them when this guest stands there already: `false`. */
    pick(guest: EarlierGuest): boolean {
      clear();
      if (again?.id === guest.id) return false;
      setPicked(guest);
      setName(guest.name);
      setHcp(formatHcpDisplay(guest.hcpIndex, locale));
      setTee(guest.tee);
      return true;
    },
    /** More guests from before to add once `guest` is in the round too. */
    hasMoreAfter: (guest: GuestInRound) => offer([...inRound, guest]).length > 0,
    isTyped,
    /** The name is in the round already. Not while the guest is added: then it is the guest. */
    sameName: isAdding ? null : sameNameHint(name, inRound.map((player) => player.name)),
    /** The answer is on its way, also while the form is off the screen. */
    isAdding,
    startAdding,
    /** Why the guest was not added: a key under `game.players.errorMessages`. */
    error,
    setError,
    /** Where the reason stands once the organiser was stopped. A new object each time. */
    stop,
    /**
     * Before the organiser moves on. `false`: a guest is typed and not added, or the
     * answer is on its way, and then there is nothing to say but to wait.
     */
    settle(): boolean {
      if (isAdding) return false;
      if (!isTyped) return true;
      // The empty one, or the one nearest the button.
      setStop({ field: name.trim() === '' ? 'name' : 'hcp' });
      return false;
    },
  };
}

export type TypedGuest = ReturnType<typeof useTypedGuest>;
