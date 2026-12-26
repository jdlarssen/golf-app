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
  /** The number is only the order in the ball (#3199), so it gets no medal. */
  plain?: true;
};

/** The medal behind the number; `null` is a plain disc. */
export function medalOf({ rank, winner, plain }: CardRow): 'gold' | 'silver' | 'bronze' | null {
  if (winner) return 'gold';
  if (plain) return null;
  return rank === 2 ? 'silver' : rank === 3 ? 'bronze' : null;
}

/** `unplaced` (#2712, #2850): a league flight, so no place, no medallion and no gold. */
/**
 * `unplaced` (#2712, #2850): a league flight, so no place, no medallion and no gold.
 * A placement nobody won (#3209: everyone on 0) has no places either, as on the board.
 */
export function placementRows(
  model: ShareCardModel,
  unplaced: boolean,
  formatNumber?: (abs: number) => string,
): CardRow[] {
  const winnerRank = model.winners.length > 0 && !unplaced ? model.winners[0].rank : null;
  const noPlaces = unplaced || (model.band === 'placement' && model.winners.length === 0);
  return model.podium.map((r: ShareCardRow) => ({
    rank: noPlaces ? null : r.rank,
    name: cardRowName(r),
    figure: scoreFigure(r.score, formatNumber),
    winner: winnerRank !== null && r.rank === winnerRank,
  }));
}

export function matchRows(model: ShareCardModel): CardRow[] {
  // #3199: a minicup is four matches, so the card shows who came where.
  if (model.cupPlaces) {
    const inBall = model.cupBall?.round === 1;
    return model.cupPlaces.map((place) => ({
      rank: place.rank,
      name: cardRowName(place),
      figure: null,
      winner: place.rank === 1 && !inBall,
      ...(inBall ? { plain: true as const } : {}),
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
