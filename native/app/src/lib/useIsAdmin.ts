// Om den innloggede er admin (`users.is_admin`), lest fra egen profil.
//
// Lå i `EndGame.tsx` til #3042 K16-4, da kortene etter runden også trengte
// svaret. Skjermen som bare viser noe for en admin, kan skille «vet ikke ennå»
// (`null`) fra «nei» (`false`) og vente med et hjul i stedet for å vise
// nei-teksten et øyeblikk.
import { useEffect, useState } from 'react';
import { fetchOwnProfile } from '../data/profile';

/**
 * `true` eller `false` når profilen er lest. `null` mens den hentes, og når
 * `enabled` er usann: da hentes ingenting.
 *
 * Fail-closed: en feil gir `false`. Uten svar er ingen admin.
 */
export function useIsAdmin(userId: string, enabled = true): boolean | null {
  // Svaret huskes sammen med brukeren det gjelder, så et bytte av bruker
  // gir `null` til den nye profilen er lest.
  const [answer, setAnswer] = useState<{ userId: string; isAdmin: boolean } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetchOwnProfile(userId).then(
      (profile) => {
        if (!cancelled) setAnswer({ userId, isAdmin: profile.isAdmin });
      },
      () => {
        if (!cancelled) setAnswer({ userId, isAdmin: false });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [userId, enabled]);
  return answer?.userId === userId ? answer.isAdmin : null;
}
