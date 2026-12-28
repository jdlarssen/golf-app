// #3199: veien fra én ball til hele sluttspillet, og plassen til en som ikke går
// videre. Plassen følger av hvem som spiller runde 2, og det vet bare serveren. Det gjør
// også om arrangøren kan avgjøre en match: det går ikke når runde 2 er satt opp.
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useRef, useState } from 'react';
import { knockoutBallOf } from '../../../../lib/games/miniCup';
import { knockoutStepFor } from '../../../../lib/knockout/knockoutStep';
import type { KnockoutView } from '../../../../lib/knockout/view';
import type { BundleGame } from '../data/gameBundle';
import { fetchKnockout, fetchKnockoutIdOf } from '../data/knockout';
import { useOnResume } from './useOnResume';

export type BallKnockout = {
  /** `null`: ballen er ikke i et sluttspill for åtte eller seksten, eller svaret er ikke kommet. */
  knockoutId: string | null;
  /** «Delt 5. plass», når runde 1 var den siste for spilleren. */
  sharedPlace: number | null;
  /** Hele sluttspillet, når det er lest. */
  knockout: KnockoutView | null;
  canManage: boolean;
};

const NONE: BallKnockout = { knockoutId: null, sharedPlace: null, knockout: null, canManage: false };

export function useBallKnockout(
  game: Pick<BundleGame, 'id' | 'gameMode' | 'status' | 'modeConfig'> | null,
  viewerId: string | null,
  /** Arrangøren kan ha en match å avgjøre. Da leses hele sluttspillet, også mens ballen pågår. */
  asksToDecide = false,
): BallKnockout {
  const [found, setFound] = useState<BallKnockout & { gameId: string | null }>({ ...NONE, gameId: null });
  const bracket = game?.gameMode === 'mini_cup' ? knockoutBallOf(game.modeConfig) : null;
  const gameId = bracket && game ? game.id : null;
  const asksPlace = bracket?.round === 1 && game?.status === 'finished' && viewerId !== null;

  // Hentes ved fokus og når nettet er tilbake, som resten av siden. En lesing som
  // feiler, tar ikke bort det som alt står, og et eldre svar bytter ikke ut et nyere.
  const latest = useRef(0);
  // En ball bytter ikke sluttspill, så lenka slås opp til den er funnet.
  const linked = useRef<{ gameId: string; knockoutId: string } | null>(null);
  const refresh = useCallback(async () => {
    const mine = ++latest.current;
    if (gameId === null) return;
    const set = (next: Partial<BallKnockout>) => {
      if (mine === latest.current) setFound((was) => ({ ...(was.gameId === gameId ? was : NONE), ...next, gameId }));
    };
    const knockoutId = linked.current?.gameId === gameId ? linked.current.knockoutId : await fetchKnockoutIdOf(gameId);
    if (!knockoutId) return;
    linked.current = { gameId, knockoutId };
    set({ knockoutId });
    if (!(asksPlace || asksToDecide) || mine !== latest.current) return;
    const answer = await fetchKnockout(knockoutId);
    if (!answer.ok) return;
    const { knockout, canManage } = answer;
    const step = asksPlace && viewerId !== null ? knockoutStepFor(knockout, viewerId) : null;
    set({ knockout, canManage, sharedPlace: step?.kind === 'done' && step.shared ? step.place : null });
  }, [gameId, asksPlace, asksToDecide, viewerId]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      return () => {
        latest.current += 1;
      };
    }, [refresh]),
  );
  useOnResume(refresh);

  const { knockoutId, sharedPlace, knockout, canManage } = found.gameId === gameId ? found : NONE;
  return { knockoutId, sharedPlace, knockout, canManage };
}
