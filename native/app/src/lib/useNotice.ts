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
 * nytt, så setningen blir stående så lenge tilstanden er den samme som da den kom.
 * Etterpå står den bare i `states`.
 */
export function useNotice(state: string) {
  const [notice, setNotice] = useState<(Notice & { since?: string; reached?: boolean }) | null>(null);
  if (notice?.states) {
    const fits = notice.states.includes(state);
    if (notice.since === undefined) setNotice({ ...notice, since: state, reached: fits });
    else if (fits && !notice.reached) setNotice({ ...notice, reached: true });
    else if (!fits && (notice.reached || state !== notice.since)) setNotice(null);
  }

  const show = useCallback((text: string | null, states?: readonly string[]) => {
    setNotice(text === null ? null : { text, states });
  }, []);
  return [notice as Notice | null, show] as const;
}
