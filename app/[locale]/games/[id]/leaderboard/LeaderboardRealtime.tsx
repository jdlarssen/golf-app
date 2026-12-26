'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useOnReturn } from '@/hooks/useOnReturn';
import { subscribeRealtimeChannel } from '@/lib/sync/realtimeChannel';

/** The first fetch waits this long, so a burst of strokes becomes one fetch. */
const BURST_MS = 300;
/** The shortest time between two fetches that strokes ask for. */
const STROKE_FETCH_GAP_MS = 15_000;

type Props = {
  /**
   * Spillet å lytte på. Utelates fra de delte chrome-flatene
   * (`LeaderboardShell`) som ikke får spill-ID som prop — da leses den fra
   * URL-en (`/games/[id]/...`). Per-hull-siden sender den eksplisitt siden
   * den allerede har den server-side.
   */
  gameId?: string;
  /**
   * Når `false` settes ingen WebSocket-abonnent opp. Per-hull-siden gater på
   * `game.status === 'active'`; de delte chrome-flatene lar den stå `true`
   * (default) — et avsluttet spill produserer ingen `scores`-INSERT, så
   * abonnementet er inert der.
   */
  active?: boolean;
};

/**
 * Plukker spill-ID-en ut av `/<locale>/games/<id>/leaderboard...`. Brukes når
 * shellen ikke får ID-en som prop. Leses fra `window.location` (ikke
 * `useParams`) bevisst: de eksisterende format-visnings-testene mocker bare
 * `useRouter` på `next/navigation`, så en hook-avhengighet til ruten her ville
 * sprengt ~14 co-located tester uten å røre selve visningene.
 */
function gameIdFromPath(pathname: string): string | null {
  const match = pathname.match(/\/games\/([^/]+)/);
  return match ? match[1]! : null;
}

/**
 * Live-refresh for ALLE format-leaderboardene (#679). Montert én gang i den
 * delte `LeaderboardShell` (og per-hull-siden), så hver format-visning —
 * stableford, skins, wolf, nassau, … — arver auto-oppdatering uten å røre de
 * 19 visnings-filene.
 *
 * Abonnerer på `scores`-INSERT og `scores`-UPDATE for spillet. INSERT-en
 * tripper når en ny score registreres; UPDATE-en tripper når en score
 * korrigeres via `upsert_score_if_newer` (#745), slik at en tilskuers tall
 * aldri henger igjen etter en korrigering. Begge går gjennom `onStroke`: det
 * første slaget hentes etter 300 ms (en byge blir én henting), og slagene som
 * kommer etterpå, samles til det er gått 15 sekunder siden forrige henting. En
 * henting regner ut hele tavla på nytt, så én åpen side skal ikke koste én
 * henting per slag. Det siste slaget hentes alltid.
 *
 * Følger samme mønster som `PreRoundLeaderboardRealtime`:
 * `subscribeRealtimeChannel` eier token-livssyklusen, resubscribe ved
 * kanalfeil og den lekk-resistente oppryddingen. `scores` har REPLICA IDENTITY
 * FULL (0006) og er i realtime-publikasjonen (0005), så UPDATE-events er
 * leverbare.
 *
 * I tillegg fanges tapte events (#1366): iOS suspenderer WebSocket-en når
 * appen går i bakgrunnen, og events som skjer imens leveres aldri. Både
 * `visibilitychange` (kun ved retur til synlig) og `online` går gjennom
 * `catchUp`, som ikke venter de 15 sekundene, så én refresh henter inn alt som
 * skjedde mens skjermen var av — uten den ville tavla stått med gamle tall til neste
 * event kom, og PWA-en har ingen reload-vei. Det samme skjer når kanalen
 * kobles til igjen etter en feil (`onResubscribed`, #2093): et mobilnett som
 * faller ut uten at nettleseren merker det, fyrer aldri `online`. Og når siden
 * vises igjen fra minnet, for eksempel med tilbakeknappen (`useOnReturn`).
 */
export function LeaderboardRealtime({ gameId, active = true }: Props): null {
  const router = useRouter();
  const catchUpRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!active) return;
    const resolvedGameId =
      gameId ?? gameIdFromPath(window.location.pathname);
    if (!resolvedGameId) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    let nextStrokeFetchAt = 0;
    const onStroke = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        nextStrokeFetchAt = Date.now() + STROKE_FETCH_GAP_MS;
        router.refresh();
      }, Math.max(BURST_MS, nextStrokeFetchAt - Date.now()));
    };
    // Drops the wait first, so a stroke right after cannot postpone this fetch.
    const catchUp = () => {
      nextStrokeFetchAt = 0;
      onStroke();
    };
    catchUpRef.current = catchUp;

    const unsubscribe = subscribeRealtimeChannel(
      `leaderboard-live:${resolvedGameId}`,
      (channel) =>
        channel
          .on(
            'postgres_changes',
            {
              event: 'INSERT',
              schema: 'public',
              table: 'scores',
              filter: `game_id=eq.${resolvedGameId}`,
            },
            onStroke,
          )
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'scores',
              filter: `game_id=eq.${resolvedGameId}`,
            },
            onStroke,
          ),
      // #2093: events committed while the channel was down are never replayed.
      { onResubscribed: catchUp },
    );

    // Catch-up: alt som skjedde mens fanen lå i bakgrunnen (eller nettet var
    // borte) hentes inn med én debouncet refresh når vi er tilbake.
    const catchUpIfVisible = () => {
      if (document.visibilityState === 'visible') catchUp();
    };
    document.addEventListener('visibilitychange', catchUpIfVisible);
    window.addEventListener('online', catchUpIfVisible);

    return () => {
      if (timer) clearTimeout(timer);
      catchUpRef.current = null;
      document.removeEventListener('visibilitychange', catchUpIfVisible);
      window.removeEventListener('online', catchUpIfVisible);
      unsubscribe();
    };
  }, [active, gameId, router]);

  // After the effect above, which sets the ref only while the round is live.
  useOnReturn(() => catchUpRef.current?.());

  return null;
}
