// En beskjed som dukker opp på skjermen uten at fokus flyttes dit, hører ikke den som bruker
// skjermleser. Denne leser den opp når den kommer, og på nytt når den kommer igjen.
import { useEffect } from 'react';
import { AccessibilityInfo } from 'react-native';

/** `null`: ingen beskjed står. En tekst med `accessibilityLiveRegion` leses alt opp på Android. */
export function useReadAloud(text: string | null): void {
  useEffect(() => {
    if (text) AccessibilityInfo.announceForAccessibility(text);
  }, [text]);
}
