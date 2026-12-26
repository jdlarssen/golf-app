import { runCupBestBall } from './computeCupBestBallAward';
import { runCupMatchplay } from './computeCupMatchResult';
import { matchTitle } from './cupRoster';
import { computeCupMatchDisplayResult, type CupMatchDisplayResultInput } from './cupMatchDisplayResult';
import { matchBlocksOneTapFinish } from './matchSubmissionStatus';
import type { UndecidedMatch } from './undecidedNote';

/**
 * #3174: a match that has started and still has no result gives neither team a
 * point when the cup is finished, and nobody can correct it afterwards. This is
 * the one home of which matches those are, and which holes they lack.
 */

/**
 * The holes that keep a started match undecided, or `null` when it is decided.
 * It answers for a hidden match too: only whoever runs the cup is told. An empty
 * list names the match without holes: a player withdrew during it, and then a
 * missing number is seldom the reason, or the sides are not complete.
 */
export function undecidedHoles(
  input: CupMatchDisplayResultInput & { withdrawnDuringMatch: boolean },
): number[] | null {
  if (computeCupMatchDisplayResult({ ...input, scoreVisibility: 'live' }) !== null) return null;
  if (input.withdrawnDuringMatch) return [];
  if (input.gameMode === 'best_ball') return runCupBestBall(input)?.emptyHoles ?? [];
  return (runCupMatchplay(input)?.holes ?? [])
    .filter((hole) => hole.result === 'unplayed')
    .map((hole) => hole.holeNumber);
}

/** What the rule reads from a match in the snapshot. */
type Match = {
  matchLabel: string | null;
  sides?: [string, string] | null;
  status: string;
  undecidedHoles?: number[] | null;
  allScorecardsSubmitted?: boolean;
  allPlayersWithdrawn?: boolean;
};

/**
 * The matches to name before the finish. Without `all`, a match still being
 * played is left out: everyone knows it has no result yet. A finished one always
 * counts, since «Avslutt likevel» can have stopped it.
 */
export function undecidedMatches(matches: readonly Match[], { all, versus }: { all: boolean; versus: string }): UndecidedMatch[] {
  return matches.flatMap((match) => {
    const finished = match.status === 'finished';
    if (match.undecidedHoles == null || !(finished || match.status === 'active')) return [];
    if (!all && !finished && matchBlocksOneTapFinish(match)) return [];
    return [{ label: matchTitle(match.matchLabel, match.sides, versus), holes: match.undecidedHoles, finished }];
  });
}
