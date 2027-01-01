// Siden der noen venter på de andre: svaret kommer fra en annen telefon, og ingenting
// på denne sier fra. `useOnResume` dekker en app som kommer tilbake; denne dekker en
// side som blir stående åpen.
import { useCallback, useEffect, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';

/**
 * Kall `callback` hvert `everyMs` så lenge skjermen har fokus. Det er alltid den siste
 * `callback` som kjøres, så den kan lese tilstand uten at takten begynner på nytt.
 */
export function useRepeatWhileFocused(callback: () => unknown, everyMs: number): void {
  const latest = useRef(callback);
  useEffect(() => {
    latest.current = callback;
  }, [callback]);
  useFocusEffect(
    useCallback(() => {
      const timer = setInterval(() => void latest.current(), everyMs);
      return () => clearInterval(timer);
    }, [everyMs]),
  );
}
