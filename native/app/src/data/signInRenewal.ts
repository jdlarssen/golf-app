// native/app/src/data/signInRenewal.ts
// #3044: husker at innloggingen mangler fornyelse, og sier fra når den er fornyet.
// Da sendes køen (`syncTriggers.ts`), og skjermen i fokus leser på nytt
// (`useOnResume`). En vanlig fornyelse uten brudd gir ingen beskjed.
//
// Ingen avhengigheter, så både `supabase.ts` og `startSession.ts` kan bruke den.
import type { AuthChangeEvent } from '@supabase/supabase-js';

let notRenewed = false;
let pending: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

/** Appen åpnet fra den lagrede innloggingen, et kall ble stoppet, eller ingen spiller ble funnet. */
export function markSignInNotRenewed(): void {
  notRenewed = true;
}

/** Fyr når innloggingen er fornyet etter et brudd. Returnerer avmeldingen. */
export function addSignInRenewedListener(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Kalles for hver innloggingshendelse, fra den ene lytteren i `startSession.ts`. */
export function noteAuthEvent(event: AuthChangeEvent): void {
  if (event === 'TOKEN_REFRESHED' && notRenewed) {
    notRenewed = false;
    // Biblioteket venter på lytteren sin, så beskjeden går først når den er ferdig.
    pending = setTimeout(() => {
      for (const listener of listeners) listener();
    }, 0);
  } else if (event === 'SIGNED_OUT' || event === 'SIGNED_IN') {
    // En ny innlogging setter aldri i gang køen: `OwnerGate` må bli ferdig først.
    notRenewed = false;
    clearTimeout(pending);
  }
}
