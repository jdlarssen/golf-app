// #3199: linja under en seksjon på spillets side. Et avslag som gjelder rundens
// tilstand, står etter at runden er hentet på nytt, og er borte når tilstanden
// er en annen.
import { useCallback, useState } from 'react';

export interface Notice {
  text: string;
  /** Tilstandene setningen er sann i. `undefined`: den gjelder ikke tilstanden. */
  states?: readonly string[];
}

/**
 * `state` er tilstanden skjermen viser nå. Avslaget kommer før runden er hentet på
 * nytt, så setningen blir stående til skjermen har vist en av `states` og så går
 * ut av dem.
 */
export function useNotice(state: string) {
  const [notice, setNotice] = useState<(Notice & { reached?: boolean }) | null>(null);
  const fits = notice?.states?.includes(state);
  if (notice?.reached && !fits) setNotice(null);
  else if (notice && fits && !notice.reached) setNotice({ ...notice, reached: true });

  const show = useCallback((text: string | null, states?: readonly string[]) => {
    setNotice(text === null ? null : { text, states });
  }, []);
  return [notice as Notice | null, show] as const;
}
