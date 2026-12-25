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
