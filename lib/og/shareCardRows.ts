import type { ShareCardModel, ShareCardRow } from '@/lib/games/buildShareCardData';

import { scoreFigure } from './shareCardHeadline';
import { cardRowName } from './shareCardLayout';

/**
 * The rows of the result card (#2319), before they are drawn. The web's PNG
 * route and the app's drawing of the same card (#2756) read them from here, so
 * who gets a medallion, a figure and gold has one home.
 */
export type CardRow = {
  /** The rank printed in the medallion; null for a matchplay side and an open place in a minicup. */
  rank: number | null;
  name: string;
  /** The figure on the right; null on a losing or halved matchplay side, and in a minicup. */
  figure: string | null;
  winner: boolean;
};

/** `unplaced` (#2712, #2850): a league flight, so no place, no medallion and no gold. */
export function placementRows(model: ShareCardModel, unplaced: boolean): CardRow[] {
  const winnerRank = model.winners.length > 0 && !unplaced ? model.winners[0].rank : null;
  // A league flight lists every player in the flight (#2850); the rest show three.
  const shown = unplaced ? model.podium : model.podium.slice(0, 3);
  return shown.map((r: ShareCardRow) => ({
    rank: unplaced ? null : r.rank,
    name: cardRowName(r),
    figure: scoreFigure(r.score),
    winner: winnerRank !== null && r.rank === winnerRank,
  }));
}

export function matchRows(model: ShareCardModel): CardRow[] {
  // #3199: a minicup is four matches, so the card shows who came where.
  if (model.cupPlaces) {
    return model.cupPlaces.map((place) => ({
      rank: place.rank,
      name: cardRowName(place),
      figure: null,
      winner: place.rank === 1,
    }));
  }
  const match = model.match;
  if (!match) return [];
  const margin = match.headline.kind === 'winner' ? match.headline.margin : null;
  return match.sides.map((side) => ({
    rank: null,
    name: cardRowName(side),
    figure: side.won ? margin : null,
    winner: side.won,
  }));
}
