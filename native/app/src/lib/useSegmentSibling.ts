// #2752: den andre halvdelen av en delt cup-dag ligger klar på telefonen.
//
// Hentes bundelen for hull 9, hentes også bundelen og slagene for hull 10. Da
// virker broen uten nett, som resten av føringen. Uten nett står det som alt
// ligger der.
//
// Egen fil, av samme grunn som `useScoreCatchUp`: `useGameData.ts` skal ikke dra
// inn `data/realtime` og `data/seedScores`.
import { useCallback, useEffect, useState } from 'react';
import { loadCardBundle, type CardBundle } from '../data/homeHero';
import { refreshGameBundle, type GameBundle } from '../data/gameBundle';
import { toRoster } from './roster';
import { cardModeFor, filledHolesForOwner, foldLocalScores, myTeamCaptainId } from './teamPlay';
import { useScoreCatchUp, type ScoresState } from './useScoreCatchUp';

/** Hullene med slag på kortet mitt i spillet, lest på samme måte som hullsiden. */
function myFilledHoles(card: CardBundle, userId: string): number[] {
  const roster = toRoster(card.bundle.players);
  const mode = cardModeFor(card.bundle.game);
  const scores = foldLocalScores(card.scores, roster, mode);
  return filledHolesForOwner(scores, mode, userId, myTeamCaptainId(roster, userId));
}

export interface SegmentSiblingHoles {
  /** Hullene jeg har ført i den andre halvdelen. `null` uten søsken, og til halvdelen er lest. */
  filled: readonly number[] | null;
  /** Om slagene der er hentet siden skjermen ble åpnet, som i `useScoreCatchUp`. */
  scoresState: ScoresState;
  retry: () => void;
}

/**
 * Henter den andre halvdelen til telefonen når skjermen får fokus, når appen
 * kommer i forgrunnen og når nettet er tilbake.
 */
export function useSegmentSibling(bundle: GameBundle | null, userId: string): SegmentSiblingHoles {
  const siblingId = bundle?.segmentSibling?.gameId ?? null;
  const [shown, setShown] = useState<{ id: string; filled: number[] } | null>(null);

  const read = useCallback(async () => {
    if (!siblingId) return false;
    const card = await loadCardBundle(siblingId);
    if (card) setShown({ id: siblingId, filled: myFilledHoles(card, userId) });
    return card !== null;
  }, [siblingId, userId]);
  // Det som alt ligger på telefonen, venter ikke på nettet.
  useEffect(() => {
    void Promise.resolve().then(read);
  }, [read]);

  const reload = useCallback(async () => {
    if (siblingId) await refreshGameBundle(siblingId).catch(() => undefined);
    return read();
  }, [siblingId, read]);
  const { scoresState, retry } = useScoreCatchUp(siblingId, reload);

  return { filled: shown?.id === siblingId && shown ? shown.filled : null, scoresState, retry };
}
