// Hvilke hull i runden mangler Wolf- eller bingovalget poengene kommer fra?
// Regelen er delt med nettet (`lib/games/missingChoices.ts`); her hentes
// valgene. De hentes på nytt hver gang noen spør: en eldre liste kunne sagt at
// et valg mangler etter at det var gjort.
import { missingChoices, type MissingChoices } from '../../../../lib/games/missingChoices';
import { choiceSourceFor } from '../lib/choiceSource';
import { computeGameLeaderboard, type ScoringExtras } from '../lib/scoringContext';
import { fetchBingoBangoBongoHoles, fetchWolfChoices } from './choices';
import type { LocalScore } from './db';
import type { GameBundle } from './gameBundle';
import { pendingChoiceHoles } from './pendingChoices';

/** Svarer ikke nettet innen dette, spør vi ikke. */
export const MISSING_CHOICES_TIMEOUT_MS = 3_000;

/**
 * Hullene som mangler et valg, eller `null`: ingen mangler, formatet har ingen
 * valg, eller vi vet ikke (feil, eller ikke svar i tide). Kaster aldri.
 *
 * `userId` må ha en rad i runden. Databasen viser bare valgene til dem som er
 * med, og en arrangør som ikke spiller, får en tom liste uten feil. Den ville
 * sagt at alle hull mangler valg.
 */
export async function readMissingChoices(
  bundle: GameBundle,
  scores: readonly LocalScore[],
  userId: string,
): Promise<MissingChoices | null> {
  const source = choiceSourceFor(bundle.game.gameMode);
  if (source === null || !bundle.players.some((p) => p.userId === userId)) return null;
  const gameId = bundle.game.id;
  // Leses før hentingen: lander valget imens, er det enten i svaret eller her.
  const before = pendingChoiceHoles(gameId);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), MISSING_CHOICES_TIMEOUT_MS);
  });
  try {
    const fetched = (
      source === 'wolf'
        ? fetchWolfChoices(gameId).then((wolfChoices): ScoringExtras => ({ wolfChoices }))
        : fetchBingoBangoBongoHoles(gameId).then((bingoBangoBongoHoles): ScoringExtras => ({ bingoBangoBongoHoles }))
    ).catch(() => null);
    const extras = await Promise.race([fetched, late]);
    if (extras === null) return null;
    const outcome = computeGameLeaderboard(bundle, scores, extras);
    const pending = new Set([...before, ...pendingChoiceHoles(gameId)]);
    return missingChoices(outcome.ok ? outcome.result : null, scores, pending);
  } catch (err: unknown) {
    console.error('[missingChoices] utregning feilet', err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
