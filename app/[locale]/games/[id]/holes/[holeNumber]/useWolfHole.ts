'use client';

// Wolf-modusens hull-tilstand (#1716 — ren flytting ut av `HoleClient`):
// valg-lista holdt i takt med databasen, hvem som er Wolf på hullet,
// badge-teksten over score-kortene, og prop-bunten til `WolfChoiceModal`.
//
// #2092: a realtime payload is not applied as state. Supabase Realtime does not
// promise delivery order per subscriber, so an older choice could arrive after
// the newer one and stay on the badge. Every event, save and catch-up instead
// schedules a debounced re-read, and the sequence guard in
// `reconcileWolfChoices` drops any answer that is older than what the screen
// already shows. Same pattern as `useBingoBangoBongoHoles` (#1950).

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useUnsavedChoices } from '@/hooks/useUnsavedChoices';
import { unsavedError } from '@/lib/choices/unsavedChoices';
import { readWolfChoices } from '@/lib/wolf/readWolfChoices';
import {
  applyWolfLocalSave,
  applyWolfRead,
  type WolfChoicesState,
} from '@/lib/wolf/reconcileWolfChoices';
import { subscribeWolfChoices } from '@/lib/wolf/subscribeWolfChoices';
import type { WolfChoice, WolfHoleChoice } from '@/lib/scoring/modes/types';
import { resolveHoleWolf } from '@/lib/wolf/wolfRotation';
import {
  wolfCatchUpGap,
  type WolfRotationRule,
  type WolfTurn,
} from '@/lib/scoring/modes/wolfTurn';
import { wolfPayout, type WolfPayout } from '@/lib/wolf/wolfPayout';

/**
 * Collapses a burst of events (an INSERT and its UPDATE, or a quick change of
 * mind) into one read. Same as the Bingo Bango Bongo hole screen.
 */
const READ_DEBOUNCE_MS = 200;

export type WolfPlayer = { userId: string; teamNumber: number; name: string };

/** Visningsnavnet til en wolf-spiller, eller null når id-en mangler/ukjent. */
function wolfPlayerName(
  players: WolfPlayer[] | undefined,
  userId: string | null | undefined,
): string | null {
  if (!userId) return null;
  return players?.find((p) => p.userId === userId)?.name ?? null;
}

export type WolfModalProps = {
  isOpen: boolean;
  /** Valget som gjelder nå, når ulven endrer det. Null når hullet er uten valg. */
  current: WolfHoleChoice | null;
  wolfUserId: string;
  otherPlayers: Array<{ userId: string; name: string }>;
  /** Gevinsten ganger innsatsen på hullet. Null i et reveal-spill som pågår. */
  payout: WolfPayout | null;
  /** Innsatsen på hullet (1 = vanlig). Alltid 1 i et reveal-spill som pågår. */
  stake: number;
  /** #2314: catch-up-regelen ga hullet til meg. */
  catchUp: boolean;
  /** Avstanden til lederen før hullet. Null i et reveal-spill som pågår. */
  catchUpGap: number | null;
  onClose: () => void;
  onChoiceSaved: (choice: WolfChoice, partnerUserId: string | null) => void;
};

export type WolfHoleState = {
  /** Tekst til modus-kontekstlinja over score-kortene. Null = ingen badge. */
  badgeText: string | null;
  /** #2314: catch-up-regelen ga hullet til den som ligger sist. */
  catchUp: boolean;
  /**
   * Linja under badgen på et catch-up-hull for de andre i flighten. Null for
   * ulven selv (den står i vinduet), uten catch-up, og i et reveal-spill.
   */
  catchUpLine: string | null;
  /** Gangen for de andre i flighten til valget er lagret. Null ellers. */
  flowLine: string | null;
  /** Null når jeg ikke er Wolf på hullet — da rendres modalen ikke i det hele tatt. */
  modal: WolfModalProps | null;
  /**
   * Åpner vinduet for å endre et lagret valg. Bare for ulven på hullet, og bare
   * mens runden pågår, som i databasen (0249). Null ellers.
   */
  onChange: (() => void) | null;
  /** Det siste valget mitt ble ikke lagret, og vinduet som sier hvorfor, er lukket. */
  unsaved: boolean;
};

export function useWolfHole(args: {
  gameId: string;
  isWolf: boolean;
  currentHole: number;
  myUserId: string;
  gameStatus: 'draft' | 'scheduled' | 'active' | 'finished';
  wolfPlayers: WolfPlayer[] | undefined;
  wolfChoicesInitial: WolfHoleChoice[] | undefined;
  wolfPointsByUser: Record<string, number> | undefined;
  /** Innsatsen på hullet fra serveren. Mangler i et reveal-spill som pågår. */
  wolfStake: number | undefined;
  /** #2314: motorens ulv på hullet. Mangler når motoren ikke kunne kjøre. */
  wolfTurn?: WolfTurn;
  /** #2314: spillets regel, til reserven når motoren mangler. */
  wolfRule?: WolfRotationRule;
  hideNetto: boolean;
}): WolfHoleState {
  const {
    gameId,
    isWolf,
    currentHole,
    myUserId,
    gameStatus,
    wolfPlayers,
    wolfChoicesInitial,
    wolfPointsByUser,
    wolfStake,
    wolfTurn,
    wolfRule = 'trailing',
    hideNetto,
  } = args;
  const t = useTranslations('holes');

  // Wolf-mode state: vi initialiserer fra server-prop og leser på nytt når
  // Supabase melder en endring. Når Wolf-spilleren velger på sin device, får
  // alle i spillet en postgres_changes-hendelse og oppdaterer badge-en uten å
  // vente på neste server-render.
  //
  // Init-fra-prop er trygt her fordi parent-wrapperen har `key={holeNumber}`
  // som remounter hele HoleClient ved hull-bytte; vi trenger ikke useEffect-
  // sync mot wolfChoicesInitial-prop-endringer innen samme hull.
  const [state, setState] = useState<WolfChoicesState>(() => ({
    holes: wolfChoicesInitial ?? [],
    appliedSeq: 0,
  }));
  const wolfChoices = state.holes;
  // Issues the sequence numbers for reads and local saves. Shared by both so a
  // read issued before a save can never be applied after it.
  const seqRef = useRef(0);
  // Set while the subscription effect is live; a no-op before mount, after
  // unmount and when the game is not Wolf.
  const scheduleReadRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!isWolf) return;
    let unmounted = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const read = async () => {
      timer = null;
      // Taken when the read goes out, not when it answers: the number has to
      // say which commits the snapshot can contain.
      const seq = ++seqRef.current;
      try {
        const rows = await readWolfChoices(gameId);
        if (unmounted) return;
        setState((s) => applyWolfRead(s, seq, rows));
      } catch (error) {
        if (unmounted) return;
        // Keep the last good choices; the next event, save or catch-up reads again.
        console.error('[wolf] reading choices failed', { gameId, error });
      }
    };

    const scheduleRead = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void read(), READ_DEBOUNCE_MS);
    };
    scheduleReadRef.current = scheduleRead;

    // The payload is only a change signal (see subscribeWolfChoices). A rejoin
    // after an outage reads too: missed events are never replayed (#2093).
    const unsubscribe = subscribeWolfChoices(gameId, scheduleRead, {
      onResubscribed: scheduleRead,
    });
    // Anything committed between the server render and the subscription.
    scheduleRead();

    // Events missed while the tab slept or the network was gone.
    const catchUp = () => {
      if (document.visibilityState !== 'visible') return;
      scheduleRead();
    };
    document.addEventListener('visibilitychange', catchUp);
    window.addEventListener('online', catchUp);

    return () => {
      unmounted = true;
      if (timer) clearTimeout(timer);
      scheduleReadRef.current = () => {};
      document.removeEventListener('visibilitychange', catchUp);
      window.removeEventListener('online', catchUp);
      unsubscribe();
    };
  }, [isWolf, gameId]);

  const pointsByUserMap = useMemo(() => {
    const m = new Map<string, number>();
    if (wolfPointsByUser) {
      for (const [userId, points] of Object.entries(wolfPointsByUser)) {
        m.set(userId, points);
      }
    }
    return m;
  }, [wolfPointsByUser]);

  const [modalDismissed, setModalDismissed] = useState(false);
  const [changing, setChanging] = useState(false);
  // Next beholder de siste hullene skjult med tilstanden sin. Når ulven går fra
  // hullet, begynner vinduet derfor på nytt: uten valg åpner det seg igjen når
  // ulven kommer tilbake.
  useEffect(
    () => () => {
      setModalDismissed(false);
      setChanging(false);
    },
    [],
  );

  // Hvem er Wolf på dette hullet? En lagret rad vinner (f.eks. admin-
  // override, eller et valg som kom via realtime), ellers motorens ulv fra
  // serveren (#2314). Regelen regnes her bare når motoren ikke kunne kjøre.
  const currentHoleWolfChoice = wolfChoices.find(
    (c) => c.holeNumber === currentHole,
  );
  const holeTurn = isWolf
    ? resolveHoleWolf({
        holeNumber: currentHole,
        players: wolfPlayers ?? [],
        pointsByUser: pointsByUserMap,
        storedWolfUserId: currentHoleWolfChoice?.wolfUserId,
        engineTurn: wolfTurn,
        rule: wolfRule,
      })
    : null;
  const wolfUserIdForHole = holeTurn?.userId ?? null;
  const iAmWolfForHole = isWolf && wolfUserIdForHole === myUserId;

  // Trigger modal automatisk når dette er min tur og ingen valg finnes ennå.
  // `dismissed` lar brukeren lukke modalen midt i et hull uten at den popper
  // opp igjen. Effekten over setter dismissed tilbake når ulven går fra hullet.
  const shouldShowModal =
    isWolf && iAmWolfForHole && !currentHoleWolfChoice && gameStatus === 'active';
  const canChange =
    iAmWolfForHole && currentHoleWolfChoice !== undefined && gameStatus === 'active';
  const modalOpen = (shouldShowModal && !modalDismissed) || (canChange && changing);

  const unsaved =
    unsavedError(useUnsavedChoices(), gameId, currentHole, (key) => key === 'wolf') !== null && !modalOpen;

  // Wolf-badge tekst — vises over score-card-listen for å gi flighten
  // raskt overblikk over hvem som er Wolf og hva valget ble.
  const wolfBadgePlayerName = wolfPlayerName(wolfPlayers, wolfUserIdForHole);
  const wolfPartnerName =
    currentHoleWolfChoice?.choice === 'partner'
      ? wolfPlayerName(wolfPlayers, currentHoleWolfChoice.partnerUserId)
      : null;

  // #465: Lone-gevinst = n, blind = n+2, og #2313: begge ganger innsatsen på
  // hullet (2 etter ett delt hull). Vis faktiske poeng i badgen i stedet for
  // den nå-unøyaktige «2x/3x»-rammingen (gjaldt bare 4 spillere). I et
  // reveal-spill som pågår vises ingen tall (#2314): innsatsen røper at et
  // hull ble delt. Reveal hviler på `hideNetto`, ikke på at innsatsen mangler,
  // så grunntallene aldri dukker opp i stedet.
  const wolfPlayerCount = wolfPlayers?.length ?? 0;
  const payout: WolfPayout | null = hideNetto
    ? null
    : wolfPayout(wolfPlayerCount, wolfStake ?? 1);
  const stake = hideNetto ? 1 : (wolfStake ?? 1);
  function resolveBadgeText(): string | null {
    if (!isWolf || !wolfBadgePlayerName) return null;
    if (!currentHoleWolfChoice) {
      return iAmWolfForHole
        ? t('wolf.youAreWolf')
        : t('wolf.wolfWaiting', { name: wolfBadgePlayerName });
    }
    if (currentHoleWolfChoice.choice === 'partner' && wolfPartnerName) {
      return t('wolf.wolfPartner', {
        wolfName: wolfBadgePlayerName,
        partnerName: wolfPartnerName,
      });
    }
    if (currentHoleWolfChoice.choice === 'lone') {
      return payout
        ? t('wolf.wolfLone', { name: wolfBadgePlayerName, points: payout.lone })
        : t('wolf.wolfLoneNoPoints', { name: wolfBadgePlayerName });
    }
    if (currentHoleWolfChoice.choice === 'blind') {
      return payout
        ? t('wolf.wolfBlind', { name: wolfBadgePlayerName, points: payout.blind })
        : t('wolf.wolfBlindNoPoints', { name: wolfBadgePlayerName });
    }
    return null;
  }

  // #2314: catch-up og gangen. Avstanden er stillingen før hullet; i et
  // reveal-spill som pågår står merket uten tall.
  const catchUp = holeTurn?.catchUp ?? false;
  const catchUpGap =
    catchUp && !hideNetto ? wolfCatchUpGap(wolfPlayers ?? [], pointsByUserMap) : null;
  const catchUpLine =
    catchUpGap !== null && !iAmWolfForHole && wolfBadgePlayerName
      ? t('wolf.catchUpLineOther', { name: wolfBadgePlayerName, gap: catchUpGap })
      : null;
  const flowLine =
    isWolf &&
    !iAmWolfForHole &&
    !currentHoleWolfChoice &&
    gameStatus === 'active' &&
    wolfBadgePlayerName
      ? t('wolf.flowLine', { name: wolfBadgePlayerName })
      : null;

  // Modal-prop: hvilke andre spillere (n-1) skal vises som partner-alternativer?
  const otherWolfPlayers = (wolfPlayers ?? [])
    .filter((p) => p.userId !== myUserId)
    .map((p) => ({ userId: p.userId, name: p.name }));

  const modal: WolfModalProps | null =
    isWolf && iAmWolfForHole && wolfUserIdForHole
      ? {
          isOpen: modalOpen,
          current: currentHoleWolfChoice ?? null,
          wolfUserId: wolfUserIdForHole,
          otherPlayers: otherWolfPlayers,
          payout,
          stake,
          catchUp,
          catchUpGap,
          onClose: () => {
            setModalDismissed(true);
            setChanging(false);
          },
          onChoiceSaved: (choice: WolfChoice, partnerUserId: string | null) => {
            // The modal calls this after the save committed: show it at once,
            // then read, so the badge ends on what the database holds.
            const seq = ++seqRef.current;
            setState((s) =>
              applyWolfLocalSave(s, seq, {
                holeNumber: currentHole,
                wolfUserId: wolfUserIdForHole,
                choice,
                partnerUserId,
              }),
            );
            scheduleReadRef.current();
          },
        }
      : null;

  return {
    badgeText: resolveBadgeText(),
    catchUp,
    catchUpLine,
    flowLine,
    modal,
    onChange: canChange ? () => setChanging(true) : null,
    unsaved,
  };
}
