// One match hole by hole (#3199): the strokes, who won each hole, and how the
// match stood after it. The engine's line goes in, so a board that has the line
// on the phone can show the same card as the page that gets it from the server.
//
// Pure file, no server imports: the app bundles it through Metro.
import { decidedEarlyOn } from '@/lib/leaderboard/miniCupText';
import type { MiniCupMatchLine } from '@/lib/scoring/modes/miniCup';
import { runningMatchStatus } from '@/lib/scoring/modes/matchplayRunningStatus';

/** The pairs follow `sides` of the match. */
export type MatchHole = {
  hole: number;
  par: [number, number];
  /** As they were entered. */
  strokes: [number | null, number | null];
  /** The strokes the player receives on the hole. */
  gets: [number, number];
  /** Which side won it. `null`: halved, not played by both, or after the match was won. */
  won: 0 | 1 | null;
  /** The standing after the hole, above 0 when the first side is up. `null` when the hole does not count. */
  up: number | null;
};

export type MatchCard = {
  /** The hole the match was won on, when that was before the last one. The holes after it do not count. */
  decidedOn: number | null;
  /** Empty while a player is unknown. */
  holes: MatchHole[];
};

export function matchCard({ match }: Pick<MiniCupMatchLine, 'match'>): MatchCard {
  if (!match) return { decidedOn: null, holes: [] };
  const decidedOn = decidedEarlyOn({ match });
  // The engine plays on after the match is won.
  const standing = runningMatchStatus(match.holes.map((row) => row.result));
  return {
    decidedOn,
    holes: match.holes.map((row, i) => {
      const counts = decidedOn === null || row.holeNumber <= decidedOn;
      return {
        hole: row.holeNumber,
        par: [row.side1Par, row.side2Par],
        strokes: [row.side1Gross, row.side2Gross],
        gets: [row.side1Extra, row.side2Extra],
        won: counts ? ({ side1_wins: 0, side2_wins: 1, tied: null, unplayed: null } as const)[row.result] : null,
        up: counts ? standing[i] : null,
      };
    }),
  };
}
