// #3174: e-postadressen som er skrevet under «Styr spillere», men ikke sendt. Feltet går bort
// når runden starter, så knappen spør `settle` først, som for en gjest (`useTypedGuest`).
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, type TextInput, type View } from 'react-native';
import { INVITE_BY_EMAIL } from '../../lib/rosterCopy';
import { useShowStopped } from '../create/useTypedGuest';

export function useUnsentInviteEmail() {
  const [value, setValue] = useState('');
  const [isStopped, setIsStopped] = useState(false);
  const [stops, setStops] = useState(0);
  const inputRef = useRef<TextInput>(null);
  /** Rundt setningen og feltet. */
  const boxRef = useRef<View>(null);

  // Etter tegning: er lista lukket, åpnes den av samme trykk, og feltet finnes først nå.
  useEffect(() => {
    if (stops === 0) return;
    inputRef.current?.focus();
    // I kø: skjermleseren leser feltet som får fokus, først.
    AccessibilityInfo.announceForAccessibilityWithOptions(INVITE_BY_EMAIL.notSent, { queue: true });
  }, [stops]);
  useShowStopped({ stopped: isStopped ? 'name' : null, stops }, boxRef, boxRef);

  const change = useCallback((next: string) => {
    setValue(next);
    if (next.trim() === '') setIsStopped(false);
  }, []);

  return {
    value,
    change,
    inputRef,
    boxRef,
    isStopped,
    /** Før runden starter: `false` betyr at en adresse er skrevet, men ikke sendt. */
    settle(): boolean {
      if (value.trim() === '') return true;
      setIsStopped(true);
      setStops((n) => n + 1);
      return false;
    },
  };
}
