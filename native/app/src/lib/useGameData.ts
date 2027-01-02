// Native N3 (#1825): de to lesemønstrene alle spillerskjermene deler.
//
// Begge følger samme prinsipp: **skjermene leser lokalt, nettet jobber i
// bakgrunnen.** Bundelen tegnes fra `cache_entries` før refetchen svarer, og
// scorene kommer alltid fra SQLite — aldri rett fra PostgREST. Det er derfor
// hull-føring virker i flymodus midt i runden, og det er derfor et tapp vises
// før RPC-en har landet.
//
// Slagene hentes inn igjen fra serveren av `useScoreCatchUp` (egen fil), og
// «appen kom tilbake» bor i `useOnResume` (#2228).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { getDb, listScoresForGame, type LocalScore } from '../data/db';
import {
  loadGameBundle,
  forgetGameBundle,
  refreshGameBundle,
  type GameBundle,
} from '../data/gameBundle';
import { GameNotFoundError } from '../data/gameNotFound';
import { onStrokeReplaced } from '../data/strokeReplaced';
import { isDeviceOnline } from '../data/syncTriggers';
import { toRoster } from './roster';
import { foldLocalScores, rowModeFor } from './teamPlay';
import { useOnResume } from './useOnResume';

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export interface GameBundleState {
  bundle: GameBundle | null;
  /** Satt når SISTE refetch feilet. Cachen kan fortsatt stå i `bundle`. */
  errorText: string | null;
  /**
   * SISTE refetch fikk svar, men spillet finnes ikke for spilleren (slettet,
   * eller skjult av RLS). Skiller «spillet er borte» fra en nettfeil (#1954 Del B).
   */
  notFound: boolean;
  loading: boolean;
  /**
   * En henting har svart, feilet eller gitt opp siden spillet ble åpnet. Før det kan
   * `bundle` være telefonens lagrede runde (#3199).
   */
  answered: boolean;
  refresh: () => Promise<void>;
}

/**
 * Hvor lenge én henting av spillet får holde på (#1954 Del B). Ingen ledd under
 * har en timeout: OkHttp på Android venter uten grense, postgrest prøver GET
 * på nytt, og øktfornyelsen venter med backoff. I ekte flymodus sto spillsiden
 * og lastet i over 18 s. Samme grep som profilporten og AI-porten
 * (`Promise.race` mot et tak).
 *
 * Har telefonen ingenting å vise, prøver hooken én gang til av seg selv (#3199), så
 * spilleren venter høyst to slike tak med hjulet framme. Så sier skjermen «Fikk ikke
 * tak i spillet», og fokus, forgrunn eller «Prøv igjen» henter på nytt.
 */
export const GAME_BUNDLE_TIMEOUT_MS = 12_000;
/** En henting som feilet fortere enn dette, venter så lenge før den andre. Ellers treffer begge samme korte feil. */
export const GAME_BUNDLE_RETRY_PAUSE_MS = 1_000;

/**
 * Spill-bundelen: cache med én gang, refetch i bakgrunnen og på nytt hver gang
 * skjermen får fokus, appen kommer i forgrunnen eller nettet er tilbake.
 *
 * Refetchen er det som fanger status-drift: blir spillet avsluttet, lagkortet
 * levert eller spilleren trukket mens skjermen ligger bak i stacken eller
 * telefonen ligger i lomma, oppdager vi det når spilleren kommer tilbake, ikke
 * først når en skriving avvises (#2219). Bare skjermen som har fokus lytter
 * (`useOnResume`, #2228), så skjermene bak i stacken henter ikke i kor.
 *
 * Et hullbytte gir ikke nytt fokus (`navigation.setParams`). Hullsiden kaller
 * derfor `refresh` selv når hullet byttes.
 */
export function useGameBundle(gameId: string): GameBundleState {
  const [bundle, setBundle] = useState<GameBundle | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const [answered, setAnswered] = useState(false);
  // Et spill som er borte, skal ikke komme tilbake fra cachen fordi den lokale
  // lesingen ble ferdig etter svaret fra serveren.
  const gone = useRef(false);
  // #1954 D2: et varseltrykk kan gi samme skjerm en ny `gameId` (navigatoren
  // har ingen `getId`). Da skal det forrige spillet ikke stå under den nye
  // id-en mens det nye hentes: alt nullstilles i samme render, og en henting
  // av det forrige spillet som lander etterpå, kastes (`idRef` under).
  const [shownFor, setShownFor] = useState(gameId);
  if (shownFor !== gameId) {
    setShownFor(gameId);
    setBundle(null);
    setErrorText(null);
    setNotFound(false);
    setLoading(true);
    setAnswered(false);
  }
  const idRef = useRef(gameId);
  // Layout-effekt, ikke vanlig effekt: den kjører synkront etter commit, så en
  // henting av det forrige spillet kan ikke lande mellom ny render og oppdatert id.
  useLayoutEffect(() => {
    idRef.current = gameId;
    // Et forrige spill som var borte, skal ikke stenge cachen for det nye.
    gone.current = false;
  }, [gameId]);
  // Sekvensvakt (som `useChoices`): en eldre henting som lander sist, skal ikke
  // overskrive en nyere som alt er brukt.
  const seq = useRef(0);
  const appliedSeq = useRef(0);
  const alive = useRef(true);
  const focused = useRef(false);
  const inFlight = useRef(new Set<{ timer: ReturnType<typeof setTimeout>; controller: AbortController }>());
  const hasBundle = useRef(false);
  useEffect(() => {
    hasBundle.current = bundle !== null;
  }, [bundle]);
  /** Ferdig når telefonens egen kopi er lest, også når det ikke var noen. */
  const storedRead = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    alive.current = true;
    const pending = inFlight.current;
    return () => {
      alive.current = false;
      for (const run of pending) {
        clearTimeout(run.timer);
        run.controller.abort();
      }
      pending.clear();
    };
  }, []);

  /** Ett forsøk, med taket. */
  const fetchOnce = useCallback(async () => {
    const controller = new AbortController();
    let giveUp!: (err: Error) => void;
    const timedOut = new Promise<never>((_resolve, reject) => {
      giveUp = reject;
    });
    const run = {
      controller,
      timer: setTimeout(() => {
        controller.abort();
        console.error('[gameBundle] hentingen ga opp etter', GAME_BUNDLE_TIMEOUT_MS, 'ms');
        giveUp(new Error(`Ga opp etter ${GAME_BUNDLE_TIMEOUT_MS} ms`));
      }, GAME_BUNDLE_TIMEOUT_MS),
    };
    inFlight.current.add(run);
    try {
      return await Promise.race([refreshGameBundle(gameId, { signal: controller.signal }), timedOut]);
    } finally {
      clearTimeout(run.timer);
      inFlight.current.delete(run);
    }
  }, [gameId]);

  const refresh = useCallback(async () => {
    const mySeq = ++seq.current;
    // Et nytt forsøk uten noe å vise: spinneren står mens det hentes.
    if (!hasBundle.current) setLoading(true);
    const current = () => alive.current && idRef.current === gameId && mySeq > appliedSeq.current;
    // Et forsøk til hjelper bare den som står på siden uten noe å se, og aldri når
    // telefonen selv vet at den er uten nett.
    const worthAnother = () =>
      current() && focused.current && mySeq === seq.current && !hasBundle.current && isDeviceOnline();
    const startedAt = Date.now();
    try {
      const result = await fetchOnce().catch(async (err: unknown) => {
        // Har telefonen en kopi, skal feilen komme med en gang, som før.
        await storedRead.current;
        if (err instanceof GameNotFoundError || !worthAnother()) throw err;
        if (Date.now() - startedAt < GAME_BUNDLE_RETRY_PAUSE_MS) {
          await new Promise((resolve) => setTimeout(resolve, GAME_BUNDLE_RETRY_PAUSE_MS));
          if (!worthAnother()) throw err;
        }
        return fetchOnce();
      });
      if (!current()) return;
      appliedSeq.current = mySeq;
      gone.current = false;
      setBundle(result);
      setErrorText(null);
      setNotFound(false);
    } catch (err: unknown) {
      if (!current()) return;
      const isGone = err instanceof GameNotFoundError;
      // En nyere henting går: den svarer for begge, og hjulet står til den har gjort det.
      if (!isGone && !hasBundle.current && mySeq < seq.current) return;
      appliedSeq.current = mySeq;
      setErrorText(messageOf(err));
      setNotFound(isGone);
      if (isGone) {
        // #1954 Del B: borte er borte, også når en eldre kopi ligger lagret.
        gone.current = true;
        setBundle(null);
        void forgetGameBundle(gameId).catch((forgetErr: unknown) => {
          console.error('[gameBundle] kunne ikke glemme spillet', forgetErr);
        });
      }
    }
    setLoading(false);
    setAnswered(true);
  }, [gameId, fetchOnce]);

  useEffect(() => {
    let cancelled = false;
    storedRead.current = loadGameBundle(gameId)
      .then((cached) => {
        if (cancelled || !cached || gone.current) return;
        hasBundle.current = true;
        setBundle((current) => current ?? cached);
        setLoading(false);
      })
      .catch(() => {
        // Ingen brukbar cache er ingen feil — refetchen svarer uansett.
      });
    return () => {
      cancelled = true;
    };
  }, [gameId]);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      void refresh();
      return () => {
        focused.current = false;
      };
    }, [refresh]),
  );
  useOnResume(refresh);

  return { bundle, errorText, notFound, loading, answered, refresh };
}

/** Hele raden sammenlignes, så også putter og om slaget er sendt, kommer fram. */
function sameRows(a: readonly LocalScore[], b: readonly LocalScore[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Alle lokale scores for spillet, med valgfri polling.
 *
 * Pollingen er hull-sidens mekanisme (samme 1,5 s som Sync-laben): en drain
 * eller en realtime-merge skriver i SQLite fra utsiden av React, og et intervall
 * er en ærligere måte å fange det på enn å prøve å tre en abonnent gjennom hver
 * skriving.
 *
 * Feil (#2228): feiler FØRSTE lesing, kaster hooken feilen under render, og
 * skjermens feilgrense viser «Prøv igjen», som leser på nytt. Et tomt kort uten
 * feiltekst ville sett ut som om ingen hadde ført. Feiler en senere lesing
 * (`reload`, pollen), blir de siste radene stående og feilen logges: en dårlig
 * lesing skal ikke tømme skjermen. `reload()` avviser derfor aldri, og alle
 * `void reload()` er trygge.
 */
export function useLocalScores(
  gameId: string,
  pollMs?: number,
): {
  scores: LocalScore[];
  /** Sann når slagene ble lest. */
  reload: () => Promise<boolean>;
  /**
   * SQLite er lest minst én gang. Før det er `scores` tom fordi den ikke er
   * lest, ikke fordi ingen har ført (#2385: hullsiden skal ikke tro at et
   * ferdig hull nettopp ble ferdig).
   */
  loaded: boolean;
} {
  const [scores, setScores] = useState<LocalScore[]>([]);
  const [loaded, setLoaded] = useState(false);
  // Pakket inn, så også en kastet verdi som er falsy blir kastet videre.
  const [firstReadFailure, setFirstReadFailure] = useState<{ error: unknown } | null>(null);
  // Gjennomgangen av #2622: ny `gameId` i samme skjerm (varseltrykk, som
  // `useGameBundle`). Forrige spills slag nullstilles i samme render, og en
  // lesing av forrige spill som lander etterpå, kastes.
  const [shownFor, setShownFor] = useState(gameId);
  if (shownFor !== gameId) {
    setShownFor(gameId);
    setScores([]);
    setLoaded(false);
    setFirstReadFailure(null);
  }
  const idRef = useRef(gameId);
  useLayoutEffect(() => {
    idRef.current = gameId;
  }, [gameId]);

  const reload = useCallback(async () => {
    try {
      const db = await getDb();
      const rows = await listScoresForGame(db, gameId);
      if (idRef.current !== gameId) return false;
      // Lik lesing beholder lista: pollen går hvert halvannet sekund, og en ny
      // liste tegner hele skjermen på nytt, også når den ligger under en annen.
      setScores((shown) => (sameRows(shown, rows) ? shown : rows));
      setLoaded(true);
      return true;
    } catch (err: unknown) {
      console.error('[useLocalScores] lesing feilet', err);
      return false;
    }
  }, [gameId]);

  // Førstelesningen skrives inn her og ikke via `reload`, slik at en skjerm som
  // rekker å bli borte før SQLite svarer, ikke setter state på en unmountet
  // komponent.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const db = await getDb();
        const rows = await listScoresForGame(db, gameId);
        if (!cancelled) {
          setScores(rows);
          setLoaded(true);
        }
      } catch (err: unknown) {
        if (!cancelled) setFirstReadFailure({ error: err });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [gameId]);

  // #3174: køen byttet ut et slag. Uten dette sto et avvist slag på skjermen.
  useEffect(() => onStrokeReplaced(gameId, () => void reload()), [gameId, reload]);

  useEffect(() => {
    if (!pollMs) return;
    const interval = setInterval(() => {
      void reload();
    }, pollMs);
    return () => clearInterval(interval);
  }, [pollMs, reload]);

  if (firstReadFailure) throw firstReadFailure.error;

  return { scores, reload, loaded };
}

/**
 * Slagene slik laget eier dem (#2067). Sletter kapteinen kontoen midt i runden,
 * ligger hullene som alt er ført, igjen på den trukne kapteinen. Her legges de
 * på den nåværende eieren (`foldLocalScores`), så alt skjermen leser etterpå,
 * ser ett sett rader.
 *
 * Kall den rett etter `useLocalScores`, før noe annet leser slagene. Før
 * bundelen har landet vet vi ikke rosteret, og radene står som de er.
 */
export function useTeamScores(
  scores: LocalScore[],
  bundle: GameBundle | null,
): LocalScore[] {
  return useMemo(
    () =>
      bundle
        ? foldLocalScores(
            scores,
            toRoster(bundle.players),
            rowModeFor(bundle.game),
          )
        : scores,
    [scores, bundle],
  );
}

