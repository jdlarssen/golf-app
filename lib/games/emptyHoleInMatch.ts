import { isMatchplayFamily, type GameMode } from '@/lib/scoring/modes/types';

/**
 * Does a hole without a score decide anything on this card (#3174)? True for a
 * match in a cup and for the scorecard its matches read: the hole counts as not
 * played, and the match can end without a winner. The delivery then says so.
 */
export function emptyHoleCanLeaveMatchOpen(game: {
  tournamentId: string | null;
  isRoundCard?: boolean;
  gameMode: GameMode;
}): boolean {
  if (game.tournamentId === null) return false;
  return game.isRoundCard === true || game.gameMode === 'best_ball' || isMatchplayFamily(game.gameMode);
}
