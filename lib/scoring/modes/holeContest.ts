// Who wins one hole in one match (#3209), for any number of sides: two teams in
// best ball, two players in singles, four players in all against all.

export type HoleContest =
  /** A side that is in on the hole has no score yet. */
  | { status: 'open' }
  /** No side is in on the hole. */
  | { status: 'none' }
  /** The sides that share the lowest score, two or more. */
  | { status: 'tied'; sides: number[] }
  | { status: 'won'; side: number };

/**
 * `sides` has the score of each player who is in on the hole, `null` when it is
 * missing. A player who has withdrawn is left out by the caller, so a side can
 * be empty: it is then out, and the others play on. A side alone wins when it
 * has a score. The best score on a side counts, so a partner who picked up does
 * not stop the hole. The answer points at the sides by their index.
 */
export function holeContest(sides: readonly (readonly (number | null)[])[]): HoleContest {
  const inPlay = sides.flatMap((scores, side) =>
    scores.length === 0 ? [] : [{ side, best: lowest(scores) }],
  );
  if (inPlay.length === 0) return { status: 'none' };

  const best = lowest(inPlay.map((s) => s.best));
  if (best === null || inPlay.some((s) => s.best === null)) return { status: 'open' };

  const winners = inPlay.filter((s) => s.best === best).map((s) => s.side);
  return winners.length === 1
    ? { status: 'won', side: winners[0] }
    : { status: 'tied', sides: winners };
}

function lowest(scores: readonly (number | null)[]): number | null {
  const known = scores.filter((score) => score !== null);
  return known.length === 0 ? null : Math.min(...known);
}
