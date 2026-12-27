// En beskjed som dukker opp på skjermen uten at fokus flyttes dit, hører ikke den som bruker
// skjermleser. Denne leser den opp når den kommer, og på nytt når den har vært borte og kommer
// igjen. Bare skjermen i front leser. Kommer beskjeden under en annen skjerm, leses den når
// spilleren er tilbake.
import { useIsFocused } from '@react-navigation/native';
import { useEffect, useRef } from 'react';
import { AccessibilityInfo } from 'react-native';

/** `null`: ingen beskjed står. En tekst med `accessibilityLiveRegion` leses alt opp på Android. */
export function useReadAloud(text: string | null): void {
  const focused = useIsFocused();
  const seen = useRef(text);
  useEffect(() => {
    if (!focused || seen.current === text) return;
    seen.current = text;
    if (text) AccessibilityInfo.announceForAccessibility(text);
  }, [text, focused]);
}
