// Hullsiden skal ikke gå videre av seg selv mens et ark står åpent oppå den.
// Arkene eier selv om de er åpne, så de melder fra hit. Forsvinner raden mens
// arket er åpent, meldes det som lukket.
import { useEffect } from 'react';

export function useReportSheet(open: boolean, onSheet: ((open: boolean) => void) | undefined): void {
  useEffect(() => {
    if (!open || !onSheet) return;
    onSheet(true);
    return () => onSheet(false);
  }, [open, onSheet]);
}
