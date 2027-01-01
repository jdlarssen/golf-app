// native/app/src/components/create/useTypedGuest.ts
// #3174: det som står i «Legg til gjest», men ikke er lagt til. Siden rundt skjemaet eier
// det, så det overlever et steg tilbake, og knappen videre kan spørre `settle` først.
// Regelen og ordene er nettets (`components/games/useTypedGuest.ts`).
import { useEffect, useRef, useState, type RefObject } from 'react';
import { AccessibilityInfo, Keyboard, Platform, type TextInput, type View } from 'react-native';
import { isUnchangedGuest, type EarlierGuest } from '../../../../../lib/games/earlierGuests';
import type { GuestTee } from '../../../../../lib/games/guestProfile';
import { GUEST_NOT_ADDED } from '../../lib/guestCopy';
import { formatHcpNb } from '../../lib/profileCopy';
import { useShowOnScreen } from '../KeyboardInset';

export function useTypedGuest() {
  const [name, setName] = useState('');
  const [hcp, setHcp] = useState('');
  const [ownTee, setTee] = useState<GuestTee | null>(null);
  const tee = ownTee ?? 'M';
  const [picked, setPicked] = useState<EarlierGuest | null>(null);
  const [stopped, setStopped] = useState<'name' | 'hcp' | null>(null);
  const [stops, setStops] = useState(0);
  const nameRef = useRef<TextInput>(null);
  const hcpRef = useRef<TextInput>(null);

  function change(field: 'name' | 'hcp', next: string) {
    (field === 'name' ? setName : setHcp)(next);
    if (next.trim() === '' && (field === 'name' ? hcp : name).trim() === '') setStopped(null);
  }

  return {
    name,
    hcp,
    /** Det arrangøren valgte, ikke det teen klemmer det til: en annen bane gir ikke en ny gjest. */
    tee,
    /**
     * Gjestens egen kategori: fra gjesten som er valgt, eller valgt i skjemaet. `null` når ingen
     * har valgt, og da er den skjemaet viser, gjestens.
     */
    ownTee,
    setTee,
    change,
    nameRef,
    hcpRef,
    /** Gjesten feltene er fylt ut med, så lenge ingenting er endret. */
    again: picked && isUnchangedGuest(picked, { name, hcp, tee }) ? picked : null,
    pick(guest: EarlierGuest) {
      setPicked(guest);
      setName(guest.name);
      setHcp(formatHcpNb(guest.hcpIndex));
      setTee(guest.tee);
      setStopped(null);
    },
    clear() {
      setPicked(null);
      setName('');
      setHcp('');
      setTee(null);
      setStopped(null);
    },
    isTyped: name.trim() !== '' || hcp.trim() !== '',
    /** Feltet setningen står ved, når arrangøren er stoppet. */
    stopped,
    /** Ett mer for hver gang arrangøren er stoppet (`useShowStopped`). */
    stops,
    /** Før arrangøren går videre: `false` betyr at en gjest er skrevet, men ikke lagt til. */
    settle(): boolean {
      if (name.trim() === '' && hcp.trim() === '') return true;
      // Det tomme feltet, eller det nærmest knappen.
      const field = name.trim() === '' ? 'name' : 'hcp';
      const input = (field === 'name' ? nameRef : hcpRef).current;
      // Er skjemaet borte, kan ingen tømme det. Da stopper det ingen.
      if (!input) return true;
      setStopped(field);
      setStops((n) => n + 1);
      input.focus();
      // I kø: skjermleseren leser feltet som får fokus, først. Står fokus der alt, leses bare denne.
      AccessibilityInfo.announceForAccessibilityWithOptions(GUEST_NOT_ADDED, { queue: true });
      return false;
    },
  };
}

export type TypedGuest = ReturnType<typeof useTypedGuest>;

/**
 * Siden flytter seg til feltet arrangøren ble stoppet ved, så setningen synes over tastaturet.
 * iOS viser selv bare feltet, og da kan setningen stå bak toppen av siden. `name` og `hcp` er
 * rundt feltet og setningen.
 */
export function useShowStopped(
  { stopped, stops }: Pick<TypedGuest, 'stopped' | 'stops'>,
  name: RefObject<View | null>,
  hcp: RefObject<View | null>,
) {
  const showOnScreen = useShowOnScreen();
  const shown = useRef(stops);
  const show = useRef<(keyboardTop?: number) => void>(() => {});
  useEffect(() => {
    show.current = (keyboardTop) => {
      const part = (stopped === 'hcp' ? hcp : name).current;
      showOnScreen(part, part, Platform.OS === 'ios' ? keyboardTop : undefined);
    };
  });
  useEffect(() => {
    if (shown.current === stops) return;
    shown.current = stops;
    if (Keyboard.isVisible()) return show.current(Keyboard.metrics()?.screenY);
    // Uten tastatur på skjermen kommer det ingen melding om det.
    show.current();
    // iOS ruller selv til feltet mens tastaturet kommer. Denne rullingen kommer etter den.
    const up = Keyboard.addListener('keyboardDidShow', (e) => {
      up.remove();
      show.current(e.endCoordinates.screenY);
    });
    return () => up.remove();
  }, [stops]);
}
