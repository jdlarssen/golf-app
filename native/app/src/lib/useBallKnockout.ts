// #3199: veien fra én ball til hele sluttspillet, og plassen til en som ikke går
// videre. Plassen følger av hvem som spiller runde 2, og det vet bare serveren.
import { useEffect, useState } from 'react';
import { knockoutBallOf } from '../../../../lib/games/miniCup';
import { knockoutStepFor } from '../../../../lib/knockout/knockoutStep';
import type { BundleGame } from '../data/gameBundle';
import { fetchKnockout, fetchKnockoutIdOf } from '../data/knockout';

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

  useEffect(() => {
    if (gameId === null) return;
    let cancelled = false;
    void (async () => {
      const knockoutId = await fetchKnockoutIdOf(gameId);
      if (cancelled) return;
      setFound({ gameId, knockoutId, sharedPlace: null });
      if (!knockoutId || !asksPlace) return;
      const answer = await fetchKnockout(knockoutId);
      const step = answer.ok && viewerId ? knockoutStepFor(answer.knockout, viewerId) : null;
      if (!cancelled && step?.kind === 'done' && step.shared) setFound({ gameId, knockoutId, sharedPlace: step.place });
    })();
    return () => {
      cancelled = true;
    };
  }, [gameId, asksPlace, viewerId]);

  const { knockoutId, sharedPlace } = found.gameId === gameId ? found : NONE;
  return { knockoutId, sharedPlace };
}
