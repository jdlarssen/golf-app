import { cardModeOf, type GameMode } from '@/lib/scoring/modes/types';

/**
 * #3174: is this game the scorecard of a cup group? The matches read it, and
 * nobody wins it: no placement, no win in the statistics, no report and no
 * prize-giving.
 *
 * `is_round_card` says so while the cup exists. Deleting the cup clears the flag
 * (0274) and leaves the team-ball holes, where the captain's row holds the
 * team's strokes, so ranking that card as stroke play would crown the captain.
 */
export function isGroupScorecard(game: {
  is_round_card?: boolean;
  game_mode: GameMode;
  mode_config: unknown;
}): boolean {
  return game.is_round_card === true || typeof cardModeOf(game.game_mode, game.mode_config) === 'object';
}

/**
 * Where the players read the result when the game is finished: `result` in the
 * finish texts. A group's scorecard has no leaderboard, only its cup.
 */
export function resultPlace(game: Parameters<typeof isGroupScorecard>[0] & { tournament_id: string | null }): 'board' | 'cup' | 'none' {
  if (!isGroupScorecard(game)) return 'board';
  return game.tournament_id ? 'cup' : 'none';
}
