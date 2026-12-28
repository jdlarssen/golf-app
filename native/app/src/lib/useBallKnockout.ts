// #3199: veien fra én ball til hele sluttspillet, og plassen til en som ikke går
// videre. Plassen følger av hvem som spiller runde 2, og det vet bare serveren.
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useRef, useState } from 'react';
import { knockoutBallOf } from '../../../../lib/games/miniCup';
import { knockoutStepFor } from '../../../../lib/knockout/knockoutStep';
import type { BundleGame } from '../data/gameBundle';
import { fetchKnockout, fetchKnockoutIdOf } from '../data/knockout';
import { useOnResume } from './useOnResume';

export type BallKnockout = {
  /** `null`: ballen er ikke i et sluttspill for åtte eller seksten, eller svaret er ikke kommet. */
  knockoutId: string | null;
  /** «Delt 5. plass», når runde 1 var den siste for spilleren. */
  sharedPlace: number | null;
};

const NONE: BallKnockout = { knockoutId: null, sharedPlace: null };

export function useBallKnockout(
  game: Pick<BundleGame, 'id' | 'gameMode' | 'status' | 'modeConfig'> | null,
  viewerId: string | null,
): BallKnockout {
  const [found, setFound] = useState<BallKnockout & { gameId: string | null }>({ ...NONE, gameId: null });
  const bracket = game?.gameMode === 'mini_cup' ? knockoutBallOf(game.modeConfig) : null;
  const gameId = bracket && game ? game.id : null;
  const asksPlace = bracket?.round === 1 && game?.status === 'finished' && viewerId !== null;

  // Hentes ved fokus og når nettet er tilbake, som resten av siden. En lesing som
  // feiler, tar ikke bort det som alt står, og et eldre svar bytter ikke ut et nyere.
  const latest = useRef(0);
  const refresh = useCallback(async () => {
    const mine = ++latest.current;
    if (gameId === null) return;
    const set = (next: Partial<BallKnockout>) => {
      if (mine === latest.current) setFound((was) => ({ ...(was.gameId === gameId ? was : NONE), ...next, gameId }));
    };
    const knockoutId = await fetchKnockoutIdOf(gameId);
    if (!knockoutId) return;
    set({ knockoutId });
    if (!asksPlace || viewerId === null || mine !== latest.current) return;
    const answer = await fetchKnockout(knockoutId);
    if (!answer.ok) return;
    const step = knockoutStepFor(answer.knockout, viewerId);
    set({ sharedPlace: step?.kind === 'done' && step.shared ? step.place : null });
  }, [gameId, asksPlace, viewerId]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      return () => {
        latest.current += 1;
      };
    }, [refresh]),
  );
  useOnResume(refresh);

  const { knockoutId, sharedPlace } = found.gameId === gameId ? found : NONE;
  return { knockoutId, sharedPlace };
}
