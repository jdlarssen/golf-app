// native/app/src/data/startSession.ts
// #3044: hvem appen åpner seg som, og hvem som er innlogget etterpå. Det eneste
// stedet som avgjør det, fra den lagrede innloggingen og innloggingshendelsene.
//
// Biblioteket beholder innloggingen på telefonen når verken nettet eller
// innloggingsserveren svarte, og når serveren ber oss vente (`supabase.ts`). Det
// fjerner den når serveren har avvist den. Ligger den der etter ventingen, er
// spilleren innlogget, også før den er fornyet.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import type { SessionInfo } from '../session';
import { supabase } from '../supabase';
import { markSignInNotRenewed, noteAuthEvent } from './signInRenewal';

/** Så lenge starten venter på en fornyelse før appen åpner seg. */
export const START_WAIT_MS = 3_000;

export interface StartSession {
  /** Spilleren appen viser, eller null for innloggingsskjermen. */
  player: SessionInfo | null;
  /** Lå en innlogging på telefonen før start? Låsen (`AppLockGate`) bygger på svaret. */
  storedBeforeStart: boolean;
}

function playerOf(session: Partial<Session> | null): SessionInfo | null {
  const user = session?.user;
  return user?.id ? { userId: user.id, email: user.email ?? null } : null;
}

/** Økta biblioteket har klar innen {@link START_WAIT_MS}, ellers null. Kaster aldri. */
async function readySession(): Promise<Session | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), START_WAIT_MS);
  });
  const read = supabase.auth.getSession().then(
    ({ data }) => data.session,
    () => null,
  );
  const session = await Promise.race([read, timeout]);
  clearTimeout(timer);
  return session;
}

/** Innloggingen slik den ligger på telefonen. Leses bare, endres aldri. Kaster aldri. */
async function storedSession(): Promise<StartSession> {
  try {
    // Nøkkelen er klientens egen, så den aldri kan bli en annen enn den biblioteket
    // lagrer under. Feltet er `protected`; denne lesemåten beholder typen.
    const raw = await AsyncStorage.getItem(supabase.auth['storageKey']);
    if (raw === null) return { player: null, storedBeforeStart: false };
    return { player: playerOf(JSON.parse(raw) as Partial<Session> | null), storedBeforeStart: true };
  } catch {
    // Lageret kan ikke leses, eller verdien er skadet: ingen spiller, men låsen spør.
    return { player: null, storedBeforeStart: true };
  }
}

/**
 * Gir startsvaret én gang, og et nytt svar for hver hendelse som gjelder hvem
 * spilleren er. `SIGNED_OUT` fjerner spilleren med en gang. En hendelse med en økt
 * setter spilleren. Alle andre endrer ingenting. Har en hendelse alt svart, kastes
 * startsvaret. Returnerer avmeldingen.
 */
export function watchSession(onAnswer: (answer: StartSession) => void): () => void {
  let answered = false;
  const answer = (next: StartSession) => {
    answered = true;
    onAnswer(next);
  };

  // Lytteren er synkron og kaller aldri `supabase.auth`: biblioteket venter på den.
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    noteAuthEvent(event);
    const player = playerOf(session);
    if (event === 'SIGNED_OUT') answer({ player: null, storedBeforeStart: false });
    // Ja, også for `SIGNED_IN`: den kommer ved en vanlig start, før `getSession` er ferdig.
    else if (player) answer({ player, storedBeforeStart: true });
  });

  void (async () => {
    const player = playerOf(await readySession());
    const start = player ? { player, storedBeforeStart: true } : await storedSession();
    if (answered) return;
    if (!player && start.player) markSignInNotRenewed();
    answer(start);
  })();

  return () => {
    answered = true;
    data.subscription.unsubscribe();
  };
}
