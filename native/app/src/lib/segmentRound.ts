// #2752: den delte cup-dagen i appen.
//
// En delt cup-dag er to spill for én flight: greensome på hull 1–9 og best ball
// på hull 10–18 (`lib/cup/cupTemplates.ts`), med avledede singler som leser
// slagene fra best ball-spillet. For spilleren er det én runde på 18 hull.
//
// Her står det appen må spørre om for å holde det sammen: hvilke hull spillet
// eier, hvilket spill et hull hører til, og hvor slagene ligger. Selve reglene
// er nettets: hullene fra `holeScope.ts`, broen fra `segmentSiblingRules.ts`.
// Søskenet ligger i bundelen (`gameBundle.ts`), så alt her virker uten nett.
import {
  holeNumbersForRange,
  lastHoleForRange,
} from '../../../../lib/games/holeScope';
import { afterFrontNine, frontNineLeft, frontNineNotBegun } from '../../../../lib/games/segmentSiblingRules';
import { halfForRange, rangeForSegment, type HoleRange } from '../../../../lib/scoring/holeSegment';
import type { BundleGame, BundleHole, GameBundle } from '../data/gameBundle';

const FRONT9 = rangeForSegment('front9');
const BACK9 = rangeForSegment('back9');

/** Et hull i runden: nummeret, og spillet det føres i. */
export interface RoundHole {
  gameId: string;
  holeNumber: number;
}

/** Hullene spillet teller (`games.hole_from`/`hole_to`). */
export function gameRange(game: Pick<BundleGame, 'holeRange'>): HoleRange {
  return game.holeRange;
}

/** Hullene spillet selv eier: [1..18], [10..18] eller [7..12]. */
export function gameHoleNumbers(game: Pick<BundleGame, 'holeRange'>): number[] {
  return holeNumbersForRange(gameRange(game));
}

/** Siste hull spillet selv eier. */
export function gameLastHole(game: Pick<BundleGame, 'holeRange'>): number {
  return lastHoleForRange(gameRange(game));
}

/** Banens hull, klippet til spillet. Hele banen for et vanlig spill. */
export function gameHoles(bundle: Pick<GameBundle, 'game' | 'holes'>): BundleHole[] {
  const own = new Set(gameHoleNumbers(bundle.game));
  return bundle.holes.filter((hole) => own.has(hole.holeNumber));
}

/** En avledet kamp har ingen slag selv, og føres aldri (#1441). */
export function isDerivedGame(game: Pick<BundleGame, 'sourceGameId'>): boolean {
  return game.sourceGameId != null;
}

/** Spillet slagene ligger i, samme regel som `buildModeResultForGame`. */
export function scoresGameId(game: Pick<BundleGame, 'id' | 'sourceGameId'>): string {
  return game.sourceGameId ?? game.id;
}

/** Alle hullene spilleren kan bla mellom: spillets egne, pluss søskenets. */
export function roundHoleNumbers(bundle: Pick<GameBundle, 'game' | 'segmentSibling'>): number[] {
  const own = gameHoleNumbers(bundle.game);
  const sibling = bundle.segmentSibling;
  if (!sibling) return own;
  return [...own, ...holeNumbersForRange(rangeForSegment(sibling.holeSegment))].sort((a, b) => a - b);
}

/** Hvilket spill hullet føres i, eller `null` når hullet ikke er i runden. */
export function roundHole(
  bundle: Pick<GameBundle, 'game' | 'segmentSibling'>,
  holeNumber: number,
): RoundHole | null {
  if (gameHoleNumbers(bundle.game).includes(holeNumber)) {
    return { gameId: bundle.game.id, holeNumber };
  }
  const sibling = bundle.segmentSibling;
  return sibling && holeNumbersForRange(rangeForSegment(sibling.holeSegment)).includes(holeNumber)
    ? { gameId: sibling.gameId, holeNumber }
    : null;
}

/** Broen. `deliver` (#3174): alle hullene der er ført, så den går til leveringen. */
export type Bridge = RoundHole & { deliver?: true };

/**
 * Broen: det første tomme hullet i best ball-spillet, når første halvdel ikke skal
 * leveres selv, eller leveringen der når ingen er tomme. `null` ellers, og da står
 * «Lever» som før. Regelen er nettets (`afterFrontNine`).
 *
 * @param filled hullene jeg har ført der (`useSegmentSibling`). Uten: hull 10.
 */
export function bridgeHole(
  bundle: Pick<GameBundle, 'game' | 'segmentSibling'>,
  filled: readonly number[] | null = null,
): Bridge | null {
  const sibling = bundle.segmentSibling ?? null;
  const next = afterFrontNine(gameRange(bundle.game), sibling, filled);
  return sibling && next ? { gameId: sibling.gameId, ...next } : null;
}

/**
 * Lenka over til den andre halvdelen på hullene som grenser mot den: hull 10 fra
 * hull 9, og hull 9 fra hull 10. Samme regel som nettets `segmentSibling`-lenke
 * (`holeSegmentBridges.ts`). På hull 9 er den overflødig mens broen er
 * hovedknappen, og da svarer den `null`.
 */
export function boundaryLink(
  bundle: Pick<GameBundle, 'game' | 'segmentSibling'>,
  holeNumber: number,
): RoundHole | null {
  const sibling = bundle.segmentSibling;
  if (!sibling) return null;
  const half = halfForRange(gameRange(bundle.game));
  if (half === 'front9' && holeNumber === FRONT9.to && !bridgeHole(bundle)) {
    return { gameId: sibling.gameId, holeNumber: BACK9.from };
  }
  if (half === 'back9' && holeNumber === BACK9.from) {
    return { gameId: sibling.gameId, holeNumber: FRONT9.to };
  }
  return null;
}

/**
 * #3174: hullene av 1–9 jeg har igjen, spurt fra spillet med hull 10–18. Tom når
 * de er levert, og når ingen vet hva som er ført der. Regelen er nettets.
 */
export function frontHolesLeft(
  bundle: Pick<GameBundle, 'game' | 'segmentSibling'>,
  filled: readonly number[] | null,
): number[] {
  return frontNineLeft(gameRange(bundle.game), bundle.segmentSibling ?? null, filled);
}

/**
 * #3174: hull 1 i spillet med 1–9, når jeg står i spillet med 10–18 og ikke har
 * begynt der. `null` ellers. Regelen er nettets (`frontNineNotBegun`).
 */
export function frontStart(
  bundle: Pick<GameBundle, 'game' | 'segmentSibling'>,
  filled: readonly number[] | null,
): RoundHole | null {
  return frontNineNotBegun(gameRange(bundle.game), bundle.segmentSibling ?? null, filled)
    ? roundHole(bundle, FRONT9.from)
    : null;
}
