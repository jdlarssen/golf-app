import type { CupMatchSummary } from './computeCupLeaderboard';

type Match = Pick<CupMatchSummary, 'gameId' | 'status' | 'sourceGameId' | 'withdrawal' | 'neverPlayed'>;

/**
 * The matches their round started without (#3174): the round is being played, and
 * the match is still planned. One that a withdrawal decided is not among them: it
 * never starts.
 */
export function leftBehindMatches<T extends Match>(snapshot: {
  leaderboard: { matches: readonly T[] };
  roundCards: readonly Pick<Match, 'gameId' | 'status'>[];
}): (T & { sourceGameId: string })[] {
  const running = new Set(
    [...snapshot.roundCards, ...snapshot.leaderboard.matches]
      .filter((game) => game.status === 'active')
      .map((game) => game.gameId),
  );
  return snapshot.leaderboard.matches.filter(
    (match): match is T & { sourceGameId: string } =>
      match.status === 'scheduled' &&
      !match.withdrawal &&
      match.neverPlayed !== true &&
      match.sourceGameId != null &&
      running.has(match.sourceGameId),
  );
}
