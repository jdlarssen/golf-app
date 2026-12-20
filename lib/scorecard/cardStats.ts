// #3042 K16: the numbers a read-only card states about itself, counted from its
// own cells (`buildScorecardGrid`). No new rule: gross to par is the boards'
// `vsParOverPlayed`, so a card and the leaderboard agree on what «+14» means.
import { vsParOverPlayed } from '../leaderboard/vsPar';
import { scoreShape, type ScoreShape } from '../scoring/scoreShape';
import type { ScorecardGrid } from './scorecardGrid';

/**
 * K16-1: gross strokes to par over the played holes. `null` without a played
 * hole: then there is no value, and the card shows none. Format it with
 * `formatVsPar` («+14», «E», «−2»).
 */
export function cardVsPar(grid: ScorecardGrid): number | null {
  if (grid.totals.played === 0) return null;
  const cells = grid.halves.flatMap((half) => half.cells);
  return vsParOverPlayed({
    total: grid.totals.brutto,
    scopePar: cells.reduce((sum, cell) => sum + cell.par, 0),
    unplayedPars: cells.filter((cell) => cell.strokes == null).map((cell) => cell.par),
    holesInScope: cells.length,
  });
}

/** K16-3: the holes per group under the card. */
export interface CardStrokeGroups {
  /** Eagle or better: two circles on the card. */
  eagle: number;
  birdie: number;
  par: number;
  bogey: number;
  /** Double bogey or worse: two squares on the card. */
  double: number;
}

const GROUP_OF_SHAPE: Record<ScoreShape, keyof CardStrokeGroups> = {
  'double-circle': 'eagle',
  circle: 'birdie',
  none: 'par',
  square: 'bogey',
  'double-square': 'double',
};

/**
 * K16-3: how many played holes landed in each group. The groups are the
 * card's own shapes (`scoreShape`, gross to par), so every number matches the
 * shapes the card draws. Unplayed holes count nowhere, so the groups sum to
 * the played holes.
 */
export function cardStrokeGroups(grid: ScorecardGrid): CardStrokeGroups {
  const groups: CardStrokeGroups = { eagle: 0, birdie: 0, par: 0, bogey: 0, double: 0 };
  for (const cell of grid.halves.flatMap((half) => half.cells)) {
    if (cell.strokes == null) continue;
    groups[GROUP_OF_SHAPE[scoreShape(cell.strokes, cell.par)]] += 1;
  }
  return groups;
}
