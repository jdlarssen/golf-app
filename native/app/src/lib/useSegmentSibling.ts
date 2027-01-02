// #2752: den andre halvdelen av en delt cup-dag ligger klar på telefonen.
//
// Hentes bundelen for hull 9, hentes også bundelen og slagene for hull 10. Da
// virker broen uten nett, som resten av føringen. Uten nett står det som alt
// ligger der.
//
// Egen fil, av samme grunn som `useScoreCatchUp`: `useGameData.ts` skal ikke dra
// inn `data/realtime` og `data/seedScores`.
import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { loadCardBundle, type CardBundle } from '../data/homeHero';
import { refreshGameBundle, type GameBundle } from '../data/gameBundle';
import { ownedScoresByPlayer } from '../../../../lib/games/filledHoles';
import { enteredHoles } from '../../../../lib/games/nextHole';
import { toRoster } from './roster';
import { cardModeFor, filledHolesForOwner, foldLocalScores, myTeamCaptainId } from './teamPlay';
import { useScoreCatchUp, type ScoresState } from './useScoreCatchUp';

/** Hullene med slag på kortet mitt i spillet, lest på samme måte som hullsiden, og når hvert slag ble ført. */
function myFilledHoles(card: CardBundle, userId: string): Map<number, number> {
  const roster = toRoster(card.bundle.players);
  const mode = cardModeFor(card.bundle.game);
  const scores = foldLocalScores(card.scores, roster, mode);
  const mine = filledHolesForOwner(scores, mode, userId, myTeamCaptainId(roster, userId));
  const times = enteredHoles(
    scores.filter((s) => s.strokes != null).map((s) => ({ hole_number: s.holeNumber, client_updated_at: s.clientUpdatedAt })),
  );
  return new Map(mine.map((hole) => [hole, times.get(hole) ?? NaN]));
}

/** Hullene med slag på hvert åpne kort der. `null` på et kort det ikke står noe igjen på. */
function openCards({ bundle, scores }: CardBundle): Map<string, number[] | null> {
  const owned = ownedScoresByPlayer({
    players: bundle.players.map((p) => ({ user_id: p.userId, team_number: p.teamNumber, withdrawn_at: p.withdrawnAt })),
    scores: scores.filter((s) => s.strokes != null).map((s) => ({ user_id: s.userId, hole_number: s.holeNumber })),
    mode: cardModeFor(bundle.game),
  });
  const closed = bundle.game.status === 'finished';
  return new Map(
    bundle.players
      .filter((p) => p.withdrawnAt == null)
      .map((p) => [
        p.userId,
        closed || p.submittedAt != null ? null : (owned.get(p.userId) ?? []).map((row) => row.hole_number),
      ]),
  );
}

export interface SegmentSiblingHoles {
  /** Hullene jeg har ført i den andre halvdelen. `null` uten søsken, og til halvdelen er lest. */
  filled: readonly number[] | null;
  /** `filled` med tiden for hvert slag: den sier hvilken halvdel gruppa spilte først. */
  entered: ReadonlyMap<number, number> | null;
  /**
   * `filled` når slagene der er hentet, ellers `null`. En annen telefon kan ha ført
   * dem, så det som ligger her, er ikke nok til å si at et hull er tomt.
   */
  known: readonly number[] | null;
  /**
   * #3174: kortene til alle som er med der, til `splitDayGuests`. Som `known`:
   * `null` til slagene er hentet.
   */
  cards: ReadonlyMap<string, readonly number[] | null> | null;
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
  const [shown, setShown] = useState<{
    id: string;
    filled: number[];
    entered: Map<number, number>;
    cards: Map<string, number[] | null>;
  } | null>(null);

  const read = useCallback(async () => {
    if (!siblingId) return false;
    const card = await loadCardBundle(siblingId);
    if (card) {
      const entered = myFilledHoles(card, userId);
      setShown({ id: siblingId, filled: [...entered.keys()], entered, cards: openCards(card) });
    }
    return card !== null;
  }, [siblingId, userId]);
  // Det som alt ligger på telefonen, venter ikke på nettet. Også når skjermen får
  // fokus igjen: da kan jeg nettopp ha ført et hull der.
  useFocusEffect(
    useCallback(() => {
      void read();
    }, [read]),
  );

  const reload = useCallback(async () => {
    if (siblingId) await refreshGameBundle(siblingId).catch(() => undefined);
    return read();
  }, [siblingId, read]);
  const { scoresState, retry } = useScoreCatchUp(siblingId, reload);

  const { filled, entered, cards } =
    shown && shown.id === siblingId ? shown : { filled: null, entered: null, cards: null };
  const fetched = scoresState === 'fetched';
  return { filled, entered, known: fetched ? filled : null, cards: fetched ? cards : null, scoresState, retry };
}
