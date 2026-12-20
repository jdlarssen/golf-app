// #3042 K16: the numbers a read-only card states about itself, counted from its
// own cells (`buildScorecardGrid`). No new rule: gross to par is the boards'
// `vsParOverPlayed`, so a card and the leaderboard agree on what «+14» means.
import { vsParOverPlayed } from '../leaderboard/vsPar';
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
